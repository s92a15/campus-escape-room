import { useRef, useState } from 'react';

export function errorMessage(error: unknown) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message : '操作失敗，請稍後再試。';
}

export function showError(error: unknown) {
  window.alert(errorMessage(error));
}

export function useAction(onError: (error: unknown) => void = showError) {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await action();
    } catch (error) {
      onError(error);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return { pending, run };
}
