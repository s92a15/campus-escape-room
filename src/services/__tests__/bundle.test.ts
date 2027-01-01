import { build } from 'vite';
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
    'PrintableKitPage', 'ProjectorPage', 'PlayPage', 'AiCopilotPanel', 'html5-qrcode', '/map/scene.js']) {
    expect(chunks.some(chunk => chunk.isDynamicEntry && chunk.facadeModuleId?.includes(name)), name).toBe(true);
    expect(loaded.some(id => id.includes(name)), name).toBe(false);
  }
  const three = chunks.find(chunk => chunk.moduleIds.some(id => id.endsWith('/vendor/three.js')));
  if (!three) throw new Error('Expected a separate Three.js chunk');
  expect(initial.has(three)).toBe(false);
  const importers = chunks.filter(chunk => chunk.imports.includes(three.fileName) || chunk.dynamicImports.includes(three.fileName));
  expect(importers.map(chunk => chunk.facadeModuleId)).toEqual([expect.stringMatching(/\/map\/scene\.js$/)]);
  expect([...initial].reduce((bytes, chunk) => bytes + Buffer.byteLength(chunk.code), 0)).toBeLessThan(400_000);
}, 30000);
