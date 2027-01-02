import { useState } from 'react';
import { answerLabel, CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { Reading } from '../../components/ui/Reading';
import { checkAnswer, computeAnswerSlotCount } from '../../lib/gameLogic';
import type { StageBlueprint } from '../../types/domain';

export function AnswerPreview({ stage }: { stage: StageBlueprint }) {
  const [text, setText] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const { acceptedAnswers, answerSlotCountOverride, questionType } = stage;
  const { slotCount, allowOverflow } = computeAnswerSlotCount(acceptedAnswers, answerSlotCountOverride);
  const password = questionType === 'PASSWORD';
  const numeric = /^\d+$/.test(acceptedAnswers[0]?.trim() ?? '');
  const enabled = !!acceptedAnswers.length && (password ? !!text.trim() : choices.length > 0);
  const verify = () => setChecked(enabled);
  return <div className="grid gap-2 mt-3" aria-label="試答預覽">
    {password ? <CharacterSlotInput id="preview-answer" compact value={text} onChange={value => { setText(value); setChecked(false); }}
      slotCount={slotCount} mode={slotCount ? stage.answerInputMode : 'TEXT'} allowOverflow={allowOverflow}
      label={answerLabel(slotCount, numeric, allowOverflow)} onEnter={verify}/>
      : stage.choices.map(choice => <label className="preview-option" key={choice}>
        <input type={questionType === 'SINGLE_CHOICE' ? 'radio' : 'checkbox'} name="preview-choice" checked={choices.includes(choice)}
          onChange={event => {
            setChecked(false);
            setChoices(questionType === 'SINGLE_CHOICE' ? [choice] : event.target.checked ? [...choices, choice] : choices.filter(item => item !== choice));
          }}/>{' '}<Reading>{choice}</Reading>
      </label>)}
    <button type="button" disabled={!enabled} className="btn-outline" onClick={verify}>驗證試答</button>
    {!acceptedAnswers.length && <p>請先設定正解。</p>}
    {checked && <p role="status">{checkAnswer(password ? text : choices, acceptedAnswers, stage.matchOptions, questionType) ? '試答正確' : '試答不符，請再試一次'}</p>}
  </div>;
}
