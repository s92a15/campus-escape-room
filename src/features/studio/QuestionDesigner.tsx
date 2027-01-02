import { lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { PencilLine, Sparkles, Undo2 } from 'lucide-react';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend, isDemoMode } from '../../services/backend';
import { questionPropPrompt } from '../../services/questionProps';
import type { PropPromptSource } from '../../types/domain';
import { AssistButton } from '../ai-assistant/InlineAssist';
import { QuestionMedia } from './QuestionMedia';

const PropWorkshop = lazy(() => import('../ai-assistant/AiCopilotPanel').then(module => ({ default: module.PropWorkshop })));
const example = '我想讓學生找出圖書館窗戶上的三種動物，從左到右數一數，把數量排成三位數密碼。';

type Action = 'draft' | 'rewrite' | 'prop';

interface QuestionDesign {
  source?: PropPromptSource;
  attachment?: { idea: string; question: string; prompt: string };
}

export interface QuestionWork extends QuestionDesign {
  idea?: string;
  manual?: boolean;
  draft?: QuestionDesign & { previous: string };
}

interface QuestionDesignerProps extends Omit<ComponentProps<typeof QuestionMedia>, 'manual' | 'propPrompt'> {
  work: QuestionWork;
  onWork: (patch: QuestionWork) => void;
  onQuestion: (value: string) => void;
}

export function QuestionDesigner({ work, onWork, onQuestion, ...media }: QuestionDesignerProps) {
  const { blueprint, stage, setBlueprint } = media;
  const { idea = '', manual, draft, attachment } = work;
  const source = work.source?.userPrompt === idea && stage.questionContent.trim() ? work.source : undefined;
  const [step, setStep] = useState<Action>('draft');
  const [error, setError] = useState('');
  const { pending, run } = useAction(failure => setError(errorMessage(failure)));
  const revision = useRef(0);
  const question = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => () => { revision.current++; }, []);

  function edit(patch: QuestionWork, text?: string) {
    revision.current++;
    setError('');
    onWork(patch);
    if (text !== undefined) onQuestion(text);
  }

  function generate(action: Action) {
    const started = revision.current;
    function checkRevision() {
      if (started !== revision.current) throw new Error('想法或題目已變更，已保留你的編輯。請再產生一次。');
    }
    void run(async () => {
      setError('');
      setStep(action);
      let context = source;
      let questionContent = stage.questionContent;
      if (action !== 'prop') {
        const result = await backend.runFieldAssist({ field: 'questionContent', blueprint, stage,
          userPrompt: action === 'draft' ? idea : undefined });
        checkRevision();
        questionContent = result.suggestions[0]?.trim();
        if (!questionContent) throw new Error('沒有收到題目草稿，請重試或改用手動模式。');
        context = idea.trim() ? { userPrompt: idea, questionDraft: questionContent } : undefined;
        onWork({ draft: { previous: stage.questionContent, source: work.source, attachment }, source: context, attachment: undefined });
        onQuestion(questionContent);
        question.current?.focus();
      }
      if (!context) return;
      setStep('prop');
      const result = await backend.runFieldAssist({ field: 'propPrompt', blueprint, stage: { ...stage, questionContent }, ...context });
      checkRevision();
      const prompt = result.suggestions[0]?.trim();
      if (!prompt) throw new Error('沒有收到道具提示詞，請重試。');
      onWork({ attachment: { idea, question: questionContent, prompt } });
    });
  }

  const current = attachment?.idea === idea && attachment.question === stage.questionContent ? attachment.prompt : undefined;
  const propPrompt = current ?? (isDemoMode && source && source.questionDraft !== stage.questionContent
    ? questionPropPrompt(blueprint, stage, source) : '');
  const toggle = <button type="button" className="question-action" aria-pressed={!!manual}
    onClick={() => edit({ manual: !manual })}>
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
        onChange={event => edit({ idea: event.target.value })}/>
      <div className="question-row">
        <button type="button" className="question-action" onClick={() => edit({ idea: example })}>帶入範例</button>
        <button type="button" className="btn-primary" disabled={!idea.trim() || pending} aria-busy={pending && step === 'draft'} onClick={() => generate('draft')}>
          <Sparkles size={16}/>{pending && step === 'draft' ? '正在產生草稿…' : 'AI 產生題目草稿'}
        </button>
      </div>
      <p className="question-note">{isDemoMode ? '本機示範使用範本，不會呼叫 AI 模型。' : 'AI 先產生草稿，再依想法原文和草稿設計道具，分兩次呼叫 AI。'}</p>
      {error && step === 'draft' && <p role="alert" className="text-[var(--danger)]">{error}</p>}
    </section>}

    <section className="question-step" aria-labelledby="draft-heading">
      <div className="question-row">
        <h2 id="draft-heading">{manual ? '手動編輯題目' : <><span>2</span>編輯題目草稿</>}</h2>
        {manual && toggle}
        {draft && <button type="button" className="question-action" onClick={() =>
          edit({ draft: undefined, source: draft.source, attachment: draft.attachment }, draft.previous)}><Undo2 size={16}/>復原題目</button>}
      </div>
      <div className="field-assist">
        <label htmlFor="question-content">解謎題目內容</label>
        <AssistButton label="解謎題目內容" action={stage.questionContent.trim() ? 'AI 改寫' : 'AI 生成'} disabled={pending}
          pending={pending && step === 'rewrite'} error={step === 'rewrite' ? error : undefined} onClick={() => generate('rewrite')}/>
      </div>
      <textarea ref={question} className="field-input" id="question-content" rows={4} value={stage.questionContent}
        placeholder="在這裡直接寫題目，或編輯 AI 草稿" onChange={event => edit({ attachment: undefined }, event.target.value)}/>
      <p className="question-note">確認題目後，請到「答案」設定正解。</p>
      <section id="stage-props" tabIndex={-1} aria-label="道具工坊">
        <div className="field-assist">
          <h3>道具工坊</h3>
          <AssistButton action="AI 產生道具提示詞" disabled={pending || !source} pending={pending && step === 'prop'}
            error={step === 'prop' ? error : undefined} onClick={() => generate('prop')}/>
        </div>
        {!source && <p className="question-note">{manual && '請切換到「AI 引導模式」，'}先填寫「說想法」並產生題目草稿，才能設計道具提示詞。</p>}
        {source && !propPrompt && !pending && !error && <p className="question-note">題目已修改，請按「AI 產生道具提示詞」更新道具。</p>}
        <Suspense fallback={<p role="status">正在載入道具工坊…</p>}>
          <PropWorkshop blueprint={blueprint} stage={stage} prompt={propPrompt} preview={!current || isDemoMode}
            onPrompt={prompt => edit({ attachment: { idea, question: stage.questionContent, prompt } })}
            onUpdateProps={update => setBlueprint(current => current.stages.some(item => item.id === stage.id)
              ? { ...current, props: update(current.props) } : current)}/>
        </Suspense>
      </section>
    </section>

    <QuestionMedia {...media} manual={manual} propPrompt={propPrompt}/>
  </>;
}
