import { afterEach, beforeAll, expect, it, vi } from 'vitest';

const { serve, from, privileged, getUser } = vi.hoisted(() => ({
  serve: vi.fn<(handler: (request: Request) => Promise<Response>) => void>(),
  from: vi.fn(),
  privileged: vi.fn(),
  getUser: vi.fn<() => Promise<{ data: { user: { id: string } | null } }>>(async () => ({ data: { user: { id: 'host' } } })),
}));

vi.mock('https://deno.land/std@0.224.0/http/server.ts', () => ({ serve }));
vi.mock('https://esm.sh/@supabase/supabase-js@2.49.1', () => ({
  createClient: (_url: string, _key: string, options?: object) => ({
    from: options ? from : privileged, auth: { getUser },
  }),
}));

let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  const [load] = Object.values(import.meta.glob('../../../supabase/functions/ai-copilot/index.ts'));
  await load();
  handle = serve.mock.calls[0][0];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('rejects expired sessions before reading a profile or using service permissions', async () => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  getUser.mockResolvedValueOnce({ data: { user: null } });
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
  expect(response.status).toBe(401);
  expect(from).not.toHaveBeenCalled();
  expect(privileged).not.toHaveBeenCalled();
});

it.each(['not JSON', '{}', '{"input":"題目","instruction":"原文"}', '{"input":"題目","instruction":"  ","questionDraft":"草稿"}'])(
  '道具請求缺少原文或草稿時，呼叫模型與計費前即拒絕：%s', async userPrompt => {
    vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
    const generate = vi.fn();
    vi.stubGlobal('fetch', generate);
    const response = await handle(new Request('https://fixture.invalid', {
      method: 'POST', body: JSON.stringify({ field: 'propPrompt', userPrompt }),
    }));
    expect(response.status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
    expect(privileged).not.toHaveBeenCalled();
  });

it.each(['profile', 'missing', 'unapproved', 'settings', 'quota', 'log', 'success'])('reports the real AI database outcome: %s', async outcome => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  const generate = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"suggestions":["A"]}' }] } }] }));
  vi.stubGlobal('fetch', generate);
  const result = (step: string, data: unknown = null) => step === outcome
    ? { error: { message: 'database unavailable' }, data: null, count: null }
    : { error: null, data, count: 0 };
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => table === 'host_profiles'
      ? result('profile', outcome === 'missing' ? null : { is_approved: outcome !== 'unapproved' })
      : result('settings'),
    gte: () => result('quota'),
  }));
  privileged.mockReturnValue({ insert: () => result('log') });
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
  expect(from).toHaveBeenCalledWith('host_profiles');
  expect(privileged.mock.calls).toEqual(['success', 'log'].includes(outcome) ? [['ai_usage_logs']] : []);
  expect(response.status).toBe(outcome === 'success' ? 200 : ['missing', 'unapproved'].includes(outcome) ? 403 : 500);
  expect(generate).toHaveBeenCalledTimes(['success', 'log'].includes(outcome) ? 1 : 0);
  if (outcome === 'success') expect(await response.json()).toMatchObject({ suggestions: ['A'], providerLabel: expect.any(String) });
  else expect(await response.json()).toMatchObject({ error: expect.any(String), message: expect.any(String) });
});

it.each(['not JSON', '{}', '{"suggestions":[]}', '{"suggestions":["  "]}', '{"suggestions":[42]}', null])(
  'reports invalid provider content as a 502, not a suggestion: %s', async text => {
    vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
    vi.stubGlobal('fetch', async () => Response.json({ candidates: [{ content: { parts: [{ text }] } }] }));
    from.mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      maybeSingle: () => ({ data: table === 'host_profiles' ? { is_approved: true } : null }),
      gte: () => ({ count: 0 }),
    }));
    privileged.mockReturnValue({ insert: () => ({ error: null }) });
    const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: 'INVALID_AI_RESPONSE', message: expect.stringContaining('格式') });
  }
);
