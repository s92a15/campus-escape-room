import type { BackendAdapter, JoinRoomParams } from '../types/domain';

export type RoomInfo = NonNullable<Awaited<ReturnType<BackendAdapter['peekRoomInfo']>>>;
export const roomCodeError = '房間代碼須為 6 碼英文字母或數字。';
export const playerNameLimit = 20;

export function cleanRoomCode(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
}

export function limitPlayerName(value: string) {
  return Array.from(value).slice(0, playerNameLimit).join('');
}

export function roomJoinUrl(roomCode: string) {
  return `${window.location.origin}${window.location.pathname}#/?room=${encodeURIComponent(roomCode)}`;
}

export function isRoomCode(value: string) {
  return /^[A-Z0-9]{6}$/.test(value);
}

export function scannedRoomCode(text: string) {
  const code = text.trim().toUpperCase();
  if (isRoomCode(code)) return code;
  try {
    const url = new URL(text);
    const hashParams = new URLSearchParams(url.hash.split('?')[1]);
    const param = (url.searchParams.get('room') ?? hashParams.get('room'))?.trim().toUpperCase();
    return param && isRoomCode(param) ? param : null;
  } catch {
    return null;
  }
}

export function playerNameError(name: string) {
  if (!name.trim()) return '請輸入你的冒險暱稱。';
  if (Array.from(name.trim()).length > playerNameLimit) return `冒險暱稱最多 ${playerNameLimit} 個字。`;
}

export function playerDetails(input: JoinRoomParams) {
  const error = playerNameError(input.displayName);
  if (error) throw new Error(error);
  return { displayName: input.displayName.trim() };
}

export function teamChoiceError(room: RoomInfo | null, teamId?: string, newTeamName?: string) {
  if (room?.playMode !== 'TEAM' || room.teamRule === 'HOST_RANDOM') return;
  if (room.teamRule === 'PLAYER_CREATE' && newTeamName?.trim()) return;
  if (!teamId || !room.teams.some(team => team.id === teamId)) {
    return room.teamRule === 'PLAYER_CREATE' ? '請選擇小隊或輸入新隊名。' : '請選擇本場次的小隊。';
  }
}

export function prepareJoin(input: JoinRoomParams, room: RoomInfo | null): JoinRoomParams {
  const roomCode = input.roomCode.trim().toUpperCase();
  if (!isRoomCode(roomCode)) throw new Error(roomCodeError);
  if (!room || room.roomCode !== roomCode) throw new Error('尚未取得此房間的資料，請確認房碼。');
  if (room.status === 'ENDED' || room.status === 'ARCHIVED') throw new Error('此場次已結束。');
  if (room.status !== 'WAITING' && !room.allowLateJoin) throw new Error('本場次已開賽，不開放遲到加入。');
  const params = { roomCode, ...playerDetails(input) };
  if (room.playMode !== 'TEAM' || room.teamRule === 'HOST_RANDOM') return params;
  const newTeamName = input.newTeamName?.trim();
  if (room.teamRule === 'PLAYER_CREATE' && newTeamName) return { ...params, newTeamName };
  const error = teamChoiceError(room, input.teamId);
  if (error) throw new Error(error);
  return { ...params, teamId: input.teamId };
}
