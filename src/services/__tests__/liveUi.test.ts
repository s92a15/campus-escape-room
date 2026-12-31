import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { HostConsolePage } from '../../features/host-console/HostConsolePage';
import { ProjectorPage } from '../../features/projector/ProjectorPage';
import { SEED_ROOM_CODE, SEED_ROOM_ID } from '../../data/seedBlueprint';
import { backend } from '../backend';

const camera = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock('html5-qrcode', () => ({
  Html5Qrcode: class {
    isScanning = false;
    async start(...args: unknown[]) {
      await camera.start(...args);
      this.isScanning = true;
    }
    async stop() {
      this.isScanning = false;
      camera.stop();
    }
  },
}));
vi.mock('../../components/ui/QrCodeCanvas', () => ({ QrCodeCanvas: () => null }));

class TestElement extends EventTarget {
  nodeType = 1;
  ownerDocument = document;
  style = { setProperty() {} };
  children: TestElement[] = [];
  textContent = '';
  set nodeValue(value: string) { this.textContent = value; }
  constructor(readonly tagName: string) { super(); }
  setAttribute() {}
  removeAttribute() {}
  appendChild(child: TestElement) { this.children.push(child); }
  removeChild(child: TestElement) { this.children.splice(this.children.indexOf(child), 1); }
  get text(): string { return this.textContent + this.children.map(child => child.text).join(''); }
}

let root: Root;
let container: TestElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, location: { origin: '', pathname: '/' } }));
  vi.stubGlobal('HTMLDialogElement', class { showModal() {} });
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    documentElement: { setAttribute() {} },
    createElement: (tag: string) => Object.assign(new TestElement(tag.toUpperCase()), { showModal() {} }),
    createElementNS: (_namespace: string, tag: string) => new TestElement(tag),
    createTextNode: (text: string) => Object.assign(new TestElement('#text'), { textContent: text }),
  }));
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  const element = document.createElement('div');
  if (!(element instanceof TestElement)) throw new Error('Missing test document');
  container = element;
  root = createRoot(element);
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

it('keeps one camera through ten timer renders, uses the newest callback and stops on close', async () => {
  const received = vi.fn();
  for (let tick = 0; tick <= 10; tick++) {
    await act(async () => root.render(createElement(QrScannerModal, {
      open: true, onClose: () => {}, onScan: text => received(tick, text),
    })));
    await advance(1000);
    await vi.dynamicImportSettled();
  }
  camera.start.mock.lastCall?.[2]('gate');
  expect(received).toHaveBeenCalledWith(10, 'gate');
  expect.soft(camera.start).toHaveBeenCalledOnce();
  await act(async () => root.render(null));
  expect(camera.stop).toHaveBeenCalledOnce();
});

it('releases a camera that finishes opening after unmount', async () => {
  let finish!: () => void;
  camera.start.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  await act(async () => root.render(createElement(QrScannerModal, { open: true, onClose: vi.fn(), onScan: vi.fn() })));
  await advance(200);
  await vi.dynamicImportSettled();
  expect(camera.start).toHaveBeenCalledOnce();
  await act(async () => root.render(null));
  finish();
  await advance(0);
  expect(camera.stop).toHaveBeenCalledOnce();
});

it('keeps one host subscription, skips matrix work on clock ticks and coalesces 50 changes', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const entry = state.leaderboard[1];
  const score = vi.fn().mockReturnValue(entry.totalScore);
  Object.defineProperty(entry, 'totalScore', { get: score });
  const read = vi.spyOn(backend, 'getHostConsoleState').mockResolvedValue(state);
  const unsubscribe = vi.fn();
  const subscribe = vi.spyOn(backend, 'subscribeRoom').mockReturnValue(unsubscribe);
  let navigate!: NavigateFunction;
  function Room() {
    navigate = useNavigate();
    return createElement(HostConsolePage);
  }
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(Room) })))));
  expect(score).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledOnce();
  expect(container.text).toContain('42:00');
  score.mockClear();
  for (let tick = 0; tick < 10; tick++) await advance(1000);
  expect(container.text).toContain('41:50');
  expect.soft(score).not.toHaveBeenCalled();
  read.mockClear();
  const changed = subscribe.mock.calls[0][1];
  await act(async () => { for (let event = 0; event < 50; event++) changed(); });
  await advance(500);
  expect.soft(read).toHaveBeenCalledOnce();
  expect(subscribe).toHaveBeenCalledOnce();
  expect(unsubscribe).not.toHaveBeenCalled();
  expect.soft(container.text).toContain('已加入人數');
  await act(async () => navigate('/another'));
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(subscribe).toHaveBeenCalledTimes(2);
  expect(subscribe.mock.lastCall?.[0]).toBe('another');
});

it('shows a stuck alert at the deadline even when there are no room events', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const solving = state.progress.find(progress => progress.status === 'SOLVING');
  if (!solving) throw new Error('Expected a stage being solved');
  state.progress = [{ ...solving, arrivedAt: new Date(Date.now() - 479000).toISOString() }];
  const read = vi.spyOn(backend, 'getHostConsoleState').mockResolvedValue(state);
  vi.spyOn(backend, 'subscribeRoom').mockReturnValue(vi.fn());
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  await advance(999);
  expect(container.text).toContain('卡關預警 (0)');
  await advance(1);
  expect(container.text).toContain('卡關預警 (1)');
  expect(container.text).toContain('解題中·卡關');
  expect(read).toHaveBeenCalledOnce();
});

it('reports joined players, including idle players but excluding kicked players, on the projector', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  state.players[0].isKicked = true;
  state.players[1].lastSeenAt = new Date(0).toISOString();
  vi.spyOn(backend, 'getProjectorState').mockResolvedValue(state);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  expect(container.text).toContain('已加入 4 人');
  await advance(1000);
  expect(container.text).toContain('41:59');
});
