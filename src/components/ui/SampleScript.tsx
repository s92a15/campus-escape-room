import { Reading } from './Reading';
import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import type { GameBlueprint } from '../../types/domain';

function SampleContent() {
  const [script, setScript] = useState<GameBlueprint | null>();
  useEffect(() => {
    import('../../data/seedBlueprint').then(module => setScript(module.createSeedBlueprint())).catch(() => setScript(null));
  }, []);
  if (script === undefined) return <p role="status"><Reading>載入範例中…</Reading></p>;
  if (!script) return <p role="alert" className="entry-error"><Reading>無法載入範例，請檢查網路後重新開啟。</Reading></p>;
  return (
    <article className="sample-script">
      <h3><Reading>{script.title}</Reading></h3>
      <p><Reading>{script.targetAudience} · {script.stages.length} 關 · {script.timeLimitSec / 60} 分鐘</Reading></p>
      <h4><Reading>{script.introTitle}</Reading></h4>
      <p><Reading>{script.introContent}</Reading></p>
      {script.stages.map((stage, index) => (
        <details key={stage.id} open={index === 0}>
          <summary><Reading>{stage.isFinalStage ? '最終關' : `第 ${index + 1} 關`}：{stage.title}</Reading></summary>
          <h4><Reading>前往線索</Reading></h4>
          <p><Reading>{stage.routeRiddle}</Reading></p>
          <h4><Reading>抵達後的謎題</Reading></h4>
          <p><Reading>{stage.questionContent}</Reading></p>
          {stage.choices?.length ? <ol>{stage.choices.map(choice => <li key={choice}><Reading>{choice}</Reading></li>)}</ol> : null}
        </details>
      ))}
    </article>
  );
}

export function SampleScript() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="entry-link" onClick={() => setOpen(true)}>
      <BookOpen size={18}/><Reading>看範例劇本（唯讀）</Reading>
    </button>
    {open && <ModalDialog open title="範例劇本（唯讀）" onClose={() => setOpen(false)} showCloseLabel>
      <SampleContent />
    </ModalDialog>}
  </>;
}
