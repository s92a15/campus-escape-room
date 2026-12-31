import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Clock, Megaphone, Trophy } from 'lucide-react';
import { backend } from '../../services/backend';
import { errorMessage } from '../../lib/useAction';
import { applyTheme } from '../../themes/themes';
import { RoomCountdown } from '../../components/ui/RoomCountdown';
import type { HostConsoleState } from '../../types/domain';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';

export function ProjectorPage() {
  const { roomCode } = useParams();
  const [state, setState] = useState<HostConsoleState | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!roomCode) return;
    try {
      const next = await backend.getProjectorState(roomCode);
      setError('');
      setState(next);
      if (next) applyTheme(next.room.blueprintSnapshot.themeId);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, [roomCode]);

  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 3000);
    return () => clearInterval(poll);
  }, [refresh]);

  if (!state) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-xl text-[var(--ink-muted)]">
        {error || `找不到場次 ${roomCode}，請確認房間代碼。`}
      </div>
    );
  }

  const { room, leaderboard, broadcasts, players } = state;
  const joinUrl = `${window.location.origin}${window.location.pathname}#/?room=${room.roomCode}`;

  return (
    <div className="min-h-dvh flex flex-col p-6 lg:p-10 gap-6">
      {error && <p role="alert">同步失敗，正在重試：{error}</p>}
      <header className="flex items-center justify-between gap-6 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-3xl lg:text-4xl font-bold">{room.blueprintSnapshot.title}</h1>
          <p className="text-lg text-[var(--ink-muted)] mt-1">
            房碼 <span className="font-mono-code font-bold text-[var(--ink)]">{room.roomCode}</span> · 已加入{' '}
            {players.filter((p) => !p.isKicked).length} 人
          </p>
        </div>
        <div className="flex items-center gap-3 px-5 py-3 rounded-[var(--radius-md)] bg-[var(--surface)] border-2 border-[var(--primary)]">
          <Clock size={32} className="text-[var(--primary)]" />
          <span className="text-4xl lg:text-5xl font-bold font-mono-code"><RoomCountdown room={room} /></span>
        </div>
      </header>

      {broadcasts[0] && (
        <div className="px-5 py-3 rounded-[var(--radius-md)] bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--border)] flex items-center gap-3 text-xl font-semibold">
          <Megaphone size={24} className="shrink-0" />
          <span>{broadcasts[0].content}</span>
        </div>
      )}

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-8 items-start">
        <section className="surface-panel p-6 flex flex-col items-center text-center gap-4">
          <p className="text-lg font-bold">掃描加入遊戲</p>
          <QrCodeCanvas value={joinUrl} size={240} />
          <p className="text-4xl font-bold font-mono-code tracking-widest">{room.roomCode}</p>
        </section>

        <section className="surface-panel p-6 flex flex-col gap-4">
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Trophy size={26} className="text-[var(--primary)]" />
            即時戰況排行榜
          </h2>
          <div className="flex flex-col gap-3">
            {leaderboard.slice(0, 10).map((entry, idx) => (
              <div
                key={entry.participantId}
                className="flex items-center justify-between gap-4 px-4 py-3 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] text-xl"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <span className="font-mono-code font-bold text-2xl w-10 text-[var(--primary)]">#{idx + 1}</span>
                  <span className="font-bold truncate">{entry.name}</span>
                </div>
                <div className="flex items-center gap-6 shrink-0 tabular-nums">
                  <span className="text-[var(--ink-muted)] text-base">
                    徽章 {entry.clearedCount}/{entry.totalRequired}
                  </span>
                  <span className="font-bold text-2xl">{entry.totalScore} 分</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
