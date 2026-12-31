import { memo, useEffect, useState } from 'react';
import { computeRemainingSeconds, formatDurationMs } from '../../lib/gameLogic';
import type { RoomSession } from '../../types/domain';

export const RoomCountdown = memo(function RoomCountdown({ room }: { room: RoomSession }) {
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  return formatDurationMs(computeRemainingSeconds(room, nowMs) * 1000);
});
