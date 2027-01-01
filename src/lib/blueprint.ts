import { THEMES } from '../themes/themes';
import type { GameBlueprint, PuzzleHint, StageBlueprint } from '../types/domain';
import { generateArrivalToken, generateId, normalizeAnswer } from './gameLogic';

export function draftKey(blueprint: GameBlueprint) {
  return `campus_escape_draft:${blueprint.ownerId}:${blueprint.id}`;
}

export function blankHint(orderIndex: number): PuzzleHint {
  return { id: generateId('h'), orderIndex, title: '', content: '', unlockDelaySec: 0, penaltyPoints: 0 };
}

export function blankStage(blueprint: GameBlueprint): StageBlueprint {
  return {
    id: generateId('st'), blueprintId: blueprint.id, orderIndex: blueprint.stages.length, isFinalStage: false,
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
    antiCheatConfig: { cooldownThreshold: 3, cooldownSeconds: 20, progressiveCooldown: true, stuckAlertMinutes: 8 },
    stages: [], props: [], createdAt: now, updatedAt: now,
  };
  return { ...blueprint, stages: [blankStage(blueprint)] };
}

export function stageLabel(stage: StageBlueprint) {
  return stage.title.trim() || `未命名關卡 ${stage.orderIndex + 1}`;
}

export function publishIssues(blueprint: GameBlueprint) {
  const issues: { stage?: StageBlueprint; message: string }[] = [];
  const missing = (value: string, placeholder: string) => !value.trim() || value.trim() === placeholder;
  if (missing(blueprint.title, '全新校園密室劇本')) issues.push({ message: '請填寫劇本標題' });
  if (missing(blueprint.description, '請填寫劇本簡介與背景故事。')) issues.push({ message: '請填寫劇本簡介' });
  if (!Number.isInteger(blueprint.timeLimitSec / 60) || blueprint.timeLimitSec < 300 || blueprint.timeLimitSec > 14400) {
    issues.push({ message: '限時需為 5 至 240 分鐘的整數' });
  }
  if (!blueprint.stages.some(stage => !stage.isFinalStage)) issues.push({ message: '請保留至少一個一般關卡' });
  for (const stage of blueprint.stages) {
    const fields = [];
    if (missing(stage.title, '第一關：起點線索') || /^新關卡 \d+$/.test(stage.title.trim())) fields.push('關卡名稱');
    if (missing(stage.routeRiddle, '請寫下引導玩家前往此關卡所在地的謎語。')) fields.push('目的地謎語');
    if (missing(stage.questionContent, '請輸入解謎題目內容。')) fields.push('題目');
    if (stage.arrivalMode === 'LOCATION_CODE' && missing(stage.arrivalCode.toUpperCase(), 'CODE')) fields.push('地點暗號');
    if (stage.arrivalMode === 'QR_CODE' && !stage.arrivalToken.trim()) fields.push('抵達 QR');
    const answers = stage.acceptedAnswers;
    if (!answers.length || answers.some(answer => !normalizeAnswer(answer, stage.matchOptions))
      || (answers.length === 1 && answers[0].trim() === '1234')) fields.push('有效答案（不可沿用預設 1234）');
    if (stage.questionType !== 'PASSWORD' && (new Set(stage.choices).size < 2 || answers.some(answer => !stage.choices.includes(answer)))) {
      fields.push('至少兩個選項，且正解須在選項內');
    }
    if (stage.puzzleHints.some(hint => !hint.content.trim() && !hint.imageUrl)) fields.push('提示內容（或移除空列）');
    if (fields.length) issues.push({ stage, message: `「${stageLabel(stage)}」請補齊或修改：${fields.join('、')}` });
  }
  return issues;
}

export function checkPublishable(blueprint: GameBlueprint) {
  const issues = publishIssues(blueprint);
  if (issues.length) throw new Error(issues.map(issue => issue.message).join('；'));
}
