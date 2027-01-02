import { echo, writingWarnings } from '../../supabase/functions/ai-copilot/contract';
import { derivationProblem, deriveAnswer, fieldProblems, fieldWarnings, leaksAnswer, stageMechanism, titleKey, type PuzzleFacts } from '../../supabase/functions/ai-copilot/puzzle';
import { specAnswers, specQualityProblem } from '../../supabase/functions/ai-copilot/spec';
import { computeAnswerSlotCount, normalizeAnswer } from '../lib/gameLogic';
import type { AiFieldAssistRequest, AiFieldAssistResult, GameBlueprint, StageBlueprint } from '../types/domain';
import { designProps, puzzleFacts } from './questionProps';

export function answerPatch(result: AiFieldAssistResult, facts: PuzzleFacts) {
  if (facts.puzzleSpec) return specAnswers(facts.puzzleSpec);
  const problem = derivationProblem({ ...facts, acceptedAnswers: [] });
  if (problem) throw new Error(`請教師確認：${problem}。已保留原答案。`);
  const answer = result.answersDraft?.[0]?.trim();
  if (!answer || result.answersDraft?.length !== 1 || result.derivation?.certain === false
    || (!deriveAnswer(facts) && !result.derivation?.certain) || fieldProblems('acceptedAnswers', answer, facts).length) {
    throw new Error('無法唯一推導正解，請教師確認想法、題目與道具配置。');
  }
  if (leaksAnswer(facts.questionContent, [answer])) throw new Error('謎面已包含推導出的正解，請先修改題目。');
  const acceptedAnswers = [answer];
  return { acceptedAnswers, answerSlotCountOverride: computeAnswerSlotCount(acceptedAnswers).slotCount };
}

const labels = {
  scriptTitle: '劇本標題', scriptDescription: '劇本簡介', stageTitle: '關名', puzzleSpec: '謎題規格', questionContent: '題目',
  propPrompt: '道具', acceptedAnswers: '正解', routeRiddle: '抵達謎語', routeHint: '抵達提示', hintContent: '提示', explanation: '解析',
};
type ReviewField = keyof typeof labels;
export type Finding = { field: ReviewField; label: string; problem: string; index: number; severity: 'error' | 'warning' };

export function needsPuzzleReview(facts: PuzzleFacts) {
  return Boolean(facts.puzzleSpec || facts.questionIdea.trim() || stageMechanism(facts).kind === 'order');
}

function equivalentAnswers(stage: StageBlueprint, answer: string) {
  const expected = normalizeAnswer(answer, stage.matchOptions);
  return stage.acceptedAnswers.filter(value => normalizeAnswer(value, stage.matchOptions) === expected);
}

export function reviewStage(blueprint: GameBlueprint, stage?: StageBlueprint) {
  const issues: Finding[] = [];
  function add(field: ReviewField, problem: string, index = 0, severity: Finding['severity'] = 'error') {
    const label = field === 'hintContent' || field === 'routeHint' ? `${labels[field]} ${index + 1}` : labels[field];
    issues.push({ field, label, problem, index, severity });
  }
  if (!stage) {
    const answers = blueprint.stages.flatMap(item => item.puzzleSpec ? [item.puzzleSpec.answer, ...item.acceptedAnswers] : item.acceptedAnswers);
    for (const field of ['scriptTitle', 'scriptDescription'] as const) {
      const value = field === 'scriptTitle' ? blueprint.title : blueprint.description;
      if (!value.trim()) continue;
      if (leaksAnswer(value, answers)) add(field, '內容洩漏正解');
      else if (echo(value, '', undefined, field)) add(field, '內容是指令而非成稿');
      else for (const problem of writingWarnings(field, value, blueprint.stages)) add(field, problem, 0, 'warning');
    }
    return issues;
  }
  const facts = puzzleFacts(blueprint, stage);
  const specProblem = stage.puzzleSpec && specQualityProblem(stage.puzzleSpec);
  if (specProblem) add('puzzleSpec', `${specProblem}。請在「題目」重新產生題目草稿。`);
  function check(field: ReviewField, value: string, index = 0) {
    if (!value.trim()) return;
    if (echo(value, '', facts.questionIdea, field)) add(field, '內容是指令而非成稿', index);
    for (const problem of fieldProblems(field, value, facts)) add(field, problem, index);
    for (const problem of [...writingWarnings(field, value), ...fieldWarnings(field, value, facts)]) add(field, problem, index, 'warning');
  }
  if (stage.title.trim() && blueprint.stages.some(item => item.id !== stage.id && titleKey(item.title) === titleKey(stage.title))) add('stageTitle', '與其他關卡重名');
  check('stageTitle', stage.title);
  check('routeRiddle', stage.routeRiddle);
  stage.routeHints.forEach((hint, index) => check('routeHint', hint.content, index));
  check('questionContent', stage.questionContent);
  const design = blueprint.props.find(prop => prop.stageId === stage.id && prop.isDesign);
  if (needsPuzzleReview(facts)) {
    const prompt = design?.promptZh ?? (stage.puzzleSpec ? '' : facts.props.join('\n'));
    check('propPrompt', prompt);
    if (stage.questionContent.trim() && !prompt.trim()) add('propPrompt', '尚無可核對的道具配置');
    if ((stage.questionType === 'PASSWORD' || stage.puzzleSpec) && stage.questionContent.trim()) {
      if (!stage.acceptedAnswers.length) add('acceptedAnswers', '缺少正解，請確認線索是否足夠');
      else {
        check('acceptedAnswers', stage.acceptedAnswers[0]);
        if (stage.puzzleSpec && stage.acceptedAnswers[0] === stage.puzzleSpec.answer
          && equivalentAnswers(stage, stage.puzzleSpec.answer).length !== stage.acceptedAnswers.length) add('acceptedAnswers', '其他可接受答案與規格驗算結果不符');
        if (stage.puzzleSpec && stage.answerSlotCountOverride != null && stage.answerSlotCountOverride !== stage.puzzleSpec.format.slots) add('acceptedAnswers', `規格應為 ${stage.puzzleSpec.format.slots} 格`);
        if (!stage.puzzleSpec && !deriveAnswer(facts)) add('acceptedAnswers', '無法獨立驗算，請教師確認線索能唯一推導正解');
      }
    }
  }
  stage.puzzleHints.forEach((hint, index) => check('hintContent', `${hint.title}\n${hint.content}`, index));
  check('explanation', stage.explanation);
  return issues;
}

export function repairRequest(blueprint: GameBlueprint, stage: StageBlueprint | undefined, { field, index, problem: correction }: Finding): AiFieldAssistRequest {
  if (field === 'scriptTitle' || field === 'scriptDescription') return { blueprint, field, correction };
  if (!stage) throw new Error('請先選擇關卡。');
  switch (field) {
    case 'hintContent': return { blueprint, stage, field, correction, hintIndex: index };
    case 'propPrompt': return { blueprint, stage, field, correction, userPrompt: stage.questionIdea ?? '', questionDraft: stage.questionDraft || stage.questionContent };
    case 'questionContent': return { blueprint, stage, field, correction, userPrompt: stage.questionIdea };
    case 'acceptedAnswers': return { blueprint, stage: { ...stage, acceptedAnswers: [] }, field, correction };
    default: return { blueprint, stage, field, correction };
  }
}

export function applyRepair(blueprint: GameBlueprint, stage: StageBlueprint | undefined, { field, index }: Finding, result?: AiFieldAssistResult) {
  if (field === 'acceptedAnswers' && stage?.puzzleSpec) {
    const patch = specAnswers(stage.puzzleSpec);
    if (stage.acceptedAnswers[0] === stage.puzzleSpec.answer) patch.acceptedAnswers = equivalentAnswers(stage, stage.puzzleSpec.answer);
    return { ...blueprint, stages: blueprint.stages.map(item => item.id === stage.id ? { ...item, ...patch } : item) };
  }
  if (!result) throw new Error('沒有收到有效成稿，已保留原文。');
  const value = result.suggestions[0]?.trim();
  if (!value) throw new Error('沒有收到有效成稿，已保留原文。');
  if (field === 'scriptTitle') return { ...blueprint, title: value };
  if (field === 'scriptDescription') return { ...blueprint, description: value };
  if (!stage) throw new Error('請先選擇關卡。');
  if (field === 'propPrompt') return { ...blueprint, props: designProps(blueprint, stage, value) };
  const patch: Partial<StageBlueprint> = field === 'acceptedAnswers' ? answerPatch(result, puzzleFacts(blueprint, stage))
    : field === 'stageTitle' ? { title: value }
    : field === 'routeHint' ? { routeHints: stage.routeHints.map((hint, position) => position === index ? { ...hint, content: value } : hint) }
    : field === 'hintContent' ? { puzzleHints: stage.puzzleHints.map((hint, position) => position === index ? { ...hint, content: value,
      title: fieldProblems(field, hint.title, puzzleFacts(blueprint, stage)).length ? `提示 ${index + 1}` : hint.title } : hint) }
    : field === 'questionContent' ? { questionContent: value, questionDraft: value }
    : { [field]: value };
  return { ...blueprint, stages: blueprint.stages.map(item => item.id === stage.id ? { ...item, ...patch } : item) };
}
