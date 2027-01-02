import { useLayoutEffect, useRef, useState } from 'react';
import { Megaphone } from 'lucide-react';

export function ProjectorBroadcast({ content }: { content: string }) {
  const text = useRef<HTMLParagraphElement>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(0);

  useLayoutEffect(() => {
    const element = text.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const observer = new ResizeObserver(([entry]) => {
      clearInterval(timer);
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      const lines = Math.round(entry.contentRect.height / lineHeight);
      const count = Math.max(1, Math.ceil(lines / 2));
      setPages(count);
      setPage(0);
      if (count > 1) timer = setInterval(() => setPage(current => (current + 1) % count), 6000);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearInterval(timer);
    };
  }, [content]);

  return <div className="projection-broadcast" role="status" aria-label="全場廣播">
    <Megaphone aria-hidden="true" />
    <div className="broadcast-window">
      <p ref={text} style={{ transform: `translateY(-${page * 2}lh)` }}>{content}</p>
    </div>
    {pages > 1 && <span aria-hidden="true" data-size={`${pages}/${pages}`}>{page + 1}/{pages}</span>}
  </div>;
}
