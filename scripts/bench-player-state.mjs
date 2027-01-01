import assert from 'node:assert/strict';
import { setImmediate as yieldTurn } from 'node:timers/promises';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
} });
globalThis.BroadcastChannel = undefined;

const { localAdapter } = await import('../src/services/localAdapter');
const { computeEffectiveElapsedMs } = await import('../src/lib/gameLogic');
const [blueprint] = await localAdapter.listBlueprints();
const room = await localAdapter.createRoom({
  blueprintId: blueprint.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
  allowSplitTeam: false, allowLateJoin: true,
});
const sessions = [];
for (let index = 1; index <= 50; index++) {
  sessions.push(await localAdapter.joinRoom({ roomCode: room.roomCode, displayName: `測試玩家${index}` }));
}
await localAdapter.updateRoomStatus(room.id, 'PLAYING');
const stage = blueprint.stages[0];
for (const { sessionToken } of sessions) {
  await localAdapter.selectStage(room.id, sessionToken, stage.id);
  await localAdapter.verifyArrival(room.id, sessionToken, stage.id, { selfConfirm: true });
}

const players = new Map(sessions.map(session => [session.sessionToken, session.playerId]));
const playing = (await localAdapter.getHostConsoleState(room.id)).room;
let mode;
let version = 0;
let bytes;
let hits;
let requests;
globalThis.fetch = async (url, init) => {
  assert.equal(new URL(url).pathname, '/rest/v1/rpc/rpc_get_player_state');
  const args = JSON.parse(init.body);
  assert.equal(args.p_room_id, room.id);
  const playerId = players.get(args.p_session_token);
  assert.ok(playerId);
  if (mode === 'legacy') assert.equal(args.p_known_revision, undefined);
  if (mode === 'changed' && version > 1) assert.equal(args.p_known_revision, `${version - 1}:${playerId}`);
  requests++;
  await yieldTurn();
  const revision = `${version}:${playerId}`;
  const serverNowMs = Date.now();
  let payload;
  if (mode === 'hit' && args.p_known_revision === revision) {
    hits++;
    payload = { unchanged: true, revision, serverNowMs, effectiveElapsedMs: computeEffectiveElapsedMs(playing, serverNowMs) };
  } else {
    const state = await localAdapter.getPlayerState(room.id, args.p_session_token);
    payload = { ...state, serverNowMs, revision: mode === 'legacy' ? undefined : revision };
  }
  const body = JSON.stringify(payload);
  bytes += Buffer.byteLength(body);
  return new Response(body, { headers: { 'content-type': 'application/json' } });
};

const { createSupabaseAdapter } = await import('../src/services/supabaseAdapter');
const clients = sessions.map((session, index) => ({
  session,
  legacy: createSupabaseAdapter(`https://legacy-${index}.invalid`, 'simulation'),
  conditional: createSupabaseAdapter(`https://player-${index}.invalid`, 'simulation'),
}));

function percentile(samples, fraction) {
  return [...samples].sort((left, right) => left - right)[Math.ceil(samples.length * fraction) - 1];
}

async function batch(count, scenario) {
  mode = scenario;
  bytes = hits = requests = 0;
  const start = performance.now();
  const results = await Promise.allSettled(clients.slice(0, count).map(async ({ session, legacy, conditional }) => {
    const adapter = scenario === 'legacy' ? legacy : conditional;
    const state = await adapter.getPlayerState(room.id, session.sessionToken, AbortSignal.timeout(15000));
    const latency = performance.now() - start;
    assert.equal(state?.player.id, session.playerId);
    assert.equal(state?.stages[0].status, 'SOLVING');
    assert.equal(state?.leaderboard.length, 50);
    assert.equal(state?.leaderboard.find(entry => entry.participantId === sessions[0].playerId)?.scoreAdjustment, version);
    return latency;
  }));
  const errors = results.filter(result => result.status === 'rejected');
  if (errors.length) throw new AggregateError([errors[0].reason], `${errors.length}/${count} failed (${scenario})`);
  assert.equal(requests, count);
  assert.equal(hits, scenario === 'hit' ? count : 0);
  const times = results.map(result => result.value);
  return {
    mean: times.reduce((sum, time) => sum + time, 0) / count,
    p50: percentile(times, 0.5), p95: percentile(times, 0.95), bytes: bytes / count,
  };
}

const rounds = 7;
console.log(`Simulation only: in-process fetch + localAdapter, 50 SOLO, ${blueprint.stages.length} stages, no PostgreSQL/network. Times in ms.`);
for (const count of [10, 25, 50]) {
  const samples = { legacy: [], changed: [], hit: [] };
  await batch(count, 'prime');
  for (let run = -2; run < rounds; run++) {
    const order = run % 2 ? ['legacy', 'changed', 'hit'] : ['changed', 'hit', 'legacy'];
    for (const scenario of order) {
      if (scenario === 'changed') {
        version++;
        await localAdapter.adjustParticipantScore(room.id, sessions[0].playerId, 1);
      }
      const result = await batch(count, scenario);
      if (run >= 0) samples[scenario].push(result);
    }
  }
  for (const [scenario, values] of Object.entries(samples)) {
    const median = key => percentile(values.map(value => value[key]), 0.5).toFixed(2);
    const means = values.map(value => value.mean);
    console.log(`${count} ${scenario} n=${rounds * count} errors=0 mean=${median('mean')} ` +
      `range=${Math.min(...means).toFixed(2)}..${Math.max(...means).toFixed(2)} ` +
      `p50=${median('p50')} p95=${median('p95')} bytes=${median('bytes')}`);
  }
}
