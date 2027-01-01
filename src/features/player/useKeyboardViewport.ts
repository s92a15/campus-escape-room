import { useEffect, useState } from 'react';

export function useKeyboardViewport() {
  const [bounds, setBounds] = useState<{ height: number; top: number }>();
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const resized = viewport.scale === 1 && window.innerHeight - viewport.height > 1;
      setBounds(resized ? { height: viewport.height, top: Math.max(0, viewport.offsetTop) } : undefined);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return bounds;
}
