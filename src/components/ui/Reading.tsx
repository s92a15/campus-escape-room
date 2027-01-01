import { createContext, Fragment, memo, useContext, useEffect, useState, type ReactNode } from 'react';
import './reading.css';

type Dictionary = typeof import('../../lib/zhuyinFont');
const ReadingContext = createContext<Dictionary | null>(null);
const Controls = createContext<{ enabled: boolean; toggle: () => void } | null>(null);

function savedPreference(preference: string) {
  try { return localStorage.getItem(preference) === 'on'; }
  catch { return false; }
}

export function ReadingProvider({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const preference = preview ? 'campus-quest-preview-zhuyin' : 'campus-quest-zhuyin';
  const [enabled, setEnabled] = useState(() => savedPreference(preference));
  const [dictionary, setDictionary] = useState<Dictionary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled || dictionary) return;
    let cancelled = false;
    const worker = import.meta.env.PROD && navigator.serviceWorker;
    const uncontrolled = worker && !worker.controller;
    void import('../../lib/zhuyinFont').then(async loaded => {
      if (cancelled) return;
      await loaded.loadFont();
      if (worker && uncontrolled) {
        void worker.ready.then(registration => registration.active?.postMessage({ type: 'zhuyin' }));
      }
      if (!cancelled) setDictionary(loaded);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [enabled, dictionary]);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    setFailed(false);
    try { localStorage.setItem(preference, next ? 'on' : 'off'); } catch {}
  };

  return <Controls.Provider value={{ enabled, toggle }}>
    <ReadingContext.Provider value={enabled ? dictionary : null}>
      <div className={enabled && dictionary ? 'reading-scope zhuyin-on' : 'reading-scope'}>
        {failed && <div className="reading-error" role="alert">注音字型載入失敗，暫用一般字型。請連線後重新開啟。<button type="button" onClick={toggle}>先關閉注音</button></div>}
        {children}
      </div>
    </ReadingContext.Provider>
  </Controls.Provider>;
}

export function useReading() {
  return useContext(ReadingContext) !== null;
}

export function ZhuyinButton({ compact = false }: { compact?: boolean }) {
  const controls = useContext(Controls);
  if (!controls) return null;
  const label = `注音：${controls.enabled ? '開' : '關'}`;
  return <button type="button" className={`zhuyin-button ${compact ? '' : 'btn-outline'}`}
    aria-label={label} aria-pressed={controls.enabled} onClick={controls.toggle}>
    <Reading>{compact ? label.replace('：', '') : label}</Reading>
  </button>;
}

type TextPart = string | number | false | null | undefined;

export { Reading as ReadingName };

export function Reading({ children }: { children: TextPart | TextPart[] }) {
  const dictionary = useContext(ReadingContext);
  if (!dictionary || children === false || children == null) return children;
  const text = Array.isArray(children) ? children.filter(part => part !== false).join('') : String(children ?? '');
  return <AnnotatedText text={text} dictionary={dictionary}/>;
}

const words = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-Hant', { granularity: 'word' }) : null;

function titleBreaks(text: string) {
  const breaks = new Set([0]);
  let offset = 0;
  const parts = text.split(/(第[零〇一二三四五六七八九十百千萬兩\d０-９]+[輪關回屆章場集])/u);
  for (const [index, part] of parts.entries()) {
    if (index % 2 === 1) {
      breaks.add(offset);
    } else if (words) {
      for (const word of words.segment(part)) {
        if (word.isWordLike) breaks.add(offset + word.index);
      }
    } else {
      for (const character of part.matchAll(/\p{Unified_Ideograph}/gu)) breaks.add(offset + character.index);
    }
    offset += part.length;
  }
  return breaks;
}

export const ReadingTitle = memo(function ReadingTitle({ children }: { children: string }) {
  const dictionary = useContext(ReadingContext);
  const breaks = titleBreaks(children);
  if (dictionary) return <AnnotatedText text={children} dictionary={dictionary} breaks={breaks}/>;
  const offsets = Array.from(breaks);
  return <span className="reading-title">{offsets.map((start, index) =>
    <Fragment key={start}>{start > 0 && <wbr/>}{children.slice(start, offsets[index + 1])}</Fragment>)}</span>;
});

const AnnotatedText = memo(function AnnotatedText({ text, dictionary, breaks }: { text: string; dictionary: Dictionary; breaks?: ReadonlySet<number> }) {
  if (!breaks && !/\p{Unified_Ideograph}/u.test(text)) return text;
  return <bdi className={breaks ? 'reading reading-title' : 'reading'}>{dictionary.glyphRuns(text, breaks).map(({ text: run, feature, breakBefore }, index) =>
    <Fragment key={index}>{breakBefore && <wbr/>}{feature === 'base' ? run
      : feature === 'plain' ? <span className="reading-plain">{run}</span>
      : <bdi style={{ fontFeatureSettings: `"${feature}"` }}>{run}</bdi>}</Fragment>
  )}</bdi>;
});
