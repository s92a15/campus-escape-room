import { useEffect, useRef } from 'react';
import type { ThemeId } from '../../types/domain';
import { effectsTier } from './effects';
import './scenery.css';

export function GameBackdrop({ theme, hero = false, flat = false }: { theme: ThemeId; hero?: boolean; flat?: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = layer.current;
    if (!frame || !window.matchMedia) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const visibility = () => { frame.toggleAttribute('data-hidden', document.hidden); };
    let stop: (() => void) | undefined;
    function update() {
      stop?.();
      const tier = effectsTier(navigator);
      if (!frame || flat || motion.matches || tier === 'paper' || !window.WebGL2RenderingContext || !window.ResizeObserver) return;
      const canvas = document.createElement('canvas');
      const low = tier === 'light';
      let scene: { dispose: () => void } | undefined;
      let cancelled = false;
      const fallback = () => {
        cancelled = true;
        canvas.removeEventListener('webglcontextlost', fallback);
        scene?.dispose();
        canvas.remove();
        frame.removeAttribute('data-live');
      };
      const init = async () => {
        if (document.hidden || cancelled) return;
        document.removeEventListener('visibilitychange', init);
        try {
          const context = canvas.getContext('webgl2', { antialias: !low, alpha: true, powerPreference: 'low-power' });
          if (!context) return;
          canvas.addEventListener('webglcontextlost', fallback);
          const { createVista } = await import('./map/scene');
          if (cancelled || context.isContextLost()) return;
          frame.append(canvas);
          scene = createVista({ frame, canvas, context, theme, hero, low, fallback, show: () => frame.setAttribute('data-live', '') });
        } catch { fallback(); }
      };
      const timer = window.setTimeout(() => {
        if (document.hidden) document.addEventListener('visibilitychange', init);
        else void init();
      }, 180);
      stop = () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', init);
        fallback();
      };
    }
    visibility();
    update();
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', update);
    return () => {
      stop?.();
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', update);
    };
  }, [theme, hero, flat]);
  return <div ref={layer} className="game-backdrop" aria-hidden="true"/>;
}
