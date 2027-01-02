import { readFileSync } from 'node:fs';
import { act, createElement, useState } from 'react';
import type { Root } from 'react-dom/client';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { ReadingProvider } from '../../components/ui/Reading';
import { HostLoading } from '../../components/ui/HostLoading';
import { RoomCountdown } from '../../components/ui/RoomCountdown';
import { HostConsolePage } from '../../features/host-console/HostConsolePage';
import { HostLoginPage } from '../../features/auth/HostLoginPage';
import { HostDashboardPage } from '../../features/studio/HostDashboardPage';
import { BlueprintEditorPage } from '../../features/studio/BlueprintEditorPage';
import { PrintableKitPage } from '../../features/printable-kit/PrintableKitPage';
import { blankBlueprint, blankStage, draftKey } from '../../lib/blueprint';
import { PlayPage, PlayerGame } from '../../features/player/PlayPage';
import { JoinPage } from '../../features/player/JoinPage';
import { PlayerManualPage } from '../../features/player/PlayerManual';
import { loadPlayerSession, savePlayerSession } from '../../features/player/playerSession';
import { startOfflineGame } from '../offlineGame';
import { ProjectorPage } from '../../features/projector/ProjectorPage';
import { SEED_ROOM_CODE, SEED_ROOM_ID } from '../../data/seedBlueprint';
import { backend } from '../backend';
import { defaultAiPrompts } from '../aiPrompts';

const camera = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), scanFile: vi.fn() }));
vi.mock('html5-qrcode', () => ({
  Html5Qrcode: class {
    isScanning = false;
    scanFile = camera.scanFile;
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
  style = { bottom: '', setProperty() {} };
  children: TestElement[] = [];
  get options() { return this.children.filter(child => child.tagName === 'OPTION'); }
  textContent = '';
  value = '';
  selectionStart = 0;
  selectionEnd = 0;
  setSelectionRange(start: number, end: number) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  set defaultValue(value: string) {
    if (this.tagName === 'TEXTAREA' && !this.value) this.value = value;
  }
  checked = false;
  name = '';
  id = '';
  type = '';
  attributes = new Map<string, string>();
  focus() {}
  scrollIntoView() {}
  get nodeName() { return this.tagName; }
  set nodeValue(value: string) { this.textContent = value; }
  constructor(readonly tagName: string) { super(); }
  setAttribute(name: string, value: string) {
    if (name === 'id' || name === 'type') this[name] = value;
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string) { this.attributes.delete(name); }
  querySelectorAll(selector: string): TestElement[] {
    const radio = /^input\[name="([^"]+)"\]\[type="radio"\]$/.exec(selector);
    if (!radio) throw new Error(`Unsupported test selector: ${selector}`);
    const group: TestElement[] = [];
    container.find(element => {
      if (element.type === 'radio' && element.name === radio[1]) group.push(element);
      return false;
    });
    return group;
  }
  appendChild(child: TestElement) { this.children.push(child); }
  insertBefore(child: TestElement, next: TestElement) { this.children.splice(this.children.indexOf(next), 0, child); }
  removeChild(child: TestElement) { this.children.splice(this.children.indexOf(child), 1); }
  normalize() {
    let previous: TestElement | undefined;
    for (const child of [...this.children]) {
      if (child.tagName === '#text' && previous?.tagName === '#text') {
        previous.textContent += child.textContent;
        this.removeChild(child);
      } else {
        child.normalize();
        previous = child;
      }
    }
  }
  get text(): string { return this.textContent + this.children.map(child => child.text).join(''); }
  find(match: (element: TestElement) => boolean): TestElement | undefined {
    if (match(this)) return this;
    for (const child of this.children) {
      const result = child.find(match);
      if (result) return result;
    }
  }
}

let root: Root;
let container: TestElement;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, CompositionEvent: class {}, location: { origin: '', pathname: '/' } }));
  vi.stubGlobal('HTMLDialogElement', class { showModal() {} });
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    oninput: null,
    documentElement: { setAttribute() {} },
    createElement: (tag: string) => Object.assign(new TestElement(tag.toUpperCase()), { showModal() {} }),
    createElementNS: (_namespace: string, tag: string) => new TestElement(tag),
    createTextNode: (text: string) => Object.assign(new TestElement('#text'), { textContent: text }),
  }));
  Object.assign(window, { document, setTimeout, clearTimeout });
  const { createRoot } = await import('react-dom/client');
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  const drafts = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => drafts.get(key) ?? null,
    setItem: (key: string, value: string) => drafts.set(key, value),
    removeItem: (key: string) => drafts.delete(key),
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

async function fire(type: string, match: (element: TestElement) => boolean, value?: string, fields: InputEventInit & KeyboardEventInit = {}) {
  const target = container.find(match);
  if (!target) throw new Error(`Missing ${type} target`);
  if (value !== undefined) target.value = value;
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields);
  Object.defineProperty(event, 'target', { value: target });
  await act(async () => { container.dispatchEvent(event); });
}

const press = (text: string) => fire('click', element => element.tagName === 'BUTTON' && element.text.includes(text));
const submit = () => fire('submit', element => element.tagName === 'FORM');
const disclosure = (title: string) => container.find(element => element.tagName === 'DETAILS' && element.text.includes(title));
const toggleButton = (text: string) => container.find(element => element.tagName === 'BUTTON' && element.text.includes(text) && element.attributes.has('aria-expanded'));
function togglePanel(text: string) {
  const panelId = toggleButton(text)?.attributes.get('aria-controls');
  return container.find(element => element.id === panelId);
}

async function renderAnswerSlots(mode: 'BOXED' | 'TEXT' = 'BOXED') {
  const changes: string[] = [];
  const onEnter = vi.fn();
  function Answer() {
    const [value, setValue] = useState('');
    return createElement(CharacterSlotInput, {
      compact: true, slotCount: 2, value, onEnter, mode,
      onChange: next => { changes.push(next); setValue(next); },
    });
  }
  await act(async () => root.render(createElement(Answer)));
  const input = container.find(element => element.tagName === 'INPUT');
  if (!input) throw new Error('Missing answer input');
  const send = (type: string, value?: string, fields?: InputEventInit & KeyboardEventInit) =>
    fire(type, element => element === input, value, fields);
  const slots = () => container.find(element => element.children.includes(input))?.children.slice(1).map(slot => slot.text);
  return { input, send, slots, changes, onEnter };
}

it('advances past the marked character when composing 重 then 複 in two answer slots', async () => {
  const { input, send, slots, changes } = await renderAnswerSlots();
  for (const [phonetics, character] of [['ㄔㄨㄥˊ', '重'], ['ㄈㄨˋ', '複']]) {
    const prefix = input.value.slice(0, input.selectionStart);
    const suffix = input.value.slice(input.selectionEnd);
    await send('compositionstart');
    await send('input', prefix + phonetics + suffix, { isComposing: true, inputType: 'insertCompositionText' });
    input.setSelectionRange(prefix.length, prefix.length + character.length);
    await send('input', prefix + character + suffix, { isComposing: true, inputType: 'insertCompositionText' });
    expect([input.selectionStart, input.selectionEnd]).toEqual([prefix.length, prefix.length + character.length]);
    await send('compositionend', undefined, { data: character });
  }
  expect(input.value).toBe('重複');
  expect(slots()).toEqual(['重', '複']);
  expect(changes).toEqual(['重', '重複']);
});

it.each(['BOXED', 'TEXT'] as const)('keeps consecutive Gboard commits when the IME marks the previous %s character again', async mode => {
  const { input, send, changes } = await renderAnswerSlots(mode);
  await send('compositionstart');
  await send('input', 'ㄒㄧㄠˋ', { isComposing: true, inputType: 'insertCompositionText' });
  await send('compositionend', '校', { data: '校' });
  input.setSelectionRange(0, 1);
  await send('keydown', undefined, { keyCode: 229 });
  await send('compositionstart');
  await send('input', 'ㄩㄢˊ', { isComposing: true, inputType: 'insertCompositionText' });
  await send('compositionend', '園', { data: '園' });
  await send('input', '園', { inputType: 'insertText', data: '園', isComposing: false });
  expect(input.value).toBe('校園');
  expect(changes).toEqual(['校', '校園']);
  await send('pointerdown');
  input.setSelectionRange(1, 2);
  await send('compositionstart');
  await send('compositionend', '校門', { data: '門' });
  expect(input.value).toBe('校門');
});

it('accepts candidate-only Android input events without composition boundaries and releases Enter', async () => {
  const { input, send, changes, onEnter } = await renderAnswerSlots();
  await send('input', '樹');
  input.setSelectionRange(1, 1);
  await send('input', 'ㄧㄝˋ', { inputType: 'insertCompositionText', isComposing: true });
  await send('input', '葉', { inputType: 'insertCompositionText', isComposing: false, data: '葉' });
  expect(input.value).toBe('樹葉');
  await send('keydown', undefined, { key: 'Enter' });
  expect(onEnter).toHaveBeenCalledOnce();
  await send('input', '樹', { inputType: 'deleteContentBackward' });
  await send('input', '葉', { inputType: 'insertFromComposition', data: '葉' });
  expect(changes).toEqual(['樹', '樹葉', '樹', '樹葉']);
});

it('keeps candidate-only insertText commits in a player name without overriding manual edits', async () => {
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(JoinPage))));
  const name = (element: TestElement) => element.id === 'player-name';
  for (const data of ['小', '溪', '隊']) {
    await fire('input', name, data, { inputType: 'insertText', data, isComposing: false });
  }
  expect(container.find(name)?.value).toBe('小溪隊');
  await fire('pointerdown', name);
  container.find(name)?.setSelectionRange(0, 3);
  await fire('input', name, '山', { inputType: 'insertText', data: '山', isComposing: false });
  expect(container.find(name)?.value).toBe('山');
});

it('keeps Zhuyin drafts intact and out of the answer across different final input orders', async () => {
  const { input, send, slots, changes, onEnter } = await renderAnswerSlots();
  await send('compositionstart');
  await send('input', 'ㄔㄨㄥˊ');
  expect(input.value).toBe('ㄔㄨㄥˊ');
  expect(slots()).toEqual(['', '']);
  expect(changes).toEqual([]);
  await send('compositionend', undefined, { data: '重' });
  await send('input', '重', { inputType: 'insertFromComposition' });
  await send('keydown', undefined, { key: 'Enter', keyCode: 229 });
  await send('input', '重ㄈㄨ', { isComposing: true });
  await send('input', '重ㄈㄨˋ', { inputType: 'insertCompositionText' });
  expect(input.value).toBe('重ㄈㄨˋ');
  expect(slots()).toEqual(['重', '']);
  expect(changes).toEqual(['重']);
  await send('keydown', undefined, { key: 'Enter' });
  expect(onEnter).not.toHaveBeenCalled();
  await send('compositionend', '重複', { data: '複' });
  await send('input', '重複', { inputType: 'insertCompositionText', isComposing: false });
  expect(slots()).toEqual(['重', '複']);
  expect(changes).toEqual(['重', '重複']);
  await send('keydown', undefined, { key: 'Enter' });
  expect(onEnter).toHaveBeenCalledOnce();
});

it('preserves the prefix for a candidate-only commit but honors an explicit replacement', async () => {
  const { input, send, slots } = await renderAnswerSlots();
  await send('input', '重');
  input.setSelectionRange(1, 1);
  await send('compositionstart');
  await send('input', 'ㄈㄨˋ', { isComposing: true });
  await send('compositionend', '複', { data: '複' });
  expect(slots()).toEqual(['重', '複']);
  input.setSelectionRange(0, 2);
  await send('compositionstart');
  await send('compositionend', '重', { data: '重' });
  expect(slots()).toEqual(['重', '']);
});

it.each([['BOXED', 'insertFromComposition'], ['TEXT', 'insertText'], ['BOXED', '']] as const)('keeps the previous %s answer when a keyboard omits compositionstart and echoes only the candidate (%s)', async (mode, inputType) => {
  const { input, send, changes, onEnter } = await renderAnswerSlots(mode);
  await send('input', '重');
  input.setSelectionRange(1, 1);
  await send('input', 'ㄈㄨˋ', { inputType: 'insertCompositionText', isComposing: true });
  await send('keydown', undefined, { key: 'Enter' });
  expect(onEnter).not.toHaveBeenCalled();
  expect(changes).toEqual(['重']);
  await send('compositionend', '複', { data: '複' });
  expect(input.value).toBe('重複');
  await send('input', '複', { inputType, data: '複', isComposing: false });
  expect(input.value).toBe('重複');
  expect(changes).toEqual(['重', '重複']);
  await send('input', '重', { inputType: 'deleteContentBackward' });
  expect(input.value).toBe('重');
});

it('accepts a candidate-only final input before compositionend without duplicating a repeated character', async () => {
  const { input, send, slots, changes } = await renderAnswerSlots();
  await send('input', '好');
  input.setSelectionRange(1, 1);
  await send('compositionstart');
  await send('input', 'ㄏㄠˇ', { isComposing: true });
  await send('input', '好', { inputType: 'insertFromComposition', data: '好', isComposing: false });
  await send('compositionend', '好', { data: '好' });
  expect(slots()).toEqual(['好', '好']);
  expect(changes).toEqual(['好', '好好']);
});

it('accepts an entire phrase as the candidate and preserves a cancelled prefix', async () => {
  const { input, send, changes } = await renderAnswerSlots('TEXT');
  await send('input', '校');
  input.setSelectionRange(1, 1);
  await send('compositionstart');
  await send('input', '校ㄩㄢˊ', { isComposing: true });
  await send('compositionend', '校園', { data: '校園' });
  expect(input.value).toBe('校園');
  input.setSelectionRange(2, 2);
  await send('compositionstart');
  await send('input', 'ㄇㄣˊ', { isComposing: true });
  await send('compositionend', '', { data: '' });
  expect(input.value).toBe('校園');
  expect(changes).toEqual(['校', '校園']);
});

it('keeps both sides of a marked range and handles a final input with no candidate data', async () => {
  const { input, send, changes } = await renderAnswerSlots('TEXT');
  await send('input', '校門口');
  input.setSelectionRange(1, 2);
  await send('compositionstart');
  await send('input', 'ㄩㄢˊ', { isComposing: true });
  await send('input', '園', { inputType: 'insertFromComposition', data: null });
  expect(input.value).toBe('校園口');
  expect(changes).toEqual(['校門口', '校園口']);
});

it('accepts a whole phrase on a final native input and resumes ordinary editing', async () => {
  const { input, send, changes, slots } = await renderAnswerSlots();
  await send('compositionstart');
  await send('input', '重ㄈㄨˋ', { isComposing: true });
  await send('input', '重複', { inputType: 'insertFromComposition', isComposing: false });
  expect(slots()).toEqual(['重', '複']);
  await send('input', '重', { inputType: 'deleteContentBackward' });
  input.setSelectionRange(1, 1);
  await send('compositionstart');
  await send('input', '重ㄈㄨˋ', { isComposing: true });
  await send('compositionend', '重', { data: '' });
  expect(changes).toEqual(['重複', '重']);
  await send('input', '重 複多', { inputType: 'insertFromPaste' });
  expect(input.value).toBe('重複');
});

it('hides fullscreen when unavailable and keeps it off on rejection', async () => {
  await act(async () => root.render(createElement(FullscreenButton)));
  expect(container.children).toHaveLength(0);
  Object.assign(document, { fullscreenEnabled: true, exitFullscreen: vi.fn() });
  Object.assign(document.documentElement, { requestFullscreen: vi.fn().mockRejectedValue(new Error('denied')) });
  await act(async () => root.render(createElement(FullscreenButton, { key: 'enabled' })));
  await press('全螢幕');
  expect(container.text).toContain('無法切換全螢幕');
  expect(container.text).not.toContain('退出全螢幕');
  await advance(3500);
  expect(container.text).not.toContain('無法切換全螢幕');
});

it('does not offer document fullscreen for video-only, partial or policy-blocked APIs', async () => {
  Object.assign(document, { webkitFullscreenEnabled: true, webkitExitFullscreen: vi.fn() });
  Object.assign(document.documentElement, { webkitEnterFullscreen: vi.fn() });
  await act(async () => root.render(createElement(FullscreenButton)));
  expect(container.children).toHaveLength(0);
  Object.assign(document, { fullscreenEnabled: true, exitFullscreen: vi.fn() });
  Object.assign(document.documentElement, { requestFullscreen: true });
  await act(async () => root.render(createElement(FullscreenButton, { key: 'partial' })));
  expect(container.children).toHaveLength(0);
  Object.assign(document.documentElement, { requestFullscreen: vi.fn() });
  Object.assign(document, { featurePolicy: { allowsFeature: () => false } });
  await act(async () => root.render(createElement(FullscreenButton, { key: 'blocked' })));
  expect(container.children).toHaveLength(0);
});

it('retires a fullscreen control when the browser advertises but cannot enter document fullscreen', async () => {
  Object.assign(document, { fullscreenEnabled: true, exitFullscreen: vi.fn() });
  Object.assign(document.documentElement, { requestFullscreen: vi.fn().mockRejectedValue(new DOMException('unsupported', 'NotSupportedError')) });
  await act(async () => root.render(createElement(FullscreenButton)));
  await press('全螢幕');
  expect(container.children).toHaveLength(0);
});

it.each(['standard', 'webkit'])('tracks %s fullscreen on the document, including browser-initiated exit', async api => {
  const standard = api === 'standard';
  const change = (element: Element | null) => {
    Object.assign(document, { [standard ? 'fullscreenElement' : 'webkitFullscreenElement']: element });
    document.dispatchEvent(new Event(standard ? 'fullscreenchange' : 'webkitfullscreenchange'));
  };
  Object.assign(document, {
    [standard ? 'fullscreenEnabled' : 'webkitFullscreenEnabled']: true,
    [standard ? 'exitFullscreen' : 'webkitExitFullscreen']: () => change(null),
  });
  Object.assign(document.documentElement, {
    [standard ? 'requestFullscreen' : 'webkitRequestFullscreen']: () => change(document.documentElement),
  });
  await act(async () => root.render(createElement(FullscreenButton)));
  await press('全螢幕');
  expect(container.text).toBe('退出全螢幕');
  await press('退出全螢幕');
  expect(container.text).toBe('全螢幕');
  await press('全螢幕');
  await act(async () => change(null));
  expect(container.text).toBe('全螢幕');
});

it('defaults to plain text and restores the player reading preference on either side of a reload', async () => {
  const download = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('FontFace', class { load = download; });
  Object.assign(document, { fonts: new Set() });
  const mount = (key: string) => act(async () => root.render(createElement(MemoryRouter, { key },
    createElement(ReadingProvider, { children: createElement(JoinPage) }))));
  const readingSwitch = (element: TestElement) => element.attributes.get('role') === 'switch' && element.attributes.get('aria-label') === '注音';
  const reading = () => container.find(element => element.attributes.get('class') === 'reading' && element.text === '加入遊戲');
  await mount('plain');
  expect(container.find(readingSwitch)?.text).toBe('注音');
  expect(container.find(readingSwitch)?.attributes.get('aria-checked')).toBe('false');
  expect(reading()).toBeUndefined();
  expect(download).not.toHaveBeenCalled();
  await fire('click', readingSwitch);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(reading()).toBeDefined();
  expect(container.find(element => element.tagName === 'RUBY' || element.tagName === 'RT')).toBeUndefined();
  expect(download).toHaveBeenCalledOnce();
  await mount('on');
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(reading()).toBeDefined();
  expect(container.find(readingSwitch)?.attributes.get('aria-checked')).toBe('true');
  await fire('click', readingSwitch);
  expect(reading()).toBeUndefined();
  await mount('off');
  expect(container.find(readingSwitch)?.attributes.get('aria-checked')).toBe('false');
  expect(reading()).toBeUndefined();
});

it('prefills a room link without querying until the player submits', async () => {
  const peek = vi.spyOn(backend, 'peekRoomInfo').mockResolvedValue(null);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/?room=abc123'] }, createElement(JoinPage))));
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(peek).not.toHaveBeenCalled();
  expect(container.text).toContain('進入大廳');
  await fire('input', element => element.id === 'player-name', '小溪');
  await submit();
  expect(peek).toHaveBeenCalledWith('ABC123');
  expect(container.find(element => element.id === 'room-error')?.text).toContain('找不到房間');
  expect(container.text).toContain('進入大廳');
});

it('shows both required field errors, filters the code and limits the nickname by character', async () => {
  const peek = vi.spyOn(backend, 'peekRoomInfo');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(JoinPage))));
  await submit();
  expect(container.find(element => element.id === 'room-error')?.text).toContain('房間代碼');
  expect(container.find(element => element.id === 'name-error')?.text).toContain('暱稱');
  await fire('input', element => element.id === 'room-code-input', 'ab-12cd');
  await fire('input', element => element.id === 'player-name', '🔑'.repeat(23));
  expect(container.find(element => element.id === 'room-code-input')?.value).toBe('AB12CD');
  expect(container.find(element => element.id === 'player-name')?.value).toBe('🔑'.repeat(20));
  expect(container.text).toContain('20 / 20');
  expect(peek).not.toHaveBeenCalled();
});

it('keeps an unfinished entry and sound setting through the teacher route, then joins the selected team', async () => {
  Object.assign(window, { innerWidth: 768 });
  const scroll = vi.spyOn(TestElement.prototype, 'scrollIntoView');
  const focus = vi.spyOn(TestElement.prototype, 'focus');
  const join = vi.spyOn(backend, 'joinRoom');
  const view = createElement(MemoryRouter, null, createElement(Routes, null,
    createElement(Route, { path: '/', element: createElement(JoinPage) }),
    createElement(Route, { path: '/host', element: createElement(HostLoginPage) }),
    createElement(Route, { path: '/play', element: '已進入遊戲' })));
  await act(async () => root.render(view));
  await press('音效：關');
  await fire('input', element => element.id === 'room-code-input', SEED_ROOM_CODE);
  await fire('input', element => element.id === 'player-name', '小溪');
  await press('老師後台');
  await press('返回玩家入場頁');
  expect(container.text).toContain('音效：開');
  expect(container.find(element => element.id === 'player-name')?.value).toBe('小溪');
  await submit();
  expect(join).not.toHaveBeenCalled();
  const info = await backend.peekRoomInfo(SEED_ROOM_CODE);
  if (!info?.teams.length) throw new Error('Missing demo teams');
  expect(container.text).toContain('全隊共用進度和分數');
  expect(container.text).toContain('和隊友選同一隊');
  expect(container.find(element => element.id === 'team-error')).toBeUndefined();
  expect(focus.mock.contexts.at(-1)).toBe(container.find(element => element.id === 'team-prompt'));
  await submit();
  const alert = container.find(element => element.id === 'team-error');
  expect(alert?.text).toContain('請先選擇小隊');
  expect(focus.mock.contexts.at(-1)).toBe(alert);
  expect(scroll.mock.contexts.at(-1)).toBe(alert);
  scroll.mockClear();
  await submit();
  expect(scroll.mock.contexts.at(-1)).toBe(alert);
  expect(join).not.toHaveBeenCalled();
  await fire('input', element => element.id === 'player-name', '');
  await submit();
  expect(container.text).toContain('請輸入你的冒險暱稱');
  expect(container.text).toContain('請先選擇小隊');
  focus.mockClear();
  await fire('input', element => element.id === 'player-name', '小溪');
  expect(focus.mock.contexts).not.toContain(alert);
  await press(info.teams[0].name);
  expect(container.text).not.toContain('請先選擇小隊');
  await submit();
  expect(join).toHaveBeenCalledWith({ roomCode: SEED_ROOM_CODE, displayName: '小溪', teamId: info.teams[0].id });
  expect(container.text).toContain('已進入遊戲');
  expect(sessionStorage.getItem('join:name')).toBeFalsy();
});

it('暱稱重複時在接續名單說明原因，也能改名加入', async () => {
  const info = await backend.peekRoomInfo(SEED_ROOM_CODE);
  if (!info?.players.length) throw new Error('Missing demo players');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(JoinPage))));
  await press('用示範碼');
  await fire('input', element => element.id === 'player-name', info.players[0].displayName);
  await submit();
  expect(disclosure('點自己的名字接續')).toBeDefined();
  expect(container.text).toContain('暱稱已有人用');
  await press('換個暱稱加入');
  await fire('input', element => element.id === 'player-name', '小溪');
  expect(container.text).not.toContain('暱稱已有人用');
  expect(container.text).toContain('進入大廳');
});

it('offers resume without requiring a new nickname and distinguishes a finished room', async () => {
  const join = vi.spyOn(backend, 'joinRoom');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(JoinPage))));
  expect(container.text).toContain('接續免填');
  await press('用示範碼');
  await press('用房碼找回進度');
  const players = disclosure('點自己的名字接續');
  expect(players?.attributes.has('open')).toBe(true);
  expect(container.text).not.toContain('進入大廳');
  expect(container.find(element => element.id === 'player-name')).toBeUndefined();
  await press('第一次加入');
  expect(disclosure('點自己的名字接續')).toBeUndefined();
  expect(container.text).toContain('進入大廳');
  expect(container.text).not.toContain('請輸入你的冒險暱稱');
  const info = await backend.peekRoomInfo(SEED_ROOM_CODE);
  if (!info?.teams.length) throw new Error('Missing demo teams');
  await press(info.teams[0].name);
  await backend.updateRoomStatus(SEED_ROOM_ID, 'ENDED');
  await fire('input', element => element.id === 'player-name', '小溪');
  await submit();
  expect(container.find(element => element.id === 'room-error')?.text).toContain('此場次已結束');
  expect(join).not.toHaveBeenCalled();
});

it.each([false, true])('offers the player manual without joining or signing in (teacher: %s)', async teacher => {
  const join = vi.spyOn(backend, 'joinRoom');
  const signIn = vi.spyOn(backend, 'signInHostWithEmail');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(Routes, null,
    createElement(Route, { path: '/', element: createElement(teacher ? HostLoginPage : JoinPage) }),
    createElement(Route, { path: '/manual', element: createElement(PlayerManualPage) })))));
  expect(container.text).not.toContain('看範例劇本');
  await press('玩家操作手冊');
  const figures: TestElement[] = [];
  container.find(element => {
    if (element.tagName === 'FIGURE') figures.push(element);
    return false;
  });
  const screenshots = Object.keys(import.meta.glob('../../../docs/screenshots/*.png')).sort();
  expect(screenshots).toHaveLength(17);
  expect(figures).toHaveLength(screenshots.length);
  for (const [index, figure] of figures.entries()) {
    const image = figure.find(element => element.tagName === 'IMG');
    const link = figure.find(element => element.tagName === 'A');
    const filename = screenshots[index].split('/').pop();
    expect(image?.attributes.get('src')?.split('/').pop()).toBe(filename);
    expect(image?.attributes.get('alt')).toBeTruthy();
    expect(link?.attributes.get('href')).toBe(image?.attributes.get('src'));
    expect(figure.find(element => element.tagName === 'FIGCAPTION')?.text).toContain(`圖 ${filename?.slice(0, 2)}`);
    const notes = figure.find(element => element.tagName === 'OL')?.children ?? [];
    expect(notes.length).toBeGreaterThanOrEqual(2);
    const markers = link?.children.filter(element => element.tagName === 'SPAN') ?? [];
    expect(markers.map(marker => marker.text)).toEqual(notes.map((_, position) => String(position + 1)));
  }
  for (const topic of ['掃描房間 QR Code', '進入大廳', '自由選關', '依序闖關', '地點暗號', '手動輸入驗證碼',
    '解題提示', '提交答案', '冷卻', '徽章牆', '最終關', '離線', '用房碼找回進度']) expect(container.text).toContain(topic);
  await press('返回');
  expect(container.text).toContain(teacher ? '主持人後台' : '加入遊戲');
  expect(join).not.toHaveBeenCalled();
  expect(signIn).not.toHaveBeenCalled();
});

it('never offers the sign-in form while restoring an approved account', async () => {
  const host = await backend.signInHostWithEmail('', '');
  let finish!: () => void;
  vi.spyOn(backend, 'getHostAccount').mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve(host);
  }));
  const router = createMemoryRouter([
    { path: '/host', element: createElement(HostLoginPage) },
    { path: '/host/dashboard', element: '劇本庫' },
  ], { initialEntries: ['/host'] });
  await act(async () => root.render(createElement(RouterProvider, { router })));
  expect(container.text).toContain('正在確認登入狀態');
  expect(container.find(element => element.tagName === 'FORM')).toBeUndefined();
  await act(async () => finish());
  expect(container.text).toBe('劇本庫');
});

it('makes the sign-in form available after an account lookup fails', async () => {
  vi.spyOn(backend, 'getHostAccount').mockRejectedValueOnce(new Error('offline'));
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostLoginPage))));
  expect(container.text).toContain('無法檢查登入狀態');
  expect(container.find(element => element.id === 'host-email')).toBeDefined();
});

it('validates teacher fields together in Chinese, toggles password visibility and labels optional fields', async () => {
  const login = vi.spyOn(backend, 'signInHostWithEmail');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostLoginPage))));
  await submit();
  expect(container.text).toContain('請輸入電子信箱');
  expect(container.text).toContain('請輸入密碼');
  await fire('input', element => element.id === 'host-email', 'wrong');
  await fire('input', element => element.id === 'host-password', '短');
  await submit();
  expect(container.text).toContain('請輸入完整的電子信箱');
  expect(container.text).toContain('密碼至少需要 6 個字元');
  expect(login).not.toHaveBeenCalled();
  await press('顯示');
  expect(container.find(element => element.id === 'host-password')?.type).toBe('text');
  await press('申請主持人帳號');
  expect(container.text).toContain('送出申請');
  expect(container.find(element => element.id === 'host-password')?.type).toBe('password');
  expect(container.text).toContain('顯示名稱（選填）');
  expect(container.text).not.toMatch(/自動核准|首位註冊|host_profiles/);
  await press('登入');
  await press('忘記密碼');
  expect(container.text).toContain('本機示範不會儲存密碼');
});

describe('教師註冊開關', () => {
  const getStatus = vi.fn<() => Promise<{ open: boolean; canManage: boolean }>>();
  const setOpen = vi.fn<(open: boolean) => Promise<boolean>>();

  beforeEach(() => {
    backend.hostRegistration = { getStatus, setOpen };
  });

  afterEach(() => {
    delete backend.hostRegistration;
    getStatus.mockReset();
    setOpen.mockReset();
  });

  it('未開放時顯示提示，仍能登入及使用忘記密碼', async () => {
    getStatus.mockResolvedValue({ open: false, canManage: false });
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostLoginPage))));
    expect(container.text).toContain('暫不開放註冊');
    expect(container.text).not.toMatch(/申請主持人帳號|送出申請/);
    expect(container.text).toContain('登入主持人後台');
    await press('忘記密碼');
    expect(container.text).toContain('本機示範不會儲存密碼');
  });

  it('查詢失敗時不開放，重試後可申請，送出時若已關閉則返回登入', async () => {
    getStatus.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ open: true, canManage: false })
      .mockResolvedValue({ open: false, canManage: false });
    vi.spyOn(backend, 'signUpHostWithEmail').mockRejectedValueOnce({ code: 'signup_disabled' });
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostLoginPage))));
    expect(container.text).not.toContain('申請主持人帳號');
    await press('重查註冊狀態');
    await press('申請主持人帳號');
    expect(container.text).toContain('送出申請');
    await fire('input', element => element.id === 'host-email', 'test@example.invalid');
    await fire('input', element => element.type === 'password', '123456');
    await submit();
    expect(container.text).toContain('暫不開放註冊');
    expect(container.text).not.toContain('送出申請');
  });

  it('即使是管理員，伺服器未授權也不顯示開關', async () => {
    await backend.signInHostWithEmail('', '');
    getStatus.mockResolvedValue({ open: true, canManage: false });
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
    expect(container.text).toContain('劇本庫');
    expect(container.text).not.toContain('開放教師註冊');
  });

  it('指定管理員可切換，儲存失敗後能重新讀取實際狀態', async () => {
    await backend.signInHostWithEmail('', '');
    getStatus.mockResolvedValueOnce({ open: false, canManage: true }).mockResolvedValue({ open: true, canManage: true });
    setOpen.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('offline'));
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
    const control = () => container.find(element => element.tagName === 'LABEL' && element.text === '開放教師註冊')
      ?.find(element => element.attributes.get('role') === 'switch');
    const change = async (checked: boolean) => {
      const input = control();
      if (!input) throw new Error('找不到註冊開關');
      input.checked = checked;
      await fire('click', element => element === input);
    };
    expect(control()?.checked).toBe(false);
    await change(true);
    expect(setOpen).toHaveBeenCalledWith(true);
    expect(control()?.checked).toBe(true);
    await change(false);
    expect(setOpen).toHaveBeenLastCalledWith(false);
    expect(container.text).toContain('無法更新教師註冊設定');
    await press('重新查詢');
    expect(control()?.checked).toBe(true);
  });
});

it('offers an application and shows pending approval only after the account check', async () => {
  const login = vi.spyOn(backend, 'signInHostWithEmail');
  login.mockRejectedValueOnce({ code: 'invalid_credentials', message: 'Invalid login credentials' });
  login.mockResolvedValueOnce({ id: 'pending', name: '老師', email: 'test@school.invalid', isApproved: false, isAdmin: false });
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostLoginPage))));
  expect(container.text).toMatch(/申請主持人帳號.*玩家操作手冊/);
  expect(container.text).not.toContain('等待管理者核准');
  await fire('input', element => element.id === 'host-email', 'test@school.invalid');
  await fire('input', element => element.id === 'host-password', 'fixture');
  await submit();
  expect(container.text).toContain('電子信箱或密碼不正確');
  expect(container.text).not.toContain('Invalid login credentials');
  await submit();
  expect(container.find(element => element.attributes.get('role') === 'status')?.text).toContain('等待管理者核准');
  expect(container.find(element => element.id === 'host-password')?.value).toBe('');
});

it('requests a reset by email and accepts a new password without redirecting to the dashboard first', async () => {
  const requestReset = vi.fn();
  const updatePassword = vi.fn();
  const signOut = vi.spyOn(backend, 'signOutHost');
  backend.hostEmail = { requestReset, updatePassword, finishLink: vi.fn() };
  try {
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostLoginPage))));
    await press('忘記密碼');
    await fire('input', element => element.id === 'host-email', 'test@school.invalid');
    await submit();
    expect(requestReset).toHaveBeenCalledWith('test@school.invalid');
    expect(container.text).toContain('若此信箱已註冊');
    await backend.signInHostWithEmail('', '');
    await act(async () => root.render(createElement(MemoryRouter, { key: 'reset', initialEntries: ['/host?link=reset'] }, createElement(HostLoginPage))));
    expect(container.text).toContain('設定新密碼');
    await fire('input', element => element.id === 'host-password', 'fixture');
    await submit();
    expect(updatePassword).toHaveBeenCalledWith('fixture');
    expect(signOut).toHaveBeenCalledOnce();
    expect(container.text).toContain('密碼已更新');
  } finally {
    delete backend.hostEmail;
  }
});

it('dismisses only the current announcement and expires the next one after 30 seconds', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowSplitTeam: false, allowLateJoin: true });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(session);
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await backend.sendBroadcast(room.id, '請慢走');
  const sync = startOfflineGame(backend, session, vi.fn(), vi.fn());
  await sync.refresh();
  sync.stop();
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayPage))));
  expect(container.text).toContain('廣播：請慢走');
  await fire('click', labelled('關閉廣播通知'));
  expect(container.text).not.toContain('請慢走');
  await advance(1000);
  await backend.sendBroadcast(room.id, '在圖書館集合');
  await advance(29000);
  expect(container.text).toContain('廣播：在圖書館集合');
  await advance(1000);
  expect(container.text).not.toContain('在圖書館集合');
});

it('reopens the exact puzzle screen from disk while disconnected and keeps the countdown running', async () => {
  const network = { onLine: true };
  vi.stubGlobal('navigator', network);
  vi.spyOn(backend, 'subscribeRoom').mockReturnValue(() => {});
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(session);
  await backend.updateRoomStatus(room.id, 'PLAYING');
  const sync = startOfflineGame(backend, session, vi.fn(), vi.fn());
  await sync.refresh();
  network.onLine = false;
  const [stage] = blueprint.stages;
  await sync.dispatch({ type: 'select', stageId: stage.id });
  await sync.dispatch({ type: 'arrive', stageId: stage.id, proof: { selfConfirm: true } });
  sync.stop();
  const view = `expedition:view:${session.roomId}:${session.playerId}`;
  localStorage.setItem(view, 'stage');
  localStorage.setItem(`${view}:stage`, stage.id);
  const remote = vi.spyOn(backend, 'getPlayerState');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayPage))));
  expect(container.text).toContain(stage.questionContent);
  expect(container.text).toContain('離線 · 已存本機');
  expect(container.find(element => element.tagName === 'BUTTON' && element.text === '提交答案')).toBeDefined();
  await advance(3000);
  expect(container.text).toContain('09:57');
  const peek = vi.spyOn(backend, 'peekRoomInfo');
  await act(async () => root.render(createElement(MemoryRouter, { key: 'scan', initialEntries: [`/?room=${room.roomCode}`] },
    createElement(Routes, null,
      createElement(Route, { path: '/', element: createElement(JoinPage) }),
      createElement(Route, { path: '/play', element: createElement(PlayPage) })))));
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).toContain('重新開始');
  expect(container.text).not.toContain(stage.questionContent);
  await press('繼續遊戲');
  expect(container.text).toContain(stage.questionContent);
  expect(peek).not.toHaveBeenCalled();
  expect(remote).not.toHaveBeenCalled();
});

it.each(['link', 'scanner'])('offers a clean nickname form for a saved room via %s and joins as a new player', async source => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(session);
  sessionStorage.setItem('join:name', '未送出的名字');
  const url = `/?room=${room.roomCode}`;
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [source === 'link' ? url : '/'] },
    createElement(Routes, null,
      createElement(Route, { path: '/', element: createElement(JoinPage) }),
      createElement(Route, { path: '/play', element: '已進入遊戲' })))));
  if (source === 'scanner') {
    await press('掃描房間 QR Code');
    await advance(200);
    await act(async () => { await vi.dynamicImportSettled(); });
    await act(async () => { camera.start.mock.lastCall?.[2](`https://game.test/#${url}`); });
  }
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).toMatch(/小溪.*繼續遊戲.*重新開始/);
  expect(container.find(element => element.id === 'player-name')).toBeUndefined();
  await press('重新開始');
  expect(container.find(element => element.id === 'room-code-input')?.value).toBe(room.roomCode);
  expect(container.find(element => element.id === 'player-name')?.value).toBe('');
  await fire('input', element => element.id === 'player-name', '小雨');
  await submit();
  expect(container.text).toContain('已進入遊戲');
  expect(loadPlayerSession(room.id)?.playerId).not.toBe(session.playerId);
  expect((await backend.peekRoomInfo(room.roomCode))?.players.map(player => player.displayName)).toEqual(['小溪', '小雨']);
});

it('重新開始後仍可從找回進度入口接續本機紀錄，不必申請換裝置', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: false, allowSplitTeam: false });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(session);
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/?room=${room.roomCode}`] },
    createElement(Routes, null,
      createElement(Route, { path: '/', element: createElement(JoinPage) }),
      createElement(Route, { path: '/play', element: '已進入遊戲' })))));
  await act(async () => { await vi.dynamicImportSettled(); });
  await press('重新開始');
  await press('用房碼找回進度');
  expect(container.text).toMatch(/小溪.*繼續遊戲/);
  expect(disclosure('點自己的名字接續')).toBeUndefined();
  await press('繼續遊戲');
  expect(container.text).toContain('已進入遊戲');
  expect(loadPlayerSession()?.playerId).toBe(session.playerId);
});

it('offers only the scanned room and leaves the latest player alone until continue is chosen', async () => {
  const [blueprint] = await backend.listBlueprints();
  const create = () => backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const first = await create();
  const saved = await backend.joinRoom({ roomCode: first.roomCode, displayName: '小溪' });
  savePlayerSession(saved);
  const second = await create();
  const open = async (code: string) => {
    await act(async () => root.render(createElement(MemoryRouter, { key: code, initialEntries: [`/?room=${code}`] },
      createElement(Routes, null,
        createElement(Route, { path: '/', element: createElement(JoinPage) }),
        createElement(Route, { path: '/play', element: '已進入遊戲' })))));
    await act(async () => { await vi.dynamicImportSettled(); });
  };
  await open(second.roomCode);
  expect(container.text).not.toMatch(/小溪|繼續遊戲|重新開始/);
  expect(container.find(element => element.id === 'player-name')).toBeDefined();
  const latest = await backend.joinRoom({ roomCode: second.roomCode, displayName: '小雨' });
  savePlayerSession(latest);
  await open(first.roomCode);
  expect(container.text).toContain('小溪');
  expect(container.text).not.toContain('小雨');
  expect(loadPlayerSession()?.playerId).toBe(latest.playerId);
  await press('繼續遊戲');
  expect(container.text).toContain('已進入遊戲');
  expect(loadPlayerSession()?.playerId).toBe(saved.playerId);
  expect(loadPlayerSession(second.id)?.playerId).toBe(latest.playerId);
});

it.each(['ENDED', 'ARCHIVED'] as const)('stops the %s clock across refreshes even without endedAt', async status => {
  const { room } = await backend.getHostConsoleState(SEED_ROOM_ID);
  const render = () => act(async () => root.render(createElement(RoomCountdown, { room: { ...room, status, endedAt: null } })));
  await render();
  expect(container.text).toBe('42:00');
  await advance(10000);
  await render();
  expect(container.text).toBe('42:00');
});

it.each([0, 3600000])('shows final player results instead of the map or timeout after ending (+%i ms)', async delay => {
  const { players } = await backend.getHostConsoleState(SEED_ROOM_ID);
  const session = { roomId: SEED_ROOM_ID, playerId: players[0].id, sessionToken: players[0].sessionToken };
  await advance(delay);
  await backend.updateRoomStatus(SEED_ROOM_ID, 'ENDED');
  const state = await backend.getPlayerState(session.roomId, session.sessionToken);
  if (!state) throw new Error('Expected player results');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now() + 3600000, refresh: vi.fn(), syncWarning: null,
  }))));
  expect(container.text).toContain('遊戲已結束');
  expect(container.text).toContain(`最終分數：${state.totalScore} 分`);
  expect(toggleButton('計分明細')?.attributes.get('aria-expanded')).toBe('false');
  await press('計分明細');
  expect(toggleButton('計分明細')?.attributes.get('aria-expanded')).toBe('true');
  expect(container.text).toContain(state.stages[0].badgeConfig.label);
  expect(togglePanel('計分明細')?.text).not.toContain('排行榜');
  for (const stage of state.stages) {
    const result = stage.status === 'CLEARED' ? `${stage.earnedScore} 分` : '未過關';
    expect(togglePanel('計分明細')?.text).toContain(`第 ${stage.orderIndex + 1} 關 · ${stage.title}${result}`);
  }
  expect(container.text).toContain('遊戲耗時');
  expect(container.text).toContain('最終排行榜');
  expect(container.text).toContain(state.leaderboard[1].name);
  expect(container.text).toContain(delay ? '00:00' : '42:00');
  await press('計分明細');
  expect(togglePanel('計分明細')?.attributes.has('hidden')).toBe(true);
  expect(container.text).not.toMatch(/選關地圖|提交答案|開啟提示|確認抵達|主持人加時/);
});

it('includes first clear and hint deductions before and after reconnecting without changing the total', async () => {
  const network = { onLine: true };
  vi.stubGlobal('navigator', network);
  vi.spyOn(backend, 'subscribeRoom').mockReturnValue(() => {});
  const [blueprint] = await backend.listBlueprints();
  const [stage] = blueprint.stages;
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  await backend.updateRoomStatus(room.id, 'PLAYING');
  const sync = startOfflineGame(backend, session, vi.fn(), vi.fn());
  await sync.refresh();
  network.onLine = false;
  await sync.dispatch({ type: 'select', stageId: stage.id });
  await sync.dispatch({ type: 'arrive', stageId: stage.id, proof: { selfConfirm: true } });
  await sync.dispatch({ type: 'hint', stageId: stage.id, hintId: stage.puzzleHints[0].id, kind: 'puzzle' });
  await sync.dispatch({ type: 'answer', stageId: stage.id, submitted: stage.acceptedAnswers });
  sync.stop();
  savePlayerSession(session);
  localStorage.setItem(`expedition:view:${room.id}:${session.playerId}`, 'stage');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayPage))));
  expect(container.text).toMatch(/首通獎勵\+20.*本關暫計115 分.*連線後確認/s);
  expect(container.text).toContain('離線 · 已存本機');
  network.onLine = true;
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(container.text).toMatch(/第 1 關.*基礎分100.*提示扣分−5.*首通獎勵\+20.*本關總分115 分.*已獲得「/s);
  expect(container.text).not.toContain('校正');
  expect(container.text).not.toContain('本關暫計');
  expect(container.find(element => element.attributes.get('class') === 'sync-chip')).toBeUndefined();
  expect(container.find(element => element.attributes.get('title') === '已同步')?.text).toBe('已同步');
  await press('繼續冒險');
  expect(container.find(labelled('探險選關地圖'))).toBeDefined();
  expect(container.text).not.toContain(blueprint.stages[1].routeRiddle);
  await press(blueprint.stages[1].title);
  expect(container.text).toContain(blueprint.stages[1].routeRiddle);
});

it('大廳開啟注音後，全螢幕按鈕的進入與退出標籤都能讀取注音', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(session);
  const sync = startOfflineGame(backend, session, vi.fn(), vi.fn());
  await sync.refresh();
  sync.stop();
  const change = (element: Element | null) => {
    Object.assign(document, { fullscreenElement: element });
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  vi.stubGlobal('FontFace', class { load = vi.fn().mockResolvedValue(undefined); });
  Object.assign(document, { fonts: new Set(), fullscreenEnabled: true, exitFullscreen: () => change(null) });
  Object.assign(document.documentElement, { requestFullscreen: () => change(document.documentElement) });
  await act(async () => root.render(createElement(MemoryRouter, null,
    createElement(ReadingProvider, { children: createElement(PlayPage) }))));
  await fire('click', labelled('注音'));
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).toContain('等待主持人開始');
  for (const label of ['全螢幕', '退出全螢幕']) {
    const button = container.find(labelled(label));
    expect(button?.find(element => element.attributes.get('class') === 'reading')?.text).toBe(label);
    await fire('click', labelled(label));
  }
  expect(container.find(labelled('全螢幕'))?.attributes.get('aria-pressed')).toBe('false');
});

it('explains the rules and roster, confirms leaving and keeps same-device resume available', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  await backend.joinRoom({ roomCode: room.roomCode, displayName: '小雨' });
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  if (!state) throw new Error('missing lobby');
  savePlayerSession(session);
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal('confirm', confirm);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/play'] }, createElement(Routes, null,
    createElement(Route, { path: '/play', element: createElement(PlayerGame, { state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null }) }),
    createElement(Route, { path: '/', element: createElement(JoinPage) })))));
  expect(container.text).toMatch(/個人賽.*10:00.*首通獎勵.*小雨/s);
  expect(disclosure('已加入 2 人')?.text.match(/小溪/g)).toHaveLength(1);
  expect(container.text).toContain('已加入 2 人');
  expect(container.text).not.toContain('探險隊');
  await press('離開房間');
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('進度會保留'));
  expect(container.text).toContain('等待主持人開始');
  await press('離開房間');
  expect(container.text).not.toMatch(/回到遊戲|用其他房碼/);
  expect(container.text).toContain('掃描房間 QR Code');
  expect(loadPlayerSession(room.id)).toEqual(session);
});

it('includes a lone player in the expandable roster and hides resume for a finished session', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(session);
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  if (!state) throw new Error('Missing lobby');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
  }))));
  expect(container.text).toMatch(/小溪.*已加入 1 人/s);
  expect(disclosure('已加入 1 人')?.text).toContain('小溪');
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await backend.updateRoomStatus(room.id, 'ENDED');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(JoinPage))));
  expect(container.text).not.toContain('回到遊戲');
  expect(loadPlayerSession(room.id)).toEqual(session);
});

it('lists each player once under their own team inside the lobby roster', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT',
    presetTeamNames: ['晨光隊', '藍天隊'], allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 900 });
  const { teams } = await backend.getHostConsoleState(room.id);
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪', teamId: teams[0].id });
  await backend.joinRoom({ roomCode: room.roomCode, displayName: '小雨', teamId: teams[0].id });
  await backend.joinRoom({ roomCode: room.roomCode, displayName: '小樹', teamId: teams[1].id });
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  if (!state) throw new Error('Missing team lobby');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
  }))));
  expect(container.text).toMatch(/晨光隊｜小溪.*隊友：小雨.*團隊賽.*15:00.*已加入 3 人.*藍天隊：小樹/s);
  const roster = disclosure('已加入 3 人')?.text;
  expect(roster).toContain('晨光隊：小溪、小雨');
  expect(roster).toContain('藍天隊：小樹');
  expect(roster?.match(/小溪|小雨|小樹/g)).toHaveLength(3);
});

it('keeps the roster expandable before assignment and after only one team member remains', async () => {
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'HOST_RANDOM',
    allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 900 });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  const second = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小雨' });
  const renderLobby = async () => {
    const state = await backend.getPlayerState(room.id, session.sessionToken);
    if (!state) throw new Error('Missing lobby');
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
      state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
    }))));
  };
  await renderLobby();
  expect(disclosure('已加入 2 人')?.text).toContain('尚未分隊：小溪、小雨');
  await backend.randomizeTeams(room.id, 1);
  await renderLobby();
  expect(disclosure('已加入 2 人')?.text).toContain('第 1 小隊：小溪、小雨');
  await backend.kickPlayer(room.id, second.playerId);
  await renderLobby();
  expect(disclosure('已加入 1 人')?.text).toContain('第 1 小隊：小溪');
  expect(container.text).not.toContain('小雨');
});

it.each(['SEQUENTIAL', 'FREE'] as const)('shows the correct map and keeps cleared stages review-only in %s', async orderMode => {
  vi.stubGlobal('navigator', { onLine: true });
  vi.spyOn(backend, 'subscribeRoom').mockReturnValue(() => {});
  const [blueprint] = await backend.listBlueprints();
  await backend.saveBlueprint({ ...blueprint, orderMode });
  const [cleared, current, later] = blueprint.stages;
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false });
  const player = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  savePlayerSession(player);
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await backend.overrideForceClear(room.id, player.playerId, cleared.id);
  const sync = startOfflineGame(backend, player, vi.fn(), vi.fn());
  await sync.refresh();
  sync.stop();
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayPage))));
  expect(container.text).toContain(orderMode === 'SEQUENTIAL' ? '依序闖關' : '自由選關');
  const choice = (title: string) => container.find(element => element.tagName === 'BUTTON' && Boolean(element.attributes.get('aria-label')?.includes(title)));
  expect(choice(current.title)).toBeDefined();
  expect(choice(current.title)?.attributes.get('aria-label')).toContain(`基礎 ${current.baseScore} 分`);
  expect(container.find(element => element.attributes.get('class') === 'stage-choices')).toBeUndefined();
  expect(container.find(element => element.tagName === 'HEADER')?.text).not.toContain('徽章');
  expect(container.find(element => element.tagName === 'NAV')?.text).toContain(`徽章牆 (1/${blueprint.stages.length})`);
  expect(choice(cleared.title)?.attributes.get('data-stage')).toBe('CLEARED');
  expect(choice(cleared.title)?.text).toContain('1已過關');
  expect(choice(cleared.title)?.attributes.get('aria-label')).toContain('已過關 · 回顧');
  expect(choice(cleared.title)?.attributes.get('aria-label')).not.toContain('推薦起點');
  if (orderMode === 'SEQUENTIAL') {
    expect(choice(later.title)).toBeUndefined();
    expect(container.find(labelled('目前關卡地圖'))?.text).toContain(`2${current.title}`);
  } else {
    expect(choice(later.title)?.attributes.has('disabled')).toBe(false);
    expect(container.find(labelled('探險選關地圖'))?.text).toContain('已過關');
  }
  await press(cleared.title);
  expect(container.text).toContain('回顧題目');
  expect(container.text).toContain(cleared.questionContent);
  expect(container.text).not.toContain('提交答案');
  await press('徽章牆');
  await press('回顧');
  expect(container.text).toContain('回顧題目');
  expect(container.text).not.toContain('提交答案');
  await press('目前關卡');
  expect(choice(current.title)).toBeDefined();
  await press(current.title);
  expect(container.text).toContain(current.routeRiddle);
});

it('opens a paged sequential map at the current challenge and labels previous clears by number', async () => {
  Object.assign(window, { innerWidth: 390 });
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  await backend.updateRoomStatus(room.id, 'PLAYING');
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  if (!state) throw new Error('missing map');
  state.room.orderMode = 'SEQUENTIAL';
  state.stages = Array.from({ length: 12 }, (_, index) => ({
    ...state.stages[0], id: `gate-${index}`, title: `關卡${index + 1}`, locationNote: '', orderIndex: index,
    status: index < 9 ? 'CLEARED' : index === 9 ? 'AVAILABLE' : 'LOCKED',
  }));
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
  }))));
  const map = () => container.find(labelled('目前關卡地圖'))?.text;
  expect(map()).toContain('9已過關關卡9');
  expect(map()).toContain('10關卡10');
  expect(map()).not.toContain('關卡11');
  await press('上一區');
  for (const number of [5, 6, 7, 8]) expect(map()).toContain(`${number}已過關關卡${number}`);
  await press('下一區');
  expect(map()).toContain('10關卡10');
});

it('shows custom hint titles before unlocking without exposing the clue, and omits empty hint sections', async () => {
  Object.assign(window, { innerWidth: 390 });
  const [blueprint] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false });
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '小溪' });
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await backend.verifyArrival(room.id, session.sessionToken, blueprint.stages[0].id, { selfConfirm: true });
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  if (!state) throw new Error('missing stage');
  const stage = state.stages[0];
  const view = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
  }))));
  stage.puzzleHints[0].title = '  觀察書架  ';
  stage.puzzleHints[0].content = '謎底就在書架後方';
  stage.puzzleHints[0].imageUrl = 'clue.png';
  stage.puzzleHints[1].title = '  ';
  await view();
  const map = container.find(labelled('探險選關地圖'));
  expect(map?.find(element => element.tagName === 'BUTTON')?.attributes.get('aria-label')).toContain(blueprint.stages[0].locationNote);
  expect(map?.text).toContain('校門石碑');
  expect(map?.text).toContain('禮堂鐘樓');
  expect(container.text).toContain('自由選關');
  await press('目前關卡');
  expect(toggleButton('解題提示')?.attributes.get('aria-expanded')).toBe('false');
  await press('展開');
  expect(toggleButton('解題提示')?.text).toContain('收合');
  expect(toggleButton('解題提示')?.attributes.get('aria-expanded')).toBe('true');
  expect(togglePanel('解題提示')?.text).not.toContain('提交答案');
  expect(togglePanel('解題提示')?.text).toContain('觀察書架（');
  expect(togglePanel('解題提示')?.text).toContain('提示 2（');
  expect(togglePanel('解題提示')?.find(element => element.tagName === 'IMG')).toBeUndefined();
  const submitAnswer = container.find(element => element.tagName === 'BUTTON' && element.text.includes('提交答案'));
  expect(submitAnswer?.attributes.has('disabled')).toBe(true);
  await press(stage.choices[0]);
  expect(submitAnswer?.attributes.has('disabled')).toBe(false);
  expect(container.text).toContain('已選 1 項');
  await press('開啟提示');
  expect(container.text).toContain('開啟「觀察書架」');
  expect(container.text).not.toContain('謎底就在書架後方');
  await press('取消');
  stage.puzzleHints[0].unlocked = true;
  await view();
  expect(togglePanel('解題提示')?.text).toContain('謎底就在書架後方');
  expect(togglePanel('解題提示')?.find(element => element.tagName === 'IMG')?.attributes.get('alt')).toBe('觀察書架');
  await press('收合');
  expect(togglePanel('解題提示')?.attributes.has('hidden')).toBe(true);
  stage.puzzleHints = [];
  await view();
  expect(container.text).not.toMatch(/解題提示|已開啟 0 \/ 0/);
});

it('unlocks the answer and removes the cooldown warning at the exact deadline', async () => {
  const { players, room } = await backend.getHostConsoleState(SEED_ROOM_ID);
  const player = players[0];
  const session = { roomId: room.id, sessionToken: player.sessionToken, playerId: player.id };
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  const stage = state?.stages.find(item => item.questionType === 'PASSWORD');
  if (!state || !stage) throw new Error('Missing stage');
  stage.status = 'SOLVING';
  stage.wrongAttempts = 2;
  stage.consecutiveWrong = 2;
  const viewKey = `expedition:view:${room.id}:${session.playerId}`;
  localStorage.setItem(viewKey, 'stage');
  localStorage.setItem(`${viewKey}:stage`, stage.id);
  const dispatch = vi.fn().mockResolvedValue({ ok: false, message: '已啟動 20 秒冷卻保護。' });
  const view = (nowMs: number) => act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs, refresh: vi.fn(), syncWarning: null, dispatch,
  }))));
  const input = (element: TestElement) => element.id === 'puzzle-answer-input';
  await view(Date.now());
  await fire('input', input, '答');
  await press('提交答案');
  const until = Date.now() + 20_000;
  stage.cooldownUntil = new Date(until).toISOString();
  stage.consecutiveWrong = 0;
  stage.wrongAttempts = 3;
  await view(until - 1);
  expect(container.find(input)?.attributes.has('disabled')).toBe(true);
  expect(container.text).toContain('冷卻 1 秒');
  await view(until);
  expect(container.find(input)?.attributes.has('disabled')).toBe(false);
  expect(container.text).not.toContain('冷卻');
  await press('提交答案');
  expect(dispatch).toHaveBeenCalledTimes(2);
});

it.each(['春夏秋冬', '一二三四五六', '一二三四五六七八九十'])('keeps the answer %s and submit button above the visible keyboard', async answer => {
  const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
  Object.assign(window, { innerHeight: 844, innerWidth: 390, visualViewport: viewport });
  const { players, room } = await backend.getHostConsoleState(SEED_ROOM_ID);
  const player = players[0];
  const session = { roomId: room.id, sessionToken: player.sessionToken, playerId: player.id };
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  const stage = state?.stages.find(item => item.questionType === 'PASSWORD');
  if (!state || !stage) throw new Error('Missing password stage');
  stage.status = 'SOLVING';
  stage.answerSlotCount = answer.length;
  stage.answerInputMode = 'BOXED';
  stage.allowAnswerOverflow = false;
  const key = `expedition:view:${room.id}:${session.playerId}`;
  localStorage.setItem(key, 'stage');
  localStorage.setItem(`${key}:stage`, stage.id);
  const dispatch = vi.fn().mockResolvedValue({ ok: false, message: '再試一次' });
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null, dispatch,
  }))));
  const dock = container.find(element => element.attributes.get('class') === 'player-dock');
  const shell = container.find(element => element.attributes.get('class')?.includes('player-shell') === true);
  const nav = container.find(element => element.tagName === 'NAV');
  expect(dock?.text).toMatch(/輸入通關答案.*提交答案/);
  expect(dock?.text).not.toMatch(/（[共約]\s*\d+\s*字）/);
  await fire('input', element => element.id === 'puzzle-answer-input', `${answer}多`);
  viewport.height = 480;
  act(() => { viewport.dispatchEvent(new Event('resize')); });
  expect(shell?.style).toMatchObject({ height: '480px' });
  expect(nav?.attributes.has('hidden')).toBe(true);
  viewport.offsetTop = 44;
  act(() => { viewport.dispatchEvent(new Event('scroll')); });
  expect(shell?.style).toMatchObject({ height: '480px', top: '44px' });
  viewport.offsetTop = 364;
  act(() => { viewport.dispatchEvent(new Event('scroll')); });
  expect(nav?.attributes.has('hidden')).toBe(true);
  await press('提交答案');
  expect(dispatch).toHaveBeenCalledWith({ type: 'answer', stageId: stage.id, submitted: answer });
  expect(dock?.text).toContain('再試一次');
  Object.assign(viewport, { height: 844, offsetTop: 0 });
  act(() => { viewport.dispatchEvent(new Event('resize')); });
  expect(shell?.style).toMatchObject({ height: '', top: '' });
  expect(nav?.attributes.has('hidden')).toBe(false);
  Object.assign(viewport, { height: 422, scale: 2 });
  act(() => { viewport.dispatchEvent(new Event('resize')); });
  expect(nav?.attributes.has('hidden')).toBe(false);
});

async function prepareQrHelp() {
  await backend.signInHostWithEmail('', '');
  const { players, room } = await backend.getHostConsoleState(SEED_ROOM_ID);
  const player = players.find(item => item.teamId === 'tm_star');
  if (!player) throw new Error('missing QR player');
  const session = { roomId: room.id, sessionToken: player.sessionToken, playerId: player.id };
  const read = () => backend.getPlayerState(room.id, session.sessionToken);
  const state = await read();
  if (!state) throw new Error('missing QR game');
  const stage = state.stages.find(item => item.status === 'NAVIGATING');
  if (!stage) throw new Error('missing QR stage');
  const key = `expedition:view:${room.id}:${session.playerId}`;
  localStorage.setItem(key, 'stage');
  localStorage.setItem(`${key}:stage`, stage.id);
  return { room, session, read, state, stage };
}

it('主持人取消掃碼求助後短暫提醒玩家可重新申請，核准時不誤報', async () => {
  const { room, session, state, stage } = await prepareQrHelp();
  savePlayerSession(session);
  const sync = startOfflineGame(backend, session, vi.fn(), vi.fn());
  await sync.refresh();
  sync.stop();
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayPage))));
  const notice = '主持人已取消協助請求，可重新申請';
  const cancel = () => act(async () => backend.cancelArrivalHelp(room.id, state.participantId, stage.id));
  expect(container.text).not.toContain(notice);
  await press('請主持人協助解鎖');
  expect(container.text).toContain('已通知主持人，請在原地等候');
  await cancel();
  expect(container.text).toContain(notice);
  expect(container.text).toContain('請主持人協助解鎖');
  await advance(3000);
  expect(container.text).toContain(notice);
  await advance(1000);
  expect(container.text).not.toContain(notice);

  await press('請主持人協助解鎖');
  await press('手動輸入驗證碼');
  await cancel();
  const dialog = container.find(element => element.tagName === 'DIALOG' && element.text.includes('手動輸入驗證碼'));
  expect(dialog?.text).toContain(notice);
  const retry = dialog?.find(element => element.tagName === 'BUTTON' && element.text.includes('請主持人協助解鎖'));
  await fire('click', element => element === retry);
  expect(container.text).not.toContain(notice);
  expect(container.text).toContain('已通知主持人，請在原地等候');

  await act(async () => backend.updateRoomStatus(room.id, 'PAUSED'));
  await cancel();
  expect(container.text).toContain('主持人已取消協助請求，遊戲繼續後可重新申請');
  await advance(4000);
  expect(container.text).not.toContain('主持人已取消協助請求');
  await act(async () => backend.updateRoomStatus(room.id, 'PLAYING'));
  await press('請主持人協助解鎖');
  await act(async () => backend.overrideForceArrive(room.id, state.participantId, stage.id));
  expect(container.text).toContain('提交答案');
  expect(container.text).not.toContain(notice);
});

it('routes QR help to the right team, including in the join dialog, and can undo arrival and score', async () => {
  const { room, session, read, state, stage } = await prepareQrHelp();
  if (!state.player.teamName) throw new Error('missing QR team');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now(), refresh: vi.fn(), syncWarning: null,
  }))));
  await press('掃描關卡 QR Code');
  const scanner = container.find(element => element.tagName === 'DIALOG' && element.text.includes('掃描現場關卡'));
  const help = scanner?.find(element => element.tagName === 'BUTTON' && element.text.includes('請主持人協助解鎖'));
  await fire('click', element => element === help);
  expect((await read())?.stages.find(item => item.id === stage.id)?.helpRequested).toBe(true);
  await act(async () => root.render(createElement(MemoryRouter, { key: 'host', initialEntries: [`/${room.id}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  expect(container.text).toContain(`${state.player.teamName} · 即時救援`);
  await press('加入 QR／接續');
  const dialog = container.find(element => element.tagName === 'DIALOG' && element.text.includes('掃描加入或接續遊戲'));
  expect(dialog?.text).toContain(`${state.player.teamName} · ${stage.title}`);
  await press('取消請求');
  expect(container.text).not.toContain('掃碼解鎖求助');
  const cancelled = await read();
  expect(cancelled?.stages.find(item => item.id === stage.id)).toMatchObject({ status: 'NAVIGATING', helpRequested: false });
  expect(cancelled?.totalScore).toBe(state.totalScore);
  await act(async () => backend.requestArrivalHelp(session, stage.id));
  await advance(1000);
  await press('協助抵達');
  expect(hostConfirmation('確認核准解鎖')?.text).toContain(`「${state.player.teamName}」的「${stage.title}」`);
  expect((await read())?.stages.find(item => item.id === stage.id)?.status).toBe('NAVIGATING');
  await exactButton('確認核准解鎖');
  expect((await read())?.stages.find(item => item.id === stage.id)?.status).toBe('SOLVING');
  expect(container.text).not.toContain('掃碼解鎖求助');
  await backend.cancelArrivalHelp(room.id, state.participantId, stage.id);
  expect((await read())?.stages.find(item => item.id === stage.id)?.status).toBe('SOLVING');
  await press('復原上次操作');
  await exactButton('確認復原');
  expect((await read())?.stages.find(item => item.id === stage.id)?.status).toBe('NAVIGATING');
  await press('+20 分');
  await exactButton('確認調整分數');
  expect((await read())?.totalScore).toBe(state.totalScore + 20);
  await press('微風小隊');
  expect(container.text).not.toContain('復原上次操作');
  await press(state.player.teamName);
  await press('復原上次操作');
  await exactButton('確認復原');
  expect((await read())?.totalScore).toBe(state.totalScore);
});

it('shows pending transfer on both devices while the host join QR is open', async () => {
  await backend.signInHostWithEmail('', '');
  const { players } = await backend.getHostConsoleState(SEED_ROOM_ID);
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(JoinPage))));
  await press('用示範碼');
  await press('用房碼找回進度');
  await press(players[0].displayName);
  expect(container.text).toContain(`${players[0].displayName}，正在等待主持人核准接續`);
  expect(container.find(element => element.tagName === 'BUTTON' && element.text === '進入大廳')).toBeUndefined();
  await act(async () => root.render(createElement(MemoryRouter, { key: 'reload' }, createElement(JoinPage))));
  expect(container.text).toContain(`${players[0].displayName}，正在等待主持人核准接續`);
  await act(async () => root.render(createElement(MemoryRouter, { key: 'host', initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  await press('加入 QR／接續');
  const dialog = container.find(element => element.tagName === 'DIALOG' && element.text.includes('掃描加入或接續遊戲'));
  expect(dialog?.text).toContain('待核准接續申請（1）');
  expect(dialog?.text).toContain(players[0].displayName);
  await press('核准');
  expect(await backend.listResumeRequests(SEED_ROOM_ID)).toHaveLength(0);
});

it.each(['SOLO', 'TEAM'] as const)('%s 中途加入並加時後，玩家、控場台與投影逐關同步，結算保留三枚徽章', async playMode => {
  vi.stubGlobal('navigator', { onLine: true });
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const stages = blueprint.stages.slice(0, 3).map((stage, index) => ({
    ...stage, isFinalStage: index === 2, arrivalMode: 'SELF_CONFIRM' as const, baseScore: 100, firstBloodBonus: 20,
  }));
  await backend.saveBlueprint({ ...blueprint, stages, props: blueprint.props.filter(prop => stages.some(stage => stage.id === prop.stageId)), hasFinalStage: true,
    scoringConfig: { ...blueprint.scoringConfig, completionBonus: 50 } });
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode, teamRule: 'PRESET_SELECT',
    presetTeamNames: ['先到', '晚到'], allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 60 });
  const { teams } = await backend.getHostConsoleState(room.id);
  await backend.joinRoom({ roomCode: room.roomCode, displayName: '先到', teamId: teams[0]?.id });
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await advance(57000);
  await act(async () => root.render(createElement('div', null,
    createElement(MemoryRouter, { initialEntries: [`/${room.id}`] }, createElement(Routes, null,
      createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) }))),
    createElement(MemoryRouter, { initialEntries: [`/${room.roomCode}`] }, createElement(Routes, null,
      createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) }))))));
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '晚到', teamId: teams[1]?.id });
  const podium = () => container.find(element => element.attributes.get('role') === 'listitem' && element.text.startsWith('晚到'));
  await advance(3000);
  expect(podium()?.text).toContain('徽章 0/3');
  podium()?.normalize();
  await exactButton('更多');
  await exactButton('加時 5 分');
  let playerBadges = 0;
  const game = startOfflineGame(backend, session, update => { playerBadges = update.state.clearedCount; }, vi.fn());
  try {
    await game.refresh();
    for (const [index, stage] of stages.entries()) {
      await game.dispatch({ type: 'select', stageId: stage.id });
      await game.dispatch({ type: 'arrive', stageId: stage.id, proof: { selfConfirm: true } });
      const answer = await game.dispatch({ type: 'answer', stageId: stage.id, submitted: stage.acceptedAnswers[0] });
      expect(answer.ok).toBe(true);
      await advance(3000);
      expect(playerBadges).toBe(index + 1);
      const row = container.find(element => element.tagName === 'TR' && element.text.includes('晚到'));
      expect(row?.text.match(/已過關/g)).toHaveLength(index + 1);
      expect.soft(podium()?.text).toContain(`徽章 ${index + 1}/3`);
      const unit = playMode === 'TEAM' ? '隊' : '人';
      const progress = container.find(labelled(playMode === 'TEAM' ? '隊伍進度' : '玩家進度'));
      expect(progress?.text).toContain(`徽章 ${index + 1}/6完賽 ${index === 2 ? 1 : 0}/2 ${unit}`);
      expect(progress?.text).toContain(`${stage.title}1/2 ${unit}`);
    }
  } finally {
    game.stop();
  }
  expect(podium()?.text).toContain('410 分');
  await backend.updateRoomStatus(room.id, 'ENDED');
  await advance(3000);
  const result = container.find(element => element.tagName === 'LI' && element.text.includes('晚到'));
  expect(result?.find(element => element.tagName === 'SMALL')?.text).toBe('3/3');
  expect(result?.text).toContain('410 分');
  expect(podium()?.text).toContain('徽章 3/3');
});

it('shows the actual finisher, separates bonuses and freezes the projector only when all entrants finish', async () => {
  const [blueprint] = await backend.listBlueprints();
  const [stage] = blueprint.stages;
  await backend.saveBlueprint({ ...blueprint, stages: [stage], props: blueprint.props.filter(prop => prop.stageId === stage.id), hasFinalStage: false,
    scoringConfig: { ...blueprint.scoringConfig, completionBonus: 50 } });
  const room = await backend.createRoom({ blueprintId: blueprint.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT',
    presetTeamNames: ['空隊', '甲隊', '乙隊'], allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const { teams } = await backend.getHostConsoleState(room.id);
  const session = await backend.joinRoom({ roomCode: room.roomCode, displayName: '甲', teamId: teams[1].id });
  await backend.joinRoom({ roomCode: room.roomCode, displayName: '乙', teamId: teams[2].id });
  await backend.updateRoomStatus(room.id, 'PLAYING');
  await advance(12000);
  await backend.verifyArrival(room.id, session.sessionToken, stage.id, { selfConfirm: true });
  await backend.submitAnswer(room.id, session.sessionToken, stage.id, stage.acceptedAnswers[0]);
  await backend.adjustParticipantScore(room.id, teams[1].id, 20);
  const state = await backend.getPlayerState(room.id, session.sessionToken);
  if (!state) throw new Error('missing results');
  state.broadcasts = [{ id: 'recent', roomId: room.id, createdAt: new Date().toISOString(), content: '集合廣播' }];
  localStorage.setItem(`expedition:view:${room.id}:${session.playerId}`, 'stage');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(PlayerGame, {
    state, session, nowMs: Date.now() + 8000, refresh: vi.fn(), syncWarning: null,
  }))));
  expect(container.text).toMatch(/全隊通關.*完賽分數：190 分.*完賽耗時 00:12/s);
  expect(container.text).not.toContain('集合廣播');
  expect(container.text.match(/190 分/g)).toHaveLength(1);
  expect(container.text.match(/1\s*\/\s*1/g)).toHaveLength(1);
  await press('計分明細');
  expect(togglePanel('計分明細')?.text).toMatch(/首通獎勵\+20.*主持人加分（全場累計）\+20.*完賽獎勵\+50/s);
  expect(container.text).not.toMatch(/全員通關|空隊|09:40|現場線索與題目|解題提示|選關地圖|目前關卡/);
  expect(container.text).toContain('即時戰況排行榜');
  await act(async () => root.render(createElement(MemoryRouter, { key: 'projector', initialEntries: [`/${room.roomCode}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  expect(container.text).toContain('掃描加入或接續遊戲');
  expect(container.text).not.toContain('空隊');
  expect(container.text).toContain('09:48');
  await advance(5000);
  await backend.overrideForceClear(room.id, teams[2].id, stage.id);
  await advance(9000);
  expect(container.text).toContain('全員完賽耗時00:17');
  expect(container.text).toContain('最終排行榜');
});

async function openEditor(id: string) {
  const router = createMemoryRouter([
    { path: '/host/studio/:blueprintId', element: createElement(BlueprintEditorPage) },
    { path: '/host/dashboard', element: '回到劇本庫' },
    { path: '/host/print/:blueprintId', element: '列印道具' },
  ], { initialEntries: ['/host/dashboard', `/host/studio/${id}`] });
  await act(async () => root.render(createElement(RouterProvider, { router, key: id })));
  await act(async () => { await vi.dynamicImportSettled(); });
  return router;
}

const labelled = (name: string) => (element: TestElement) => element.attributes.get('aria-label') === name;
const exactButton = (text: string) => fire('click', element => element.tagName === 'BUTTON' && element.text === text);

it('keeps round numbers together in plain and annotated previews without changing the player preference', async () => {
  await backend.signInHostWithEmail('', '');
  vi.stubGlobal('FontFace', class { async load() {} });
  Object.assign(document, { fonts: new Set() });
  const [saved] = await backend.listBlueprints();
  await openEditor(saved.id);
  await exactButton('劇本');
  const title = '音樂銀行第十二輪校園探險第１２關';
  await fire('input', element => element.id === 'script-title', title);
  const preview = () => container.find(labelled('玩家預覽'));
  const checkTitle = () => {
    const heading = preview()?.find(element => element.tagName === 'STRONG');
    expect(heading?.text).toBe(title);
    const parts = heading?.children[0].children.map(child => child.tagName === 'WBR' ? '|' : child.text).join('');
    expect(parts).toContain('|第十二輪|');
    expect(parts).toContain('|第１２關');
  };
  checkTitle();
  await fire('click', labelled('注音'));
  await act(async () => { await vi.dynamicImportSettled(); });
  checkTitle();
  expect(preview()?.find(element => element.tagName === 'BDI' && element.text === saved.description)).toBeDefined();
  await exactButton('題目');
  expect(preview()?.find(element => element.tagName === 'BDI' && element.text === saved.stages[0].questionContent)).toBeDefined();
  expect(localStorage.getItem('campus-quest-zhuyin')).toBeNull();
  await fire('click', labelled('注音'));
  expect(preview()?.find(element => element.tagName === 'BDI')).toBeUndefined();
});

it('saves the default third-stage switch and the matching script flag', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(draft.id);
  await press('新增關卡');
  await press('新增關卡');
  expect(container.text).toContain('最終關 · 集滿其他徽章才解鎖');
  await fire('click', labelled('儲存劇本'));
  const stored = await backend.getBlueprint(draft.id);
  expect(stored?.hasFinalStage).toBe(true);
  expect(stored?.stages.map(stage => stage.isFinalStage)).toEqual([false, false, true]);
});

it('only checks a step when that step is publishable on every stage', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  const stages = saved.stages.map((stage, index) => index === 1 ? { ...stage, questionContent: '' } : stage);
  await backend.saveBlueprint({ ...saved, stages });
  await openEditor(saved.id);
  const question = () => container.find(element => element.tagName === 'BUTTON' && element.text === '題目');
  const checked = () => !!question()?.find(element => element.tagName === 'svg');
  expect(checked()).toBe(false);
  await press(stages[1].title);
  await exactButton('題目');
  await fire('input', element => element.id === 'question-content', '下一個線索在哪裡？');
  expect(checked()).toBe(true);
  await press(stages[0].title);
  expect(checked()).toBe(true);
});

it('keeps unfinished answers on their own stages and warns before leaving', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  const stages = saved.stages.map(stage => ({ ...stage, questionType: 'PASSWORD' as const }));
  await backend.saveBlueprint({ ...saved, stages });
  await openEditor(saved.id);
  await exactButton('答案');
  const answer = labelled('新增可接受答案');
  await fire('input', answer, '還沒加入');
  await press(stages[1].title);
  expect(container.find(answer)?.value).toBe('');
  await press(stages[0].title);
  expect(container.find(answer)?.value).toBe('還沒加入');
  await exactButton('返回');
  expect(hostConfirmation('尚有未儲存的變更')?.text).toContain('尚未加入');
  await exactButton('取消');
  expect(container.find(answer)?.value).toBe('還沒加入');
});

it('opens the missing field on its own stage from the publication checklist', async () => {
  vi.setSystemTime(new Date('2026-12-31T16:23:45Z'));
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  const blueprint = await backend.saveBlueprint({ ...draft, stages: [...draft.stages, blankStage(draft)] }, 'insert');
  await openEditor(blueprint.id);
  expect(container.text).toContain('已儲存 00:23:45');
  await fire('click', labelled('完整度檢查'));
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).not.toContain('第 2 關 · 填寫題目');
  expect(container.text).toContain('全劇本 · 必改 14 項 · 建議 2 項');
  expect(container.text).toContain('第 2 關 · 必改 6 項 · 建議 1 項');
  expect(container.text).not.toContain('待完成');
  await fire('click', labelled('第 2 關 · 填寫題目'));
  await fire('input', element => element.id === 'question-content', '第 2 關的問題');
  await exactButton('AI 助手');
  expect(container.find(labelled('第 2 關 · 填寫題目'))).toBeUndefined();
  expect(container.text).toContain('第 2 關 · 必改 5 項');
  expect(container.text).not.toContain('建議 2 項');
  await fire('click', labelled('第 1 關 · 設定正確答案'));
  expect(container.find(labelled('新增可接受答案'))).toBeDefined();
  await exactButton('題目');
  expect(container.find(element => element.id === 'question-content')?.value).toBe('');
});

it('在題目之後顯示本關道具，完整度檢查可直接跳回工坊', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).toMatch(/解謎題目內容.*道具工坊.*線索附件/s);
  await press('新增列印道具');
  expect(container.find(labelled('道具工坊'))?.text).toContain('待上傳成品');
  await press('新增關卡');
  await exactButton('題目');
  expect(container.find(labelled('道具工坊'))?.text).toContain('本關尚無道具');
  await fire('click', labelled('完整度檢查'));
  expect(container.text).not.toContain('欄位助手');
  expect(container.find(labelled('道具工坊'))).toBeUndefined();
  await fire('click', labelled('第 1 關 · 有 1 張道具圖尚未上傳'));
  expect(container.find(element => element.id === 'question-content')).toBeDefined();
  expect(container.find(labelled('道具工坊'))?.text).toContain('待上傳成品');
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(blueprint.id))?.props.map(prop => prop.stageId)).toEqual([blueprint.stages[0].id]);
});

it('白話想法產生可編輯的題目，只在工坊複製一段完整提示詞，切關後仍可復原', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const [first, second] = blueprint.stages;
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  await openEditor(blueprint.id);
  await exactButton('題目');
  const question = (element: TestElement) => element.id === 'question-content';
  const idea = (element: TestElement) => element.id === 'question-idea';
  expect(container.text).toMatch(/1說想法.*2編輯題目草稿.*3上傳圖片/s);
  await exactButton('帶入範例');
  expect(container.find(idea)?.value).toContain('圖書館');
  expect(container.find(question)?.value).toBe(first.questionContent);
  const instruction = '我想讓學生數一數牆上的海星';
  await fire('input', idea, instruction);
  await exactButton('AI 產生題目草稿');
  expect(container.find(question)?.value).toMatch(/牆.*五.*伸/);
  expect(container.find(question)?.value).not.toMatch(/海星|數一數/);
  const workshop = container.find(labelled('道具工坊'));
  expect(workshop?.find(labelled('道具附件提示詞'))?.value).toMatch(/A4.*海星.*貝殼/);
  expect(container.text).not.toMatch(/道具拆解|底圖提示詞|干擾層提示詞|關卡圖片提示詞|提示詞格式/);
  expect(container.find(question)?.value).not.toBe(instruction);
  await fire('input', question, '灰牆上有幾顆藍色海星？');
  expect(container.find(labelled('玩家預覽'))?.text).toContain('灰牆上有幾顆藍色海星？');
  await fire('click', labelled('複製道具附件提示詞'));
  expect(writeText).toHaveBeenCalledOnce();
  expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/一張.*A4.*灰牆.*海星.*同一張成品/));
  writeText.mockRejectedValueOnce(new Error());
  await fire('click', labelled('複製道具附件提示詞'));
  expect(container.text).toContain('手動複製');
  await press(second.title);
  expect(container.find(idea)?.value).toBe('');
  expect(container.text).not.toContain('復原題目');
  await exactButton('手動模式');
  expect(container.find(idea)).toBeUndefined();
  await fire('input', question, '自己寫的第二關');
  await press(first.title);
  expect(container.find(idea)?.value).toBe(instruction);
  await exactButton('復原題目');
  expect(container.find(question)?.value).toBe(first.questionContent);
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.stages[0]).toEqual({ ...first, questionIdea: instruction });
  expect(saved?.props).toEqual(blueprint.props);
  expect(saved?.stages[1].questionContent).toBe('自己寫的第二關');
});

it('計數題從規格建立道具與正解；重進後原文與手修提示詞可編輯，試答不送到遊戲服務', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const idea = '  從左到右計數，左窗3隻鳥、中窗4尾魚、右窗2隻貓，排成密碼。\n';
  const input = (element: TestElement) => element.id === 'question-idea';
  const prompt = labelled('道具附件提示詞');
  const enter = async () => {
    await openEditor(blueprint.id);
    await exactButton('題目');
    await act(async () => { await vi.dynamicImportSettled(); });
  };
  await enter();
  await fire('input', input, idea);
  await exactButton('AI 產生題目草稿');
  expect(container.text).toContain('本關道具（1）');
  expect(container.text).toContain('正解「342」');
  const edited = `${container.find(prompt)?.value} 右下留白。`;
  await fire('input', prompt, edited);
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.stages[0]).toMatchObject({ questionIdea: idea, acceptedAnswers: ['342'], answerSlotCountOverride: 3 });
  expect(saved?.props).toMatchObject([{ stageId: blueprint.stages[0].id, promptZh: edited }]);
  await act(async () => root.render(null));
  await enter();
  expect(container.find(input)?.value).toBe(idea);
  expect(container.find(prompt)?.value).toBe(edited);
  const preview = () => container.find(labelled('玩家預覽'))?.text;
  expect(preview()).toContain('3 位數字');
  expect(preview()).not.toContain('342');
  const submit = vi.spyOn(backend, 'submitAnswer');
  for (const [answer, message] of [['123', '試答不符'], ['342', '試答正確']]) {
    await fire('input', element => element.id === 'preview-answer', answer);
    await exactButton('驗證試答');
    expect(preview()).toContain(message);
  }
  expect(submit).not.toHaveBeenCalled();
  await fire('input', prompt, '左窗5隻鳥、中窗4尾魚、右窗2隻貓');
  expect(container.text).toContain('鳥數量應為 3');
  await exactButton('重新生成道具');
  expect(container.find(prompt)?.value).toContain('左窗鳥×3');
  expect(container.text).not.toContain('鳥數量應為 3');
  await fire('input', input, '修改想法');
  expect(container.find(input)?.value).toBe('修改想法');
});

it('抵達謎語有錨定警告仍填入、可儲存，重生只更新此欄並重新判斷警告', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  draft.stages[0].locationNote = '書架';
  draft.stages[0].title = '書頁裡的旅行';
  const blueprint = await backend.saveBlueprint(draft, 'insert');
  const assist = vi.spyOn(backend, 'runFieldAssist');
  const replies = ['噴水池旁的影子在等誰？', '雕像旁的影子在等誰？', '書櫃旁的影子在等誰？'];
  for (const text of replies) assist.mockResolvedValueOnce({ suggestions: [text], providerLabel: '測試', fallbackPrompt: '', isFallbackCopyOnly: false });
  await openEditor(blueprint.id);
  await exactButton('抵達');
  await fire('click', labelled('AI 輔助：前往目的地謎語'));
  const riddle = () => container.find(element => element.id === 'route-riddle')?.value;
  expect(riddle()).toBe(replies[0]);
  const review = container.find(labelled('一致性檢查'));
  expect(review?.find(element => element.tagName === 'SUMMARY')?.text).toBe('警告：抵達謎語 · 請確認：噴水池');
  expect(review?.find(element => element.tagName === 'DETAILS')?.text).toMatch(/噴水池.*書架.*不影響儲存或發布/s);
  expect(review?.find(element => element.tagName === 'DETAILS')?.attributes.has('open')).toBe(false);
  await fire('click', labelled('重新生成抵達謎語'));
  expect(riddle()).toBe(replies[1]);
  expect(assist.mock.calls[1][0].correction).toContain('噴水池');
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(blueprint.id))?.stages[0]).toMatchObject({ title: '書頁裡的旅行', routeRiddle: replies[1] });
  await fire('click', labelled('重新生成抵達謎語'));
  expect(riddle()).toBe(replies[2]);
  expect(container.find(labelled('一致性檢查'))).toBeUndefined();
  expect(assist).toHaveBeenCalledTimes(3);
});

it('手機抵達警告：導航與長場景清單同列收合，儲存和單次重生都能操作', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  draft.stages[0].locationNote = '書架';
  const blueprint = await backend.saveBlueprint(draft, 'insert');
  await openEditor(blueprint.id);
  await exactButton('抵達');
  const text = '鐘樓、雕像、噴水池和花圃在等誰？去圖書館。';
  await fire('input', element => element.id === 'route-riddle', text);
  const review = container.find(labelled('一致性檢查'));
  const rows = review?.children.filter(child => child.attributes.get('class') === 'review-warning');
  expect(rows).toHaveLength(1);
  const [details, button] = rows?.[0].children ?? [];
  expect(details.tagName).toBe('DETAILS');
  expect(details.attributes.has('open')).toBe(false);
  expect(details.find(child => child.tagName === 'SUMMARY')?.text).toMatch(/抵達謎語 · .*導航指令片段/);
  expect(details.text).toMatch(/導航指令片段.*鐘樓.*花圃.*不影響儲存或發布/s);
  expect(button.attributes.get('aria-label')).toBe('重新生成抵達謎語');
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(blueprint.id))?.stages[0].routeRiddle).toBe(text);
  const assist = vi.spyOn(backend, 'runFieldAssist').mockResolvedValueOnce({ suggestions: ['書頁間，誰在低語？'], providerLabel: '測試', fallbackPrompt: '', isFallbackCopyOnly: false });
  await fire('click', labelled('重新生成抵達謎語'));
  expect(assist).toHaveBeenCalledOnce();
  expect(assist.mock.calls[0][0].correction).toMatch(/導航指令片段.*鐘樓.*花圃/s);
  expect(container.find(labelled('一致性檢查'))).toBeUndefined();
});

it('手機警告 CSS：編輯區獨立捲動，摘要可縮成單行而不擠掉重生按鈕', () => {
  const hostStyles = readFileSync(new URL('../../styles/host.css', import.meta.url), 'utf8');
  const frameStyles = readFileSync(new URL('../../styles/host-frame.css', import.meta.url), 'utf8');
  expect(frameStyles).toMatch(/@media\s*\(max-width:\s*739px\)[^@]*\.workbench\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  expect(hostStyles).toMatch(/\.editor-fields[^{]*\{[^}]*overflow:\s*auto/);
  const row = hostStyles.match(/\.review-warning\s*\{([^}]+)\}/)?.[1];
  expect(row).toMatch(/display:\s*grid/);
  expect(row).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/);
  expect(row).not.toMatch(/position:\s*(absolute|fixed|sticky)/);
  const subject = hostStyles.match(/\.review-subject\s*\{([^}]+)\}/)?.[1];
  expect(subject).toMatch(/white-space:\s*nowrap/);
  expect(subject).toMatch(/overflow:\s*hidden/);
  expect(subject).toMatch(/text-overflow:\s*ellipsis/);
  expect(hostStyles).toMatch(/\.question-action\s*\{[^}]*min-height:\s*44px/);
});

it('軟警告只顯示在當頁與 AI 助手，同欄多項合併一次重生', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  const stage = draft.stages[0];
  stage.locationNote = '書架';
  stage.routeRiddle = '噴水池旁的影子在等誰？';
  stage.questionContent = '雕像在雨中沉睡。請觀察它的影子。';
  const blueprint = await backend.saveBlueprint(draft, 'insert');
  await openEditor(blueprint.id);
  const review = () => container.find(labelled('一致性檢查'));
  await exactButton('抵達');
  expect(review()?.text).toContain('噴水池');
  expect(review()?.text).not.toContain('雕像');
  await exactButton('答案');
  expect(review()).toBeUndefined();
  await exactButton('AI 助手');
  expect(review()?.text).toMatch(/噴水池.*雕像/s);
  await exactButton('題目');
  expect(review()?.text).not.toContain('噴水池');
  expect(review()?.text.match(/重新生成/g)).toHaveLength(1);
  const assist = vi.spyOn(backend, 'runFieldAssist').mockResolvedValueOnce({ suggestions: ['書頁裡的故事醒了。'], providerLabel: '測試', fallbackPrompt: '', isFallbackCopyOnly: false });
  await fire('click', labelled('重新生成題目'));
  expect(assist).toHaveBeenCalledOnce();
  expect(assist.mock.calls[0][0].correction).toMatch(/操作步驟.*雕像/s);
  expect(review()).toBeUndefined();
});

it('密碼題保留手稿與覆寫格數，規格流程失敗時可只重試道具，復原一起撤銷答案', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  draft.stages[0].questionContent = '原本的手稿';
  const blueprint = await backend.saveBlueprint(draft, 'insert');
  await openEditor(blueprint.id);
  await exactButton('答案');
  const preview = () => container.find(labelled('玩家預覽'))?.text;
  expect(preview()).toContain('4 格文字');
  await fire('input', element => element.id === 'answer-slots', '5');
  expect(preview()).toContain('5 格文字');
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  const question = (element: TestElement) => element.id === 'question-content';
  await fire('input', element => element.id === 'question-idea', '三種動物從左到右計數，排成三位數密碼。');
  const run = backend.runFieldAssist;
  let fail = true;
  const assist = vi.spyOn(backend, 'runFieldAssist').mockImplementation(async request => {
    if (request.field === 'propPrompt' && fail) {
      fail = false;
      throw new Error('已重試一次。貓數量應為 2');
    }
    return run(request);
  });
  await exactButton('AI 產生題目草稿');
  expect(container.text).toContain('道具提示詞：已重試一次。貓數量應為 2');
  expect(container.find(question)?.value).toBe('原本的手稿');
  expect(preview()).toContain('5 格文字');
  expect(container.text).not.toContain('正解「342」');
  await exactButton('重試 AI 輔助');
  expect(assist.mock.calls.map(([request]) => request.field)).toEqual(['puzzleSpec', 'questionContent', 'propPrompt', 'propPrompt']);
  expect(preview()).toContain('3 位數字');
  expect(container.text).toContain('正解「342」');
  await exactButton('復原題目');
  expect(container.find(question)?.value).toBe('原本的手稿');
  expect(preview()).toContain('5 格文字');
  expect(container.text).not.toContain('教師用謎題規格');
});

it('舊題和手寫題不代替 AI 草稿，原文與新草稿齊備後才產生道具', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  const propButton = () => container.find(element => element.tagName === 'BUTTON' && element.text === 'AI 產生道具提示詞');
  const output = labelled('道具附件提示詞');
  const idea = '  牆上有 6 隻藍色海星\n右邊留白。  ';
  const questionDraft = '五臂的旅人留在暮色裡。';
  const question = (element: TestElement) => element.id === 'question-content';
  const source = (element: TestElement) => element.id === 'question-idea';
  expect(propButton()?.attributes.has('disabled')).toBe(true);
  expect(container.find(output)).toBeUndefined();
  await fire('input', source, idea);
  await fire('input', question, '手寫舊題');
  expect(propButton()?.attributes.has('disabled')).toBe(true);
  let finish!: () => void;
  const assist = vi.spyOn(backend, 'runFieldAssist').mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    return { suggestions: [questionDraft], propPrompt: '不應沿用的合併回覆', providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
  });
  await exactButton('AI 產生題目草稿');
  expect(assist).toHaveBeenCalledOnce();
  expect(assist.mock.calls[0][0].userPrompt).toBe(idea);
  expect(container.find(output)).toBeUndefined();
  await act(async () => finish());
  expect(assist).toHaveBeenCalledTimes(2);
  const prop = assist.mock.calls[1][0];
  expect(prop).toMatchObject({ field: 'propPrompt', userPrompt: idea, questionDraft, stage: { questionContent: questionDraft } });
  expect(container.find(output)?.value).toContain('6 隻藍色海星');
  await fire('input', source, '新想法');
  expect(container.find(output)?.value).toContain('6 隻藍色海星');
  expect(propButton()?.attributes.has('disabled')).toBe(true);
  expect(assist).toHaveBeenCalledTimes(2);
});

it('缺少想法仍可改寫題目，但不產道具；空白草稿也不啟動第二次請求', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  const assist = vi.spyOn(backend, 'runFieldAssist');
  const question = (element: TestElement) => element.id === 'question-content';
  await fire('input', element => element.id === 'question-idea', '  \n ');
  await fire('input', question, '誰守著校園的鐘聲？');
  await fire('click', labelled('AI 輔助：解謎題目內容'));
  const rewritten = container.find(question)?.value;
  expect(rewritten).toContain('校園的鐘聲');
  expect(assist).toHaveBeenCalledOnce();
  expect(container.find(labelled('道具附件提示詞'))).toBeUndefined();
  await exactButton('帶入範例');
  assist.mockResolvedValueOnce({ suggestions: ['  '], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false });
  await exactButton('AI 產生題目草稿');
  expect(container.text).toContain('沒有收到題目草稿');
  expect(container.find(question)?.value).toBe(rewritten);
  expect(container.find(labelled('道具附件提示詞'))).toBeUndefined();
  expect(assist.mock.calls.map(([request]) => request.field)).toEqual(['questionContent', 'questionContent']);
});

it('原地改寫與手動改題共用唯一提示詞，規劃道具保留當時版本', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  const question = (element: TestElement) => element.id === 'question-content';
  const idea = '骰子的窗上畫金葉';
  await fire('input', element => element.id === 'question-idea', idea);
  await fire('input', question, '骰子下面藏了什麼？');
  const propPrompt = '繪製一張 A4 金葉圖案的骰子展開圖，裁切線清晰。';
  const questionDraft = '六面小屋的窗外，哪一片葉吻住桌面？';
  const assist = vi.spyOn(backend, 'runFieldAssist').mockResolvedValueOnce({
    suggestions: [questionDraft], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false,
  }).mockResolvedValueOnce({
    suggestions: [propPrompt], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false,
  });
  const output = labelled('道具附件提示詞');
  await fire('click', labelled('AI 輔助：解謎題目內容'));
  expect(container.find(output)?.value).toBe(propPrompt);
  await press('新增列印道具');
  expect(container.text.match(/道具附件提示詞/g)).toHaveLength(1);
  expect(container.text).not.toMatch(/參數標籤|工坊底圖|工坊干擾層/);
  await exactButton('16:9');
  await exactButton('載入這份道具的提示詞');
  expect(container.find(output)?.value).toContain('16:9');
  await exactButton('手動模式');
  const edited = '牆上的動物各藏了幾顆糖？';
  await fire('input', question, edited);
  expect(container.find(output)?.value).toContain('金葉');
  assist.mockResolvedValueOnce({ suggestions: ['繪製整張糖果牆。'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false });
  await exactButton('AI 產生道具提示詞');
  expect(assist.mock.calls.map(([request]) => request.field)).toEqual(['questionContent', 'propPrompt', 'propPrompt']);
  expect(assist.mock.calls[2][0]).toMatchObject({ field: 'propPrompt', userPrompt: idea, questionDraft, stage: { questionContent: edited } });
  expect(container.find(output)?.value).toBe('繪製整張糖果牆。');
  expect(container.find(question)?.value).toBe(edited);
  assist.mockResolvedValueOnce({ suggestions: ['一面古鐘'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false })
    .mockResolvedValueOnce({ suggestions: ['繪製古鐘。'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false });
  await fire('click', labelled('AI 輔助：解謎題目內容'));
  expect(container.find(output)?.value).toBe('繪製古鐘。');
  await exactButton('復原題目');
  expect(container.find(question)?.value).toBe(edited);
  expect(container.find(output)?.value).toBe('繪製整張糖果牆。');
  expect(assist).toHaveBeenCalledTimes(5);
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.props).toHaveLength(2);
  expect(saved?.props[0]).toMatchObject({ promptZh: '繪製整張糖果牆。', isDesign: true, textOverlayMode: 'NO_TEXT', aspectRatio: '16:9' });
  expect(saved?.props[1].promptZh).toBe(propPrompt);
  expect(saved?.props[0].printNote).toMatch(/裁.*摺.*黏/);
});

it('單獨重產失敗或改題期間收到舊回覆，不覆蓋當前題目和提示詞', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  await exactButton('帶入範例');
  await exactButton('AI 產生題目草稿');
  const output = labelled('道具附件提示詞');
  const original = container.find(output)?.value;
  expect(original).toContain('圖書館');
  const assist = vi.spyOn(backend, 'runFieldAssist').mockRejectedValueOnce(new Error('道具產生失敗'));
  await exactButton('AI 產生道具提示詞');
  expect(container.text).toContain('道具產生失敗');
  expect(container.find(output)?.value).toBe(original);
  let finish!: () => void;
  assist.mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    return { suggestions: ['舊版道具'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
  });
  await exactButton('重試 AI 輔助');
  await fire('input', element => element.id === 'question-content', '新題目的地圖');
  await act(async () => finish());
  expect(container.text).toContain('已保留你的編輯');
  expect(container.find(output)?.value).toContain('俯視地圖');
});

it('道具失敗仍能編輯草稿，重試只產生道具，改想法後不採用舊回覆', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  await exactButton('帶入範例');
  const questionDraft = '書頁間的小旅人';
  const assist = vi.spyOn(backend, 'runFieldAssist')
    .mockResolvedValueOnce({ suggestions: [questionDraft], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false })
    .mockRejectedValueOnce(new Error('道具暫時無法產生'));
  await exactButton('AI 產生題目草稿');
  expect(container.find(element => element.id === 'question-content')?.value).toBe(questionDraft);
  expect(container.text).toContain('道具暫時無法產生');
  let finish!: () => void;
  assist.mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    return { suggestions: ['舊道具'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
  });
  await exactButton('重試 AI 輔助');
  expect(assist.mock.calls.map(([request]) => request.field)).toEqual(['questionContent', 'propPrompt', 'propPrompt']);
  await fire('input', element => element.id === 'question-idea', '換成地圖');
  await act(async () => finish());
  expect(container.find(labelled('道具附件提示詞'))).toBeUndefined();
});

it('產生失敗或等待時已手動修改，不會覆蓋原題或其他關卡', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const [first, second] = blueprint.stages;
  await openEditor(blueprint.id);
  await exactButton('題目');
  const question = (element: TestElement) => element.id === 'question-content';
  const assist = vi.spyOn(backend, 'runFieldAssist').mockRejectedValueOnce(new Error('暫時無法產生題目'));
  await exactButton('帶入範例');
  await exactButton('AI 產生題目草稿');
  expect(container.text).toContain('暫時無法產生題目');
  expect(container.find(question)?.value).toBe(first.questionContent);
  for (const change of ['編輯', '切關']) {
    let finish!: () => void;
    assist.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { finish = resolve; });
      return { suggestions: ['過時回覆'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
    });
    await exactButton('重試 AI 輔助');
    if (change === '編輯') await fire('input', question, '我的新題目');
    else await press(second.title);
    await act(async () => finish());
    expect(container.find(question)?.value).toBe(change === '編輯' ? '我的新題目' : second.questionContent);
  }
  await press(first.title);
  expect(container.find(question)?.value).toBe('我的新題目');
  expect(assist.mock.calls.map(([request]) => request.field)).toEqual(['questionContent', 'questionContent', 'questionContent']);
});

async function uploadQuestionFile(label: string, file: File) {
  const input = container.find(labelled(label));
  if (!input) throw new Error(`找不到${label}`);
  Object.assign(input, { files: [file] });
  await fire('change', labelled(label));
}

it('切關時仍把關卡圖與列印道具存回原劇本原關卡，重開可預覽及下載', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = blankBlueprint(host.id);
  const blueprint = await backend.saveBlueprint({ ...original, stages: [...original.stages, blankStage(original)] }, 'insert');
  const first = blueprint.stages[0];
  await openEditor(blueprint.id);
  await exactButton('題目');
  const upload = vi.spyOn(backend, 'uploadMediaFile');
  await uploadQuestionFile('上傳關卡圖片', new File(['x'], 'notes.txt', { type: 'text/plain' }));
  expect(upload).not.toHaveBeenCalled();
  expect(container.text).toContain('請選擇非空白的圖片檔');
  const stageFile = new File(['scene'], '窗戶.png', { type: 'image/png' });
  const propFile = new File(['poster'], '拓印卡.png', { type: 'image/png' });
  const stageUrl = 'data:image/png;base64,c2NlbmU=';
  const propUrl = 'data:image/png;base64,cG9zdGVy';
  let finish!: () => void;
  upload.mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    return stageUrl;
  }).mockResolvedValueOnce(propUrl);
  await uploadQuestionFile('上傳關卡圖片', stageFile);
  await press('未命名關卡 2');
  await act(async () => finish());
  expect(container.text).not.toContain(stageFile.name);
  await press('未命名關卡 1');
  await uploadQuestionFile('上傳道具圖片', propFile);
  expect(upload).toHaveBeenNthCalledWith(1, stageFile, `clues/${blueprint.id}/${first.id}`);
  expect(upload).toHaveBeenNthCalledWith(2, propFile, `props/${blueprint.id}/${first.id}`);
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.stages[0].mediaAttachments).toMatchObject([{ title: stageFile.name, type: 'image', url: stageUrl }]);
  expect(saved?.stages[1].mediaAttachments).toEqual([]);
  expect(saved?.props).toMatchObject([{ blueprintId: blueprint.id, stageId: first.id, status: 'UPLOADED', fileUrl: propUrl }]);
  await act(async () => root.render(null));
  await openEditor(blueprint.id);
  await exactButton('題目');
  const preview = container.find(labelled('玩家預覽'));
  expect(preview?.find(element => element.attributes.get('src') === stageUrl)).toBeDefined();
  expect(preview?.find(element => element.attributes.get('src') === propUrl)).toBeUndefined();
  expect(container.find(element => element.attributes.get('src') === propUrl)).toBeDefined();
  await fire('click', labelled(`移除附件 ${stageFile.name}`));
  expect(container.find(labelled(`下載圖片 ${stageFile.name}`))).toBeUndefined();
  await exactButton('復原移除');
  await fire('click', labelled(`移除道具 ${propFile.name}`));
  expect(container.find(labelled(`下載圖片 ${propFile.name}`))).toBeUndefined();
  await exactButton('復原移除');
  const files: string[] = [];
  Object.assign(document, { body: { appendChild(link: HTMLAnchorElement) {
    link.click = () => files.push(link.download);
  }, removeChild() {} } });
  const createUrl = vi.spyOn(URL, 'createObjectURL');
  const release = vi.spyOn(URL, 'revokeObjectURL');
  await fire('click', labelled(`下載圖片 ${stageFile.name}`));
  await fire('click', labelled(`下載圖片 ${propFile.name}`));
  expect(files).toEqual([stageFile.name, propFile.name]);
  const contents = await Promise.all(createUrl.mock.calls.map(([file]) => file instanceof Blob ? file.text() : null));
  expect(contents).toEqual(['scene', 'poster']);
  await advance(1000);
  expect(release).toHaveBeenCalledTimes(2);
});

it('快速上傳沿用已規劃的海報，失敗時不替換原圖，音訊和連結仍可加入', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  await exactButton('題目');
  await act(async () => { await vi.dynamicImportSettled(); });
  await press('新增列印道具');
  const image = new File(['poster'], '海報.png', { type: 'image/png' });
  const poster = 'data:image/png;base64,cG9zdGVy';
  const audio = 'data:audio/mpeg;base64,YXVkaW8=';
  vi.spyOn(backend, 'uploadMediaFile').mockResolvedValueOnce(poster)
    .mockRejectedValueOnce(new Error('上傳中斷')).mockResolvedValueOnce(audio);
  await uploadQuestionFile('上傳道具圖片', image);
  await uploadQuestionFile('更換成品圖片', image);
  expect(container.text).toContain('上傳中斷');
  await uploadQuestionFile('上傳檔案', new File(['audio'], '錄音.mp3', { type: 'audio/mpeg' }));
  await fire('input', labelled('連結名稱'), '導覽');
  await fire('input', labelled('連結網址'), 'https://example.org/tour');
  await exactButton('新增連結');
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.props).toMatchObject([{ usageType: 'PRINTABLE_POSTER', fileUrl: poster, status: 'UPLOADED' }]);
  expect(saved?.stages[0].mediaAttachments).toMatchObject([
    { type: 'audio', url: audio }, { type: 'link', title: '導覽' },
  ]);
});

it('已規劃的線上道具更換圖片只更新同一張玩家附圖', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const clue = blueprint.props.find(prop => prop.usageType === 'DIGITAL_CLUE');
  const stage = blueprint.stages.find(item => item.id === clue?.stageId);
  if (!stage || !clue) throw new Error('缺少示範線上道具');
  await openEditor(blueprint.id);
  await press(stage.title);
  await exactButton('題目');
  const file = new File(['pond'], '水池.png', { type: 'image/png' });
  const url = 'data:image/png;base64,cG9uZA==';
  vi.spyOn(backend, 'uploadMediaFile').mockResolvedValueOnce('data:image/png;base64,b2xk').mockResolvedValueOnce(url);
  await uploadQuestionFile('上傳成品圖片', file);
  await uploadQuestionFile('更換成品圖片', file);
  await fire('click', labelled('移除附件 水池.png'));
  await exactButton('復原移除');
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.props.find(item => item.id === clue.id)).toMatchObject({ fileUrl: url, status: 'UPLOADED' });
  expect(saved?.stages[stage.orderIndex].mediaAttachments).toMatchObject([{ url, title: file.name }]);
});

it('omits self-confirmation station sheets while retaining numbering and the setup checklist', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = blankBlueprint(host.id);
  const blueprint = await backend.saveBlueprint({ ...original, stages: [
    { ...original.stages[0], title: '入口', arrivalMode: 'SELF_CONFIRM' },
    { ...blankStage(original), title: '圖書館', arrivalMode: 'LOCATION_CODE', arrivalCode: 'LIBRARY' },
    { ...blankStage(original), title: '操場' },
  ] }, 'insert');
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${blueprint.id}`] },
    createElement(Routes, null, createElement(Route, { path: '/:blueprintId', element: createElement(PrintableKitPage) })))));
  expect(container.text).not.toContain('第 1 關 · 入口');
  expect(container.text).toMatch(/第 2 關 · 圖書館.*LIBRARY.*第 3 關 · 操場.*場地張貼檢核表.*入口（自行確認）/s);
});
const hostConfirmation = (action: string) => container.find(element => element.tagName === 'DIALOG' && element.text.includes(action));
const cancelConfirmation = (action: string) => {
  const cancel = hostConfirmation(action)?.find(element => element.tagName === 'BUTTON' && element.text === '取消');
  return fire('click', element => element === cancel);
};

it('marks choices only through explicit single and multiple answer controls', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const [first, second] = blueprint.stages[0].choices;
  await openEditor(blueprint.id);
  expect(container.find(labelled('題型'))).toBeUndefined();
  await exactButton('答案');
  const correct = (choice: string) => labelled(`正確答案：${choice}`);
  expect(container.find(correct(first))).toMatchObject({ type: 'radio', checked: true });
  await fire('click', element => element.tagName === 'SPAN' && element.text === second);
  expect(container.find(correct(second))?.checked).toBe(false);
  await fire('click', correct(second));
  expect(container.find(correct(first))?.checked).toBe(false);
  expect(container.find(correct(second))?.checked).toBe(true);
  await fire('change', labelled('題型'), 'MULTI_CHOICE');
  expect(container.find(correct(second))).toMatchObject({ type: 'checkbox', checked: true });
  await fire('click', correct(first));
  expect(container.find(correct(first))?.checked).toBe(true);
  expect(container.find(correct(second))?.checked).toBe(true);
  await fire('change', labelled('題型'), 'SINGLE_CHOICE');
  expect(container.find(element => element.attributes.get('role') === 'alert')?.text).toContain('單選只能有一個正解');
  expect(container.find(correct(first))?.checked).toBe(false);
  expect(container.find(correct(second))?.checked).toBe(false);
  await fire('change', labelled('題型'), 'MULTI_CHOICE');
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(blueprint.id))?.stages[0].acceptedAnswers).toEqual([second, first]);
});

it('guards browser back and print, keeps newer stages on failed saves and recovers them after a reload', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const router = await openEditor(blueprint.id);
  expect(container.find(labelled('儲存劇本'))?.attributes.has('disabled')).toBe(true);
  await press('新增關卡');
  await fire('input', element => element.id === 'stage-title', '第二關草稿');
  await press('新增關卡');
  await exactButton('提示');
  await fire('input', labelled('提示 1 內容'), '第三關提示');
  await press('新增提示');
  expect(container.find(labelled('提示 2 內容'))).toBeDefined();
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  await act(async () => { await router.navigate(-1); });
  expect(container.text).toContain('儲存並離開');
  await exactButton('取消');
  expect(container.text).toContain('第二關草稿');
  await exactButton('列印');
  vi.spyOn(backend, 'saveBlueprint').mockRejectedValueOnce(new Error('儲存連線中斷'));
  await press('儲存並離開');
  expect(container.text).toContain('儲存連線中斷');
  expect(localStorage.getItem(draftKey(blueprint))).toContain('第三關提示');
  await act(async () => root.render(null));
  await openEditor(blueprint.id);
  await exactButton('還原草稿');
  await exactButton('返回');
  await press('儲存並離開');
  expect(container.text).toContain('回到劇本庫');
  expect(localStorage.getItem(draftKey(blueprint))).toBeNull();
  expect((await backend.getBlueprint(blueprint.id))?.stages[2].puzzleHints[0].content).toBe('第三關提示');
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
});

it('confirms and restores a stage with its props and an answer without rolling back other changes', async () => {
  await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const stage = blueprint.stages.find(item => item.id === blueprint.props[0].stageId)!;
  await openEditor(blueprint.id);
  await press(stage.title);
  await press('刪除本關');
  expect(container.text).toContain(`刪除「${stage.title}」`);
  await press('確認刪除');
  await fire('input', element => element.id === 'stage-title', '保留新名稱');
  await exactButton('復原');
  expect(container.text).toContain('保留新名稱');
  await exactButton('答案');
  for (const answer of stage.acceptedAnswers) {
    await fire('click', labelled(`移除答案 ${answer}`));
    await exactButton('確認移除');
  }
  expect(container.text).toMatch(/尚無答案，暫用 [1-9]\d* 格/);
  await exactButton('復原');
  expect(container.text).not.toContain('尚無答案，暫用');
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.props).toEqual(blueprint.props);
  expect(saved?.stages[stage.orderIndex].acceptedAnswers).toEqual(stage.acceptedAnswers.slice(-1));
  expect(container.text).toContain('劇本已儲存');
});

it('每個文字欄位都會在原頁直接改寫，空白時才生成，並儲存到正確欄位', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  expect(container.text).toContain('建議先設計關卡');
  const fields = [
    ['關卡', 'stage-title', '關卡名稱'], ['抵達', 'route-riddle', '前往目的地謎語'],
    ['題目', 'question-content', '解謎題目內容'], ['過關', 'stage-explanation', '解答解析'],
    ['過關', 'stage-story', '過關故事'], ['劇本', 'script-title', '劇本標題'], ['劇本', 'script-description', '劇本簡介'],
  ];
  const edited: Record<string, string> = {};
  for (const [section, id, label] of fields) {
    await exactButton(section);
    const control = (element: TestElement) => element.id === id;
    const assist = labelled(`AI 輔助：${label}`);
    await fire('input', control, '  ');
    expect(container.find(assist)?.text).toContain('AI 生成');
    await fire('click', assist);
    const generated = container.find(control)?.value ?? '';
    expect(generated.trim()).not.toBe('');
    if (section === '劇本') expect(generated).toContain(edited['stage-title']);
    const original = `手寫的${label}`;
    await fire('input', control, original);
    expect(container.find(assist)?.text).toContain('AI 改寫');
    await fire('click', assist);
    edited[id] = container.find(control)?.value ?? '';
    expect(edited[id]).toContain(original);
    expect(edited[id]).not.toBe(original);
    expect(container.text).not.toContain('套用此版本');
  }
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(blueprint.id);
  expect(saved?.title).toBe(edited['script-title']);
  expect(saved?.description).toBe(edited['script-description']);
  expect(saved?.stages[0]).toMatchObject({ title: edited['stage-title'], routeRiddle: edited['route-riddle'],
    questionContent: edited['question-content'], explanation: edited['stage-explanation'], storyFragment: edited['stage-story'] });
  await act(async () => root.render(null));
  await openEditor(blueprint.id);
  await exactButton('題目');
  expect(container.find(element => element.id === 'question-content')?.value).toBe(edited['question-content']);
});

it('空回覆不清除原文，重試後直接使用第一份成稿', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  const metadata = { providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
  vi.spyOn(backend, 'runFieldAssist')
    .mockResolvedValueOnce({ ...metadata, suggestions: ['  '] })
    .mockResolvedValueOnce({ ...metadata, suggestions: ['  夜訪鐘樓  ', '第二份'] });
  const title = (element: TestElement) => element.id === 'script-title';
  await fire('input', title, '鐘樓');
  await fire('click', labelled('AI 輔助：劇本標題'));
  expect(container.find(title)?.value).toBe('鐘樓');
  await press('重試 AI 輔助');
  expect(container.find(title)?.value).toBe('夜訪鐘樓');
});

it('暗號與可接受答案仍由作者選擇，不自動覆寫遊戲規則', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  draft.stages[0].arrivalMode = 'LOCATION_CODE';
  draft.stages[0].arrivalCode = 'CAMPUS';
  draft.stages[0].acceptedAnswers = ['1911'];
  draft.stages[0].questionContent = '這是哪一年？';
  const blueprint = await backend.saveBlueprint(draft, 'insert');
  await openEditor(blueprint.id);
  await exactButton('抵達');
  await press('AI 建議');
  expect(container.find(labelled('地點暗號'))?.value).toBe('CAMPUS');
  await exactButton('BELL');
  expect(container.find(labelled('地點暗號'))?.value).toBe('BELL');
  await exactButton('答案');
  await press('AI 補全答案');
  expect(container.find(labelled('移除答案 1911年'))).toBeUndefined();
  await exactButton('加入可接受答案');
  expect(container.find(labelled('移除答案 1911年'))).toBeDefined();
  expect(container.find(labelled('移除答案 1911'))).toBeDefined();
});

it('三段提示可原地重試，重複執行不追加，單段改寫不影響其他段落', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const assist = vi.spyOn(backend, 'runFieldAssist').mockRejectedValueOnce(new Error('暫時無法讀取主持人資料'));
  await openEditor(blueprint.id);
  await exactButton('提示');
  await press('AI 生成三段提示');
  expect(container.text).toContain('暫時無法讀取主持人資料');
  await fire('input', labelled('提示 1 內容'), '人工提示');
  await press('重試 AI 輔助');
  expect(assist.mock.calls[1][0].stage?.puzzleHints[0].content).toBe('人工提示');
  const contents = () => [1, 2, 3].map(index => container.find(labelled(`提示 ${index} 內容`))?.value);
  expect(contents()[0]).toContain('人工提示');
  expect(contents()[0]).not.toBe('人工提示');
  expect(contents().every(content => content?.trim())).toBe(true);
  await press('AI 改寫三段提示');
  expect(container.find(labelled('提示 4 內容'))).toBeUndefined();
  const before = contents();
  await fire('change', labelled('編輯提示'), '1');
  await fire('click', labelled('AI 輔助：提示 2 內容'));
  expect(contents()[1]).not.toBe(before[1]);
  expect(contents()[0]).toBe(before[0]);
  expect(contents()[2]).toBe(before[2]);
  await exactButton('返回');
  await exactButton('不儲存');
  expect(container.text).toContain('回到劇本庫');
  expect(localStorage.getItem(draftKey(blueprint))).toBeNull();
  expect(await backend.getBlueprint(blueprint.id)).toEqual(blueprint);
});

it('改寫前三段只更新文字，保留圖片、等待時間、扣分及第四段', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const draft = blankBlueprint(host.id);
  const hints = [0, 1, 2, 3].map(orderIndex => ({ id: `hint-${orderIndex}`, orderIndex,
    title: `小標${orderIndex}`, content: `觀察${orderIndex}`, imageUrl: 'clue.png', unlockDelaySec: 15, penaltyPoints: 4 }));
  draft.stages[0].puzzleHints = hints;
  const blueprint = await backend.saveBlueprint(draft, 'insert');
  await openEditor(blueprint.id);
  await exactButton('提示');
  await press('AI 改寫三段提示');
  await fire('click', labelled('儲存劇本'));
  const saved = (await backend.getBlueprint(blueprint.id))?.stages[0].puzzleHints;
  expect(saved).toHaveLength(4);
  for (const [index, { title, content, ...metadata }] of hints.slice(0, 3).entries()) {
    expect(saved?.[index]).toMatchObject(metadata);
    expect(saved?.[index].content).toContain(content);
    expect(saved?.[index].content).not.toBe(content);
    expect(saved?.[index].title).toContain(title);
  }
  expect(saved?.[3]).toEqual(hints[3]);
});

it('AI 回覆不能覆蓋同欄較新的手動輸入，其他欄位仍可獨立使用', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  let finish!: () => void;
  vi.spyOn(backend, 'runFieldAssist').mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    return { suggestions: ['較早的回覆'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
  });
  await fire('click', labelled('AI 輔助：劇本標題'));
  await fire('input', element => element.id === 'script-title', '最新標題');
  await fire('click', labelled('AI 輔助：劇本簡介'));
  await act(async () => finish());
  expect(container.find(element => element.id === 'script-title')?.value).toBe('最新標題');
  expect(container.find(element => element.id === 'script-description')?.value).toBeTruthy();
  expect(container.text).toContain('已保留你的編輯');
});

it('keeps edits made while a save is in flight and ignores AI suggestions from the previous stage', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(blueprint.id);
  const save = backend.saveBlueprint.bind(backend);
  let finishSave!: () => void;
  vi.spyOn(backend, 'saveBlueprint').mockImplementationOnce(async submitted => {
    await new Promise<void>(resolve => { finishSave = resolve; });
    return save(submitted);
  });
  await exactButton('關卡');
  await fire('input', element => element.id === 'stage-title', '已送出');
  await fire('click', labelled('儲存劇本'));
  await fire('input', element => element.id === 'stage-title', '後續編輯');
  await act(async () => finishSave());
  expect(container.text).toContain('還有新變更');
  expect((await backend.getBlueprint(blueprint.id))?.stages[0].title).toBe('已送出');
  expect(localStorage.getItem(draftKey(blueprint))).toContain('後續編輯');
  let finishAssist!: () => void;
  vi.spyOn(backend, 'runFieldAssist').mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finishAssist = resolve; });
    return { suggestions: ['上一關的回覆'], providerLabel: '示範', fallbackPrompt: '', isFallbackCopyOnly: false };
  });
  await fire('click', labelled('AI 輔助：關卡名稱'));
  await press('新增關卡');
  await act(async () => finishAssist());
  expect(container.find(element => element.id === 'stage-title')?.value).toBe('');
  await exactButton('抵達');
  await press('輸入地點暗號');
  expect(container.find(labelled('地點暗號'))?.value).toMatch(/^[A-Z2-9]{6}$/);
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(blueprint.id))?.stages[0].title).toBe('後續編輯');
  expect(localStorage.getItem(draftKey(blueprint))).toBeNull();
});

it('saves a new three-stage script even when only its server revision changed', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(original.id);
  await press('新增關卡');
  await press('新增關卡');
  await fire('input', element => element.id === 'stage-title', '終點');
  await backend.saveBlueprint(original);
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(original.id))?.stages[2]?.title).toBe('終點');
  expect(localStorage.getItem(draftKey(original))).toBeNull();
});

it('recognizes an already committed draft after a reload interrupted the save response', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const base = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const draft = { ...base, title: '儲存完成但尚未收到回覆' };
  localStorage.setItem(draftKey(base), JSON.stringify({ draft, base }));
  const saved = await backend.saveBlueprint(draft);
  await openEditor(base.id);
  expect(container.text).not.toContain('版本衝突');
  expect(container.text).not.toContain('找到未儲存');
  expect(container.text).toContain(draft.title);
  expect(localStorage.getItem(draftKey(base))).toBeNull();
  expect(await backend.getBlueprint(base.id)).toEqual(saved);
});

it('rechecks the three-stage backup at conflict and before leaving if another tab changes it', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const key = draftKey(original);
  await openEditor(original.id);
  await press('新增關卡');
  await press('新增關卡');
  await fire('input', element => element.id === 'stage-title', '本機終點');
  const remote = await backend.saveBlueprint({ ...original, title: '另一分頁已儲存' });
  localStorage.removeItem(key);
  await fire('click', labelled('儲存劇本'));
  expect(container.text).toContain('版本衝突');
  expect(localStorage.getItem(key)).toContain('本機終點');
  const other = JSON.stringify({ ...remote, title: '另一分頁仍在編輯' });
  localStorage.setItem(key, other);
  await exactButton('保留草稿並返回');
  expect(container.text).toContain('回到劇本庫');
  expect(localStorage.getItem(key)).toBe(other);
  const branch = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .find(name => name?.startsWith(`${key}:`));
  expect(branch).toBeTruthy();
  await openEditor(`${original.id}?draft=${branch?.slice(key.length + 1)}`);
  expect(container.text).toContain('本機終點');
  await exactButton('保留本機');
  expect(await backend.getBlueprint(original.id)).toEqual(remote);
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(original.id))?.stages[2]?.title).toBe('本機終點');
  expect(localStorage.getItem(key)).toBe(other);
  expect(branch && localStorage.getItem(branch)).toBeNull();
});

it('compares stage settings and merges independent answer rules without replacing either edit', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const base = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const stage = base.stages[0];
  const draft = { ...base, stages: [{ ...stage, locationNote: '本機圖書館',
    matchOptions: { ...stage.matchOptions, ignoreWhitespace: false } }] };
  localStorage.setItem(draftKey(base), JSON.stringify({ draft, base }));
  await backend.saveBlueprint({ ...base, stages: [{ ...stage, locationNote: '新版操場',
    matchOptions: { ...stage.matchOptions, ignoreCase: false } }] });
  await openEditor(base.id);
  const dialog = hostConfirmation('版本衝突');
  expect(dialog?.text).toContain('本機圖書館');
  expect(dialog?.text).toContain('新版操場');
  await exactButton('合併變更');
  await fire('click', labelled('儲存劇本'));
  expect((await backend.getBlueprint(base.id))?.stages[0]).toMatchObject({
    locationNote: '本機圖書館', matchOptions: { ignoreCase: false, ignoreWhitespace: false },
  });
});

it('protects a conflicting draft if a second tab clears the shared backup before reload', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const base = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(base.id);
  await fire('input', element => element.id === 'script-title', '分頁內的變更');
  await backend.saveBlueprint({ ...base, title: '儲存的新版' });
  await fire('click', labelled('儲存劇本'));
  const key = draftKey(base);
  localStorage.removeItem(key);
  act(() => { window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: null })); });
  await act(async () => root.render(null));
  await openEditor(base.id);
  expect(hostConfirmation('版本衝突')?.text).toMatch(/分頁內的變更.*儲存的新版/s);
});

it('compares conflicting versions, survives reload, and merges independent fields and new stages', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(original.id);
  await exactButton('關卡');
  await fire('input', element => element.id === 'stage-title', '本機起點');
  await press('新增關卡');
  await press('新增關卡');
  await exactButton('提示');
  await fire('input', labelled('提示 1 內容'), '第三關提示');
  const remote = await backend.saveBlueprint({ ...original, title: '遠端標題',
    stages: [{ ...original.stages[0], questionContent: '遠端題目' }, blankStage(original)] });
  await exactButton('返回');
  await press('儲存並離開');
  expect(container.text).toContain('版本衝突');
  expect(container.text).toContain('遠端標題');
  expect(container.text).toContain('本機起點');
  expect(await backend.getBlueprint(original.id)).toEqual(remote);
  await act(async () => root.render(null));
  await openEditor(original.id);
  await exactButton('合併變更');
  expect(localStorage.getItem(draftKey(original))).toContain('第三關提示');
  await fire('click', labelled('儲存劇本'));
  const saved = await backend.getBlueprint(original.id);
  expect(saved?.title).toBe('遠端標題');
  expect(saved?.stages).toHaveLength(4);
  expect(saved?.stages[0]).toMatchObject({ title: '本機起點', questionContent: '遠端題目' });
  expect(saved?.stages[2].puzzleHints[0].content).toBe('第三關提示');
  expect(localStorage.getItem(draftKey(original))).toBeNull();
});

it('requires another comparison after a second edit and discards only on confirmation', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(original.id);
  await fire('input', element => element.id === 'script-title', '保留的本機版');
  const first = await backend.saveBlueprint({ ...original, title: '第一次變更' });
  await fire('click', labelled('儲存劇本'));
  await exactButton('保留本機');
  expect(container.find(element => element.id === 'script-title')?.value).toBe('保留的本機版');
  expect((await backend.getBlueprint(original.id))?.title).toBe('第一次變更');
  const second = await backend.saveBlueprint({ ...first, title: '第二次變更' });
  await fire('click', labelled('儲存劇本'));
  expect(container.text).toContain('第二次變更');
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
  await exactButton('放棄本機草稿');
  expect(localStorage.getItem(draftKey(original))).toContain('保留的本機版');
  await exactButton('放棄本機草稿');
  expect(container.find(element => element.id === 'script-title')?.value).toBe('第二次變更');
  expect(localStorage.getItem(draftKey(original))).toBeNull();
  expect(await backend.getBlueprint(original.id)).toEqual(second);
});

it('keeps a missing script discoverable from the library and restores all stages without an update', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const original = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(original.id);
  await press('新增關卡');
  await press('新增關卡');
  await fire('input', element => element.id === 'stage-title', '失而復得');
  await backend.deleteBlueprint(original.id);
  await fire('click', labelled('儲存劇本'));
  expect(container.text).toContain('還原並另存');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  expect(container.text).toContain('還原本機草稿');
  await openEditor(original.id);
  await exactButton('還原並另存');
  expect((await backend.getBlueprint(original.id))?.stages[2].title).toBe('失而復得');
  expect(localStorage.getItem(draftKey(original))).toBeNull();
});

it('keeps another tab’s draft and never silently overwrites a newer saved version', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const blueprint = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  const key = draftKey(blueprint);
  await openEditor(blueprint.id);
  await press('新增關卡');
  const otherTab = JSON.stringify({ ...blueprint, title: '其他分頁的草稿' });
  localStorage.setItem(key, otherTab);
  await fire('input', element => element.id === 'stage-title', '未同步草稿');
  expect(container.text).toContain('已另存一份本機草稿');
  const branch = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .find(name => name?.startsWith(`${key}:`));
  expect(branch && localStorage.getItem(branch)).toContain('未同步草稿');
  await exactButton('返回');
  await exactButton('不儲存');
  expect(localStorage.getItem(key)).toBe(otherTab);
  await backend.saveBlueprint({ ...blueprint, title: '較新版本' });
  await act(async () => root.render(null));
  await openEditor(blueprint.id);
  expect(container.text).toContain('劇本庫有新版');
  expect(container.find(element => element.tagName === 'BUTTON' && element.text === '還原草稿')).toBeUndefined();
  await press('保留草稿並返回');
  expect(localStorage.getItem(key)).toBe(otherTab);
});

it('finds the local title and stage count even when the library still has a blank first revision', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const base = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await openEditor(base.id);
  await fire('input', element => element.id === 'script-title', '三關校園尋寶');
  await press('新增關卡');
  await press('新增關卡');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  await fire('input', labelled('搜尋劇本'), '校園尋寶');
  expect(container.text).toMatch(/本機草稿待還原.*三關校園尋寶.*共 3 關.*還原本機草稿/s);
  expect(container.text).not.toContain('找不到符合的劇本');
  expect(await backend.getBlueprint(base.id)).toEqual(base);
});

it('distinguishes identical script titles and timestamps in the library and both confirmations', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  vi.spyOn(backend, 'listBlueprints').mockResolvedValueOnce(['A1234', 'B1234'].map(id => ({ ...saved, id })));
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  expect(container.text).toContain('#A1234');
  expect(container.text).toContain('#B1234');
  await press('發布並建立房間');
  expect(hostConfirmation('發布並建立房間')?.text).toContain('#A1234');
  await exactButton('取消');
  await fire('click', labelled('刪除劇本'));
  expect(hostConfirmation('確認刪除')?.text).toContain('#A1234');
});

it('正解無法驗算仍能存檔，但劇本庫說明阻擋原因、本機開不了房', async () => {
  await backend.signInHostWithEmail('', '');
  const [sample] = await backend.listBlueprints();
  sample.stages[1].questionIdea = '依圖上的暗記找出植物名稱。';
  const saved = await backend.saveBlueprint(sample);
  const rooms = await backend.listRooms();
  await expect(backend.createRoom({ blueprintId: saved.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false })).rejects.toThrow(/第 2 關.*無法獨立驗算/);
  expect(await backend.listRooms()).toEqual(rooms);
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  const shelf = container.find(element => element.attributes.get('class') === 'journal-shelf');
  expect(shelf?.text).not.toContain('可發布');
  expect(shelf?.text).toMatch(/第 2 關.*無法獨立驗算/);
  expect(shelf?.find(element => element.tagName === 'BUTTON' && element.text === '發布並建立房間')?.attributes.has('disabled')).toBe(true);
  await fire('change', labelled('劇本篩選'), 'ready');
  expect(container.text).not.toContain(saved.title);
});

it('keeps empty scripts editable and filters them separately from publishable scripts', async () => {
  const host = await backend.signInHostWithEmail('library@example.test', '');
  const [sample] = await backend.listBlueprints();
  const draft = await backend.saveBlueprint(blankBlueprint(host.id), 'insert');
  await backend.saveBlueprint({ ...blankBlueprint(host.id), title: '舊測試劇本', description: '請填寫劇本簡介與背景故事。' }, 'insert');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  expect(container.text).toContain('繼續編輯');
  expect(container.text).not.toContain('尚未填寫簡介');
  expect(container.text).not.toContain('請填寫劇本簡介');
  expect(container.text).toContain('發布並建立房間');
  await fire('input', labelled('搜尋劇本'), '未命名');
  expect(container.text).not.toContain(sample.description);
  expect(container.text).toContain(draft.id.slice(-4).toUpperCase());
  await fire('input', labelled('搜尋劇本'), sample.title);
  expect(container.text).not.toContain('繼續編輯');
  expect(disclosure('更多操作')?.text).toMatch(/編輯.*列印.*複製.*封存.*刪除/s);
  expect(disclosure('更多操作')?.text).not.toContain('發布並建立房間');
  await press('發布並建立房間');
  expect(container.find(element => element.attributes.get('role') === 'switch')).toBeDefined();
  expect(container.find(element => element.attributes.get('class')?.includes('publish-actions') ?? false)?.text).toBe('取消發布並建立房間');
  expect(container.find(element => element.id === 'time-limit-min')?.value).toBe(String(sample.timeLimitSec / 60));
});

it('previews the same line-separated names that are sent to the room', async () => {
  await backend.signInHostWithEmail('', '');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  await press('發布並建立房間');
  const names = (text: string) => fire('input', element => element.id === 'team-list', text);
  const preview = () => container.find(element => element.id === 'team-preview')?.text;
  await names(' 晨光小隊 ');
  expect(preview()).toMatch(/1 隊.*換行.*晨光小隊/);
  await names('山隊\n 山隊 ');
  expect(preview()).toContain('不可重複');
  await names(' \n\n ');
  expect(preview()).toContain('0 隊');
  await names(' 晨光 小隊 \r\n\n 藍隊\u2028星星\r樹屋\u2029小熊 ');
  expect(preview()).toMatch(/5 隊.*晨光 小隊.*藍隊.*星星.*樹屋.*小熊/);
  const create = vi.spyOn(backend, 'createRoom');
  const actions = container.find(element => element.attributes.get('class')?.includes('publish-actions') ?? false);
  const publish = actions?.find(element => element.tagName === 'BUTTON' && element.text === '發布並建立房間');
  await fire('click', element => element === publish);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ presetTeamNames: ['晨光 小隊', '藍隊', '星星', '樹屋', '小熊'] }));
});

it('confirms library deletion in the app and keeps drafts until the saved script is deleted', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  const key = draftKey(saved);
  const draft = { ...saved, title: '尚未儲存的新名稱' };
  const raw = JSON.stringify(draft);
  localStorage.setItem(key, raw);
  localStorage.setItem(`${key}:branch`, JSON.stringify({ ...draft, title: '另一個分頁' }));
  const remove = vi.spyOn(backend, 'deleteBlueprint').mockRejectedValueOnce(new Error('連線中斷'));
  const nativeConfirm = vi.fn(() => false);
  vi.stubGlobal('confirm', nativeConfirm);
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  await fire('click', labelled('刪除劇本'));
  expect(nativeConfirm).not.toHaveBeenCalled();
  const dialog = container.find(element => element.tagName === 'DIALOG' && element.text.includes('確認刪除'));
  expect(dialog?.text).toContain(saved.title);
  expect(dialog?.text).toContain(draft.title);
  expect(dialog?.text).toContain('無法復原');
  await exactButton('取消');
  expect(remove).not.toHaveBeenCalled();
  await fire('click', labelled('刪除劇本'));
  await exactButton('確認刪除');
  expect(container.text).toContain('連線中斷');
  expect(localStorage.getItem(key)).toBe(raw);
  await exactButton('確認刪除');
  expect(await backend.getBlueprint(saved.id)).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
  expect(localStorage.getItem(`${key}:branch`)).toContain('另一個分頁');
});

it('deletes only the selected local draft and protects a newer edit from another tab', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  const key = draftKey(saved);
  const branch = `${key}:branch`;
  localStorage.setItem(key, JSON.stringify({ ...saved, title: '未完成的修訂' }));
  localStorage.setItem(branch, JSON.stringify({ ...saved, title: '分頁備份' }));
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  const actions = disclosure('更多操作');
  const deleteDraft = actions?.find(element => element.tagName === 'BUTTON' && element.text === '刪除本機草稿');
  expect(deleteDraft).toBeDefined();
  await fire('click', element => element === deleteDraft);
  await exactButton('確認刪除');
  expect(localStorage.getItem(key)).toBeNull();
  expect(container.text).not.toContain('未完成的修訂');
  expect(container.text).toContain(saved.title);
  expect(localStorage.getItem(branch)).toContain('分頁備份');
  await exactButton('刪除本機草稿');
  localStorage.setItem(branch, JSON.stringify({ ...saved, title: '更新的備份' }));
  await exactButton('確認刪除');
  expect(container.text).toContain('草稿已更新');
  expect(localStorage.getItem(branch)).toContain('更新的備份');
  await exactButton('取消');
  await exactButton('刪除本機草稿');
  await exactButton('確認刪除');
  expect(localStorage.getItem(branch)).toBeNull();
  expect(container.text).not.toContain('還原本機草稿');
  expect(await backend.getBlueprint(saved.id)).toEqual(saved);
});

it('filters and restores archived scripts without altering their saved content', async () => {
  const host = await backend.signInHostWithEmail('archives@example.test', '');
  const draft = await backend.saveBlueprint({ ...blankBlueprint(host.id), title: '測試待封存' }, 'insert');
  const dashboard = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  await dashboard();
  await fire('change', labelled('劇本篩選'), 'draft');
  expect(container.find(element => element.attributes.get('class') === 'journal-shelf')?.text).not.toContain('發布並建立房間');
  expect(disclosure('更多操作')?.text).toMatch(/此瀏覽器.*已封存（本機）/);
  await exactButton('封存');
  expect(container.text).not.toContain(draft.title);
  await act(async () => root.render(null));
  await dashboard();
  expect(container.text).not.toContain(draft.title);
  await fire('change', labelled('劇本篩選'), 'archived');
  expect(container.text).toContain(draft.title);
  await exactButton('取消封存');
  await fire('change', labelled('劇本篩選'), 'active');
  expect(container.text).toContain(draft.title);
  expect(await backend.getBlueprint(draft.id)).toEqual(draft);
});

it('dismisses a stale branch notice without losing the backup or hiding new drafts', async () => {
  const host = await backend.signInHostWithEmail('backup@example.test', '');
  const draft = { ...blankBlueprint(host.id), title: '舊分頁備份' };
  const key = `${draftKey(draft)}:branch`;
  const raw = JSON.stringify({ draft, backedUpAt: Date.now() - 31 * 86400000 });
  localStorage.setItem(key, raw);
  const dashboard = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  await dashboard();
  expect(container.text).toContain('草稿已滿 30 天');
  await fire('click', labelled('關閉草稿提醒'));
  await act(async () => root.render(null));
  await dashboard();
  expect(container.text).not.toContain(draft.title);
  expect(localStorage.getItem(key)).toBe(raw);
  await press('查看本機草稿');
  expect(container.text).toContain(draft.title);
  await fire('click', labelled('關閉草稿提醒'));
  await act(async () => root.render(null));
  localStorage.setItem(key, JSON.stringify({ draft, backedUpAt: Date.now() }));
  await dashboard();
  expect(container.text).toContain(draft.title);
  expect(container.text).not.toContain('草稿已滿 30 天');
});

it('waits for the first console snapshot before showing any participant state', async () => {
  await backend.signInHostWithEmail('', '');
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  let finish!: () => void;
  const ready = new Promise<void>(resolve => { finish = resolve; });
  vi.spyOn(backend, 'getHostConsoleState').mockImplementationOnce(async () => { await ready; return state; });
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  expect(container.text).toContain('載入控場台');
  expect(container.text).not.toMatch(/尚無玩家|尚無紀錄|等待隊伍加入|等待玩家加入/);
  await act(async () => finish());
  expect(container.text).toContain(state.leaderboard[0].name);
  expect(container.text).not.toContain('載入控場台');
});

it('offers matrix paging controls only while stages extend beyond the visible width', async () => {
  await backend.signInHostWithEmail('', '');
  let resize!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  const frame = container.find(labelled('關卡進度矩陣'));
  if (!frame) throw new Error('Missing progress matrix');
  const scrollBy = vi.fn();
  Object.assign(frame, { clientWidth: 508, scrollWidth: 588, scrollBy });
  act(resize);
  await fire('click', labelled('下一組關卡'));
  expect(scrollBy).toHaveBeenCalledWith({ left: expect.any(Number) });
  expect(scrollBy.mock.calls[0][0].left).toBeGreaterThan(0);
  await fire('click', labelled('前一組關卡'));
  expect(scrollBy.mock.calls[1][0].left).toBeLessThan(0);
  Object.assign(frame, { scrollWidth: 508 });
  act(resize);
  expect(container.find(labelled('下一組關卡'))).toBeUndefined();
});

it.each([390, 540, 700])('opens rescue from a player row and keeps emergency controls separate at %i px', async width => {
  await backend.signInHostWithEmail('', '');
  Object.assign(window, { innerWidth: width });
  const focus = vi.spyOn(TestElement.prototype, 'focus');
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const team = state.leaderboard[1];
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  const panel = container.find(element => element.id === 'rescue-panel');
  expect(container.find(element => element.tagName === 'TD' && element.attributes.get('data-label') === '最終壓軸')).toBeDefined();
  expect(panel?.attributes.get('data-open')).toBe('false');
  expect(container.text).not.toMatch(/匯出 CSV|投影大螢幕|加時 5 分/);
  await press('更多');
  expect(container.text).toMatch(/加時 5 分.*投影大螢幕.*匯出 CSV/);
  await press('更多');
  await fire('click', element => element.tagName === 'TR' && element.text.includes(team.name));
  expect(panel?.attributes.get('data-open')).toBe('true');
  expect(focus.mock.contexts.at(-1)).toMatchObject({ tagName: 'ASIDE', text: expect.stringContaining(`${team.name} · 即時救援`) });
  expect(container.find(element => element.attributes.get('class') === 'desk-clock')?.text).toMatch(/暫停全場.*結束/);
  await press('暫停全場');
  expect((await backend.getHostConsoleState(SEED_ROOM_ID)).room.status).toBe('PAUSED');
  await press('繼續遊戲');
  expect((await backend.getHostConsoleState(SEED_ROOM_ID)).room.status).toBe('PLAYING');
  await press('結束');
  expect(hostConfirmation('確認結束遊戲')?.text).toContain('結束後無法重新開賽');
  await cancelConfirmation('確認結束遊戲');
  expect((await backend.getHostConsoleState(SEED_ROOM_ID)).room.status).toBe('PLAYING');
  await press('返回進度');
  expect(panel?.attributes.get('data-open')).toBe('false');
  expect(focus.mock.contexts.at(-1)).toMatchObject({ tagName: 'SECTION', text: expect.stringContaining('各隊進度') });
  await press(team.name);
  Object.assign(window, { innerWidth: 768 });
  act(() => { window.dispatchEvent(new Event('resize')); });
  expect(panel?.attributes.get('data-open')).toBe('false');
});

it.each([768, 834])('updates the side-by-side rescue target without scrolling away from the matrix at %i px', async width => {
  await backend.signInHostWithEmail('', '');
  Object.assign(window, { innerWidth: width });
  const scroll = vi.spyOn(TestElement.prototype, 'scrollIntoView');
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const team = state.leaderboard[1];
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  await press(team.name);
  expect(container.find(element => element.id === 'rescue-panel')?.text).toContain(`${team.name} · 即時救援`);
  expect(scroll).not.toHaveBeenCalled();
});

it('does not apply a rescue when the participant progressed during confirmation', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  const room = await backend.createRoom({ blueprintId: saved.id, playMode: 'TEAM', teamRule: 'PRESET_SELECT',
    presetTeamNames: ['甲隊', '乙隊'], allowLateJoin: true, allowSplitTeam: false, timeLimitSec: 600 });
  const { teams } = await backend.getHostConsoleState(room.id);
  await backend.joinRoom({ roomCode: room.roomCode, displayName: '甲', teamId: teams[0].id });
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${room.id}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  const disabled = (text: string) => container.find(element => element.tagName === 'BUTTON' && element.text === text)?.attributes.has('disabled');
  expect(disabled('判定過關')).toBe(true);
  expect(disabled('+20 分')).toBe(true);
  const rescue = () => container.find(element => element.tagName === 'BUTTON' && element.text === '判定過關');
  const description = rescue()?.attributes.get('aria-describedby');
  expect(container.find(element => element.id === description)?.text).toBe('開賽後才能救援與調分。');
  await press('統一開始遊戲');
  expect(rescue()?.attributes.has('aria-describedby')).toBe(false);
  await press('判定過關');
  const clear = vi.spyOn(backend, 'overrideForceClear');
  await backend.overrideForceArrive(room.id, teams[0].id, saved.stages[0].id);
  await exactButton('確認判定過關');
  expect(clear).not.toHaveBeenCalled();
  expect(container.text).toContain('進度已變更');
  expect(disabled('解鎖題目')).toBe(true);
});

it('disables repeat rescue after a successful write until the failed sync recovers', async () => {
  await backend.signInHostWithEmail('', '');
  const before = await backend.getHostConsoleState(SEED_ROOM_ID);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  await press('+20 分');
  vi.spyOn(backend, 'getHostConsoleState').mockResolvedValueOnce(before).mockRejectedValueOnce(new Error('讀取中斷'));
  const adjust = vi.spyOn(backend, 'adjustParticipantScore');
  await exactButton('確認調整分數');
  const add = () => container.find(element => element.tagName === 'BUTTON' && element.text === '+20 分');
  expect(container.text).toContain('同步失敗');
  expect(add()?.attributes.has('disabled')).toBe(true);
  await exactButton('重新同步');
  expect(container.text).not.toContain('同步失敗');
  expect(add()?.attributes.has('disabled')).toBe(false);
  expect(adjust).toHaveBeenCalledOnce();
});

it('does not change progress or team scores if the host cancels a rescue', async () => {
  await backend.signInHostWithEmail('', '');
  const clear = vi.spyOn(backend, 'overrideForceClear');
  const adjust = vi.spyOn(backend, 'adjustParticipantScore');
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  await press('判定過關');
  expect(hostConfirmation('確認判定過關')?.text).toMatch(/「.+」的「.+」判定過關.*\n.*補發徽章.*不發首通獎勵.*\n.*可復原/);
  await cancelConfirmation('確認判定過關');
  await press('+20 分');
  expect(hostConfirmation('確認調整分數')?.text).toContain('只調整全場總分');
  await cancelConfirmation('確認調整分數');
  expect(clear).not.toHaveBeenCalled();
  expect(adjust).not.toHaveBeenCalled();
});

it('AI 設定能編輯、儲存、重新載入兩份指令，關閉不存，還原不互相覆蓋', async () => {
  await backend.signInHostWithEmail('', '');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  const question = (element: TestElement) => element.id === 'questionDraftPrompt';
  const prop = (element: TestElement) => element.id === 'propDesignPrompt';
  await press('AI 與');
  expect(container.find(question)?.value).toBe(defaultAiPrompts.questionDraftPrompt);
  expect(container.find(prop)?.value).toBe(defaultAiPrompts.propDesignPrompt);
  await fire('input', question, '使用偵探口吻');
  await fire('input', prop, '指定剪紙插畫');
  await exactButton('儲存設定');
  await press('AI 與');
  expect(container.find(question)?.value).toBe('使用偵探口吻');
  expect(container.find(prop)?.value).toBe('指定剪紙插畫');
  await fire('input', question, '不應儲存');
  await exactButton('關閉');
  const [blueprint] = await backend.listBlueprints();
  const userPrompt = '觀察窗上的動物';
  const result = await backend.runFieldAssist({ field: 'questionContent', blueprint, stage: blueprint.stages[0], userPrompt });
  expect(result.fallbackPrompt).toContain('使用偵探口吻');
  expect(result.fallbackPrompt).not.toMatch(/指定剪紙插畫|不應儲存/);
  const [questionDraft] = result.suggestions;
  const design = await backend.runFieldAssist({ field: 'propPrompt', blueprint, userPrompt, questionDraft,
    stage: { ...blueprint.stages[0], questionContent: questionDraft } });
  expect(design.fallbackPrompt).toContain('指定剪紙插畫');
  expect(design.fallbackPrompt).not.toMatch(/使用偵探口吻|不應儲存/);
  await press('AI 與');
  await fire('click', labelled('還原產生題目草稿的提示詞預設值'));
  expect(container.find(question)?.value).toBe(defaultAiPrompts.questionDraftPrompt);
  expect(container.find(prop)?.value).toBe('指定剪紙插畫');
  await fire('input', prop, '   ');
  await exactButton('儲存設定');
  const saved = await backend.getAiSettings();
  expect(saved.questionDraftPrompt).toBe(defaultAiPrompts.questionDraftPrompt);
  expect(saved.propDesignPrompt).toBe(defaultAiPrompts.propDesignPrompt);
  await exactButton('登出');
});

it('waits for the library and rooms without empty messages or an AI settings request', async () => {
  const host = await backend.signInHostWithEmail('', '');
  localStorage.setItem(`campus_escape_seeded_${host.id}`, '1');
  let finish!: () => void;
  const ready = new Promise<void>(resolve => { finish = resolve; });
  vi.spyOn(backend, 'listBlueprints').mockImplementationOnce(async () => { await ready; return []; });
  vi.spyOn(backend, 'listRooms').mockResolvedValueOnce([]);
  const settings = vi.spyOn(backend, 'getAiSettings');
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  expect(container.text).toContain('載入');
  expect(container.text).not.toMatch(/劇本庫還是空的|還沒有場次/);
  await act(async () => finish());
  expect(container.text).toContain('劇本庫還是空的');
  await press('活動場次');
  expect(container.text).toContain('還沒有場次');
  await press('選劇本開房');
  expect(container.text).toContain('劇本庫還是空的');
  expect(settings).not.toHaveBeenCalled();
});

it('replaces the library during creation and restores it if saving fails', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  let fail!: () => void;
  const alert = vi.fn();
  Object.assign(window, { alert });
  vi.spyOn(backend, 'saveBlueprint').mockReturnValueOnce(new Promise((_resolve, reject) => {
    fail = () => reject(new Error('無法建立劇本'));
  }));
  await exactButton('新增劇本');
  expect(container.text).toContain('正在載入劇本編輯器');
  expect(container.text).not.toContain(saved.title);
  await act(async () => fail());
  expect(alert).toHaveBeenCalledWith('無法建立劇本');
  expect(container.text).toContain(saved.title);
});

it('does not restore a deleted script after a failed library refresh', async () => {
  await backend.signInHostWithEmail('', '');
  const [saved] = await backend.listBlueprints();
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(HostDashboardPage))));
  await fire('click', labelled('刪除劇本'));
  vi.spyOn(backend, 'listRooms').mockRejectedValueOnce(new Error('場次讀取失敗'));
  await exactButton('確認刪除');
  expect(await backend.getBlueprint(saved.id)).toBeNull();
  expect(container.text).toContain('場次讀取失敗');
  expect(container.text).not.toContain(saved.title);
});

it('renders non-interactive placeholders for the room list and the lower console', async () => {
  const frame = (page: 'room' | 'dashboard') => act(async () => root.render(createElement(MemoryRouter,
    { initialEntries: ['/?view=rooms'] }, createElement(HostLoading, { page }))));
  const block = (name: string) => container.find(element => element.attributes.get('class')?.split(' ').includes(name) ?? false);
  await frame('dashboard');
  expect(block('loading-rooms')?.children.length).toBeGreaterThan(1);
  await frame('room');
  expect(block('loading-layout')?.attributes.has('inert')).toBe(true);
  expect(block('loading-progress')).toBeDefined();
  expect(block('loading-qr')).toBeDefined();
  expect(block('loading-rescue')).toBeDefined();
  expect(container.find(element => element.tagName === 'BUTTON')).toBeUndefined();
});

it('keeps the skeleton until saved scripts and rooms arrive, falling back only for the approved host on failure', async () => {
  const host = await backend.signInHostWithEmail('', '');
  const [blueprint] = await backend.listBlueprints();
  const open = (key: string) => act(async () => root.render(createElement(MemoryRouter, { key }, createElement(HostDashboardPage))));
  await open('first');
  expect(container.text).toContain(blueprint.title);
  await backend.saveBlueprint({ ...blankBlueprint(host.id), title: '剛儲存的新劇本' }, 'insert');
  let finish!: () => void;
  vi.spyOn(backend, 'listBlueprints').mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve(backend.listBlueprints());
  }));
  await open('after save');
  expect(container.text).toContain('正在更新');
  expect(container.text).not.toContain(blueprint.title);
  await act(async () => finish());
  expect(container.text).toContain('剛儲存的新劇本');
  let fail!: () => void;
  const rooms = vi.spyOn(backend, 'listRooms').mockReturnValueOnce(new Promise((_resolve, reject) => {
    fail = () => reject(new Error('無法連線'));
  }));
  await open('return');
  expect(container.text).toContain('正在更新');
  expect(container.text).not.toContain(blueprint.title);
  await act(async () => fail());
  expect(container.text).toContain('無法連線');
  expect(container.text).toContain(blueprint.title);
  vi.spyOn(backend, 'getHostAccount').mockResolvedValueOnce({ ...host, id: 'other' });
  rooms.mockRejectedValueOnce(new Error('無法連線'));
  await open('another host');
  expect(container.text).toContain('重新載入');
  expect(container.text).not.toContain(blueprint.title);
  expect(container.text).not.toMatch(/劇本庫還是空的|還沒有場次/);
});

it.each(['sign-out', 'account switch'])('stops polling and removes the resume warning on %s, even during a retry', async change => {
  await backend.signInHostWithEmail('', '');
  const requests = vi.spyOn(backend, 'listResumeRequests').mockRejectedValueOnce(new Error('offline'));
  let fail!: () => void;
  requests.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = () => reject(new Error('signed out')); }));
  const unsubscribe = vi.fn();
  vi.spyOn(backend, 'subscribeRoom').mockReturnValue(unsubscribe);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/room/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/room/:roomId', element: createElement(HostConsolePage) }),
      createElement(Route, { path: '*', element: '已離開控場台' })))));
  expect(container.text).toContain('暫時收不到接續申請');
  await advance(3000);
  await act(async () => {
    if (change === 'sign-out') await backend.signOutHost();
    else await backend.signInHostWithEmail('another@example.test', '');
  });
  await act(async () => fail());
  await advance(60000);
  expect(container.text).toBe('已離開控場台');
  expect(requests).toHaveBeenCalledTimes(2);
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('keeps export but removes live controls from the ended console', async () => {
  await backend.signInHostWithEmail('', '');
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_ID}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomId', element: createElement(HostConsolePage) })))));
  await exactButton('結束');
  await exactButton('確認結束遊戲');
  expect((await backend.getHostConsoleState(SEED_ROOM_ID)).room.status).toBe('ENDED');
  await advance(5000);
  expect(container.text).toContain('已結束');
  expect(container.text).toContain('42:00');
  expect(container.text).toContain('匯出 CSV');
  expect(container.text).not.toMatch(/統一開始|暫停全場|繼續遊戲|加時 5 分|發送廣播|即時救援|立即廣播/);
});

it('replaces the join prompt and live board with frozen final standings on the projector', async () => {
  const { leaderboard } = await backend.getHostConsoleState(SEED_ROOM_ID);
  await backend.updateRoomStatus(SEED_ROOM_ID, 'ENDED');
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  await advance(6500);
  expect(container.text).toContain('已結束');
  expect(container.text).toContain('最終排行榜');
  expect(container.text).toContain(leaderboard[0].name);
  expect(container.text).toContain('42:00');
  expect(container.text).not.toContain('掃描加入或接續遊戲');
  expect(container.find(labelled('全場廣播'))).toBeUndefined();
  expect(container.find(labelled('玩家進度'))).toBeUndefined();
  expect(container.find(labelled('隊伍進度'))).toBeUndefined();
});

it('keeps one camera through ten timer renders, uses the newest callback and stops on close', async () => {
  const received = vi.fn();
  for (let tick = 0; tick <= 10; tick++) {
    await act(async () => root.render(createElement(QrScannerModal, {
      open: true, onClose: () => {}, onScan: text => received(tick, text),
    })));
    await advance(1000);
    await act(async () => { await vi.dynamicImportSettled(); });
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

it('does not claim a blank video is ready and allows retry when playback never starts', async () => {
  await act(async () => root.render(createElement(QrScannerModal, { open: true, onClose: vi.fn(), onScan: vi.fn() })));
  await advance(200);
  await act(async () => { await vi.dynamicImportSettled(); });
  const preview = container.find(element => element.attributes.get('class') === 'scanner-preview');
  expect(preview?.attributes.get('aria-busy')).toBe('true');
  expect(container.text).not.toContain('對準掃描框');
  await advance(15000);
  expect(camera.stop).toHaveBeenCalledOnce();
  expect(container.text).toMatch(/沒有收到相機畫面.*手動輸入.*重試相機/s);
  expect(preview?.attributes.has('hidden')).toBe(true);
  await press('重試相機');
  await advance(200);
  await act(async () => { await vi.dynamicImportSettled(); });
  act(() => { preview?.children[0].dispatchEvent(new Event('playing')); });
  await advance(16000);
  expect(preview?.attributes.get('aria-busy')).toBe('false');
  expect(container.text).toContain('請將 QR Code 對準掃描框');
  expect(camera.stop).toHaveBeenCalledOnce();
});

it('accepts manual verification without requesting the camera', async () => {
  const received = vi.fn();
  const close = vi.fn();
  await act(async () => root.render(createElement(QrScannerModal, {
    open: true, initialMode: 'manual', onClose: close, onScan: received,
  })));
  await advance(1000);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(camera.start).not.toHaveBeenCalled();
  expect(container.text).not.toContain('請允許使用相機');
  await fire('input', element => element.type === 'text', '   ');
  await submit();
  expect(received).not.toHaveBeenCalled();
  await fire('input', element => element.type === 'text', ' 校門 ');
  await submit();
  expect(received).toHaveBeenCalledWith('校門');
  expect(close).toHaveBeenCalledOnce();
});

it('offers manual entry before retrying an unavailable camera and submits the code', async () => {
  camera.start.mockRejectedValueOnce(new Error('NotFoundError'));
  const received = vi.fn();
  const close = vi.fn();
  await act(async () => root.render(createElement(QrScannerModal, { open: true, onClose: close, onScan: received })));
  await advance(200);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).toMatch(/找不到相機.*手動輸入.*送出.*重試相機/);
  await fire('input', element => element.type === 'text', ` ${SEED_ROOM_CODE} `);
  await submit();
  expect(received).toHaveBeenCalledWith(SEED_ROOM_CODE);
  expect(close).toHaveBeenCalledOnce();
});

it.each([['NotAllowedError', '相機權限未開啟'], ['NotFoundError', '找不到相機']])('recovers from %s by decoding an image', async (reason, message) => {
  camera.start.mockRejectedValueOnce(new Error(reason));
  camera.scanFile.mockResolvedValueOnce(SEED_ROOM_CODE);
  const received = vi.fn();
  await act(async () => root.render(createElement(QrScannerModal, { open: true, onClose: vi.fn(), onScan: received })));
  await advance(200);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(container.text).toContain(message);
  expect(container.text).toContain('關閉');
  expect(container.text).toContain('手動輸入');
  const input = container.find(element => element.type === 'file');
  if (!input) throw new Error('Missing file input');
  const file = new File([], 'room.png', { type: 'image/png' });
  Object.assign(input, { files: [file] });
  await fire('change', element => element === input);
  await advance(0);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(camera.scanFile).toHaveBeenCalledWith(file, false);
  expect(received).toHaveBeenCalledWith(SEED_ROOM_CODE);
});

it('keeps one host subscription, skips matrix work on clock ticks and coalesces 50 changes', async () => {
  await backend.signInHostWithEmail('', '');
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
  await backend.signInHostWithEmail('', '');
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

it('does not stack projector requests behind a slow response', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  let finish!: () => void;
  const read = vi.spyOn(backend, 'getProjectorState').mockResolvedValue(state)
    .mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(state); }));
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  await advance(12000);
  expect(read).toHaveBeenCalledOnce();
  await act(async () => finish());
  await advance(3000);
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => root.render(null));
  await advance(6000);
  expect(read).toHaveBeenCalledTimes(2);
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

it('投影統計涵蓋第十一隊，逐關排除重複、未通關和已離場的紀錄', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const stage = state.room.blueprintSnapshot.stages[0];
  const first = state.leaderboard[0];
  state.leaderboard = Array.from({ length: 11 }, (_, index) => ({
    ...first, participantId: `隊伍${index}`, name: `參賽隊伍${index}`,
    clearedCount: index === 0 ? 4 : 1, isCompleted: index === 0,
  }));
  const row = { ...state.progress[0], stageId: stage.id };
  state.progress = state.leaderboard.slice(1).map(entry => ({ ...row, participantId: entry.participantId, status: 'CLEARED' }));
  state.progress.push(state.progress[0], { ...row, participantId: '已離場', status: 'CLEARED' },
    { ...row, participantId: '隊伍1', stageId: state.room.blueprintSnapshot.stages[1].id, status: 'NAVIGATING' });
  vi.spyOn(backend, 'getProjectorState').mockResolvedValue(state);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  expect(container.text).toContain('參賽隊伍9');
  expect(container.text).not.toContain('參賽隊伍10');
  const summary = container.find(labelled('隊伍進度'));
  expect(summary?.text).toContain('隊伍進度32%徽章 14/44完賽 1/11 隊');
  expect(summary?.text).toContain(`${stage.title}11/11 隊`);
  expect(summary?.text).toContain(`${state.room.blueprintSnapshot.stages[1].title}1/11 隊`);
});

it('投影空班等候加入，沒有廣播時不留廣播列', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  vi.spyOn(backend, 'getProjectorState').mockResolvedValue({ ...state, players: [], leaderboard: [], broadcasts: [] });
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  expect(container.find(labelled('隊伍進度'))?.text).toBe('隊伍進度0%等待隊伍加入');
  expect(container.find(labelled('全場廣播'))).toBeUndefined();
  expect(container.text).not.toMatch(/全員完賽|NaN|Infinity/);
});

it('投影廣播依發送時間退場，輪詢不重播舊訊息或延長時限', async () => {
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const message = { ...state.broadcasts[0], createdAt: new Date(Date.now() - 30_000).toISOString() };
  const read = vi.spyOn(backend, 'getProjectorState').mockResolvedValue({ ...state, broadcasts: [message] });
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  const broadcast = () => container.find(labelled('全場廣播'))?.text;
  expect(broadcast()).toBeUndefined();
  read.mockResolvedValue({ ...state, broadcasts: [{ ...message, id: 'new', content: '集合', createdAt: new Date().toISOString() }] });
  await advance(3000);
  expect(broadcast()).toBe('集合');
  await advance(26_999);
  expect(broadcast()).toBe('集合');
  await advance(1);
  expect(broadcast()).toBeUndefined();
  await advance(3000);
  expect(broadcast()).toBeUndefined();
});

it('投影廣播每兩行換頁，輪詢不打斷輪播，換新訊息與轉向時回到第一頁', async () => {
  let measure!: (lines: number) => void;
  vi.stubGlobal('getComputedStyle', () => ({ lineHeight: '28px' }));
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: { contentRect: { height: number } }[]) => void) {
      measure = lines => callback([{ contentRect: { height: lines * 28 } }]);
    }
    observe() {}
    disconnect() {}
  });
  const state = await backend.getHostConsoleState(SEED_ROOM_ID);
  const content = '集合\n地點\n時間\n路線\n注意事項';
  const message = { ...state.broadcasts[0], content, createdAt: new Date().toISOString() };
  const read = vi.spyOn(backend, 'getProjectorState').mockResolvedValue({ ...state, broadcasts: [message] });
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [`/${SEED_ROOM_CODE}`] },
    createElement(Routes, null, createElement(Route, { path: '/:roomCode', element: createElement(ProjectorPage) })))));
  const broadcast = () => container.find(labelled('全場廣播'))?.text;
  act(() => measure(5));
  expect(broadcast()).toBe(`${content}1/3`);
  await advance(6000);
  expect(broadcast()).toBe(`${content}2/3`);
  await advance(6000);
  expect(broadcast()).toBe(`${content}3/3`);
  await advance(6000);
  expect(broadcast()).toBe(`${content}1/3`);
  read.mockResolvedValue({ ...state, broadcasts: [{ ...message, id: 'repeat', createdAt: new Date().toISOString() }] });
  await advance(3000);
  act(() => measure(5));
  await advance(11000);
  act(() => measure(6));
  await advance(5000);
  expect(broadcast()).toBe(`${content}1/3`);
  act(() => measure(4));
  expect(broadcast()).toBe(`${content}1/2`);
  await advance(6000);
  expect(broadcast()).toBe(`${content}2/2`);
  read.mockResolvedValue({ ...state, broadcasts: [{ ...message, id: 'new', content: '集合', createdAt: new Date().toISOString() }] });
  await advance(3000);
  act(() => measure(2));
  await advance(12000);
  expect(broadcast()).toBe('集合');
  read.mockResolvedValue({ ...state, broadcasts: [{ ...message, id: 'long', createdAt: new Date().toISOString() }] });
  await advance(3000);
  act(() => measure(12));
  await advance(30_000);
  expect(broadcast()).toBe(`${content}6/6`);
  await advance(6000);
  expect(broadcast()).toBeUndefined();
});
