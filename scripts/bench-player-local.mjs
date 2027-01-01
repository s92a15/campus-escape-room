import assert from 'node:assert/strict';

const roomCode = process.env.BENCH_LOCAL_ROOM;
const anonKey = process.env.BENCH_LOCAL_ANON_KEY;
if (!roomCode || !anonKey) throw new Error('請指定 BENCH_LOCAL_ROOM 和 BENCH_LOCAL_ANON_KEY（僅限本機測試場次）。');

async function rpc(name, args) {
  const response = await fetch(`http://127.0.0.1:54321/rest/v1/rpc/${name}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { apikey: anonKey, 'content-type': 'application/json' }, body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const text = await response.text();
  return { data: JSON.parse(text), bytes: Buffer.byteLength(text) };
}

function percentile(samples, fraction) {
  return [...samples].sort((left, right) => left - right)[Math.ceil(samples.length * fraction) - 1];
}

async function burst(count, run) {
  const start = performance.now();
  const results = await Promise.allSettled(Array.from({ length: count }, async (_, index) => {
    const bytes = await run(index);
    return { ms: performance.now() - start, bytes };
  }));
  const failures = results.filter(result => result.status === 'rejected');
  if (failures.length) throw new Error(`${failures.length}/${count} failed: ${failures[0].reason.message}`);
  return results.map(result => result.value);
}

function report(name, count, rounds) {
  const mean = samples => samples.reduce((sum, value) => sum + value, 0) / samples.length;
  const median = samples => percentile(samples, 0.5).toFixed(2);
  const times = rounds.map(batch => batch.map(sample => sample.ms));
  const means = times.map(mean);
  console.log(`${name} concurrent=${count} rounds=${rounds.length} errors=0 mean=${median(means)}ms ` +
    `range=${Math.min(...means).toFixed(2)}..${Math.max(...means).toFixed(2)}ms ` +
    `p95=${median(times.map(batch => percentile(batch, 0.95)))}ms bytes=${median(rounds.flat().map(sample => sample.bytes))}`);
}

const { data: info } = await rpc('rpc_peek_room_info', { p_room_code: roomCode });
if (info?.status !== 'WAITING' || info.playMode !== 'SOLO' || info.players?.length !== 0) {
  throw new Error('需要本機全新、空白、等待中的個人賽房間。');
}
const sessions = [];
const joins = [];
for (let group = 0; group < 5; group++) {
  joins.push(await burst(10, async index => {
    const { data, bytes } = await rpc('rpc_join_room', {
      p_room_code: roomCode, p_display_name: `bench-${group}-${index}`,
    });
    assert.ok(data?.roomId === info.roomId && data.playerId && data.sessionToken, 'join response invalid');
    sessions.push(data);
    return bytes;
  }));
}
assert.equal(new Set(sessions.map(session => session.playerId)).size, 50);
report('join', 10, joins);

async function read(index, conditional) {
  const session = sessions[index];
  const { data, bytes } = await rpc('rpc_get_player_state', {
    p_room_id: session.roomId, p_session_token: session.sessionToken,
    ...(conditional && { p_known_revision: session.revision }),
  });
  if (conditional) {
    assert.ok(data?.unchanged && data.revision === session.revision && Number.isFinite(data.serverNowMs), 'revision changed');
  } else {
    assert.ok(data?.player?.id === session.playerId && data.room?.id === info.roomId && data.stages?.length
      && data.leaderboard?.length === 50, 'incorrect snapshot');
    session.revision = data.revision;
  }
  return bytes;
}

for (const count of [10, 25, 50]) {
  await burst(count, index => read(index, false));
  const full = [];
  const hits = [];
  for (let run = 0; run < 7; run++) {
    full.push(await burst(count, index => read(index, false)));
    if (sessions[0].revision) hits.push(await burst(count, index => read(index, true)));
  }
  report('full', count, full);
  if (hits.length) report('unchanged', count, hits);
}
