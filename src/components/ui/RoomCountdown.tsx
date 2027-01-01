import { memo, useEffect, useMemo, useState } from 'react';
import { computeRemainingSeconds, formatDurationMs } from '../../lib/gameLogic';
import type { RoomSession } from '../../types/domain';

type ClockRoom = Pick<RoomSession, 'id' | 'startedAt' | 'endedAt' | 'pausedAt' | 'timeLimitSec' | 'totalPausedMs' | 'status'>;

export function isEnded(room: ClockRoom) {
  return room.status === 'ENDED' || room.status === 'ARCHIVED';
}

export function useRoomSeconds(room: ClockRoom, nowMs: number) {
  const ended = isEnded(room);
  const observedEnd = useMemo(() => ended ? nowMs : null, [ended, room.id, room.startedAt]);
  return computeRemainingSeconds(room, observedEnd ?? nowMs);
}

export const RoomCountdown = memo(function RoomCountdown({ room }: { room: RoomSession }) {
  const [nowMs, setNowMs] = useState(Date.now);
  const running = !isEnded(room) && Boolean(room.startedAt) && !room.pausedAt;
  useEffect(() => {
    if (!running) return;
    setNowMs(Date.now());
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);
  return formatDurationMs(useRoomSeconds(room, nowMs) * 1000);
});
