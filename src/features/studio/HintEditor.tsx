import { Plus } from 'lucide-react';
import { useState } from 'react';
import { blankHint } from '../../lib/blueprint';
import type { PuzzleHint } from '../../types/domain';

interface HintEditorProps {
  hints: PuzzleHint[];
  selected: number;
  onSelect: (index: number) => void;
  onChange: (hints: PuzzleHint[]) => void;
}

export function HintEditor({ hints, selected, onSelect, onChange }: HintEditorProps) {
  const [emptyRow] = useState(() => blankHint(0));
  const rows = hints.length ? hints : [emptyRow];
  const change = (index: number, patch: Partial<PuzzleHint>) => {
    onSelect(index);
    onChange(rows.map((hint, position) => position === index ? { ...hint, ...patch } : hint));
  };
  return <>
    <div className="flex gap-2">
      <select className="field-input" aria-label="編輯提示" value={selected} onChange={event => onSelect(Number(event.target.value))}>
        {rows.map((hint, index) => <option key={hint.id} value={index}>提示 {index + 1}{hint.title && ` · ${hint.title}`}</option>)}
      </select>
      <button type="button" className="btn-outline shrink-0" disabled={!hints.length} onClick={() => {
        onSelect(rows.length);
        onChange([...rows, blankHint(rows.length)]);
      }}><Plus size={16}/>新增提示</button>
    </div>
    {rows.map((hint, index) => <fieldset key={hint.id} hidden={index !== selected} className="hint-row surface-muted">
      <legend className="sr-only">提示 {index + 1}</legend>
      <input className="field-input" aria-label={`提示 ${index + 1} 標題`} placeholder="標題（選填，開啟前就會顯示）"
        value={hint.title} onChange={event => change(index, { title: event.target.value })} />
      <textarea className="field-input" aria-label={`提示 ${index + 1} 內容`} rows={2} placeholder="輸入給玩家的提示內容"
        value={hint.content} onChange={event => change(index, { content: event.target.value })} />
      <div className="flex items-end flex-wrap gap-2">
        <label>抵達後等幾秒<input type="number" className="field-input" min={0} value={hint.unlockDelaySec}
          onChange={event => change(index, { unlockDelaySec: Math.max(0, Math.floor(Number(event.target.value))) })} /></label>
        <label>開啟扣分<input type="number" className="field-input" min={0} value={hint.penaltyPoints}
          onChange={event => change(index, { penaltyPoints: Math.max(0, Math.floor(Number(event.target.value))) })} /></label>
        {hints.length > 0 && <button type="button" className="btn-outline" aria-label={`移除提示 ${index + 1}`}
          onClick={() => {
            onSelect(Math.max(0, index - 1));
            onChange(hints.filter(item => item.id !== hint.id).map((item, orderIndex) => ({ ...item, orderIndex })));
          }}>移除</button>}
      </div>
    </fieldset>)}
  </>;
}
