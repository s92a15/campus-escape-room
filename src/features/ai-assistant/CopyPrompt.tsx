import { useEffect, useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';

export function CopyPrompt({ label, text, onChange }: { label: string; text: string; onChange?: (text: string) => void }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => { setStatus('idle'); }, [text]);
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus('idle'), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }

  return <div className="image-prompt">
    <div className="question-row">
      <strong>{label}</strong>
      <button type="button" className="question-action" onClick={copy} aria-label={`複製${label}`}>
        {status === 'copied' ? <Check size={16}/> : <ClipboardCopy size={16}/>}
        <span aria-live="polite">{status === 'copied' ? '已複製' : '複製'}</span>
      </button>
    </div>
    <textarea readOnly={!onChange} aria-label={label} className="field-input" rows={6} value={text}
      onChange={event => onChange?.(event.target.value)} onFocus={event => { if (!onChange) event.currentTarget.select(); }}/>
    {status === 'failed' && <p role="alert">無法自動複製，請選取提示詞後手動複製。</p>}
  </div>;
}
