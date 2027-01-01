import { createContext, memo, useContext, useEffect, useState, type ReactNode } from 'react';
import './reading.css';

const preference = 'campus-quest-zhuyin';
type Dictionary = typeof import('../../lib/zhuyin');
const ReadingContext = createContext<Dictionary | null>(null);
const Controls = createContext<{ enabled: boolean; toggle: () => void } | null>(null);

function savedPreference() {
  try { return localStorage.getItem(preference) === 'on'; }
  catch { return false; }
}

export function ReadingProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(savedPreference);
  const [dictionary, setDictionary] = useState<Dictionary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled || dictionary) return;
    let cancelled = false;
    const worker = import.meta.env.PROD && navigator.serviceWorker;
    const uncontrolled = worker && !worker.controller;
    void import('../../lib/zhuyin').then(loaded => {
      if (cancelled) return;
      setDictionary(loaded);
      if (worker && uncontrolled) {
        void worker.ready.then(registration => registration.active?.postMessage({ type: 'zhuyin' }));
      }
    }, () => {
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
        {failed && <div className="reading-error" role="alert">注音尚未下載。請連線後重新開啟。<button type="button" onClick={toggle}>先關閉注音</button></div>}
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
    <Reading>{label}</Reading>
  </button>;
}

type TextPart = string | number | false | null | undefined;

export function Reading({ children }: { children: TextPart | TextPart[] }) {
  const dictionary = useContext(ReadingContext);
  if (!dictionary || children === false || children == null) return children;
  const text = Array.isArray(children) ? children.filter(part => part !== false).join('') : String(children ?? '');
  return <AnnotatedText text={text} dictionary={dictionary}/>;
}

const AnnotatedText = memo(function AnnotatedText({ text, dictionary }: { text: string; dictionary: Dictionary }) {
  if (!/\p{Unified_Ideograph}/u.test(text)) return text;
  return <bdi className="reading">{dictionary.annotate(text).map(({ character, reading }, index) => {
    if (!reading) return character;
    const neutral = reading.startsWith('˙');
    const tone = reading.match(/[ˊˇˋ]$/)?.[0];
    return <ruby key={index}>{character}<rt aria-hidden="true">
      {neutral && <bdi className="neutral">˙</bdi>}
      {reading.replace(/[˙ˊˇˋ]/, '')}
      {tone && <bdi>{tone}</bdi>}
    </rt></ruby>;
  })}</bdi>;
});
