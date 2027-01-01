import { useEffect, useState } from 'react';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { HostLoading } from '../../components/ui/HostLoading';
import { GameBackdrop } from '../player/GameBackdrop';
import { useParams } from 'react-router-dom';
import { Clock, MapPin, Megaphone } from 'lucide-react';
import { backend } from '../../services/backend';
import { errorMessage } from '../../lib/useAction';
import { applyTheme, themeArt } from '../../themes/themes';
import { RoomCountdown, isEnded } from '../../components/ui/RoomCountdown';
import { Standings } from '../../components/ui/Standings';
import type { HostConsoleState } from '../../types/domain';
import { roomJoinUrl } from '../../lib/joinForm';
import { formatDurationMs } from '../../lib/gameLogic';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';

export function ProjectorPage() {
  const { roomCode } = useParams();
  const [state, setState] = useState<HostConsoleState | null>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!roomCode) return;
    let stopped = false;
    let poll: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const next = await backend.getProjectorState(roomCode);
        if (stopped) return;
        setError('');
        setState(next);
        if (next) applyTheme(next.room.blueprintSnapshot.themeId);
      } catch (failure) {
        if (!stopped) setError(errorMessage(failure));
      }
      if (!stopped) poll = setTimeout(refresh, 3000);
    };
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(poll);
    };
  }, [roomCode]);

  if (state === undefined && !error) return <HostLoading page="projector"/>;
  if (!state) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-xl text-[var(--ink-muted)]">
        {error || `找不到場次 ${roomCode}，請確認房間代碼。`}
      </div>
    );
  }

  const { room, leaderboard, broadcasts, players } = state;
  const ended = isEnded(room);
  const completed = leaderboard.length > 0 && leaderboard.every(entry => entry.isCompleted);
  const canJoin = room.status === 'WAITING' || room.allowLateJoin;

  return (
    <div className="projection min-h-dvh flex flex-col p-4 lg:p-10 gap-6">
      <GameBackdrop theme={room.blueprintSnapshot.themeId} />
      {error && <p role="alert">同步失敗，正在重試：{error}</p>}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-strong)] pb-5">
        {room.blueprintSnapshot.themeId !== 'campus' && <img className="projection-art" src={themeArt[room.blueprintSnapshot.themeId]} alt=""/>}
        <div>
          <h1 className="text-3xl lg:text-4xl font-bold">{room.blueprintSnapshot.title}</h1>
          <p className="text-lg text-[var(--ink-muted)] mt-1">
            {ended ? '已結束 · ' : room.status === 'PAUSED' ? '已暫停 · ' : ''}房間代碼 <span className="font-mono-code font-bold text-[var(--ink)]">{room.roomCode}</span> · 已加入{' '}
            {players.filter((p) => !p.isKicked).length} 人
          </p>
        </div>
        <div className="clock-plaque">
          <Clock size={32} className="text-[var(--primary)]" />
          <div>
            <p className="text-sm">{completed ? '全員完賽耗時' : ended ? '結束時剩餘' : '剩餘時間'}</p>
            <span className="text-4xl lg:text-5xl font-bold font-mono-code">
              {completed ? formatDurationMs(Math.max(...leaderboard.map(entry => entry.effectiveElapsedMs))) : <RoomCountdown room={room} />}
            </span>
          </div>
          <FullscreenButton compact />
        </div>
      </header>

      {!ended && broadcasts[0] && (
        <div className="px-5 py-3 rounded-[var(--radius-md)] bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--border)] flex items-center gap-3 text-xl font-semibold">
          <Megaphone size={24} className="shrink-0" />
          <span>{broadcasts[0].content}</span>
        </div>
      )}

      <main className={`grid gap-6 items-start ${ended ? 'final-board' : ''}`}>
        {!ended && <section className="qr-sign surface-panel p-6 flex flex-col items-center text-center gap-4">
          <p className="text-xl font-bold flex items-center gap-2"><MapPin/>{canJoin ? '掃描加入或接續遊戲' : '僅限原玩家掃碼接續'}</p>
          <QrCodeCanvas value={roomJoinUrl(room.roomCode)} size={512} />
          <p className="text-4xl font-bold font-mono-code tracking-widest">{room.roomCode}</p>
        </section>}
        <div className="surface-panel min-w-0 p-4 lg:p-7"><Standings entries={leaderboard.slice(0, 10)} podium final={ended || completed} /></div>
      </main>
    </div>
  );
}
