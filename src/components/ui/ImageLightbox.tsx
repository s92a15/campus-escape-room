import { Reading } from './Reading';
import { useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface ImageLightboxProps {
  open: boolean;
  onClose: () => void;
  src: string;
  title: string;
}

export function ImageLightbox({ open, onClose, src, title }: ImageLightboxProps) {
  const [zoom, setZoom] = useState(1);

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        setZoom(1);
        onClose();
      }}
      title={title}
      wide
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn-outline" onClick={() => setZoom((z) => Math.max(1, z - 0.5))}>
            <ZoomOut size={18} />
            <Reading>縮小</Reading>
          </button>
          <span className="text-sm font-mono-code min-w-[48px] text-center">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn-outline" onClick={() => setZoom((z) => Math.min(2.5, z + 0.5))}>
            <ZoomIn size={18} />
            <Reading>放大</Reading>
          </button>
        </div>
        <div className="overflow-auto max-h-[65dvh] rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-muted)] p-2">
          <img
            src={src}
            alt={title}
            style={{ width: `${zoom * 100}%`, maxWidth: 'none' }}
            className="mx-auto block rounded-[var(--radius-sm)]"
          />
        </div>
      </div>
    </ModalDialog>
  );
}
