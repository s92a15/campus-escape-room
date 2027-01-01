import type { BackendAdapter, HostConsoleState } from '../types/domain';

interface HostSyncOptions {
  backend: Pick<BackendAdapter, 'getHostConsoleState' | 'subscribeRoom'>;
  roomId: string;
  onState: (state: HostConsoleState) => void;
  onError: (error: unknown) => void;
}

export function startHostSync({ backend, roomId, onState, onError }: HostSyncOptions) {
  let stopped = false;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let reading: Promise<HostConsoleState | undefined> | undefined;
  let queued = false;

  async function read() {
    let latest: HostConsoleState | undefined;
    do {
      queued = false;
      try {
        latest = await backend.getHostConsoleState(roomId);
        if (!stopped) onState(latest);
      } catch (error) {
        latest = undefined;
        if (!stopped) onError(error);
      }
    } while (!stopped && queued);
    reading = undefined;
    return stopped ? undefined : latest;
  }

  function refresh() {
    if (stopped) return;
    clearTimeout(scheduled);
    scheduled = undefined;
    if (reading) queued = true;
    else reading = read();
    return reading;
  }

  function changed() {
    if (!stopped && !queued && !scheduled) scheduled = setTimeout(refresh, 150);
  }

  const unsubscribe = backend.subscribeRoom(roomId, changed, 'host', () => {
    if (!stopped) onError(new Error('即時連線中斷，將定期更新。'));
  });
  const poll = setInterval(refresh, 30000);
  void refresh();

  function stop() {
    stopped = true;
    clearTimeout(scheduled);
    clearInterval(poll);
    unsubscribe();
  }

  return { refresh, stop };
}
