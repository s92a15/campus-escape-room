import { Reading } from './Reading';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  lightDismiss?: boolean;
  showCloseLabel?: boolean;
  busy?: boolean;
}

export function ModalDialog({
  open,
  onClose,
  title,
  children,
  wide = false,
  lightDismiss = true,
  showCloseLabel = false,
  busy = false,
}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback light dismiss where closedby="any" is unavailable (e.g., Safari)
    let cleanupPointer = () => {};
    if (!busy && lightDismiss && !('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupPointer = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupPointer();
    };
  }, [busy, lightDismiss, onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`app-dialog ${wide ? 'app-dialog-wide' : ''}`}
      onCancel={event => { if (busy) event.preventDefault(); }}
      {...({ closedby: busy ? 'none' : lightDismiss ? 'any' : 'closerequest' } as Record<string, unknown>)}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-4 bg-[var(--surface)] border-b border-[var(--border)]">
        <h2 id={titleId} className="text-lg font-bold">
          <Reading>{title}</Reading>
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => ref.current?.close()}
          aria-label="關閉視窗"
          className="inline-flex shrink-0 items-center justify-center gap-1 min-w-11 min-h-11 px-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] font-semibold text-[var(--ink)] bg-[var(--surface-muted)] hover:bg-[var(--surface-raised)] cursor-pointer"
        >
          <X size={23} aria-hidden="true" />
          <Reading>{showCloseLabel && '關閉'}</Reading>
        </button>
      </div>
      <div className="p-5 max-h-[80dvh] overflow-y-auto">{children}</div>
    </dialog>
  );
}
