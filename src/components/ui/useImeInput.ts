import { useRef, useState, type InputHTMLAttributes } from 'react';

interface ImeInputOptions {
  value: string;
  onChange: (value: string) => void;
  normalize?: (value: string) => string;
  boxed?: boolean;
  onEnter?: () => void;
}

export function useImeInput({ value, onChange, normalize, boxed, onEnter }: ImeInputOptions) {
  const [draft, setDraft] = useState<string | null>(null);
  const composition = useRef<{ prefix: string; suffix: string; explicit: boolean } | null>(null);
  const lastCommit = useRef<{ candidate: string; answer: string } | null>(null);

  const commit = (raw: string) => {
    setDraft(null);
    const next = normalize ? normalize(raw) : raw;
    if (next !== value) onChange(next);
    return next;
  };

  const finish = (input: HTMLInputElement, candidate = '') => {
    const range = composition.current;
    composition.current = null;
    const raw = input.value;
    const previous = lastCommit.current;
    const echo = !range && previous?.answer === value && (raw === previous.candidate || raw === value);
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
    if (!echo) lastCommit.current = candidate ? { candidate, answer } : null;
    if (input.value !== answer) {
      input.value = answer;
      const caret = Math.max(0, answer.length - (range?.suffix.length ?? 0));
      input.setSelectionRange(caret, caret);
    }
    if (boxed && input.selectionStart !== answer.length) input.setSelectionRange(answer.length, answer.length);
  };

  const resetCommit = () => { lastCommit.current = null; };
  const editing = {
    value: draft ?? value,
    onPointerDown: resetCommit,
    onBlur: resetCommit,
    onCompositionStart({ currentTarget }) {
      const start = currentTarget.selectionStart ?? value.length;
      const end = currentTarget.selectionEnd ?? value.length;
      const previous = lastCommit.current;
      const remarked = previous?.answer === value && end === value.length && value.slice(start, end) === previous.candidate;
      composition.current = {
        prefix: remarked ? value : value.slice(0, start),
        suffix: value.slice(end),
        explicit: true,
      };
      resetCommit();
      setDraft(currentTarget.value);
    },
    onCompositionEnd: ({ currentTarget, data }) => finish(currentTarget, data),
    onChange({ currentTarget, nativeEvent }) {
      const inputType = 'inputType' in nativeEvent ? nativeEvent.inputType : undefined;
      const composing = 'isComposing' in nativeEvent ? nativeEvent.isComposing : undefined;
      const candidate = 'data' in nativeEvent && typeof nativeEvent.data === 'string' ? nativeEvent.data : '';
      const raw = currentTarget.value;
      const previous = lastCommit.current;
      const inserted = inputType === 'insertText' && candidate !== '';
      const consecutive = inserted && previous?.answer === value && raw === candidate;
      const echo = previous?.answer === value && raw === previous.candidate
        && (inputType === 'insertText' || inputType === 'insertCompositionText' || (!inputType && candidate === raw));
      const finalInput = inputType === 'insertFromComposition'
        || (composing === false && (inputType === 'insertCompositionText' || (inserted && composition.current)));
      if (!composing && (finalInput || echo || consecutive)) {
        if (!echo && raw !== value && !raw.startsWith(value)) {
          composition.current ??= { prefix: value, suffix: '', explicit: false };
        }
        finish(currentTarget, candidate);
      } else if (composing || inputType === 'insertCompositionText' || composition.current?.explicit) {
        resetCommit();
        composition.current ??= { prefix: value, suffix: '', explicit: false };
        setDraft(raw);
      } else if (composition.current) {
        finish(currentTarget, candidate);
      } else {
        const answer = commit(raw);
        lastCommit.current = inserted && raw.endsWith(candidate) ? { candidate, answer } : null;
      }
    },
    onKeyDown(event) {
      if (composition.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      resetCommit();
      if (event.key === 'Enter' && onEnter) {
        event.preventDefault();
        onEnter();
      }
    },
  } satisfies InputHTMLAttributes<HTMLInputElement>;

  return { draft, editing };
}
