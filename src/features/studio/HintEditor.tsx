import { Plus } from 'lucide-react';
import { useState } from 'react';
import { blankHint } from '../../lib/blueprint';
import type { PuzzleHint } from '../../types/domain';

interface HintEditorProps {
  hints: PuzzleHint[];
  onChange: (hints: PuzzleHint[]) => void;
}

export function HintEditor({ hints, onChange }: HintEditorProps) {
  const [emptyRow] = useState(() => blankHint(0));
  const rows = hints.length ? hints : [emptyRow];
  const change = (index: number, patch: Partial<PuzzleHint>) => {
    onChange(rows.map((hint, position) => position === index ? { ...hint, ...patch } : hint));
  };
  return <>
    <p className="text-sm text-[var(--ink-muted)]">提示可留空。等待秒數是開放提示前的時間；玩家開啟提示才扣分，填 0 不扣分。</p>
    {rows.map((hint, index) => <fieldset key={hint.id} className="hint-row surface-muted">
      <legend>提示 {index + 1}</legend>
      <input className="field-input" aria-label={`提示 ${index + 1} 標題`} placeholder="標題（選填）"
        value={hint.title} onChange={event => change(index, { title: event.target.value })} />
      <textarea className="field-input" aria-label={`提示 ${index + 1} 內容`} rows={2} placeholder="輸入給玩家的提示內容"
        value={hint.content} onChange={event => change(index, { content: event.target.value })} />
      <div className="flex items-end flex-wrap gap-2">
        <label>等待（秒）<input type="number" className="field-input" min={0} value={hint.unlockDelaySec}
          onChange={event => change(index, { unlockDelaySec: Math.max(0, Math.floor(Number(event.target.value))) })} /></label>
        <label>扣分<input type="number" className="field-input" min={0} value={hint.penaltyPoints}
          onChange={event => change(index, { penaltyPoints: Math.max(0, Math.floor(Number(event.target.value))) })} /></label>
        {hints.length > 0 && <button type="button" className="btn-outline" aria-label={`移除提示 ${index + 1}`}
          onClick={() => onChange(hints.filter(item => item.id !== hint.id).map((item, orderIndex) => ({ ...item, orderIndex })))}>移除</button>}
      </div>
    </fieldset>)}
    <button type="button" className="btn-outline" onClick={() => onChange([...rows, blankHint(rows.length)])}><Plus size={16}/>新增提示</button>
  </>;
}
