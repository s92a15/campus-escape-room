import { Reading, useReading } from './Reading';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Camera, CameraOff, ImagePlus, ScanLine } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (text: string) => void;
  title?: string;
  initialMode?: 'camera' | 'manual';
  manualHint?: string;
  assistance?: React.ReactNode;
}

const openingCamera = '請允許使用相機。';

function cameraFailure(error: unknown) {
  const reason = String(error);
  if (/NotAllowed|PermissionDenied|permission denied|SecurityError/i.test(reason)) {
    return '相機權限未開啟，請在網站設定中允許。';
  }
  if (/NotFound|DevicesNotFound|Overconstrained|no camera/i.test(reason)) {
    return '找不到相機。';
  }
  if (/NotReadable|TrackStart|in use/i.test(reason)) {
    return '請先關閉其他使用相機的程式。';
  }
  return '無法啟動相機，請檢查權限。';
}

export function QrScannerModal(props: QrScannerModalProps) {
  return props.open ? <Scanner {...props} /> : null;
}

function Scanner({
  onClose,
  onScan,
  title = '掃描 QR Code',
  initialMode = 'camera',
  manualHint = 'QR Code 內容或代碼',
  assistance,
}: QrScannerModalProps) {
  const elementId = useId().replace(/:/g, '');
  const reading = useReading();
  const preview = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<{ kind: 'camera' | 'manual' } | { kind: 'image'; file: File }>({ kind: initialMode });
  const [status, setStatus] = useState<string | null>(openingCamera);
  const [error, setError] = useState<string>();
  const [manualValue, setManualValue] = useState('');
  const handleDecode = useEffectEvent((text: string) => {
    onScan(text);
    onClose();
  });

  useEffect(() => {
    if (source.kind === 'manual') return;
    setError(undefined);
    setStatus(source.kind === 'image' ? '正在辨識圖片…' : openingCamera);
    let stop: (() => void) | undefined;
    let active = true;
    const surface = preview.current;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const ready = () => {
      if (!active) return;
      clearTimeout(deadline);
      setStatus(null);
    };

    const timer = setTimeout(async () => {
      try {
        if (source.kind === 'camera' && window.isSecureContext === false) {
          setError('使用相機需以 HTTPS 開啟。');
          return;
        }
        if (source.kind === 'camera' && window.navigator && !window.navigator.mediaDevices?.getUserMedia) {
          setError('這個瀏覽器無法使用相機。');
          return;
        }
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!active) return;
        if (source.kind === 'image') {
          const reader = new Html5Qrcode(`${elementId}-image`);
          const text = await reader.scanFile(source.file, false);
          if (active) handleDecode(text);
          return;
        }
        const scanner = new Html5Qrcode(elementId);
        surface?.addEventListener('playing', ready, true);
        deadline = setTimeout(() => {
          if (!active) return;
          active = false;
          stop?.();
          stop = undefined;
          setError('沒有收到相機畫面。');
        }, 15000);
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: (width, height) => {
            const size = Math.floor(Math.min(220, width * 0.8, height * 0.8));
            return { width: size, height: size };
          } },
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
      } catch (failure) {
        clearTimeout(deadline);
        if (active) setError(source.kind === 'image'
          ? '無法辨識。請換一張四角清楚的 QR Code 圖片。'
          : cameraFailure(failure));
      }
    }, source.kind === 'image' ? 0 : 150);

    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(deadline);
      surface?.removeEventListener('playing', ready, true);
      stop?.();
    };
  }, [source, elementId]);

  return (
    <ModalDialog open onClose={onClose} title={title} showCloseLabel>
      <div className="flex flex-col gap-3">
        {source.kind === 'camera' && <div hidden={!!error} className="scanner-preview" aria-busy={status !== null}>
          <div ref={preview} id={elementId} />
        </div>}
        <div id={`${elementId}-image`} hidden />
        {error ? <p className="entry-error flex items-start gap-2" role="alert">
          {source.kind === 'camera' && <CameraOff size={22} className="shrink-0" aria-hidden="true"/>}
          <Reading>{error}</Reading>
        </p> : source.kind !== 'manual' && <p className="flex items-center gap-2" role="status">
          <ScanLine size={22} className="shrink-0" aria-hidden="true"/><Reading>{status ?? '請將 QR Code 對準掃描框。'}</Reading>
        </p>}
        <form className="border-t border-[var(--border)] pt-3 flex flex-col gap-2" onSubmit={event => {
          event.preventDefault();
          if (!manualValue.trim()) return;
          onScan(manualValue.trim());
          onClose();
        }}>
          <label htmlFor={`${elementId}-manual`} className="font-bold"><Reading>手動輸入 · {manualHint}</Reading></label>
          <div className="flex gap-2">
            <input
              id={`${elementId}-manual`}
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="field-input font-mono-code"
              placeholder={reading ? undefined : '輸入 QR 內容或代碼'}
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
            />
            <button
              type="submit"
              className="btn-primary shrink-0"
              disabled={!manualValue.trim()}
            >
              <Reading>送出</Reading>
            </button>
          </div>
        </form>
        <label className="btn-secondary relative cursor-pointer">
          <ImagePlus size={20}/><Reading>選擇 QR Code 圖片</Reading>
          <input type="file" accept="image/*" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) setSource({ kind: 'image', file });
            }} />
        </label>
        {error && <button type="button" className="btn-outline" onClick={() => setSource({ kind: 'camera' })}>
          <Camera size={19}/><Reading>重試相機</Reading>
        </button>}
        {assistance}
      </div>
    </ModalDialog>
  );
}
