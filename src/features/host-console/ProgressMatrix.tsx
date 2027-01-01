import { memo, useCallback, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDurationMs } from '../../lib/gameLogic';
import { roomJoinUrl } from '../../lib/joinForm';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';
import { isEnded } from '../../components/ui/RoomCountdown';
import type { HostConsoleState } from '../../types/domain';
import type { useHostProgress } from './useHostProgress';

interface ProgressMatrixProps {
  state: HostConsoleState;
  progress: ReturnType<typeof useHostProgress>;
  selectedId?: string;
  onSelect: (id: string) => void;
}

export const ProgressMatrix = memo(function ProgressMatrix({ state, progress, selectedId, onSelect }: ProgressMatrixProps) {
  const [filter, setFilter] = useState<'all' | 'stuck' | 'done'>('all');
  const [overflowing, setOverflowing] = useState(false);
  const matrix = useRef<HTMLDivElement | null>(null);
  const observeWidth = useCallback((frame: HTMLDivElement | null) => {
    matrix.current = frame;
    if (!frame || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setOverflowing(frame.scrollWidth > frame.clientWidth));
    observer.observe(frame);
    observer.observe(frame.children[0]);
    return () => observer.disconnect();
  }, []);
  const { leaderboard } = state;
  const team = state.room.playMode === 'TEAM';
  const ended = isEnded(state.room);
  const stages = state.room.blueprintSnapshot.stages;
  const lastSync = new Map<string, number>();
  for (const player of state.players) {
    if (player.isKicked) continue;
    const participant = player.teamId ?? player.id;
    lastSync.set(participant, Math.max(lastSync.get(participant) ?? 0, Date.parse(player.lastSeenAt)));
  }
  const { byParticipant, stuckParticipants, stuckStages, stuckCount, doneCount } = progress;
  const empty = !leaderboard.length || (!ended && (filter === 'done' && !doneCount || filter === 'stuck' && !stuckCount));

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="field-heading">{ended ? '最終關卡紀錄' : team ? '各隊進度' : '玩家進度'}</h2>
        {!empty && overflowing && <div className="flex gap-1">
          <button className="btn-outline" type="button" aria-label="前一組關卡" onClick={() => matrix.current?.scrollBy({ left: -200 })}><ChevronLeft size={18}/></button>
          <button className="btn-outline" type="button" aria-label="下一組關卡" onClick={() => matrix.current?.scrollBy({ left: 200 })}><ChevronRight size={18}/></button>
        </div>}
        {!ended && <div className="progress-filters flex gap-1.5">
          {[
            { id: 'all' as const, label: '全部' },
            { id: 'stuck' as const, label: `卡關預警 (${stuckCount})` },
            { id: 'done' as const, label: `已完賽 (${doneCount})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-sm font-medium rounded-[var(--radius-sm)] border cursor-pointer ${
                filter === f.id
                  ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                  : 'bg-[var(--surface)] border-[var(--border-strong)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>}
      </div>

      {empty ? (
        <p className="empty-note">{leaderboard.length ? '沒有符合的紀錄。' : ended ? '本場沒有參賽紀錄。' : `等待${team ? '隊伍' : '玩家'}加入`}</p>
      ) : <div ref={observeWidth} className="progress-matrix matrix-table-wrapper" tabIndex={0} role="region"
        aria-label="關卡進度矩陣">
        <table className="matrix-table">
          <thead>
            <tr>
              <th>名稱</th>
              <th>積分</th>
              <th>有效耗時</th>
              {stages.map((s, idx) => (
                <th key={s.id}>{s.isFinalStage ? '最終壓軸' : `第 ${idx + 1} 關`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {leaderboard.map((entry, rank) => {
              if (!ended && filter === 'done' && !entry.isCompleted) return null;
              if (!ended && filter === 'stuck' && !stuckParticipants.has(entry.participantId)) return null;
              const selected = entry.participantId === selectedId;
              const seen = lastSync.get(entry.participantId);
              const seconds = seen ? Math.floor((Date.now() - seen) / 1000) : 0;
              return (
                <tr
                  key={entry.participantId}
                  className={ended ? '' : `cursor-pointer ${selected ? 'is-selected' : ''}`}
                  onClick={ended ? undefined : () => onSelect(entry.participantId)}
                >
                  <th data-place={rank + 1}>
                    {ended ? <><b className="rank-medal">{rank + 1}</b> {entry.name}</> : <button type="button" aria-controls="rescue-panel" aria-pressed={selected}>
                      <b className="rank-medal">{rank + 1}</b>{entry.name}<span className="rescue-label">救援</span>
                    </button>}
                    {!ended && seconds > 75 && <small className="block text-[var(--warning)]">離線 · {Math.floor(seconds / 60)} 分鐘未同步</small>}
                  </th>
                  <td data-label="積分" className="font-mono-code font-bold">{entry.totalScore}</td>
                  <td data-label="有效耗時" className="font-mono-code">{formatDurationMs(entry.effectiveElapsedMs)}</td>
                  {stages.map((s, idx) => {
                    const pr = byParticipant.get(entry.participantId)?.get(s.id);
                    const stuck = pr && stuckStages.has(pr);
                    const label = !pr
                      ? '未開始'
                      : pr.status === 'CLEARED'
                      ? '已過關'
                      : pr.status === 'SOLVING'
                      ? stuck
                        ? '解題中·卡關'
                        : '解題中'
                      : pr.helpRequested ? '請求解鎖' : '前往中';
                    const cls =
                      pr?.status === 'CLEARED'
                        ? 'bg-[var(--success-bg)] text-[var(--success)]'
                        : stuck
                        ? 'bg-[var(--danger-bg)] text-[var(--danger)] font-bold'
                        : pr?.status === 'NAVIGATING' || pr?.status === 'SOLVING'
                        ? 'bg-[var(--warning-bg)] text-[var(--warning)]'
                        : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]';
                    return (
                      <td key={s.id} data-label={s.isFinalStage ? '最終壓軸' : `第 ${idx + 1} 關`}>
                        <span className={`px-2 py-0.5 rounded-[var(--radius-sm)] ${cls}`}>{label}</span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>}
      {!ended && <div className="desk-invite">
        <div>
          <QrCodeCanvas value={roomJoinUrl(state.room.roomCode)} size={384}/>
          <p>{state.room.status === 'WAITING' || state.room.allowLateJoin ? '掃描加入或接續遊戲' : '僅限原玩家掃碼接續'}
            <strong className="font-mono-code">{state.room.roomCode}</strong>
          </p>
        </div>
      </div>}
    </div>
  );
});
