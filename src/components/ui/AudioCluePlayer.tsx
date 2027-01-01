import { ReadingTitle } from './Reading';
import { useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDurationMs } from '../../lib/gameLogic';

interface AudioCluePlayerProps {
  src: string;
  title: string;
}

export function AudioCluePlayer({ src, title }: AudioCluePlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  return (
    <div className="flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)]">
      <audio
        ref={audioRef}
        src={src}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime || 0)}
        onEnded={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? '暫停音檔' : '播放音檔'}
        className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-[var(--primary)] text-[var(--primary-ink)] cursor-pointer"
      >
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-medium min-w-0"><ReadingTitle>{title}</ReadingTitle></span>
          <span className="font-mono-code text-xs text-[var(--ink-muted)] shrink-0">
            {formatDurationMs(current * 1000)} / {formatDurationMs(duration * 1000)}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 rounded-full bg-[var(--border)] overflow-hidden">
          <div
            className="h-full bg-[var(--primary)]"
            style={{ width: duration > 0 ? `${(current / duration) * 100}%` : '0%' }}
          />
        </div>
      </div>
    </div>
  );
}
