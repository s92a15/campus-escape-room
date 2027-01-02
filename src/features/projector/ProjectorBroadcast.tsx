import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { remainingBroadcastMs } from '../../lib/gameLogic';
import type { BroadcastMessage } from '../../types/domain';

const pageDurationMs = 6000;

export function ProjectorBroadcast({ message }: { message: BroadcastMessage }) {
  const text = useRef<HTMLParagraphElement>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(0);
  const [openedAt] = useState(Date.now);
  const remainingMs = remainingBroadcastMs(message, openedAt);
  const [expired, setExpired] = useState(remainingMs === 0);

  useEffect(() => {
    if (expired) return;
    const firstRoundMs = pages > 1 ? pages * pageDurationMs : 0;
    const deadline = openedAt + Math.max(remainingMs, firstRoundMs);
    const timer = setTimeout(() => setExpired(true), deadline - Date.now());
    return () => clearTimeout(timer);
  }, [expired, openedAt, remainingMs, pages]);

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
      if (count > 1) timer = setInterval(() => setPage(current => (current + 1) % count), pageDurationMs);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearInterval(timer);
    };
  }, [message.content, expired]);

  if (expired) return null;
  return <div className="projection-broadcast" role="status" aria-label="全場廣播">
    <Megaphone aria-hidden="true" />
    <div className="broadcast-window">
      <p ref={text} style={{ transform: `translateY(-${page * 2}lh)` }}>{message.content}</p>
    </div>
    {pages > 1 && <span aria-hidden="true" data-size={`${pages}/${pages}`}>{page + 1}/{pages}</span>}
  </div>;
}
