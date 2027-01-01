import assert from 'node:assert/strict';
import http from 'node:http';
import { duplexPair } from 'node:stream';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { diagnose } from './diagnose-player-rpc.mjs';

const env = { BENCH_ANON_KEY: 'sb_publishable_fixture', BENCH_ROOM: 'DEMO' };

test('the installed SDK can reach fetch 50 times before any response is released', async () => {
  for (const clientCount of [1, 50]) {
    for (const operation of ['rpc_join_room', 'rpc_get_player_state']) {
      const gate = Promise.withResolvers();
      const arrived = new Set();
      const fetch = async (url, options) => {
        assert.equal(new URL(url).pathname, `/rest/v1/rpc/${operation}`);
        const body = JSON.parse(options.body);
        const id = body.p_display_name ?? body.p_session_token;
        arrived.add(id);
        if (arrived.size === 50) gate.resolve(arrived.size);
        await gate.promise;
        return Response.json({ id });
      };
      const clients = Array.from({ length: clientCount }, (_, index) =>
        createClient(`https://fixture-${index}.invalid`, 'simulation', { global: { fetch } }));
      const timeout = setTimeout(() => gate.resolve(arrived.size), 3000);
      const results = await Promise.all(Array.from({ length: 50 }, (_, index) => clients[index % clientCount].rpc(operation,
        operation === 'rpc_join_room' ? { p_room_code: 'DEMO', p_display_name: `test-${index}` }
          : { p_room_id: 'room', p_session_token: `test-${index}` })));
      clearTimeout(timeout);
      assert.equal(await gate.promise, 50);
      results.forEach(({ data, error }, index) => {
        assert.equal(error, null);
        assert.equal(data.id, `test-${index}`);
      });
    }
  }
});

function fixture(context, respond) {
  const reports = [];
  const operations = [];
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (request.method === 'OPTIONS') return response.writeHead(204).end();
    const body = JSON.parse(Buffer.concat(chunks));
    const method = request.url.split('/').at(-1);
    const timed = method === 'bench_player_rpc';
    const operation = timed ? body.p_operation : method;
    operations.push(operation);
    const result = respond(operation, timed ? body.p_args : body, response);
    response.setHeader('Server-Timing', 'jwt;dur=1, transaction;dur=7.4');
    response.end(JSON.stringify(timed ? { result, dbStartMs: 1000, statementToEntryMs: 0.1, functionMs: 2.5 } : result));
  });
  context.mock.method(http.Agent.prototype, 'createConnection', () => {
    const [client, peer] = duplexPair();
    client.setKeepAlive = client.setTimeout = client.ref = client.unref = () => client;
    peer.setTimeout = () => peer;
    server.emit('connection', peer);
    return client;
  });
  return { reports, operations, run: args => diagnose(args, env, result => reports.push(result)) };
}

test('distinguishes serial from concurrent requests without joining even when a room is configured', async context => {
  const { run, reports, operations } = fixture(context, () => null);
  for (const sockets of [1, 50]) {
    await run(['--players=50', `--sockets=${sockets}`]);
    const batch = reports.at(-1);
    assert.equal(batch.ok, 50);
    assert.equal(batch.peakWaitingHeaders, sockets);
    assert.equal(batch.functionMs, undefined);
    assert.equal(batch.transactionMs.p95, 7.4);
  }
  assert.deepEqual([...new Set(operations)], ['rpc_peek_room_info']);
});

test('validates distinct joins, full states and revision hits and reports only timings and counts', async context => {
  const { run, reports } = fixture(context, (operation, args) => {
    switch (operation) {
      case 'ping': return true;
      case 'rpc_peek_room_info': return args.p_room_code === null ? null : {
        roomId: 'room', roomCode: 'DEMO', status: 'WAITING', playMode: 'SOLO', title: 'BENCH-50', players: [],
      };
      case 'rpc_join_room': return { roomId: 'room', playerId: args.p_display_name, sessionToken: `private-${args.p_display_name}` };
      case 'rpc_get_player_state': {
        const player = { id: args.p_session_token.slice(8) };
        const revision = `version-${player.id}`;
        return args.p_known_revision === revision ? { unchanged: true, revision, serverNowMs: 1000 } : {
          room: { id: 'room' }, player, stages: [{}], leaderboard: Array(50).fill({}), revision, serverNowMs: 1000,
        };
      }
      case 'rpc_offline_kit': return [{}];
      default: throw new Error('unexpected operation');
    }
  });
  await run(['--timed', '--disposable', '--players=50', '--rounds=2']);
  for (const phase of ['join', 'full-1', 'unchanged-2', 'kit']) {
    const batch = reports.find(row => row.phase === phase);
    assert.equal(batch.ok, 50);
    assert.equal(batch.peakWaitingHeaders, 50);
    assert.equal(batch.functionMs.p95, 2.5);
    assert.equal(batch.dbStartSpreadMs, 0);
  }
  assert.doesNotMatch(JSON.stringify(reports), /private-|publishable|DEMO|version-/);
});

test('refuses to join an unmarked room and rejects private keys and non-local HTTP', async context => {
  const { run, operations } = fixture(context, (_, args) => args.p_room_code === null ? null : {
    roomId: 'room', roomCode: 'DEMO', status: 'WAITING', playMode: 'SOLO', title: 'Class', players: [],
  });
  await assert.rejects(run(['--disposable']), /guard/);
  assert.ok(!operations.includes('rpc_join_room'));
  await assert.rejects(diagnose([], { BENCH_ANON_KEY: 'sb_secret_fixture' }, () => {}), /BENCH_ANON_KEY/);
  await assert.rejects(diagnose([], { ...env, BENCH_URL: 'http://example.invalid' }, () => {}), /HTTPS/);
});

test('separates pool timeouts and wrong responses from successful durations', async context => {
  let calls = 0;
  const { run, reports } = fixture(context, (_, args, response) => {
    calls++;
    if (calls === 1) {
      response.statusCode = 504;
      return { code: 'PGRST003', message: 'sensitive details' };
    }
    return calls === 2 ? {} : null;
  });
  await assert.rejects(run(['--players=3']), /empty/);
  const batch = reports.at(-1);
  assert.equal(batch.ok, 1);
  assert.equal(batch.errors, 2);
  assert.deepEqual(batch.reasons, { 'HTTP504/PGRST003': 1, 'invalid-result': 1 });
  assert.doesNotMatch(JSON.stringify(reports), /sensitive/);
});
