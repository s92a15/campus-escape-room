import { useLayoutEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { errorMessage } from '../../lib/useAction';
import { backend, isDemoMode } from '../../services/backend';
import { fieldText } from '../../services/fieldAssist';
import { answerPatch } from '../../services/stageReview';
import { puzzleFacts } from '../../services/questionProps';
import type { AiFieldAssistRequest, AiFieldAssistResult, GameBlueprint, StageBlueprint } from '../../types/domain';

type AssistProps = {
  blueprint: GameBlueprint;
  label: string;
  htmlFor?: string;
} & (
  | { field: 'scriptTitle' | 'scriptDescription'; stage?: never; onApply: (text: string) => void }
  | { field: 'stageTitle' | 'routeRiddle' | 'explanation' | 'storyFragment' | 'locationCode'; stage: StageBlueprint; onApply: (text: string) => void }
  | { field: 'hintContent'; stage: StageBlueprint; hintIndex: number; onApply: (text: string) => void }
  | { field: 'puzzleHints'; stage: StageBlueprint; onApply: (hints: NonNullable<AiFieldAssistResult['hintsDraft']>) => void }
  | { field: 'acceptedAnswers'; stage: StageBlueprint; onApply: (answers: string[]) => void }
);

type AssistState =
  | { kind: 'idle' | 'pending' }
  | { kind: 'error'; message: string }
  | { kind: 'choices'; options: string[] };

interface AssistButtonProps {
  action: string;
  label?: string;
  pending: boolean;
  disabled?: boolean;
  error?: string;
  onClick: () => void;
}

export function AssistButton({ action, label, pending, disabled, error, onClick }: AssistButtonProps) {
  const description = isDemoMode ? `${action}（本機示範，不會呼叫 AI 模型）` : action;
  return <>
    <button type="button" className="btn-outline text-xs px-2.5" disabled={disabled || pending}
      aria-label={label ? `AI 輔助：${label}` : undefined} title={description} aria-busy={pending} onClick={onClick}>
      <Sparkles size={14} aria-hidden="true" />
      {pending ? '處理中…' : error ? '重試 AI 輔助' : action}
    </button>
    {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
  </>;
}

export function InlineAssist(props: AssistProps) {
  const { label, htmlFor, blueprint, stage, field } = props;
  const request: AiFieldAssistRequest = props.field === 'hintContent'
    ? { field: props.field, blueprint, stage: props.stage, hintIndex: props.hintIndex }
    : { field: props.field, blueprint, stage };
  const input = fieldText(request);
  const target = field === 'puzzleHints' || field === 'hintContent' ? stage.puzzleHints
    : field === 'locationCode' ? stage.arrivalCode : input;
  const revision = useRef(0);
  const [state, setState] = useState<AssistState>({ kind: 'idle' });
  useLayoutEffect(() => {
    setState(previous => previous.kind === 'choices' ? { kind: 'idle' } : previous);
    return () => { revision.current++; };
  }, [target]);

  const run = async () => {
    const started = revision.current;
    setState({ kind: 'pending' });
    try {
      if (props.field === 'acceptedAnswers' && !props.stage.acceptedAnswers.length && props.stage.puzzleSpec) {
        props.onApply([props.stage.puzzleSpec.answer]);
        setState({ kind: 'idle' });
        return;
      }
      const result = await backend.runFieldAssist(request);
      if (started !== revision.current) {
        setState({ kind: 'error', message: '內容已變更，已保留你的編輯。' });
        return;
      }
      if (props.field === 'acceptedAnswers' || props.field === 'locationCode') {
        if (props.field === 'acceptedAnswers' && !props.stage.acceptedAnswers.length) {
          props.onApply(answerPatch(result, puzzleFacts(blueprint, props.stage)).acceptedAnswers);
          setState({ kind: 'idle' });
          return;
        }
        const options = props.field === 'acceptedAnswers' ? result.answersDraft : result.suggestions;
        if (!options?.length) throw new Error('沒有可用的建議。');
        setState({ kind: 'choices', options });
        return;
      }
      if (props.field === 'puzzleHints') {
        if (result.hintsDraft?.length !== 3) throw new Error('未取得完整的三段提示。');
        props.onApply(result.hintsDraft);
      } else {
        const text = result.suggestions[0]?.trim();
        if (!text) throw new Error('沒有可填入的內容。');
        props.onApply(field === 'scriptTitle' || field === 'stageTitle' ? text.replace(/[\r\n]+/g, ' ') : text);
      }
      setState({ kind: 'idle' });
    } catch (failure) {
      setState({ kind: 'error', message: errorMessage(failure) });
    }
  };

  const action = field === 'acceptedAnswers' ? (input.trim() ? 'AI 補全答案' : stage?.puzzleSpec ? '套用規格正解' : 'AI 推導正解') : field === 'locationCode' ? 'AI 建議'
    : field === 'puzzleHints' ? (input.trim() ? 'AI 改寫三段提示' : 'AI 生成三段提示')
    : input.trim() ? 'AI 改寫' : 'AI 生成';
  return <div className="field-assist">
    {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
    <AssistButton label={label} action={action} pending={state.kind === 'pending'} onClick={run}
      error={state.kind === 'error' ? state.message : undefined}/>
    {state.kind === 'choices' && <div className="flex flex-wrap items-center gap-2">
      {props.field === 'locationCode' && state.options.map(code => <button key={code} type="button" className="btn-outline"
        onClick={() => { props.onApply(code); setState({ kind: 'idle' }); }}>{code}</button>)}
      {props.field === 'acceptedAnswers' && <>
        <span>{state.options.join('、')}</span>
        <button type="button" className="btn-outline" onClick={() => { props.onApply(state.options); setState({ kind: 'idle' }); }}>加入可接受答案</button>
      </>}
    </div>}
  </div>;
}
