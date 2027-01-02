import { build } from 'vite';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

it('keeps non-join routes, AI and the camera out of the initial production JS graph', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const result = await build({
    envFile: false, logLevel: 'silent', build: { write: false, reportCompressedSize: false },
  });
  if (!('output' in result)) throw new Error('Expected a single production build');
  const chunks = result.output.filter(file => file.type === 'chunk');
  const initial = new Set(chunks.filter(chunk => chunk.isEntry));
  for (const chunk of initial) {
    for (const dependency of chunks) if (chunk.imports.includes(dependency.fileName)) initial.add(dependency);
  }
  const loaded = [...initial].flatMap(chunk => chunk.moduleIds);
  expect(loaded.some(id => id.endsWith('/JoinPage.tsx'))).toBe(true);
  expect(loaded.some(id => id.endsWith('/backend.ts') || id.endsWith('/seedBlueprint.ts'))).toBe(false);
  for (const name of ['HostLoginPage', 'HostDashboardPage', 'BlueprintEditorPage', 'HostConsolePage',
    'PrintableKitPage', 'ProjectorPage', 'PlayPage', 'AiCopilotPanel', 'html5-qrcode', '/map/scene.js', '/lib/zhuyinFont.ts']) {
    expect(chunks.some(chunk => chunk.isDynamicEntry && chunk.moduleIds.some(id => id.includes(name))), name).toBe(true);
    expect(loaded.some(id => id.includes(name)), name).toBe(false);
  }
  const three = chunks.find(chunk => chunk.moduleIds.some(id => id.endsWith('/vendor/three.js')));
  if (!three) throw new Error('Expected a separate Three.js chunk');
  expect(initial.has(three)).toBe(false);
  const importers = chunks.filter(chunk => chunk.imports.includes(three.fileName) || chunk.dynamicImports.includes(three.fileName));
  expect(importers.map(chunk => chunk.facadeModuleId)).toEqual([expect.stringMatching(/\/map\/scene\.js$/)]);
  expect([...initial].reduce((bytes, chunk) => bytes + Buffer.byteLength(chunk.code), 0)).toBeLessThan(400_000);

  const worker = result.output.find(file => file.fileName === 'offline.js');
  if (worker?.type !== 'asset' || typeof worker.source !== 'string') throw new Error('Missing production offline worker');
  const scope = 'https://example.test/school/';
  const cached = new Set<string>();
  const listeners = new Map<string, (event: object) => void>();
  const fetch = vi.fn().mockRejectedValue(new Error('no network'));
  const skipWaiting = vi.fn().mockResolvedValue(undefined);
  const network = { onLine: true };
  runInNewContext(worker.source, {
    self: { registration: { scope }, navigator: network, skipWaiting, addEventListener: listeners.set.bind(listeners) },
    Request, URL, AbortSignal, fetch,
    caches: {
      open: async () => ({
        addAll: async (requests: Request[]) => {
          for (const request of requests) {
            expect(result.output.some(file => scope + file.fileName === request.url)).toBe(true);
            cached.add(request.url);
          }
        },
        match: async (url: string) => cached.has(url) ? url : undefined,
        put: async (url: string) => { cached.add(url); },
      }),
      match: async (request: string | Request) => {
        const url = typeof request === 'string' ? request : request.url;
        return cached.has(url) ? url : undefined;
      },
    },
  });
  await new Promise<void>(resolve => listeners.get('install')?.({ waitUntil: resolve }));
  expect(skipWaiting).toHaveBeenCalledOnce();
  expect([...cached].some(url => /\/(Host|AiCopilot)/.test(url))).toBe(false);
  const load = (url: string, mode: RequestMode) => new Promise<string>(resolve => listeners.get('fetch')?.({
    request: { url, method: 'GET', mode, headers: new Headers() }, respondWith: resolve,
  }));
  expect(await load(scope, 'navigate')).toBe(scope + 'index.html');
  network.onLine = false;
  expect(await load(scope + 'index.html', 'navigate')).toBe(scope + 'index.html');
  for (const chunk of chunks.filter(file => file.isEntry || /PlayPage|scene|offline|three|backend|html5-qrcode/.test(file.facadeModuleId ?? file.fileName))) {
    expect(cached.has(scope + chunk.fileName), chunk.fileName).toBe(true);
    expect(await load(scope + chunk.fileName, 'cors')).toBe(scope + chunk.fileName);
  }
  expect(fetch).toHaveBeenCalledOnce();
  const dictionary = chunks.find(chunk => chunk.moduleIds.some(id => id.includes('zhuyin-words.txt')));
  if (!dictionary) throw new Error('Missing Zhuyin dictionary');
  const fonts = result.output.filter(file => file.fileName.endsWith('.woff2'));
  const core = fonts.find(file => file.fileName.includes('campus-zhuyin-core-'));
  if (!core) throw new Error('Missing core Zhuyin font');
  expect(fonts.length).toBeGreaterThan(1);
  expect([dictionary, ...fonts].every(file => !cached.has(scope + file.fileName))).toBe(true);
  network.onLine = true;
  fetch.mockResolvedValueOnce(new Response(dictionary.code)).mockResolvedValueOnce(new Response('core'));
  await new Promise<void>(resolve => listeners.get('message')?.({ data: { type: 'zhuyin' }, waitUntil: resolve }));
  expect(fonts.filter(file => cached.has(scope + file.fileName))).toEqual([core]);
  const extra = fonts.find(file => file.fileName.includes('campus-zhuyin-9000-9FFF-'));
  if (!extra) throw new Error('Missing extended Zhuyin font');
  const response = new Response('extra');
  fetch.mockResolvedValueOnce(response);
  expect(await load(scope + extra.fileName, 'cors')).toBe(response);
  const common = fonts.find(file => file.fileName.includes('campus-zhuyin-common-'));
  if (!common) throw new Error('Missing common Zhuyin font');
  const commonUrl = scope + common.fileName;
  fetch.mockResolvedValueOnce(new Response('fallback page', { headers: { 'Content-Type': 'text/html' } }));
  await load(commonUrl, 'cors');
  expect(cached.has(commonUrl)).toBe(false);
  fetch.mockResolvedValueOnce(new Response('common'));
  await new Promise<void>(resolve => listeners.get('message')?.({ data: { type: 'zhuyin', url: commonUrl }, waitUntil: resolve }));
  network.onLine = false;
  for (const asset of [dictionary, core, extra, common]) {
    expect(await load(scope + asset.fileName, 'cors')).toBe(scope + asset.fileName);
  }
  expect(fetch).toHaveBeenCalledTimes(6);
  const screenshots = result.output.filter(file => /\/\d{2}-[^/]+\.png$/.test(file.fileName));
  expect(screenshots).toHaveLength(17);
  expect(screenshots.some(file => cached.has(scope + file.fileName))).toBe(false);
  network.onLine = true;
  const screenshotUrl = scope + screenshots[0].fileName;
  const screenshot = new Response('screenshot', { headers: { 'Content-Type': 'image/png' } });
  fetch.mockResolvedValueOnce(screenshot);
  expect(await load(screenshotUrl, 'cors')).toBe(screenshot);
  network.onLine = false;
  expect(await load(screenshotUrl, 'cors')).toBe(screenshotUrl);
  const respondWith = vi.fn();
  listeners.get('fetch')?.({ request: { method: 'GET', headers: new Headers({ Authorization: 'fixture' }) }, respondWith });
  expect(respondWith).not.toHaveBeenCalled();
}, 60_000);
