import { THEMES } from '../themes/themes';
import { needsPuzzleReview, reviewStage, type Finding } from '../services/stageReview';
import { puzzleFacts } from '../services/questionProps';
import { leaksAnswer, titleKey } from '../../supabase/functions/ai-copilot/puzzle';
import type { GameBlueprint, PuzzleHint, StageBlueprint } from '../types/domain';
import { generateArrivalToken, generateId, normalizeAnswer } from './gameLogic';

export function draftKey(blueprint: Pick<GameBlueprint, 'ownerId' | 'id'>) {
  return `campus_escape_draft:${blueprint.ownerId}:${blueprint.id}`;
}

export function blankHint(orderIndex: number): PuzzleHint {
  return { id: generateId('h'), orderIndex, title: '', content: '', unlockDelaySec: 0, penaltyPoints: 0 };
}

export function blankStage(blueprint: GameBlueprint): StageBlueprint {
  return {
    id: generateId('st'), blueprintId: blueprint.id, orderIndex: blueprint.stages.length,
    isFinalStage: blueprint.stages.length === 2 && !blueprint.stages.some(stage => stage.isFinalStage),
    title: '', locationNote: '', routeRiddle: '', routeHints: [],
    badgeConfig: { label: '探索徽章', iconName: 'Star', color: THEMES[blueprint.themeId].previewPrimary },
    arrivalMode: 'QR_CODE', arrivalToken: generateArrivalToken(), arrivalCode: '', arrivalInputMode: 'BOXED',
    questionContent: '', mediaAttachments: [], questionType: 'PASSWORD', choices: [], acceptedAnswers: [],
    matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
    answerInputMode: 'BOXED', answerSlotCountOverride: null, puzzleHints: [],
    baseScore: blueprint.scoringConfig.defaultBaseScore, firstBloodBonus: blueprint.scoringConfig.defaultFirstBloodBonus,
    explanation: '', storyFragment: '',
  };
}

export function blankBlueprint(ownerId: string): GameBlueprint {
  const now = new Date().toISOString();
  const blueprint: GameBlueprint = {
    id: generateId('bp'), ownerId, title: '', description: '', targetAudience: '國小高年級',
    themeId: 'campus', styleAnchor: THEMES.campus.styleAnchor,
    introTitle: '', introContent: '', outroSuccessContent: '', outroTimeoutContent: '',
    orderMode: 'FREE', hasFinalStage: false, timeLimitSec: 3000,
    scoringConfig: {
      defaultBaseScore: 100, defaultFirstBloodBonus: 20, completionBonus: 50, minStageScore: 10,
      wrongAnswerPenalty: 5, freeWrongAttempts: 2,
    },
    antiCheatConfig: { cooldownThreshold: 3, cooldownSeconds: 20, progressiveCooldown: false, stuckAlertMinutes: 8 },
    stages: [], props: [], createdAt: now, updatedAt: now,
  };
  return { ...blueprint, stages: [blankStage(blueprint)] };
}

export function stageLabel(stage: StageBlueprint) {
  return stage.title.trim() || `未命名關卡 ${stage.orderIndex + 1}`;
}

export function blueprintDescription(blueprint: GameBlueprint) {
  const description = blueprint.description.trim();
  return ['請填寫劇本簡介與背景故事。', '請填寫劇本簡介'].includes(description) ? '' : description;
}

type StageSection = '關卡' | '抵達' | '題目' | '答案' | '提示' | '過關';
export type PublishIssue = { message: string; finding?: Finding } & (
  | { section: '劇本'; stage?: never; field: '標題' | '簡介' | '限時' | '新增關卡' }
  | { section: StageSection; stage: StageBlueprint; field: '名稱' | '謎語' | '題目' | '道具' | '暗號' | 'QR' | '答案' | '選項' | '提示' | '解析' }
);

const reviewTargets = {
  stageTitle: ['關卡', '名稱'], routeRiddle: ['抵達', '謎語'], routeHint: ['抵達', '謎語'],
  puzzleSpec: ['題目', '題目'], questionContent: ['題目', '題目'], propPrompt: ['題目', '道具'], acceptedAnswers: ['答案', '答案'],
  hintContent: ['提示', '提示'], explanation: ['過關', '解析'],
} as const satisfies Record<Exclude<Finding['field'], 'scriptTitle' | 'scriptDescription'>, [StageSection, PublishIssue['field']]>;

export function publishIssues(blueprint: GameBlueprint) {
  const issues: PublishIssue[] = [];
  const missing = (value: string, placeholder: string) => !value.trim() || value.trim() === placeholder;
  if (missing(blueprint.title, '全新校園密室劇本')) issues.push({ section: '劇本', field: '標題', message: '填寫劇本標題' });
  if (!blueprintDescription(blueprint)) issues.push({ section: '劇本', field: '簡介', message: '填寫劇本簡介' });
  const spoilers = blueprint.stages.flatMap(stage => stage.acceptedAnswers).filter(answer => titleKey(answer).length >= 2);
  if (leaksAnswer(blueprint.title, spoilers)) issues.push({ section: '劇本', field: '標題', message: '劇本標題洩漏正解' });
  if (leaksAnswer(blueprint.description, spoilers)) issues.push({ section: '劇本', field: '簡介', message: '劇本簡介洩漏正解' });
  if (!Number.isInteger(blueprint.timeLimitSec / 60) || blueprint.timeLimitSec < 300 || blueprint.timeLimitSec > 14400) {
    issues.push({ section: '劇本', field: '限時', message: '設定限時（5–240 整數分鐘）' });
  }
  if (!blueprint.stages.some(stage => !stage.isFinalStage)) issues.push({ section: '劇本', field: '新增關卡', message: '新增一般關卡' });
  for (const stage of blueprint.stages) {
    const add = (section: StageSection, field: Extract<PublishIssue, { stage: StageBlueprint }>['field'], task: string) => {
      issues.push({ stage, section, field, message: `第 ${stage.orderIndex + 1} 關 · ${task}` });
    };
    const designed = needsPuzzleReview(puzzleFacts(blueprint, stage));
    if (missing(stage.title, '第一關：起點線索') || /^新關卡 \d+$/.test(stage.title.trim())) add('關卡', '名稱', '填寫關卡名稱');
    else if (!designed && blueprint.stages.some(other => other.id !== stage.id && titleKey(other.title) === titleKey(stage.title))) add('關卡', '名稱', '關卡名稱重複');
    if (missing(stage.routeRiddle, '請寫下引導玩家前往此關卡所在地的謎語。')) add('抵達', '謎語', '填寫目的地謎語');
    if (missing(stage.questionContent, '請輸入解謎題目內容。')) add('題目', '題目', '填寫題目');
    if (stage.puzzleSpec && !stage.questionDraft) add('題目', '題目', '想法已變更，請重新產生規格與題目');
    if (designed) {
      for (const finding of reviewStage(blueprint, stage)) {
        if (finding.severity === 'warning' || finding.field === 'scriptTitle' || finding.field === 'scriptDescription') continue;
        const [section, field] = reviewTargets[finding.field];
        issues.push({ stage, section, field, finding, message: `第 ${stage.orderIndex + 1} 關 · ${finding.label}：${finding.problem}` });
      }
    }
    if (!blueprint.props.some(prop => prop.stageId === stage.id && prop.usageType !== 'BADGE'
      && (prop.promptZh.trim() || prop.promptEn.trim() || prop.fileUrl?.trim() || prop.overlayText?.trim()))) add('題目', '道具', '補上道具提示詞或成品');
    if (stage.arrivalMode === 'LOCATION_CODE' && missing(stage.arrivalCode.toUpperCase(), 'CODE')) add('抵達', '暗號', '設定地點暗號');
    if (stage.arrivalMode === 'QR_CODE' && !stage.arrivalToken.trim()) add('抵達', 'QR', '補上抵達 QR 或更換驗證方式');
    const answers = stage.acceptedAnswers;
    if (!designed) {
      const protectedAnswers = answers.filter(answer => titleKey(answer).length >= 2);
      if (leaksAnswer(stage.title, protectedAnswers)) add('關卡', '名稱', '關名洩漏正解');
      if (leaksAnswer(stage.routeRiddle, protectedAnswers)) add('抵達', '謎語', '抵達謎語洩漏正解');
      if (stage.routeHints.some(hint => leaksAnswer(hint.content, protectedAnswers))) add('抵達', '謎語', '抵達提示洩漏正解');
      if (leaksAnswer(stage.questionContent, protectedAnswers)) add('題目', '題目', '題目洩漏正解');
      if (stage.puzzleHints.some(hint => leaksAnswer(hint.title + ' ' + hint.content, protectedAnswers))) add('提示', '提示', '提示洩漏正解');
    }
    if (!answers.length || answers.some(answer => !normalizeAnswer(answer, stage.matchOptions))) add('答案', '答案', '設定正確答案');
    else if (answers.length === 1 && answers[0].trim() === '1234') add('答案', '答案', '更換預設答案 1234');
    if (stage.questionType !== 'PASSWORD' && (new Set(stage.choices).size < 2 || answers.some(answer => !stage.choices.includes(answer)))) {
      add('答案', '選項', '至少兩個選項，正解須在其中');
    }
    if (stage.questionType === 'SINGLE_CHOICE' && answers.length > 1) add('答案', '答案', '單選題只選一個正解');
    if (!stage.puzzleHints.length) add('提示', '提示', '新增解謎提示');
    else if (stage.puzzleHints.some(hint => !hint.content.trim() && !hint.imageUrl?.trim())) add('提示', '提示', '補上或移除空白提示');
  }
  return issues;
}

export function checkPublishable(blueprint: GameBlueprint) {
  const issues = publishIssues(blueprint);
  if (issues.length) throw new Error(issues.map(issue => issue.message).join('；'));
}

export function roomBlueprint(blueprint: GameBlueprint): GameBlueprint {
  checkPublishable(blueprint);
  const snapshot = structuredClone(blueprint);
  const designed = new Set(snapshot.stages.filter(stage => stage.puzzleSpec).map(stage => stage.id));
  snapshot.props = snapshot.props.filter(prop => !designed.has(prop.stageId));
  for (const stage of snapshot.stages) {
    if (!stage.puzzleSpec) continue;
    if (leaksAnswer(stage.explanation, [stage.puzzleSpec.answer])) stage.explanation = '';
    delete stage.puzzleSpec;
    delete stage.questionIdea;
    delete stage.questionDraft;
  }
  return snapshot;
}
