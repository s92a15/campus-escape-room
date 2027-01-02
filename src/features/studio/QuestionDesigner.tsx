import { lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { PencilLine, Sparkles, Undo2 } from 'lucide-react';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend, isDemoMode } from '../../services/backend';
import { questionImagePrompts } from '../../services/fieldAssist';
import type { AiFieldAssistResult } from '../../types/domain';
import { InlineAssist } from '../ai-assistant/InlineAssist';
import { CopyPrompt } from '../ai-assistant/CopyPrompt';
import { QuestionMedia } from './QuestionMedia';

const PropWorkshop = lazy(() => import('../ai-assistant/AiCopilotPanel').then(module => ({ default: module.PropWorkshop })));
const example = '我想讓學生找出圖書館窗戶上的三種動物，從左到右數一數，把數量排成三位數密碼。';

export interface QuestionWork {
  idea?: string;
  manual?: boolean;
  draft?: { previous: string; generated: string; prompts: AiFieldAssistResult['imagePrompts'] };
}

interface QuestionDesignerProps extends Omit<ComponentProps<typeof QuestionMedia>, 'manual' | 'plan'> {
  work: QuestionWork;
  onWork: (patch: QuestionWork) => void;
  onQuestion: (value: string) => void;
}

export function QuestionDesigner({ work, onWork, onQuestion, ...media }: QuestionDesignerProps) {
  const { blueprint, stage, setBlueprint } = media;
  const { idea = '', manual, draft } = work;
  const [error, setError] = useState('');
  const { pending, run } = useAction(failure => setError(errorMessage(failure)));
  const revision = useRef(0);
  const question = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => () => { revision.current++; }, [idea, manual, stage.questionContent]);

  function applyDraft(generated: string, prompts?: AiFieldAssistResult['imagePrompts']) {
    onWork({ draft: { previous: stage.questionContent, generated, prompts } });
    onQuestion(generated);
    question.current?.focus();
  }

  function generate() {
    const started = revision.current;
    void run(async () => {
      setError('');
      const result = await backend.runFieldAssist({ field: 'questionContent', blueprint, stage, userPrompt: idea.trim() });
      if (started !== revision.current) {
        setError('想法或題目已變更，已保留你的編輯。請再產生一次。');
        return;
      }
      const text = result.suggestions[0]?.trim();
      if (!text) throw new Error('沒有收到題目草稿，請重試或改用手動模式。');
      applyDraft(text, result.imagePrompts ?? questionImagePrompts(blueprint, { ...stage, questionContent: text }, idea));
    });
  }

  const prompts = (draft?.generated === stage.questionContent && draft.prompts) || questionImagePrompts(blueprint, stage);
  const toggle = <button type="button" className="question-action" aria-pressed={!!manual}
    onClick={() => { setError(''); onWork({ manual: !manual }); }}>
    {manual ? <><Sparkles size={16}/>AI 引導模式</> : <><PencilLine size={16}/>手動模式</>}
  </button>;

  return <>
    {!manual && <section className="question-step" aria-labelledby="idea-heading">
      <div className="question-row">
        <h2 id="idea-heading"><span>1</span><label htmlFor="question-idea">說想法</label></h2>
        {toggle}
      </div>
      <p className="question-note" id="idea-help">用白話說說，玩家要在哪裡、觀察什麼、怎麼解題？</p>
      <textarea className="field-input" id="question-idea" aria-describedby="idea-help" rows={3} value={idea} placeholder={`例如：${example}`}
        onChange={event => onWork({ idea: event.target.value })}/>
      <div className="question-row">
        <button type="button" className="question-action" onClick={() => onWork({ idea: example })}>帶入範例</button>
        <button type="button" className="btn-primary" disabled={!idea.trim() || pending} aria-busy={pending} onClick={generate}>
          <Sparkles size={16}/>{pending ? '正在產生草稿…' : 'AI 產生題目草稿'}
        </button>
      </div>
      {isDemoMode && <p className="question-note">本機示範使用範本，不會呼叫 AI 模型。</p>}
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
    </section>}

    <section className="question-step" aria-labelledby="draft-heading">
      <div className="question-row">
        <h2 id="draft-heading">{manual ? '手動編輯題目' : <><span>2</span>編輯題目草稿</>}</h2>
        {manual && toggle}
        {draft && <button type="button" className="question-action" onClick={() => {
          onQuestion(draft.previous);
          onWork({ draft: undefined });
          setError('');
        }}><Undo2 size={16}/>復原題目</button>}
      </div>
      <InlineAssist blueprint={blueprint} stage={stage} field="questionContent" label="解謎題目內容" htmlFor="question-content" onApply={applyDraft}/>
      <textarea ref={question} className="field-input" id="question-content" rows={4} value={stage.questionContent}
        placeholder="在這裡直接寫題目，或編輯 AI 草稿" onChange={event => onQuestion(event.target.value)}/>
      <p className="question-note">確認題目後，請到「答案」設定正解。道具分層生圖，數量與位置留到後製。</p>
      <p><strong>道具拆解：</strong>{prompts.breakdown}</p>
      <div className="question-prompts">
        <CopyPrompt label="底圖提示詞" text={prompts.base}/>
        <CopyPrompt label="道具圖片提示詞" text={prompts.prop}/>
        <CopyPrompt label="干擾層提示詞" text={prompts.distractors}/>
        <CopyPrompt label="關卡圖片提示詞" text={prompts.stage}/>
      </div>
      <p className="question-note"><strong>後製合成：</strong>{prompts.assembly}</p>
      <p className="question-note"><strong>複用防呆：</strong>{prompts.reuse}</p>
      <section id="stage-props" tabIndex={-1} aria-label="道具工坊">
        <Suspense fallback={<p role="status">正在載入道具工坊…</p>}>
          <PropWorkshop blueprint={blueprint} stage={stage} plan={prompts}
            onUpdateProps={update => setBlueprint(current => current.stages.some(item => item.id === stage.id)
              ? { ...current, props: update(current.props) } : current)}/>
        </Suspense>
      </section>
    </section>

    <QuestionMedia {...media} manual={manual} plan={prompts}/>
  </>;
}
