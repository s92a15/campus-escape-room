import { mechanism } from '../../supabase/functions/ai-copilot/puzzle';
import { specAnswers, type PuzzleSpec } from '../../supabase/functions/ai-copilot/spec';
import type { BackendAdapter, GameBlueprint, StageBlueprint } from '../types/domain';

export interface DesignProgress {
  spec?: PuzzleSpec;
  question?: string;
}

export function usesPuzzleSpec(stage: StageBlueprint) {
  const kind = mechanism(stage.questionIdea ?? '').kind;
  return stage.questionType === 'PASSWORD' && (kind === 'count' || kind === 'books' || kind === 'order');
}

export async function designPuzzle(blueprint: GameBlueprint, stage: StageBlueprint, assist: BackendAdapter['runFieldAssist'], progress: DesignProgress) {
  const userPrompt = stage.questionIdea ?? '';
  if (!progress.spec) {
    const result = await assist({ field: 'puzzleSpec', blueprint, stage, userPrompt });
    if (!result.puzzleSpec) throw new Error('沒有收到可驗算的謎題規格，已保留原稿。');
    progress.spec = result.puzzleSpec;
  }
  const spec = progress.spec;
  const answers = spec.answer === stage.acceptedAnswers[0] ? { acceptedAnswers: stage.acceptedAnswers, answerSlotCountOverride: spec.format.slots } : specAnswers(spec);
  const planned = { ...stage, ...answers, puzzleSpec: spec };
  if (!progress.question) {
    const result = await assist({ field: 'questionContent', blueprint, stage: planned, userPrompt });
    progress.question = result.suggestions[0]?.trim();
    if (!progress.question) throw new Error('沒有收到題目草稿，已保留原稿。');
  }
  const questionDraft = progress.question;
  const patch = { ...answers, puzzleSpec: spec, questionDraft, questionContent: questionDraft };
  const result = await assist({ field: 'propPrompt', blueprint, stage: { ...stage, ...patch }, userPrompt, questionDraft });
  const prompt = result.suggestions[0]?.trim();
  if (!prompt) throw new Error('沒有收到道具提示詞，已保留原稿。');
  return { patch, prompt };
}
