import type { PlayerSession } from '../../types/domain';

const latest = 'campus_escape_player_session';
const keyFor = (roomId: string) => `${latest}:${roomId}`;

export function savePlayerSession(session: PlayerSession) {
  const payload = JSON.stringify(session);
  localStorage.setItem(keyFor(session.roomId), payload);
  localStorage.setItem(latest, payload);
}

export function loadPlayerSession(roomId?: string): PlayerSession | null {
  try {
    const raw = (roomId && localStorage.getItem(keyFor(roomId))) || localStorage.getItem(latest);
    const value: unknown = raw && JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('roomId' in value) || typeof value.roomId !== 'string' ||
        !('sessionToken' in value) || typeof value.sessionToken !== 'string' || !value.sessionToken ||
        !('playerId' in value) || typeof value.playerId !== 'string' || (roomId && value.roomId !== roomId)) return null;
    return { roomId: value.roomId, playerId: value.playerId, sessionToken: value.sessionToken };
  } catch {
    return null;
  }
}

export function clearPlayerSession(session: PlayerSession) {
  if (loadPlayerSession(session.roomId)?.sessionToken === session.sessionToken) localStorage.removeItem(keyFor(session.roomId));
  if (loadPlayerSession()?.sessionToken === session.sessionToken) localStorage.removeItem(latest);
}
