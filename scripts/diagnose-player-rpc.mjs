import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const round = value => Math.round(value * 100) / 100;
const now = () => performance.now();

function distribution(values) {
  if (!values.length) return undefined;
  const ordered = values.toSorted((left, right) => left - right);
  return {
    mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
    p50: round(ordered[Math.ceil(values.length / 2) - 1]),
    p95: round(ordered[Math.ceil(values.length * 0.95) - 1]),
    max: round(ordered.at(-1)),
  };
}

function isPublicKey(key) {
  if (!key) return false;
  if (key.startsWith('sb_publishable_')) return true;
  try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon'; }
  catch { return false; }
}

function summarize(phase, rows, start) {
  const good = rows.filter(row => !row.error);
  const bad = rows.filter(row => row.error);
  const values = key => good.map(row => row[key]).filter(Number.isFinite);
  const spread = times => times.length ? round(Math.max(...times) - Math.min(...times)) : undefined;
  const sent = rows.map(row => row.sent).filter(Number.isFinite);
  const peaks = sent.map(time => rows.filter(row => row.sent <= time && (row.headers ?? row.end) > time).length);
  const totals = values('total');
  const phases = ['socketWait', 'dns', 'tcp', 'tls', 'waitHeaders', 'bodyParse', 'transaction',
    'statementToEntry', 'function', 'outsideFunction'];
  return {
    phase, n: rows.length, ok: good.length, errors: bad.length,
    reasons: Object.fromEntries([...new Set(bad.map(row => row.error))].map(reason =>
      [reason, bad.filter(row => row.error === reason).length])),
    wallMs: round(Math.max(...rows.map(row => row.end)) - start),
    totalMs: distribution(totals), failedMs: distribution(bad.map(row => row.total)),
    atLeast1s: totals.filter(time => time >= 1000).length, atLeast15s: totals.filter(time => time >= 15000).length,
    peakWaitingHeaders: Math.max(0, ...peaks), sendSpreadMs: spread(sent), dbStartSpreadMs: spread(values('dbStart')),
    newSockets: values('tcp').length, bytesP50: distribution(values('bytes'))?.p50,
    ...Object.fromEntries(phases.map(key => [`${key}Ms`, distribution(values(key))])),
  };
}

function send(transport, agent, endpoint, key, operation, args, timed, row) {
  const cors = operation === 'OPTIONS';
  const wrapped = !cors && timed;
  const rpc = cors ? 'rpc_peek_room_info' : wrapped ? 'bench_player_rpc' : operation;
  const body = cors ? '' : JSON.stringify(wrapped ? { p_operation: operation, p_args: args } : args);
  const headers = cors ? {
    origin: 'https://bench.invalid', 'access-control-request-method': 'POST',
    'access-control-request-headers': 'apikey, authorization, content-type',
  } : { apikey: key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
  return new Promise((resolve, reject) => {
    const request = transport.request(new URL(`/rest/v1/rpc/${rpc}`, endpoint), {
      method: cors ? 'OPTIONS' : 'POST', headers, agent, signal: AbortSignal.timeout(60000),
    });
    request.once('socket', socket => {
      const acquired = now();
      row.socketWait = acquired - row.start;
      if (!socket.connecting) return;
      let resolved = acquired;
      let connected;
      socket.once('lookup', () => { resolved = now(); row.dns = resolved - acquired; });
      socket.once('connect', () => { connected = now(); row.tcp = connected - resolved; });
      if (socket.encrypted) socket.once('secureConnect', () => { row.tls = now() - connected; });
    });
    request.once('finish', () => { row.sent = now(); });
    request.once('error', reject);
    request.once('response', response => {
      row.headers = now();
      row.waitHeaders = row.headers - row.sent;
      const timing = response.headers['server-timing']?.match(/(?:^|,)\s*transaction\s*;\s*dur=([\d.]+)/i);
      if (timing) row.transaction = Number(timing[1]);
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.once('error', reject);
      response.once('end', () => {
        const buffer = Buffer.concat(chunks);
        row.bytes = buffer.length;
        let payload;
        try { payload = !cors && buffer.length ? JSON.parse(buffer.toString()) : null; }
        catch { row.error = 'invalid-json'; }
        if (response.statusCode !== 200 && !(cors && response.statusCode === 204)) {
          const code = /^(PGRST\d+|[0-9A-Z]{5})$/.test(payload?.code) ? `/${payload.code}` : '';
          row.error = `HTTP${response.statusCode}${code}`;
        } else if (wrapped) {
          if (![payload?.functionMs, payload?.dbStartMs, payload?.statementToEntryMs].every(Number.isFinite)
            || !Object.hasOwn(payload, 'result')) row.error = 'missing-timing';
          else {
            row.function = payload.functionMs;
            row.dbStart = payload.dbStartMs;
            row.statementToEntry = payload.statementToEntryMs;
            row.outsideFunction = row.waitHeaders - row.function;
            payload = payload.result;
          }
        } else if (Number.isFinite(payload?.serverNowMs)) row.dbStart = payload.serverNowMs;
        row.bodyParse = now() - row.headers;
        resolve(payload);
      });
    });
    request.end(body);
  });
}

export async function diagnose(args, env, report) {
  const { values } = parseArgs({ args, options: {
    players: { type: 'string', default: '1' }, rounds: { type: 'string', default: '1' },
    sockets: { type: 'string' }, timed: { type: 'boolean' }, disposable: { type: 'boolean' },
  } });
  const count = Number(values.players);
  const rounds = Number(values.rounds);
  const sockets = Number(values.sockets ?? count);
  if (![count, sockets, rounds].every(Number.isInteger) || count < 1 || count > 50 || sockets < 1
    || sockets > count || rounds < 1 || rounds > 7) throw new Error('玩家限 1–50，連線上限不可超過玩家數，輪次限 1–7。');
  const endpoint = new URL(env.BENCH_URL ?? 'http://127.0.0.1:54321');
  const key = env.BENCH_ANON_KEY;
  const room = env.BENCH_ROOM;
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/'
    || (endpoint.protocol !== 'https:' && endpoint.origin !== 'http://127.0.0.1:54321')) throw new Error('只接受 HTTPS 網站根網址或本機 Supabase。');
  if (!isPublicKey(key) || (values.disposable && !room)) throw new Error('請設定 BENCH_ANON_KEY（僅接受 publishable 或 anon）；寫入測試另需 BENCH_ROOM。');
  const transport = endpoint.protocol === 'https:' ? https : http;
  const agent = new transport.Agent({ keepAlive: true, maxSockets: sockets });
  async function batch(phase, operation, size, params, validate) {
    const start = now();
    const rows = await Promise.all(Array.from({ length: size }, async (_, index) => {
      const row = { start: now() };
      try {
        row.data = await send(transport, agent, endpoint, key, operation, params(index), values.timed, row);
        if (!row.error && !validate(row.data, index)) row.error = 'invalid-result';
      } catch (error) {
        row.error = error.name === 'AbortError' ? 'timeout' : /^E[A-Z_]+$/.test(error.code) ? error.code : 'request-error';
      }
      row.end = now();
      row.total = row.end - row.start;
      return row;
    }));
    const summary = summarize(phase, rows, start);
    report(summary);
    if (summary.errors) throw new Error(`${phase} 有失敗，不重試或繼續寫入。`);
    return rows.map(row => row.data);
  }
  try {
    report({ mode: values.disposable ? 'disposable' : 'controls', timed: !!values.timed, count, rounds, sockets });
    await batch('cold-cors', 'OPTIONS', 1, () => null, () => true);
    for (let run = 1; run <= rounds; run++) {
      await batch(`cors-${run}`, 'OPTIONS', count, () => null, () => true);
      await batch(`empty-${run}`, 'rpc_peek_room_info', count, () => ({ p_room_code: null }), data => data === null);
      if (values.timed) await batch(`ping-${run}`, 'ping', count, () => ({}), data => data === true);
    }
    if (!values.disposable) return;
    const [info] = await batch('guard', 'rpc_peek_room_info', 1, () => ({ p_room_code: room }),
      data => data?.roomId && data.roomCode === room && data.status === 'WAITING' && data.playMode === 'SOLO'
        && data.title?.startsWith('BENCH-') && data.players?.length === 0);
    const players = new Set();
    const sessions = await batch('join', 'rpc_join_room', count,
      index => ({ p_room_code: room, p_display_name: `bench-${index}` }), data => {
        if (data?.roomId !== info.roomId || !data.playerId || !data.sessionToken || players.has(data.playerId)) return false;
        players.add(data.playerId);
        return true;
      });
    const identity = index => ({ p_room_id: info.roomId, p_session_token: sessions[index].sessionToken });
    const full = (phase, size) => batch(phase, 'rpc_get_player_state', size, identity,
      (data, index) => data?.player?.id === sessions[index].playerId && data.room?.id === info.roomId
        && data.stages?.length > 0 && data.leaderboard?.length === count && Number.isFinite(data.serverNowMs));
    await full('single-state', 1);
    for (let run = 1; run <= rounds; run++) {
      const states = await full(`full-${run}`, count);
      const revisions = states.map(state => state.revision);
      if (revisions.every(Boolean)) await batch(`unchanged-${run}`, 'rpc_get_player_state', count,
        index => ({ ...identity(index), p_known_revision: revisions[index] }),
        (data, index) => data?.unchanged === true && data.revision === revisions[index] && Number.isFinite(data.serverNowMs));
    }
    await batch('kit', 'rpc_offline_kit', count, identity, data => Array.isArray(data) && data.length > 0);
  } finally {
    agent.destroy();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await diagnose(process.argv.slice(2), process.env, row => console.log(JSON.stringify(row)));
  } catch (error) {
    console.error(error.code ? '參數或網址無效。' : error.message);
    process.exitCode = 1;
  }
}
