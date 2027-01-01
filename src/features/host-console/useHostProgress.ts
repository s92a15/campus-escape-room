import { useEffect, useMemo, useState } from 'react';
import { isEnded } from '../../components/ui/RoomCountdown';
import type { HostConsoleState, StageProgress } from '../../types/domain';

export function useHostProgress(state: HostConsoleState | null) {
  const [revision, setRevision] = useState(0);
  const summary = useMemo(() => {
    const byParticipant = new Map<string, Map<string, StageProgress>>();
    const stuckParticipants = new Set<string>();
    const stuckStages = new Set<StageProgress>();
    const now = Date.now();
    const threshold = (state?.room.blueprintSnapshot.antiCheatConfig.stuckAlertMinutes ?? 0) * 60000;
    let nextAlert = Infinity;
    for (const progress of state?.progress ?? []) {
      const { participantId, stageId, arrivedAt, startedNavigatingAt, status } = progress;
      const stages = byParticipant.get(participantId) ?? new Map<string, StageProgress>();
      stages.set(stageId, progress);
      byParticipant.set(participantId, stages);
      const start = arrivedAt ?? startedNavigatingAt;
      if (!start || status === 'CLEARED' || (state && isEnded(state.room))) continue;
      const deadline = Date.parse(start) + threshold;
      if (deadline <= now) {
        stuckParticipants.add(participantId);
        stuckStages.add(progress);
      } else if (deadline < nextAlert) nextAlert = deadline;
    }
    const stuckCount = state?.leaderboard.filter(entry => stuckParticipants.has(entry.participantId)).length ?? 0;
    const doneCount = state?.leaderboard.filter(entry => entry.isCompleted).length ?? 0;
    return { byParticipant, stuckParticipants, stuckStages, nextAlert, stuckCount, doneCount };
  }, [state, revision]);

  useEffect(() => {
    if (!Number.isFinite(summary.nextAlert)) return;
    const delay = Math.min(2147483647, Math.max(0, summary.nextAlert - Date.now()));
    const timer = setTimeout(() => setRevision(value => value + 1), delay);
    return () => clearTimeout(timer);
  }, [summary]);
  return summary;
}
