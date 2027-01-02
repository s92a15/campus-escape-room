import { useLayoutEffect, useRef } from 'react';
import { Reading, useReading } from '../../components/ui/Reading';

export function FittedStageTitle({ children }: { children: string }) {
  const reading = useReading();
  const label = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const text = label.current;
    const box = text?.parentElement;
    if (!text || !box) return;
    const fit = () => {
      text.style.removeProperty('font-size');
      const style = getComputedStyle(box);
      const available = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const width = text.offsetWidth;
      if (available > 1 && width > available) {
        text.style.fontSize = `${parseFloat(style.fontSize) * (available - 1) / width}px`;
      }
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    if (observer) observer.observe(box.parentElement ?? box);
    else window.addEventListener('resize', fit);
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [children, reading]);
  return <span className="stage-title-text" ref={label}><Reading>{children}</Reading></span>;
}
