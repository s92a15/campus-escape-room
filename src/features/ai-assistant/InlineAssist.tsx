import { useLayoutEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { errorMessage } from '../../lib/useAction';
import { backend, isDemoMode } from '../../services/backend';
import { fieldText } from '../../services/fieldAssist';
import type { AiFieldAssistRequest, AiFieldAssistResult, GameBlueprint, StageBlueprint } from '../../types/domain';

type AssistProps = {
  blueprint: GameBlueprint;
  label: string;
  htmlFor?: string;
} & (
  | { field: 'scriptTitle' | 'scriptDescription'; stage?: never; onApply: (text: string) => void }
  | { field: 'stageTitle' | 'routeRiddle' | 'explanation' | 'storyFragment' | 'locationCode'; stage: StageBlueprint; onApply: (text: string) => void }
  | { field: 'questionContent'; stage: StageBlueprint; onApply: (text: string, propPrompt?: string) => void }
  | { field: 'propPrompt'; stage: StageBlueprint; onApply: (text: string) => void }
  | { field: 'hintContent'; stage: StageBlueprint; hintIndex: number; onApply: (text: string) => void }
  | { field: 'puzzleHints'; stage: StageBlueprint; onApply: (hints: NonNullable<AiFieldAssistResult['hintsDraft']>) => void }
  | { field: 'acceptedAnswers'; stage: StageBlueprint; onApply: (answers: string[]) => void }
);

type AssistState =
  | { kind: 'idle' | 'pending' }
  | { kind: 'error'; message: string }
  | { kind: 'choices'; options: string[] };

export function InlineAssist(props: AssistProps) {
  const { label, htmlFor, blueprint, stage, field } = props;
  const request: AiFieldAssistRequest = props.field === 'hintContent'
    ? { field: props.field, blueprint, stage: props.stage, hintIndex: props.hintIndex }
    : props.field === 'propPrompt' ? { field: props.field, blueprint, stage: props.stage }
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
      const result = await backend.runFieldAssist(request);
      if (started !== revision.current) {
        setState({ kind: 'error', message: '內容已變更，已保留你的編輯。' });
        return;
      }
      if (props.field === 'acceptedAnswers' || props.field === 'locationCode') {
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
        if (props.field === 'questionContent') props.onApply(text, result.propPrompt);
        else props.onApply(field === 'scriptTitle' || field === 'stageTitle' ? text.replace(/[\r\n]+/g, ' ') : text);
      }
      setState({ kind: 'idle' });
    } catch (failure) {
      setState({ kind: 'error', message: errorMessage(failure) });
    }
  };

  const action = field === 'acceptedAnswers' ? 'AI 補全答案' : field === 'locationCode' ? 'AI 建議'
    : field === 'propPrompt' ? 'AI 產生道具提示詞'
    : field === 'puzzleHints' ? (input.trim() ? 'AI 改寫三段提示' : 'AI 生成三段提示')
    : input.trim() ? 'AI 改寫' : 'AI 生成';
  const description = isDemoMode ? `${action}（本機示範，不會呼叫 AI 模型）` : action;
  return <div className="field-assist">
    {field === 'propPrompt' ? <h3>{label}</h3> : htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
    <button type="button" className="btn-outline text-xs px-2.5" disabled={state.kind === 'pending' || (field === 'propPrompt' && !input.trim())}
      aria-label={field === 'propPrompt' ? undefined : `AI 輔助：${label}`} title={description} aria-busy={state.kind === 'pending'} onClick={run}>
      <Sparkles size={14} aria-hidden="true" />
      {state.kind === 'pending' ? '處理中…' : state.kind === 'error' ? '重試 AI 輔助' : action}
    </button>
    {state.kind === 'error' && <p role="alert" className="text-[var(--danger)]">{state.message}</p>}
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
