import * as z from 'zod/v4/mini';
import { offlineKit, playEvent, playerState, type PlayAction, type OfflineKit } from '../lib/contracts';
import { computeRemainingSeconds, generateId, sortLeaderboard } from '../lib/gameLogic';
import type { BackendAdapter, PlayerSession, PlayerSessionState } from '../types/domain';
import { applyPlayAction } from './offlineRules';
import { startPlayerSync } from './playerSync';

const snapshot = z.object({
  state: playerState, kit: z.nullable(offlineKit), events: z.array(playEvent), offset: z.number(),
  closed: z.boolean(),
});
type Snapshot = z.infer<typeof snapshot>;
type Connection = 'offline' | 'sending' | 'synced' | 'pending' | 'limited' | 'closed' | 'preparing';
export type GameUpdate = { state: PlayerSessionState; offset: number; connection: Connection };
export type DispatchAction = (action: PlayAction) => Promise<{ ok: boolean; message: string }>;

const cacheKey = (session: PlayerSession) => `expedition:v1:${session.roomId}:${session.playerId}`;

export function restoreGame(session: PlayerSession) {
  try {
    const data = snapshot.parse(JSON.parse(localStorage.getItem(cacheKey(session)) ?? 'null'));
    if (data.state.room.id === session.roomId && data.state.player.id === session.playerId) return data;
  } catch { return null; }
  return null;
}

function cacheMedia(kit: OfflineKit, state: PlayerSessionState) {
  const urls = [...state.stages.map(stage => stage.badgeConfig.imageUrl), ...kit.flatMap(stage => [stage.routeRiddleImageUrl, ...stage.puzzleHints.map(hint => hint.imageUrl),
    ...stage.mediaAttachments.filter(item => item.type !== 'link').map(item => item.url)])]
    .filter(url => url && !/^(?:data|blob):/i.test(url));
  if (urls.length && navigator.serviceWorker) {
    void navigator.serviceWorker.ready.then(worker => worker.active?.postMessage({ type: 'clues', urls }));
  }
}

function reconcile(previous: Snapshot | null, remote: PlayerSessionState, sentAt: number, closed: boolean): Snapshot {
  const events = previous?.events ?? [];
  const sample = remote.serverNowMs === undefined ? 0 : remote.serverNowMs - (sentAt + Date.now()) / 2;
  const offset = previous && Math.abs(previous.offset - sample) < 1000 ? previous.offset : sample;
  const local = previous?.state;
  if (local && local.participantId === remote.participantId) {
    if (events.length) {
      closed ||= ['ENDED', 'ARCHIVED'].includes(remote.room.status);
      const pendingStages = new Set(events.map(event => event.action.stageId));
      remote.stages = remote.stages.map(stage => {
        const pending = local.stages.find(item => item.id === stage.id);
        if (!pending || stage.status === 'CLEARED') return stage;
        if (pending.status === 'CLEARED' || (stage.status === 'LOCKED' && pending.status === 'AVAILABLE')) return pending;
        if (pendingStages.has(stage.id)) {
          const advanced = stage.status === 'SOLVING' && pending.status !== 'SOLVING' ? stage : pending;
          const mergeHints = <Hint extends { id: string; unlocked: boolean }>(ours: Hint[], theirs: Hint[]) =>
            ours.map(hint => theirs.find(item => item.id === hint.id && item.unlocked) ?? hint);
          return { ...advanced, routeHints: mergeHints(pending.routeHints, stage.routeHints),
            puzzleHints: mergeHints(pending.puzzleHints, stage.puzzleHints), wrongAttempts: Math.max(stage.wrongAttempts, pending.wrongAttempts) };
        }
        return stage;
      });
      remote.clearedCount = remote.stages.filter(item => item.status === 'CLEARED').length;
      if (!closed) {
        remote.isCompleted = remote.clearedCount === remote.totalRequired;
        const manual = remote.leaderboard.find(item => item.participantId === remote.participantId)?.scoreAdjustment ?? 0;
        const finishTime = local.isCompleted ? local.leaderboard.find(item => item.participantId === local.participantId)?.effectiveElapsedMs : undefined;
        const bonus = remote.isCompleted ? remote.room.scoringConfig.completionBonus : 0;
        remote.totalScore = remote.stages.reduce((sum, item) => sum + item.earnedScore, manual) + bonus;
        remote.leaderboard = sortLeaderboard(remote.leaderboard.map(entry => entry.participantId !== remote.participantId ? entry : {
          ...entry, clearedCount: remote.clearedCount, isCompleted: remote.isCompleted, totalScore: remote.totalScore, completionBonusEarned: bonus,
          effectiveElapsedMs: finishTime ?? entry.effectiveElapsedMs,
        }));
      }
    }
  }
  return { state: remote, kit: previous?.kit ?? null, offset, events, closed };
}

export function startOfflineGame(backend: BackendAdapter, session: PlayerSession, update: (next: GameUpdate) => void, invalid: () => void) {
  let data = restoreGame(session);
  let stopped = false;
  let limited = false;
  let awaitingScoreRead = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let kitRequest: AbortController | undefined;
  let retryKitAfter = 0;
  let lastConnection: Connection = 'sending';
  const publish = (connection: Connection) => {
    if (stopped || !data) return;
    lastConnection = connection;
    const { state, offset } = data;
    const preparing = !data.kit && !['ENDED', 'ARCHIVED'].includes(state.room.status);
    update({ state, offset, connection: limited ? 'limited' : data.closed ? 'closed' : preparing ? 'preparing' : connection });
  };
  function save(next: Snapshot) {
    data = next;
    try {
      localStorage.setItem(cacheKey(session), JSON.stringify(next));
      localStorage.setItem(`expedition:room:${next.state.room.roomCode}`, session.roomId);
      localStorage.setItem(`expedition:code:${session.roomId}`, next.state.room.roomCode);
      limited = false;
    } catch { limited = true; }
  }
  async function prepareKit() {
    if (!data || data.kit || kitRequest || stopped || Date.now() < retryKitAfter) return;
    if (['ENDED', 'ARCHIVED'].includes(data.state.room.status)) return;
    const controller = new AbortController();
    kitRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const kit = await backend.getOfflineKit(session, controller.signal);
      if (controller.signal.aborted || data.kit || ['ENDED', 'ARCHIVED'].includes(data.state.room.status)) return;
      save({ ...data, kit });
      cacheMedia(kit, data.state);
      if (backend.mode === 'supabase') publish(lastConnection);
    } catch {
      retryKitAfter = Date.now() + 15000;
    } finally {
      clearTimeout(timeout);
      kitRequest = undefined;
    }
  }
  const offline = () => publish('offline');
  function readOtherTab(event: StorageEvent) {
    if (stopped || limited || event.key !== cacheKey(session) || !event.newValue) return;
    const latest = restoreGame(session);
    if (!latest) return;
    data = latest;
    publish(navigator.onLine === false ? 'offline' : latest.events.length ? 'pending' : 'synced');
  }
  if (data?.kit && navigator.onLine !== false) cacheMedia(data.kit, data.state);
  publish(navigator.onLine === false ? 'offline' : 'sending');
  const sync = startPlayerSync({
    backend: {
      mode: backend.mode,
      subscribeRoom: backend.subscribeRoom,
      async getPlayerState(roomId, token, signal) {
        clearTimeout(retry);
        awaitingScoreRead = false;
        if (navigator.onLine === false) throw new Error('離線');
        let closed = data?.closed ?? false;
        if (data?.events.length && !closed) {
          for (const event of data.events) {
            const status = await backend.syncPlayEvent(session, event, signal);
            signal?.throwIfAborted();
            if (status === 'invalid') return null;
            if (status === 'closed') closed = true;
            if (status !== 'accepted') break;
            save({ ...data, events: data.events.filter(item => item.id !== event.id) });
          }
        }
        const sentAt = Date.now();
        const remote = await backend.getPlayerState(roomId, token, signal);
        signal?.throwIfAborted();
        if (!remote || remote.player.id !== session.playerId) return null;
        save(reconcile(data, remote, sentAt, closed));
        const preparing = prepareKit();
        if (backend.mode === 'local') await preparing;
        return remote;
      },
    },
    session,
    onState() {
      if (data?.events.length && !data.closed) {
        if (awaitingScoreRead) return;
        publish('pending');
        if (data.state.room.status === 'PLAYING' && computeRemainingSeconds(data.state.room, Date.now() + data.offset) > 0) {
          retry = setTimeout(sync.refresh, 2500);
        }
      } else publish(navigator.onLine === false ? 'offline' : 'synced');
    },
    onInvalid() {
      kitRequest?.abort();
      if (!data?.events.length) localStorage.removeItem(cacheKey(session));
      invalid();
    },
    onError: offline,
  });
  window.addEventListener('offline', offline);
  window.addEventListener('storage', readOtherTab);
  const dispatch: DispatchAction = async action => {
    const { roomId, sessionToken } = session;
    const base = data;
    if (!base?.kit || base.closed) {
      try {
        switch (action.type) {
          case 'select':
            await backend.selectStage(roomId, sessionToken, action.stageId);
            return { ok: true, message: '已選取關卡' };
          case 'arrive': return await backend.verifyArrival(roomId, sessionToken, action.stageId, action.proof);
          case 'hint': return await backend.unlockHint(roomId, sessionToken, action.stageId, action.hintId, action.kind);
          case 'answer': {
            const result = await backend.submitAnswer(roomId, sessionToken, action.stageId, action.submitted);
            return { ok: result.correct, message: result.message };
          }
          default: throw new Error('不支援的遊戲操作');
        }
      } finally { void sync.refresh(); }
    }
    const at = Date.now() + base.offset;
    const result = await applyPlayAction(base.state, base.kit, action, at);
    if (stopped) throw new Error('已離開房間');
    if (base !== data) return dispatch(action);
    const event = { id: crypto.randomUUID?.() ?? generateId('play'), at, participantId: base.state.participantId, action, success: result.ok };
    const confirmScore = navigator.onLine !== false && action.type === 'answer' && result.ok;
    if (confirmScore) publish('sending');
    save({ ...base, state: result.state, events: [...base.events, event] });
    if (confirmScore) {
      awaitingScoreRead = true;
      await sync.refresh();
    } else {
      publish(navigator.onLine === false ? 'offline' : 'sending');
      if (navigator.onLine !== false) void sync.refresh();
    }
    return result;
  };
  return { dispatch, refresh: sync.refresh, stop() {
    stopped = true;
    kitRequest?.abort();
    clearTimeout(retry);
    window.removeEventListener('offline', offline);
    window.removeEventListener('storage', readOtherTab);
    sync.stop();
  } };
}
