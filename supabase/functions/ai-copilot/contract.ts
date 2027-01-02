import * as z from 'zod/v4/mini';

const text = z.string().check(z.trim(), z.minLength(1));
const texts = z.array(text).check(z.minLength(1));
const count = z.int().check(z.nonnegative());
const hint = z.object({ title: text, content: text, unlockDelaySec: count, penaltyPoints: count });
const suggestions = z.object({
  suggestions: texts,
  imagePrompts: z.optional(z.object({ prop: text, stage: text })),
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

export function parseSuggestions(data: unknown, field: string) {
  const result = suggestions.safeParse(data);
  if (!result.success) return null;
  const { hintsDraft, answersDraft } = result.data;
  if ((field === 'puzzleHints') !== Boolean(hintsDraft)) return null;
  if ((field === 'acceptedAnswers') !== Boolean(answersDraft)) return null;
  return result.data;
}
