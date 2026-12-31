import { afterEach, beforeAll, expect, it, vi } from 'vitest';

const { serve, from } = vi.hoisted(() => ({
  serve: vi.fn<(handler: (request: Request) => Promise<Response>) => void>(),
  from: vi.fn(),
}));

vi.mock('https://deno.land/std@0.224.0/http/server.ts', () => ({ serve }));
vi.mock('https://esm.sh/@supabase/supabase-js@2.49.1', () => ({
  createClient: () => ({ from, auth: { getUser: async () => ({ data: { user: { id: 'host' } } }) } }),
}));

beforeAll(async () => {
  const [load] = Object.values(import.meta.glob('../../../supabase/functions/ai-copilot/index.ts'));
  await load();
});

afterEach(() => vi.unstubAllGlobals());

it.each(['profile', 'settings', 'quota', 'log', 'success'])('reports the real AI database outcome: %s', async outcome => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  const generate = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"suggestions":["A"]}' }] } }] }));
  vi.stubGlobal('fetch', generate);
  const result = (step: string, data: unknown = null) => step === outcome
    ? { error: { message: 'database unavailable' }, data: null, count: null }
    : { error: null, data, count: 0 };
  from.mockImplementation(() => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    single: () => result('profile', { is_approved: true }),
    maybeSingle: () => result('settings'), gte: () => result('quota'), insert: () => result('log'),
  }));
  const handle = serve.mock.calls[0][0];
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
  expect(response.status).toBe(outcome === 'success' ? 200 : 500);
  expect(generate).toHaveBeenCalledTimes(['success', 'log'].includes(outcome) ? 1 : 0);
  if (outcome === 'success') expect(await response.json()).toMatchObject({ suggestions: ['A'], providerLabel: expect.any(String) });
  else expect(await response.json()).toMatchObject({ error: expect.any(String), message: expect.any(String) });
});

it.each(['not JSON', '{}', '{"suggestions":[]}', '{"suggestions":["  "]}', '{"suggestions":[42]}', null])(
  'reports invalid provider content as a 502, not a suggestion: %s', async text => {
    vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
    vi.stubGlobal('fetch', async () => Response.json({ candidates: [{ content: { parts: [{ text }] } }] }));
    from.mockImplementation(() => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      single: () => ({ data: { is_approved: true } }), maybeSingle: () => ({ data: null }),
      gte: () => ({ count: 0 }), insert: () => ({ error: null }),
    }));
    const response = await serve.mock.calls[0][0](new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: 'INVALID_AI_RESPONSE', message: expect.stringContaining('格式') });
  }
);
