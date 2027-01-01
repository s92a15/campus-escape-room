import { afterEach, expect, it, vi } from 'vitest';
import { fetchModels, testModel } from '../modelProbe';

const config = { provider: 'openai_compatible', apiBaseUrl: 'https://example.test/v1/', apiKey: 'test-only' } as const;
const signal = new AbortController().signal;
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('lists distinct models via authorization and verifies the chosen model with a bounded request', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: [{ id: 'one' }, { id: 'one' }] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'OK' } }] }));
  vi.stubGlobal('fetch', fetch);
  expect(await fetchModels(config, signal)).toEqual(['one']);
  await testModel(config, 'one', signal);
  expect(fetch.mock.calls[0][0]).toBe('https://example.test/v1/models');
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${config.apiKey}`);
  expect(fetch.mock.calls[1][0]).toBe('https://example.test/v1/chat/completions');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ model: 'one', max_tokens: 16 });
});

it('uses Gemini pagination, keeps the key out of URLs and excludes non-generative models', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ models: [{ name: 'models/lookup', supportedGenerationMethods: ['embedContent'] }], nextPageToken: 'two' }))
    .mockResolvedValueOnce(Response.json({ models: [{ name: 'models/spark', supportedGenerationMethods: ['generateContent'] }] }));
  vi.stubGlobal('fetch', fetch);
  expect(await fetchModels({ ...config, provider: 'gemini' }, signal)).toEqual(['spark']);
  expect(fetch.mock.calls[1][0]).toMatch(/\/models\?pageToken=two$/);
  expect(fetch.mock.calls[0][0]).not.toContain(config.apiKey);
});

it.each([401, 403, 404, 429, 503])('describes HTTP %i without exposing the response body', async status => {
  vi.stubGlobal('fetch', async () => new Response(config.apiKey, { status }));
  const failure = fetchModels(config, signal);
  await expect(failure).rejects.toThrow(`HTTP ${status}`);
  await expect(failure).rejects.not.toThrow(config.apiKey);
});

it('explains browser network errors, rejects an invalid probe and aborts a stalled request', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError(config.apiKey)).mockResolvedValueOnce(Response.json({}))
    .mockImplementationOnce((_, init) => new Promise((_, reject) => init.signal.addEventListener('abort', reject))));
  await expect(fetchModels(config, signal)).rejects.toThrow('CORS');
  await expect(testModel(config, 'model', signal)).rejects.toThrow('文字對話');
  vi.useFakeTimers();
  const timeout = expect(fetchModels(config, signal)).rejects.toThrow('逾時');
  await vi.advanceTimersByTimeAsync(12001);
  await timeout;
});

it('does not report an empty chat response as usable or send a key to an insecure URL', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: null } }] }));
  vi.stubGlobal('fetch', fetch);
  await expect(fetchModels({ ...config, apiBaseUrl: 'http://example.test/v1' }, signal)).rejects.toThrow('HTTPS');
  expect(fetch).not.toHaveBeenCalled();
  await expect(testModel(config, 'one', signal)).rejects.toThrow('文字對話');
});
