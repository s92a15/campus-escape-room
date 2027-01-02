import { Reading, useReading } from './Reading';
import { useRef, useState } from 'react';
import { useImeInput } from './useImeInput';
import type { AnswerInputMode } from '../../types/domain';

export function answerLabel(slots: number, numeric?: boolean, overflow?: boolean) {
  if (!slots) return '輸入通關答案';
  return `輸入通關答案 · ${slots} ${numeric ? '位數字' : '格文字'}${overflow ? '（可延伸）' : ''}`;
}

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
  const chars = Array.from(value);
  const continuous = mode === 'TEXT' || (compact && (slotCount > 6 || allowOverflow));
  const visibleSlots = Math.max(slotCount, allowOverflow ? chars.length : slotCount);
  const activeIndex = Math.min(chars.length, Math.max(0, visibleSlots - 1));

  const { draft, editing } = useImeInput({
    value, onChange, onEnter, boxed: !continuous,
    normalize(raw) {
      if (mode === 'TEXT') return uppercase ? raw.toUpperCase() : raw;
      if (filterInput) return filterInput(raw);
      const clean = (uppercase ? raw.toUpperCase() : raw).replace(/\s+/g, '');
      return allowOverflow ? clean : Array.from(clean).slice(0, slotCount).join('');
    },
  });

  if (mode === 'TEXT') {
    return (
      <div className="flex flex-col gap-1.5">
        {label && <label htmlFor={id} className="text-sm font-medium text-[var(--ink-muted)]"><Reading>{label}</Reading></label>}
        <input id={id} type="text" className="field-input" placeholder={reading ? undefined : placeholder}
          disabled={disabled} {...editing}/>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-[var(--ink-muted)]">
          <Reading>{label}</Reading>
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
          {...editing}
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
          onBlur={() => { editing.onBlur(); setFocused(false); }}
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
