import { expect, it } from 'vitest';
import { prepareJoin, scannedRoomCode, type RoomInfo } from '../../lib/joinForm';

const room: RoomInfo = {
  roomCode: 'ABC123', title: '校園', themeId: 'campus', playMode: 'SOLO', teamRule: 'PRESET_SELECT',
  allowLateJoin: true, requireClassSeat: false, status: 'WAITING', teams: [],
};
const player = { roomCode: 'ABC123', displayName: ' 玩家 ' };

it.each(['', '12345', 'ABC1234', 'ABC!23', '中文ABCD'])('rejects invalid room code %j', roomCode => {
  expect(() => prepareJoin({ ...player, roomCode }, room)).toThrow(/6 碼/);
});

it('accepts only an exact code or a room parameter from a scanned URL', () => {
  expect(scannedRoomCode(' abc123 ')).toBe('ABC123');
  expect(scannedRoomCode('https://fixture.invalid/path/#/?room=abc123&source=qr')).toBe('ABC123');
  expect(scannedRoomCode('https://fixture.invalid/?room=abc123')).toBe('ABC123');
  for (const invalid of ['https://fixture.invalid', 'https://fixture.invalid/#/?room=ABC1234', 'ABC!123', 'ABC1234']) {
    expect(scannedRoomCode(invalid)).toBeNull();
  }
});

it('blocks blank names, missing or stale room rules and closed rooms', () => {
  expect(() => prepareJoin({ ...player, displayName: ' 　' }, room)).toThrow(/暱稱/);
  expect(() => prepareJoin({ ...player, displayName: '名'.repeat(21) }, room)).toThrow(/20/);
  expect(prepareJoin({ ...player, displayName: '🔑'.repeat(20) }, room).displayName).toBe('🔑'.repeat(20));
  expect(() => prepareJoin(player, null)).toThrow(/房間/);
  expect(() => prepareJoin(player, { ...room, roomCode: 'OLD123' })).toThrow(/房間/);
  expect(() => prepareJoin(player, { ...room, status: 'ENDED' })).toThrow(/結束/);
  expect(() => prepareJoin(player, { ...room, status: 'PLAYING', allowLateJoin: false })).toThrow(/開賽/);
});

it('trims submitted fields, requires class and seat only for rooms configured that way', () => {
  const required = { ...room, requireClassSeat: true };
  expect(() => prepareJoin({ ...player, studentMeta: '　' }, required)).toThrow(/班級座號/);
  expect(prepareJoin(player, room)).toMatchObject({ displayName: '玩家' });
  expect(prepareJoin({ ...player, roomCode: ' abc123 ', studentMeta: ' 602-15 ' }, required))
    .toEqual({ roomCode: 'ABC123', displayName: '玩家', studentMeta: '602-15' });
});

it('submits only a valid team choice or a new name, never both, and skips host-random teams', () => {
  const teams: RoomInfo = { ...room, playMode: 'TEAM', teams: [{ id: 'a', name: 'A', memberCount: 0 }] };
  const create: RoomInfo = { ...teams, teamRule: 'PLAYER_CREATE' };
  expect(() => prepareJoin({ ...player, teamId: 'old' }, teams)).toThrow(/選擇/);
  expect(() => prepareJoin({ ...player, newTeamName: '　' }, create)).toThrow(/隊名/);
  expect(prepareJoin({ ...player, teamId: 'a' }, teams).teamId).toBe('a');
  const newTeam = prepareJoin({ ...player, teamId: 'a', newTeamName: ' 新隊 ' }, create);
  expect(newTeam.newTeamName).toBe('新隊');
  expect(newTeam.teamId).toBeUndefined();
  const random = prepareJoin({ ...player, teamId: 'a', newTeamName: '新隊' }, { ...teams, teamRule: 'HOST_RANDOM' });
  expect(random.teamId).toBeUndefined();
  expect(random.newTeamName).toBeUndefined();
});
