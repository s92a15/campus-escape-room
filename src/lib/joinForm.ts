import type { BackendAdapter, JoinRoomParams } from '../types/domain';

export type RoomInfo = NonNullable<Awaited<ReturnType<BackendAdapter['peekRoomInfo']>>>;
export const roomCodeError = '房間代碼須為 6 碼英文字母或數字。';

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

export function playerDetails(input: JoinRoomParams, requireClassSeat: boolean) {
  const displayName = input.displayName.trim();
  if (!displayName) throw new Error('請輸入你的冒險暱稱。');
  if (Array.from(displayName).length > 20) throw new Error('冒險暱稱最多 20 個字。');
  const studentMeta = input.studentMeta?.trim() ?? '';
  if (requireClassSeat && !studentMeta) throw new Error('本場次必須填寫班級座號，例如 602-15。');
  return { displayName, studentMeta };
}

export function prepareJoin(input: JoinRoomParams, room: RoomInfo | null): JoinRoomParams {
  const roomCode = input.roomCode.trim().toUpperCase();
  if (!isRoomCode(roomCode)) throw new Error(roomCodeError);
  if (!room || room.roomCode !== roomCode) throw new Error('尚未取得此房間的資料，請確認房碼。');
  if (room.status === 'ENDED' || room.status === 'ARCHIVED') throw new Error('此場次已結束。');
  if (room.status !== 'WAITING' && !room.allowLateJoin) throw new Error('本場次已開賽，不開放遲到加入。');
  const params = { roomCode, ...playerDetails(input, room.requireClassSeat) };
  if (room.playMode !== 'TEAM' || room.teamRule === 'HOST_RANDOM') return params;
  const newTeamName = input.newTeamName?.trim();
  if (room.teamRule === 'PLAYER_CREATE' && newTeamName) return { ...params, newTeamName };
  if (!input.teamId || !room.teams.some(team => team.id === input.teamId)) {
    throw new Error(room.teamRule === 'PLAYER_CREATE' ? '請選擇小隊或輸入新隊名。' : '請選擇本場次的小隊。');
  }
  return { ...params, teamId: input.teamId };
}
