import { Reading, useReading } from './Reading';
import { useRef, useState, type InputHTMLAttributes } from 'react';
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
  const composition = useRef<{ prefix: string; suffix: string; explicit: boolean } | null>(null);
  const lastCommit = useRef<{ candidate: string; answer: string } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const chars = Array.from(value);
  const continuous = mode === 'TEXT' || (compact && (slotCount > 6 || allowOverflow));
  const visibleSlots = Math.max(slotCount, allowOverflow ? chars.length : slotCount);
  const activeIndex = Math.min(chars.length, Math.max(0, visibleSlots - 1));

  const commit = (raw: string) => {
    setDraft(null);
    let next: string;
    if (mode === 'TEXT') {
      next = uppercase ? raw.toUpperCase() : raw;
    } else if (filterInput) {
      next = filterInput(raw);
    } else {
      const clean = (uppercase ? raw.toUpperCase() : raw).replace(/\s+/g, '');
      next = allowOverflow ? clean : Array.from(clean).slice(0, slotCount).join('');
    }
    if (next !== value) onChange(next);
    return next;
  };

  const finishComposition = (input: HTMLInputElement, candidate = '') => {
    const range = composition.current;
    composition.current = null;
    const raw = input.value;
    const previous = lastCommit.current;
    const echo = !range && previous?.answer === value && raw === previous.candidate;
    let text = raw;
    if (echo) text = value;
    else if (range) {
      const { prefix, suffix } = range;
      const hasContext = raw.startsWith(prefix) && raw.endsWith(suffix);
      const hasCandidate = raw === candidate || raw.endsWith(candidate + suffix);
      if (!candidate && !raw) text = value;
      else if (!hasContext || (candidate && (!hasCandidate || raw === prefix + suffix))) {
        text = prefix + (candidate || raw) + suffix;
      }
    }
    const answer = commit(text);
    lastCommit.current = !echo && candidate ? { candidate, answer } : null;
    if (input.value !== answer) input.value = answer;
    if (!continuous && input.selectionStart !== answer.length) {
      input.setSelectionRange(answer.length, answer.length);
    }
  };

  const editing = {
    value: draft ?? value,
    onCompositionStart({ currentTarget }) {
      lastCommit.current = null;
      composition.current = {
        prefix: value.slice(0, currentTarget.selectionStart ?? value.length),
        suffix: value.slice(currentTarget.selectionEnd ?? value.length),
        explicit: true,
      };
      setDraft(currentTarget.value);
    },
    onCompositionEnd: ({ currentTarget, data }) => finishComposition(currentTarget, data),
    onChange({ currentTarget, nativeEvent }) {
      const inputType = 'inputType' in nativeEvent ? nativeEvent.inputType : undefined;
      const composing = 'isComposing' in nativeEvent && nativeEvent.isComposing;
      const candidate = 'data' in nativeEvent && typeof nativeEvent.data === 'string' ? nativeEvent.data : '';
      const echo = lastCommit.current?.answer === value && lastCommit.current.candidate === currentTarget.value
        && (inputType === 'insertText' || inputType === 'insertCompositionText' || (!inputType && candidate === currentTarget.value));
      if (!composing && (inputType === 'insertFromComposition' || echo)) {
        finishComposition(currentTarget, candidate);
      } else if (composing || (inputType === 'insertCompositionText' && currentTarget.value !== value) || composition.current?.explicit) {
        lastCommit.current = null;
        composition.current ??= { prefix: value, suffix: '', explicit: false };
        setDraft(currentTarget.value);
      } else if (composition.current) {
        finishComposition(currentTarget, candidate);
      } else {
        lastCommit.current = null;
        commit(currentTarget.value);
      }
    },
    onKeyDown(event) {
      if (composition.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      lastCommit.current = null;
      if (event.key === 'Enter' && onEnter) {
        event.preventDefault();
        onEnter();
      }
    },
  } satisfies InputHTMLAttributes<HTMLInputElement>;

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
          onBlur={() => setFocused(false)}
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
