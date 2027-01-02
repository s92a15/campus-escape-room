import { useEffect, useState } from 'react';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { HostLoading } from '../../components/ui/HostLoading';
import { GameBackdrop } from '../player/GameBackdrop';
import { useParams } from 'react-router-dom';
import { Clock, MapPin } from 'lucide-react';
import { backend } from '../../services/backend';
import { errorMessage } from '../../lib/useAction';
import { applyTheme, themeArt } from '../../themes/themes';
import { RoomCountdown, isEnded } from '../../components/ui/RoomCountdown';
import { Standings } from '../../components/ui/Standings';
import type { HostConsoleState } from '../../types/domain';
import { roomJoinUrl } from '../../lib/joinForm';
import { formatDurationMs } from '../../lib/gameLogic';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';
import { ClassProgress } from './ClassProgress';
import { ProjectorBroadcast } from './ProjectorBroadcast';
import './projector.css';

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
  const finished = leaderboard.filter(entry => entry.isCompleted).length;
  const completed = leaderboard.length > 0 && finished === leaderboard.length;
  const canJoin = room.status === 'WAITING' || room.allowLateJoin;
  const latest = broadcasts[0];

  return (
    <div className="projection">
      <GameBackdrop theme={room.blueprintSnapshot.themeId} />
      {!ended && latest && <ProjectorBroadcast key={latest.id} content={latest.content} />}
      {error && <p role="alert">同步失敗，正在重試：{error}</p>}
      <header>
        {room.blueprintSnapshot.themeId !== 'campus' && <img className="projection-art" src={themeArt[room.blueprintSnapshot.themeId]} alt=""/>}
        <div>
          <h1 title={room.blueprintSnapshot.title}>{room.blueprintSnapshot.title}</h1>
          <p className="text-[var(--ink-muted)]">
            {ended ? '已結束 · ' : room.status === 'PAUSED' ? '已暫停 · ' : ''}房間代碼 <span className="font-mono-code font-bold text-[var(--ink)]">{room.roomCode}</span> · 已加入{' '}
            {players.filter((p) => !p.isKicked).length} 人
          </p>
        </div>
        <div className="clock-plaque">
          <Clock size={32} className="text-[var(--primary)]" />
          <div>
            <p>{completed ? '全員完賽耗時' : ended ? '結束時剩餘' : '剩餘時間'}</p>
            <span className="font-bold font-mono-code">
              {completed ? formatDurationMs(Math.max(...leaderboard.map(entry => entry.effectiveElapsedMs))) : <RoomCountdown room={room} />}
            </span>
          </div>
          <FullscreenButton compact />
        </div>
      </header>

      <main className={ended ? 'final-board' : 'live-board'}>
        {!ended && <section className="qr-sign surface-panel">
          <p><MapPin aria-hidden="true"/>{canJoin ? '掃描加入或接續遊戲' : '僅限原玩家掃碼接續'}</p>
          <div className="qr-frame"><QrCodeCanvas value={roomJoinUrl(room.roomCode)} size={512} /></div>
          <p className="font-mono-code">{room.roomCode}</p>
        </section>}
        <div className="projection-ranking surface-panel"><Standings entries={leaderboard.slice(0, 10)} podium final={ended || completed} /></div>
        {!ended && <ClassProgress state={state} finished={finished} />}
      </main>
    </div>
  );
}
