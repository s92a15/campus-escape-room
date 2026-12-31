import { useEffect, useEffectEvent, useId, useState } from 'react';
import { ModalDialog } from './ModalDialog';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (text: string) => void;
  title?: string;
  manualHint?: string;
}

export function QrScannerModal({
  open,
  onClose,
  onScan,
  title = '掃描 QR Code',
  manualHint = '若相機無法開啟或位於桌機環境，可於下方貼上代碼測試。',
}: QrScannerModalProps) {
  const elementId = useId().replace(/:/g, '');
  const [error, setError] = useState<string | null>(null);
  const [manualValue, setManualValue] = useState('');
  const handleDecode = useEffectEvent((text: string) => {
    onScan(text);
    onClose();
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    let stop: (() => void) | undefined;
    let active = true;

    const timer = setTimeout(async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!active) return;
        const scanner = new Html5Qrcode(elementId);
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (!active) return;
            active = false;
            handleDecode(decodedText);
          },
          () => {}
        );
        const release = () => { void scanner.stop().catch(() => {}); };
        if (active) stop = release;
        else release();
      } catch {
        if (active) setError('無法啟動相機，請確認瀏覽器權限，或使用下方手動輸入。');
      }
    }, 150);

    return () => {
      active = false;
      clearTimeout(timer);
      stop?.();
    };
  }, [open, elementId]);

  return (
    <ModalDialog open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        <div
          id={elementId}
          className="w-full min-h-[240px] rounded-[var(--radius-sm)] overflow-hidden bg-[var(--surface-muted)] flex items-center justify-center"
        />
        {error && (
          <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]">
            {error}
          </p>
        )}
        <div className="border-t border-[var(--border)] pt-4 flex flex-col gap-2">
          <p className="text-sm text-[var(--ink-muted)]">{manualHint}</p>
          <div className="flex gap-2">
            <input
              type="text"
              className="field-input font-mono-code"
              placeholder="輸入 QR 內容或代碼"
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
            />
            <button
              type="button"
              className="btn-primary shrink-0"
              onClick={() => {
                if (!manualValue.trim()) return;
                onScan(manualValue.trim());
                setManualValue('');
                onClose();
              }}
            >
              送出
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
