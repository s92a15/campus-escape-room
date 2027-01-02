import { lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { PencilLine, Sparkles, Undo2 } from 'lucide-react';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend, isDemoMode } from '../../services/backend';
import { designProps, questionPropPrompt } from '../../services/questionProps';
import { designPuzzle, usesPuzzleSpec, type DesignProgress } from '../../services/puzzleDesign';
import type { PropAsset, StageBlueprint } from '../../types/domain';
import { AssistButton } from '../ai-assistant/InlineAssist';
import { QuestionMedia } from './QuestionMedia';

const PropWorkshop = lazy(() => import('../ai-assistant/AiCopilotPanel').then(module => ({ default: module.PropWorkshop })));
const example = '我想讓學生找出圖書館窗戶上的三種動物，從左到右數一數，把數量排成三位數密碼。';

type Action = 'draft' | 'rewrite' | 'prop';

export interface QuestionWork {
  manual?: boolean;
  draft?: { previous: Pick<StageBlueprint, 'questionContent' | 'questionDraft' | 'puzzleSpec' | 'acceptedAnswers' | 'answerSlotCountOverride'>; design?: PropAsset; generatedAnswer?: string };
}

interface QuestionDesignerProps extends Omit<ComponentProps<typeof QuestionMedia>, 'manual' | 'propPrompt'> {
  work: QuestionWork;
  onWork: (patch: QuestionWork) => void;
  onStage: (patch: Partial<StageBlueprint>) => void;
}

export function QuestionDesigner({ work, onWork, onStage, ...media }: QuestionDesignerProps) {
  const { blueprint, stage, setBlueprint } = media;
  const { manual, draft } = work;
  const idea = stage.questionIdea ?? '';
  const design = blueprint.props.find(prop => prop.stageId === stage.id && prop.isDesign);
  const propPrompt = design?.promptZh ?? '';
  const source = stage.questionDraft && idea.trim() && stage.questionContent.trim()
    ? { userPrompt: idea, questionDraft: stage.questionDraft } : undefined;
  const [step, setStep] = useState<Action>('draft');
  const [error, setError] = useState('');
  const revision = useRef(0);
  const progress = useRef<DesignProgress>({});
  const { pending, run } = useAction(failure => setError(errorMessage(failure)));
  const question = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => () => { revision.current++; }, []);

  function edit(patch: Partial<StageBlueprint>) {
    revision.current++;
    progress.current = {};
    setError('');
    onStage(patch);
  }

  function editPrompt(prompt: string) {
    revision.current++;
    progress.current = {};
    setError('');
    setBlueprint(current => ({ ...current, props: designProps(current, stage, prompt) }));
  }

  function undo() {
    if (!draft) return;
    const { previous, design: saved } = draft;
    edit({ questionContent: previous.questionContent, questionDraft: previous.questionDraft, puzzleSpec: previous.puzzleSpec,
      ...(stage.acceptedAnswers.length === 1 && stage.acceptedAnswers[0] === draft.generatedAnswer
        ? { acceptedAnswers: previous.acceptedAnswers, answerSlotCountOverride: previous.answerSlotCountOverride } : {}) });
    setBlueprint(current => ({ ...current, props: current.props.flatMap(prop => {
      if (prop.stageId !== stage.id || !prop.isDesign) return [prop];
      if (saved) return [{ ...prop, promptZh: saved.promptZh }];
      return prop.fileUrl ? [{ ...prop, isDesign: false }] : [];
    }) }));
    onWork({ draft: undefined });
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
      const previous = { questionContent, questionDraft: stage.questionDraft, puzzleSpec: stage.puzzleSpec, acceptedAnswers: stage.acceptedAnswers,
        answerSlotCountOverride: stage.answerSlotCountOverride };
      if (action !== 'prop' && usesPuzzleSpec(stage)) {
        if (action !== step) progress.current = {};
        if (action === 'rewrite' && stage.questionDraft) progress.current.spec = stage.puzzleSpec;
        const { patch, prompt } = await designPuzzle(blueprint, stage, async request => {
          const result = await backend.runFieldAssist(request).catch(failure => {
            checkRevision();
            const part = request.field === 'propPrompt' ? '道具提示詞' : request.field === 'questionContent' ? '謎面' : '謎題規格';
            throw new Error(`${part}：${errorMessage(failure)}`);
          });
          checkRevision();
          return result;
        }, progress.current);
        checkRevision();
        progress.current = {};
        onWork({ draft: { previous, design, generatedAnswer: patch.puzzleSpec.answer } });
        setBlueprint(current => ({ ...current,
          stages: current.stages.map(item => item.id === stage.id ? { ...item, ...patch } : item),
          props: designProps(current, stage, prompt),
        }));
        question.current?.focus();
        return;
      }
      progress.current = {};
      if (action !== 'prop') {
        const result = await backend.runFieldAssist({ field: 'questionContent', blueprint, stage,
          userPrompt: action === 'draft' ? idea : undefined });
        checkRevision();
        questionContent = result.suggestions[0]?.trim();
        if (!questionContent) throw new Error('沒有收到題目草稿，請重試或改用手動模式。');
        context = idea.trim() ? { userPrompt: idea, questionDraft: questionContent } : undefined;
        onWork({ draft: { previous, design } });
        onStage({ questionContent, questionDraft: context?.questionDraft, puzzleSpec: undefined });
        question.current?.focus();
      }
      if (!context) return;
      setStep('prop');
      const updated = { ...stage, questionContent, questionDraft: context.questionDraft, puzzleSpec: action === 'prop' ? stage.puzzleSpec : undefined };
      const result = await backend.runFieldAssist({ field: 'propPrompt', blueprint, stage: updated, ...context });
      checkRevision();
      const prompt = result.suggestions[0]?.trim();
      if (!prompt) throw new Error('沒有收到道具提示詞，請重試。');
      setBlueprint(current => ({ ...current, props: designProps(current, updated, prompt) }));
    });
  }

  const toggle = <button type="button" className="question-action" aria-pressed={!!manual}
    onClick={() => onWork({ manual: !manual })}>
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
        onChange={event => edit({ questionIdea: event.target.value, questionDraft: undefined })}/>
      <div className="question-row">
        <button type="button" className="question-action" onClick={() => edit({ questionIdea: example, questionDraft: undefined })}>帶入範例</button>
        <button type="button" className="btn-primary" disabled={!idea.trim() || pending} aria-busy={pending && step === 'draft'} onClick={() => generate('draft')}>
          <Sparkles size={16}/>{pending && step === 'draft' ? '正在產生草稿…' : error && step === 'draft' ? '重試 AI 輔助' : 'AI 產生題目草稿'}
        </button>
      </div>
      <p className="question-note">{isDemoMode ? '本機示範使用範本，不會呼叫 AI 模型。' : '計數、書名藏頭與人物排序密碼題會先驗算規格，再一起更新題目、道具、正解與格數。每步驗證不符時最多重試一次，按實際呼叫計次。'}</p>
      {stage.puzzleSpec && <details className="question-note"><summary>教師用謎題規格 · {stage.puzzleSpec.format.slots} 格</summary>
        <p>{stage.puzzleSpec.requiredProps.join('、')}</p>
        <p>{stage.puzzleSpec.kind === 'order' ? `排序：${stage.puzzleSpec.order.join(' → ')}` : stage.puzzleSpec.kind === 'books' ? '依序取書名首字' : stage.puzzleSpec.operation === 'sum' ? '加總數量' : '依序串接數量'}</p>
        {!stage.questionDraft && <p role="alert">想法已變更，請重新產生規格與題目。</p>}
      </details>}
      {error && step === 'draft' && <p role="alert" className="text-[var(--danger)]">{error}</p>}
    </section>}

    <section className="question-step" aria-labelledby="draft-heading">
      <div className="question-row">
        <h2 id="draft-heading">{manual ? '手動編輯題目' : <><span>2</span>編輯題目草稿</>}</h2>
        {manual && toggle}
        {draft && <button type="button" className="question-action" onClick={undo}><Undo2 size={16}/>復原題目</button>}
      </div>
      <div className="field-assist">
        <label htmlFor="question-content">解謎題目內容</label>
        <AssistButton label="解謎題目內容" action={stage.questionContent.trim() ? 'AI 改寫' : 'AI 生成'} disabled={pending}
          pending={pending && step === 'rewrite'} error={step === 'rewrite' ? error : undefined} onClick={() => generate('rewrite')}/>
      </div>
      <textarea ref={question} className="field-input" id="question-content" rows={4} value={stage.questionContent}
        placeholder="在這裡直接寫題目，或編輯 AI 草稿" onChange={event => {
          const questionContent = event.target.value;
          edit({ questionContent });
          if (isDemoMode && !stage.puzzleSpec && source && questionContent.trim() && propPrompt === questionPropPrompt(blueprint, stage, source)) {
            editPrompt(questionPropPrompt(blueprint, { ...stage, questionContent }, source));
          }
        }}/>
      {stage.questionType === 'PASSWORD' && <p className="question-note" role="status">{stage.acceptedAnswers.length ? `教師確認：正解「${stage.acceptedAnswers[0]}」。可到「答案」編輯或補充等價寫法。`
        : '尚未確定正解，請教師確認題目與道具，再到「答案」推導或填寫。'}</p>}
      <section id="stage-props" tabIndex={-1} aria-label="道具工坊">
        <div className="field-assist">
          <h3>道具工坊</h3>
          <AssistButton action="AI 產生道具提示詞" disabled={pending || !source} pending={pending && step === 'prop'}
            error={step === 'prop' ? error : undefined} onClick={() => generate('prop')}/>
        </div>
        {!source && <p className="question-note">{manual && '請切換到「AI 引導模式」，'}先填寫「說想法」並產生題目草稿，才能設計道具提示詞。</p>}
        {propPrompt && (!source || stage.questionContent !== source.questionDraft) && <p className="question-note">已保留現有道具，請核對是否符合最新想法與題目。</p>}
        {source && !propPrompt && !pending && !error && <p className="question-note">題目已修改，請按「AI 產生道具提示詞」更新道具。</p>}
        <Suspense fallback={<p role="status">正在載入道具工坊…</p>}>
          <PropWorkshop blueprint={blueprint} stage={stage} prompt={propPrompt} preview={isDemoMode}
            onPrompt={editPrompt}
            onUpdateProps={update => setBlueprint(current => current.stages.some(item => item.id === stage.id)
              ? { ...current, props: update(current.props) } : current)}/>
        </Suspense>
      </section>
    </section>

    <QuestionMedia {...media} manual={manual} propPrompt={propPrompt}/>
  </>;
}
