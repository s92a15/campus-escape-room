import { Flag } from 'lucide-react';
import type { HostConsoleState } from '../../types/domain';

export function ClassProgress({ state, finished }: { state: HostConsoleState; finished: number }) {
  const { room, leaderboard, progress } = state;
  const team = room.playMode === 'TEAM';
  const heading = team ? '隊伍進度' : '玩家進度';
  const unit = team ? '隊' : '人';
  const total = leaderboard.length;
  const required = leaderboard.reduce((sum, entry) => sum + entry.totalRequired, 0);
  const cleared = leaderboard.reduce((sum, entry) => sum + entry.clearedCount, 0);
  const percent = required ? Math.round(100 * cleared / required) : 0;
  const playing = new Set(leaderboard.filter(entry => !entry.isCompleted).map(entry => entry.participantId));
  const stages = room.blueprintSnapshot.stages;
  const passed = new Map(stages.map(stage => [stage.id, new Set<string>()]));
  for (const row of progress) {
    if (row.status === 'CLEARED' && playing.has(row.participantId)) passed.get(row.stageId)?.add(row.participantId);
  }

  return <section className="class-progress surface-panel" aria-label={heading}>
    <h2><Flag aria-hidden="true"/>{heading}<strong>{percent}%</strong></h2>
    {total === 0 ? <p className="empty-note">等待{team ? '隊伍' : '玩家'}加入</p> : <>
      <div className="class-totals">
        <span>徽章 <b>{cleared}/{required}</b></span>
        <span>完賽 <b>{finished}/{total}</b> {unit}</span>
      </div>
      <ol aria-label="各關通關進度">
        {stages.map(stage => {
          const count = finished + (passed.get(stage.id)?.size ?? 0);
          return <li key={stage.id}>
            <span title={stage.title}>{stage.title}</span>
            <b>{count}/{total} {unit}</b>
            <progress aria-label={`${stage.title}通關${unit}數`} value={count} max={total} />
          </li>;
        })}
      </ol>
    </>}
  </section>;
}
