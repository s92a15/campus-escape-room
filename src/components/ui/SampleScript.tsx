import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import type { GameBlueprint } from '../../types/domain';

function SampleContent() {
  const [script, setScript] = useState<GameBlueprint | null>();
  useEffect(() => {
    import('../../data/seedBlueprint').then(module => setScript(module.createSeedBlueprint())).catch(() => setScript(null));
  }, []);
  if (script === undefined) return <p role="status">載入範例中…</p>;
  if (!script) return <p role="alert" className="entry-error">無法載入範例，請檢查網路後重新開啟。</p>;
  return (
    <article className="sample-script">
      <h3>{script.title}</h3>
      <p>{script.targetAudience} · {script.stages.length} 關 · {script.timeLimitSec / 60} 分鐘</p>
      <h4>{script.introTitle}</h4>
      <p>{script.introContent}</p>
      {script.stages.map((stage, index) => (
        <details key={stage.id} open={index === 0}>
          <summary>{stage.isFinalStage ? '最終關' : `第 ${index + 1} 關`}：{stage.title}</summary>
          <h4>前往線索</h4>
          <p>{stage.routeRiddle}</p>
          <h4>抵達後的謎題</h4>
          <p>{stage.questionContent}</p>
          {stage.choices?.length ? <ol>{stage.choices.map(choice => <li key={choice}>{choice}</li>)}</ol> : null}
        </details>
      ))}
    </article>
  );
}

export function SampleScript() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="entry-link" onClick={() => setOpen(true)}>
      <BookOpen size={18}/>看範例劇本（唯讀）
    </button>
    {open && <ModalDialog open title="範例劇本（唯讀）" onClose={() => setOpen(false)} showCloseLabel>
      <SampleContent />
    </ModalDialog>}
  </>;
}
