import { Reading, useReading } from './Reading';
import { useRef, useState } from 'react';
import type { AnswerInputMode } from '../../types/domain';

interface CharacterSlotInputProps {
  value: string;
  onChange: (next: string) => void;
  slotCount: number;
  mode?: AnswerInputMode;
  allowOverflow?: boolean;
  compact?: boolean;
  filterInput?: (value: string) => string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  onEnter?: () => void;
  uppercase?: boolean;
  id?: string;
}

/**
 * IME-safe character-slot answer input.
 * Uses a single transparent native <input> so Zhuyin/Cangjie/Pinyin composition
 * and multi-character paste never break across slots.
 */
export function CharacterSlotInput({
  value,
  onChange,
  slotCount,
  mode = 'BOXED',
  allowOverflow = false,
  compact = false,
  filterInput,
  describedBy,
  invalid,
  required,
  label,
  placeholder = '輸入通關答案',
  disabled = false,
  onEnter,
  uppercase = false,
  id,
}: CharacterSlotInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const reading = useReading();
  const [focused, setFocused] = useState(false);
  const compositionStart = useRef<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);

  if (mode === 'TEXT') {
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={id} className="text-sm font-medium text-[var(--ink-muted)]">
            <Reading>{label}</Reading>
          </label>
        )}
        <input
          ref={inputRef}
          id={id}
          type="text"
          className="field-input"
          value={value}
          placeholder={reading ? undefined : placeholder}
          disabled={disabled}
          onChange={(e) => onChange(uppercase ? e.target.value.toUpperCase() : e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
      </div>
    );
  }

  const chars = Array.from(value);
  const continuous = compact && (slotCount > 6 || allowOverflow);
  const visibleSlots = Math.max(slotCount, allowOverflow ? chars.length : slotCount);
  const activeIndex = Math.min(chars.length, Math.max(0, visibleSlots - 1));

  const commit = (raw: string) => {
    setDraft(null);
    let next: string;
    if (filterInput) {
      next = filterInput(raw);
    } else {
      const clean = (uppercase ? raw.toUpperCase() : raw).replace(/\s+/g, '');
      next = allowOverflow ? clean : Array.from(clean).slice(0, slotCount).join('');
    }
    if (next !== value) onChange(next);
    return next;
  };

  const finishComposition = (input: HTMLInputElement, candidate = '') => {
    const appending = compositionStart.current === value.length;
    compositionStart.current = null;
    const raw = input.value;
    const hasFullAnswer = raw.startsWith(value) && raw.endsWith(candidate);
    const answer = commit(appending && candidate && !hasFullAnswer ? value + candidate : raw);
    if (!continuous && input.selectionStart !== answer.length) {
      input.setSelectionRange(answer.length, answer.length);
    }
  };

  return (
    <div className="flex flex-col items-center gap-2">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-[var(--ink-muted)]">
          <Reading>{label}（{allowOverflow ? '約' : '共'} {slotCount} 字）</Reading>
        </label>
      )}
      <div
        className={continuous ? 'w-full' : 'code-slots relative flex flex-wrap items-center justify-center gap-2 w-full'}
        onClick={() => inputRef.current?.focus()}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={draft ?? value}
          disabled={disabled}
          autoComplete="off"
          autoCapitalize={uppercase ? 'characters' : 'off'}
          spellCheck={false}
          aria-label={id ? undefined : label ?? '輸入通關答案'}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          required={required}
          className={continuous ? 'field-input' : 'absolute inset-0 w-full h-full opacity-0 cursor-text z-10'}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onCompositionStart={({ currentTarget }) => {
            compositionStart.current = currentTarget.selectionStart ?? currentTarget.value.length;
            setDraft(currentTarget.value);
          }}
          onCompositionEnd={({ currentTarget, data }) => finishComposition(currentTarget, data)}
          onChange={({ currentTarget, nativeEvent }) => {
            const inputType = 'inputType' in nativeEvent ? nativeEvent.inputType : undefined;
            const composing = 'isComposing' in nativeEvent && nativeEvent.isComposing;
            const nativeDraft = (composing || inputType === 'insertCompositionText') && currentTarget.value !== value;
            if (inputType === 'insertFromComposition' && !composing) {
              const candidate = 'data' in nativeEvent && typeof nativeEvent.data === 'string' ? nativeEvent.data : '';
              finishComposition(currentTarget, candidate);
            } else if (compositionStart.current !== null || nativeDraft) {
              setDraft(currentTarget.value);
            } else {
              commit(currentTarget.value);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && compositionStart.current === null && draft === null
              && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
        {!continuous && Array.from({ length: visibleSlots }).map((_, idx) => {
          const ch = chars[idx] ?? '';
          const isActive = focused && !disabled && idx === activeIndex;
          return (
            <div
              key={idx}
              aria-hidden="true"
              className="flex items-center justify-center min-w-[46px] min-h-[50px] px-1 text-xl font-bold font-mono-code select-none"
              style={{
                backgroundColor: disabled ? 'var(--surface-muted)' : 'var(--surface)',
                color: 'var(--ink)',
                borderWidth: isActive ? '2px' : '1.5px',
                borderStyle: 'solid',
                borderColor: isActive ? 'var(--primary)' : ch ? 'var(--border-strong)' : 'var(--border)',
                borderRadius: 'var(--radius-sm)',
                opacity: disabled ? 0.65 : 1,
                transform: isActive ? 'translateY(-1px)' : 'none',
              }}
            >
              {ch || (isActive ? <span className="inline-block w-0.5 h-6 bg-[var(--primary)] animate-pulse" /> : '')}
            </div>
          );
        })}
      </div>
      {draft !== null && (
        <p className="text-xs text-[var(--ink-muted)]"><Reading>組字中：</Reading>{draft}</p>
      )}
    </div>
  );
}
