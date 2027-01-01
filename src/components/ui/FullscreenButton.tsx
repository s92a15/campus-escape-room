import { useEffect, useState } from 'react';
import { Maximize, Minimize } from 'lucide-react';
import { Reading } from './Reading';

type FullscreenDocument = Document & {
  featurePolicy?: { allowsFeature: (feature: string) => boolean };
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

function fullscreenControls() {
  if (typeof document === 'undefined') return;
  const page: FullscreenDocument = document;
  if (page.featurePolicy?.allowsFeature('fullscreen') === false) return;
  const root: HTMLElement & { webkitRequestFullscreen?: () => void } = page.documentElement;
  if (page.fullscreenEnabled && typeof root?.requestFullscreen === 'function' && typeof page.exitFullscreen === 'function') {
    return {
      active: () => Boolean(page.fullscreenElement),
      enter: () => root.requestFullscreen(), exit: () => page.exitFullscreen(),
      change: 'fullscreenchange', error: 'fullscreenerror',
    };
  }
  if (page.webkitFullscreenEnabled && typeof root?.webkitRequestFullscreen === 'function' && typeof page.webkitExitFullscreen === 'function') {
    return {
      active: () => Boolean(page.webkitFullscreenElement),
      enter: root.webkitRequestFullscreen.bind(root), exit: page.webkitExitFullscreen.bind(page),
      change: 'webkitfullscreenchange', error: 'webkitfullscreenerror',
    };
  }
}

export function FullscreenButton({ compact = false }: { compact?: boolean }) {
  const [controls, setControls] = useState(fullscreenControls);
  const [active, setActive] = useState(() => controls?.active() ?? false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!controls) return;
    const sync = () => { setActive(controls.active()); setFailed(false); };
    const fail = () => setFailed(true);
    sync();
    document.addEventListener(controls.change, sync);
    document.addEventListener(controls.error, fail);
    return () => {
      document.removeEventListener(controls.change, sync);
      document.removeEventListener(controls.error, fail);
    };
  }, [controls]);
  useEffect(() => {
    if (!failed) return;
    const timer = window.setTimeout(() => setFailed(false), 3500);
    return () => window.clearTimeout(timer);
  }, [failed]);
  if (!controls) return null;
  const Icon = active ? Minimize : Maximize;
  const label = active ? '退出全螢幕' : '全螢幕';
  return <>
    <button type="button" className="fullscreen-button btn-outline" aria-label={label} title={label} aria-pressed={active}
      onClick={async () => {
        const exiting = controls.active();
        try { await (exiting ? controls.exit() : controls.enter()); }
        catch (error) {
          if (!exiting && error instanceof Error && ['NotSupportedError', 'TypeError'].includes(error.name)) setControls(undefined);
          else setFailed(true);
        }
      }}>
      <Icon size={19} aria-hidden="true"/>{!compact && <span><Reading>{label}</Reading></span>}
    </button>
    {failed && <span className="fullscreen-error" role="alert"><Reading>無法切換全螢幕，請檢查瀏覽器權限。</Reading></span>}
  </>;
}
