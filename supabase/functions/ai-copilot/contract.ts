import * as z from 'zod/v4/mini';
import { isAttachmentPrompt } from './art.ts';

const text = z.string().check(z.trim(), z.minLength(1));
const texts = z.array(text).check(z.minLength(1));
const count = z.int().check(z.nonnegative());
const hint = z.object({ title: text, content: text, unlockDelaySec: count, penaltyPoints: count });
export const propInputs = z.object({ instruction: text, questionDraft: text, input: text });
export const incompleteProp = '請先填寫「說想法」並產生題目草稿，確認題目內容不為空白。';
const suggestions = z.object({
  suggestions: texts,
  answersDraft: z.optional(texts),
  hintsDraft: z.optional(z.array(hint).check(z.length(3))),
  note: z.optional(text),
  providerLabel: z.optional(text),
  fallbackPrompt: z.optional(text),
  isFallbackCopyOnly: z.optional(z.literal(false)),
  error: z.optional(z.never()),
});

export const aiFailure = z.object({ error: text, message: text });
export const invalidResponse = 'AI 回傳格式錯誤：缺少有效建議，或欄位草稿不完整。請重新產生。';

export function hasPropInputs(userPrompt: unknown) {
  if (typeof userPrompt !== 'string') return false;
  try {
    return propInputs.safeParse(JSON.parse(userPrompt)).success;
  } catch {
    return false;
  }
}

export function hasQuestionSteps(text: string) {
  return /數一數|數數看|數出(?!現)|清點|排成[一二兩三四五六七八九十\d]+位數|輸入(?:正確的?|這組)?密碼|依序(?:填入|輸入|排列)/.test(text.normalize('NFKC').replace(/\s/g, ''));
}

export function parseSuggestions(data: unknown, field: string) {
  const result = suggestions.safeParse(data);
  if (!result.success) return null;
  const { hintsDraft, answersDraft } = result.data;
  if (field === 'propPrompt' && (result.data.suggestions.length !== 1 || !isAttachmentPrompt(result.data.suggestions[0]))) return null;
  if (field === 'questionContent' && result.data.suggestions.some(hasQuestionSteps)) return null;
  if ((field === 'puzzleHints') !== Boolean(hintsDraft)) return null;
  if ((field === 'acceptedAnswers') !== Boolean(answersDraft)) return null;
  return result.data;
}
