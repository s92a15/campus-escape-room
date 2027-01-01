import { Reading } from './Reading';
import { useEffect, useState, type ReactElement } from 'react';
import { BookOpen } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

function SamplePreview() {
  const [sample, setSample] = useState<ReactElement>();
  useEffect(() => {
    import('./SampleContent').then(({ SampleContent }) => setSample(<SampleContent/>)).catch(() => {
      setSample(<p role="alert" className="entry-error"><Reading>無法載入範例，請檢查網路後重新開啟。</Reading></p>);
    });
  }, []);
  return sample ?? <p role="status"><Reading>正在載入範例…</Reading></p>;
}

export function SampleScript() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="entry-link" onClick={() => setOpen(true)}>
      <BookOpen size={18}/><Reading>看範例劇本（唯讀）</Reading>
    </button>
    {open && <ModalDialog open title="範例劇本（唯讀）" onClose={() => setOpen(false)} showCloseLabel>
      <SamplePreview />
    </ModalDialog>}
  </>;
}
