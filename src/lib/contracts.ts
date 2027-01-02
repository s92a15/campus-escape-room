import * as z from 'zod/v4/mini';
import { puzzleSpec } from '../../supabase/functions/ai-copilot/spec';
import type { GameBlueprint, PlayerSessionState } from '../types/domain';

const text = z.string();
const numeric = z.number();
const flag = z.boolean();
const nullableText = z.nullable(text);
const strings = z.array(text);
const nonEmpty = text.check(z.minLength(1));
export const playerSession = z.object({ roomId: nonEmpty, playerId: nonEmpty, sessionToken: nonEmpty });
export const stageActionResult = z.object({ ok: flag, message: text });
export const answerResult = z.object({
  correct: flag, message: text, cooldownUntil: nullableText, remainingAttemptsBeforeCooldown: numeric,
  alreadyCleared: z.optional(flag), earnedScore: z.optional(numeric),
  isFirstBlood: z.optional(flag), isRoomCompleted: z.optional(flag),
});

const inputMode = z.enum(['BOXED', 'TEXT']);
const storyFields = {
  title: text,
  themeId: z.enum(['campus', 'manor', 'cyber', 'archive']),
  styleAnchor: text,
  introTitle: text,
  introContent: text,
  outroSuccessContent: text,
  outroTimeoutContent: text,
  orderMode: z.enum(['FREE', 'SEQUENTIAL']),
  hasFinalStage: flag,
  timeLimitSec: numeric,
  scoringConfig: z.object({
    defaultBaseScore: numeric, defaultFirstBloodBonus: numeric, completionBonus: numeric,
    minStageScore: numeric, wrongAnswerPenalty: numeric, freeWrongAttempts: numeric,
  }),
  antiCheatConfig: z.object({
    cooldownThreshold: numeric, cooldownSeconds: numeric, progressiveCooldown: flag, stuckAlertMinutes: numeric,
  }),
};

const stageFields = {
  id: text,
  orderIndex: numeric,
  isFinalStage: flag,
  title: text,
  badgeConfig: z.object({ label: text, iconName: text, color: text, imageUrl: z.optional(text) }),
  arrivalMode: z.enum(['QR_CODE', 'LOCATION_CODE', 'SELF_CONFIRM']),
  arrivalInputMode: inputMode,
  mediaAttachments: z.array(z.object({
    id: text, type: z.enum(['image', 'audio', 'pdf', 'link']), title: text, url: text, durationSec: z.optional(numeric),
  })),
  questionType: z.enum(['PASSWORD', 'SINGLE_CHOICE', 'MULTI_CHOICE']),
  choices: strings,
  answerInputMode: inputMode,
  baseScore: numeric,
  firstBloodBonus: numeric,
};

const hintFields = { id: text, orderIndex: numeric, title: text, unlockDelaySec: numeric, penaltyPoints: numeric };
const playerStage = z.object({
  ...stageFields,
  locationNote: z.optional(text), firstClearAvailable: z.optional(flag), helpRequested: z.optional(flag),
  status: z.enum(['LOCKED', 'AVAILABLE', 'NAVIGATING', 'SOLVING', 'CLEARED']),
  isRecommendedStart: flag,
  arrivalSlotCount: z.nullable(numeric),
  routeRiddle: nullableText,
  routeRiddleImageUrl: z.optional(nullableText),
  routeHints: z.array(z.object({ id: text, penaltyPoints: numeric, unlocked: flag, content: nullableText })),
  questionContent: nullableText,
  answerSlotCount: numeric,
  numericAnswer: z.optional(flag),
  allowAnswerOverflow: flag,
  puzzleHints: z.array(z.object({
    ...hintFields, unlocked: flag, content: nullableText, imageUrl: z.optional(nullableText),
  })),
  wrongAttempts: numeric,
  consecutiveWrong: numeric,
  cooldownUntil: nullableText,
  arrivedAt: nullableText,
  clearedAt: nullableText,
  earnedScore: numeric,
  isFirstBlood: flag,
  explanation: nullableText,
  storyFragment: nullableText,
});

const leaderboard = z.pipe(z.array(z.object({
  participantId: text, name: text, memberNames: strings, clearedCount: numeric, totalRequired: numeric,
  isCompleted: flag, totalScore: numeric, scoreAdjustment: numeric, completionBonusEarned: numeric,
  effectiveElapsedMs: numeric, lastClearedAt: nullableText, totalWrongAttempts: numeric, totalHintsUnlocked: numeric,
})), z.transform(entries => entries
  .filter(entry => entry.memberNames.length > 0)
  .map(entry => entry.isCompleted && entry.clearedCount < entry.totalRequired
    ? { ...entry, clearedCount: entry.totalRequired }
    : entry)));

export function parseLeaderboard(data: unknown) {
  return leaderboard.parse(data);
}

export const playerState = z.object({
  joinedNames: z.optional(strings),
  serverNowMs: z.optional(numeric),
  room: z.object({
    ...storyFields,
    id: text, roomCode: text, playMode: z.enum(['SOLO', 'TEAM']),
    teamRule: z.enum(['PRESET_SELECT', 'PLAYER_CREATE', 'HOST_RANDOM']), allowSplitTeam: flag,
    status: z.enum(['WAITING', 'INTRO', 'PLAYING', 'PAUSED', 'ENDED', 'ARCHIVED']),
    startedAt: nullableText, pausedAt: nullableText, totalPausedMs: numeric, endedAt: nullableText,
  }),
  player: z.object({
    id: text, displayName: text, teamId: nullableText, teamName: nullableText, teamMembers: strings,
  }),
  participantId: text,
  stages: z.array(playerStage),
  totalScore: numeric,
  clearedCount: numeric,
  totalRequired: numeric,
  isCompleted: flag,
  broadcasts: z.array(z.object({ id: text, roomId: text, content: text, createdAt: text })),
  leaderboard,
  teams: z.array(z.object({ id: text, name: text, memberCount: numeric })),
});

export function parsePlayerState(data: unknown): PlayerSessionState {
  return playerState.parse(data);
}

export const offlineKit = z.array(z.object({
  id: nonEmpty, routeRiddle: text, routeRiddleImageUrl: z.optional(nullableText),
  questionContent: text, mediaAttachments: stageFields.mediaAttachments, choices: strings,
  explanation: text, storyFragment: text,
  routeHints: z.array(z.object({ id: text, content: text })),
  puzzleHints: z.array(z.object({ id: text, content: text, imageUrl: z.optional(nullableText) })),
  matchOptions: z.object({ ignoreCase: flag, ignoreWhitespace: flag, normalizeFullWidth: flag, ignorePunctuation: flag }),
  arrivalDigest: text, answerDigests: strings,
})).check(z.minLength(1));

export const playAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('select'), stageId: nonEmpty }),
  z.object({ type: z.literal('arrive'), stageId: nonEmpty, proof: z.object({
    locationCode: z.optional(text), qrToken: z.optional(text), selfConfirm: z.optional(flag),
  }) }),
  z.object({ type: z.literal('answer'), stageId: nonEmpty, submitted: z.union([text, strings]) }),
  z.object({ type: z.literal('hint'), stageId: nonEmpty, hintId: nonEmpty, kind: z.enum(['route', 'puzzle']) }),
]);
export const playEvent = z.object({
  id: nonEmpty, at: numeric, participantId: nonEmpty, action: playAction, success: flag,
});
export type OfflineKit = z.infer<typeof offlineKit>;
export type PlayAction = z.infer<typeof playAction>;
export type PlayEvent = z.infer<typeof playEvent>;

const blueprint = z.object({
  ...storyFields,
  id: text, ownerId: text, description: text, targetAudience: text, coverImageUrl: z.optional(text),
  createdAt: text, updatedAt: text,
  stages: z.array(z.object({
    ...stageFields,
    id: text.check(z.minLength(1)),
    blueprintId: text, locationNote: text, routeRiddle: text, routeRiddleImageUrl: z.optional(text),
    routeHints: z.array(z.object({ id: text, content: text, penaltyPoints: numeric })),
    arrivalToken: text, arrivalCode: text, questionContent: text, acceptedAnswers: strings,
    questionIdea: z.optional(text), questionDraft: z.optional(text), puzzleSpec: z.optional(puzzleSpec),
    matchOptions: z.object({ ignoreCase: flag, ignoreWhitespace: flag, normalizeFullWidth: flag, ignorePunctuation: flag }),
    answerSlotCountOverride: z.nullable(numeric),
    puzzleHints: z.array(z.object({ ...hintFields, content: text, imageUrl: z.optional(text) })),
    explanation: text, storyFragment: text,
  })).check(z.minLength(1)),
  props: z.array(z.object({
    isDesign: z.optional(flag),
    id: text, blueprintId: text, stageId: text, usageType: z.enum(['PRINTABLE_POSTER', 'DIGITAL_CLUE', 'BADGE']),
    title: text, clueSpec: strings, aspectRatio: z.enum(['3:4', '4:3', '1:1', '16:9']),
    textOverlayMode: z.enum(['NO_TEXT', 'BLANK_ZONE_OVERLAY']), overlayTitle: z.optional(text), overlayText: z.optional(text),
    promptEn: text, promptZh: text, negativePrompt: text, status: z.enum(['PROMPT_ONLY', 'UPLOADED', 'GENERATED']),
    fileUrl: z.optional(text), printNote: text,
  })),
});

export function parseBlueprint(data: unknown): GameBlueprint {
  const result = blueprint.safeParse(data);
  if (!result.success) throw new Error('劇本格式不完整，請使用由劇本庫匯出的 JSON 檔案。');
  return result.data;
}
