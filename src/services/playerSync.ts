import type { BackendAdapter, PlayerSessionState } from '../types/domain';

interface PlayerSyncOptions {
  backend: Pick<BackendAdapter, 'mode' | 'getPlayerState' | 'subscribeRoom'>;
  session: { roomId: string; sessionToken: string };
  onState: (state: PlayerSessionState) => void;
  onInvalid: () => void;
  onError: () => void;
}

function queuedRefresh() {
  let finish!: (next?: Promise<void>) => void;
  const promise = new Promise<void>(resolve => { finish = resolve; });
  return { promise, finish };
}

export function startPlayerSync({ backend, session, onState, onInvalid, onError }: PlayerSyncOptions) {
  let stopped = false;
  let queued: ReturnType<typeof queuedRefresh> | undefined;
  let request: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let notification: ReturnType<typeof setTimeout> | undefined;
  let notificationLimit: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setTimeout> | undefined;
  let retryMs = 1000;

  function clearNotifications() {
    clearTimeout(notification);
    clearTimeout(notificationLimit);
    notification = undefined;
    notificationLimit = undefined;
  }

  function refresh(): Promise<void> | undefined {
    if (stopped) return;
    clearNotifications();
    clearTimeout(poll);
    if (request) {
      queued ??= queuedRefresh();
      return queued.promise;
    }
    clearTimeout(retry);
    retry = undefined;
    const controller = new AbortController();
    request = controller;
    const failed = () => {
      if (stopped || request !== controller) return;
      request = undefined;
      clearNotifications();
      queued?.finish();
      queued = undefined;
      retry = setTimeout(refresh, retryMs);
      retryMs = Math.min(30000, retryMs * 2);
      onError();
    };
    const timeout = setTimeout(() => controller.abort(), 15000);
    const cancelled = new Promise<void>(resolve => {
      controller.signal.addEventListener('abort', () => {
        clearTimeout(timeout);
        failed();
        resolve();
      }, { once: true });
    });

    async function read() {
      try {
        const next = await backend.getPlayerState(session.roomId, session.sessionToken, controller.signal);
        if (stopped || request !== controller) return;
        if (next === null) {
          stop();
          onInvalid();
        } else {
          retryMs = 1000;
          const jitter = backend.mode === 'supabase' ? Math.random() * 10000 : 0;
          poll = setTimeout(refreshIfVisible, 30000 + jitter);
          onState(next);
        }
      } catch {
        failed();
      } finally {
        clearTimeout(timeout);
        if (request === controller) {
          request = undefined;
          const next = queued;
          queued = undefined;
          next?.finish(refresh());
        }
      }
    }
    return Promise.race([read(), cancelled]);
  }

  function refreshIfVisible() {
    if (document.visibilityState === 'visible') void refresh();
  }

  function cancelOfflineRead() {
    request?.abort();
  }

  function flushNotifications() {
    clearNotifications();
    refreshIfVisible();
  }

  function changed() {
    if (stopped || retry || queued) return;
    if (backend.mode === 'local') return void refresh();
    if (document.visibilityState !== 'visible') return;
    notificationLimit ??= setTimeout(flushNotifications, 600 + Math.random() * 200);
    clearTimeout(notification);
    notification = setTimeout(flushNotifications, 150 + Math.random() * 250);
  }

  const unsubscribe = backend.subscribeRoom(session.roomId, changed, 'player', onError);
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('offline', cancelOfflineRead);
  document.addEventListener('visibilitychange', refreshIfVisible);
  void refresh();

  function stop() {
    if (stopped) return;
    stopped = true;
    queued?.finish();
    queued = undefined;
    request?.abort();
    clearTimeout(retry);
    clearNotifications();
    clearTimeout(poll);
    window.removeEventListener('focus', refresh);
    window.removeEventListener('online', refresh);
    window.removeEventListener('offline', cancelOfflineRead);
    document.removeEventListener('visibilitychange', refreshIfVisible);
    unsubscribe();
  }

  return { refresh, stop };
}
