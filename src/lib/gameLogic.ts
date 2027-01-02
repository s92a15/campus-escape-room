import { isReusableArt } from '../../supabase/functions/ai-copilot/art';
import type {
  AntiCheatConfig,
  BroadcastMessage,
  CreateRoomParams,
  GameBlueprint,
  LeaderboardEntry,
  MatchOptions,
  Player,
  PropAsset,
  QuestionType,
  RoomSession,
  StageBlueprint,
  StageProgress,
  SubmitAnswerResult,
  Team,
} from '../types/domain';
import { THEMES } from '../themes/themes';

const SAFE_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function hostRescueBlock(status: RoomSession['status']) {
  if (status === 'ENDED' || status === 'ARCHIVED') return '遊戲已結束。';
  if (status !== 'PLAYING' && status !== 'PAUSED') return '開賽後才能救援與調分。';
  return null;
}

export function generateCode(length = 6): string {
  let result = '';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      result += SAFE_CODE_CHARS[bytes[i] % SAFE_CODE_CHARS.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      result += SAFE_CODE_CHARS[Math.floor(Math.random() * SAFE_CODE_CHARS.length)];
    }
  }
  return result;
}

export function generateArrivalToken(): string {
  return `qr_${generateCode(10).toLowerCase()}_${Date.now().toString(36)}`;
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${generateCode(6).toLowerCase()}`;
}

export function toHalfWidth(str: string): string {
  return str.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
}

export function normalizeAnswer(input: string, options: MatchOptions): string {
  let value = input;
  if (options.normalizeFullWidth) {
    value = toHalfWidth(value);
  }
  if (options.ignoreWhitespace) {
    value = value.replace(/\s+/g, '');
  } else {
    value = value.trim();
  }
  if (options.ignorePunctuation) {
    value = value.replace(/[\p{P}\p{S}]+/gu, '');
  }
  if (options.ignoreCase) {
    value = value.toLowerCase();
  }
  return value;
}

export function checkAnswer(
  submitted: string | string[],
  acceptedAnswers: string[],
  options: MatchOptions,
  questionType: QuestionType
): boolean {
  if (acceptedAnswers.length === 0) return false;

  if (questionType === 'MULTI_CHOICE') {
    const submittedList = (Array.isArray(submitted) ? submitted : [submitted])
      .map((s) => normalizeAnswer(s, options))
      .filter(Boolean)
      .sort();
    const expectedList = acceptedAnswers
      .map((s) => normalizeAnswer(s, options))
      .filter(Boolean)
      .sort();
    if (submittedList.length !== expectedList.length) return false;
    return submittedList.every((val, idx) => val === expectedList[idx]);
  }

  const submittedNorm = normalizeAnswer(Array.isArray(submitted) ? submitted.join('') : submitted, options);
  if (!submittedNorm) return false;
  return acceptedAnswers.some((ans) => normalizeAnswer(ans, options) === submittedNorm);
}

export interface AnswerSlotInfo {
  slotCount: number;
  maxAcceptedLength: number;
  hasLengthMismatch: boolean;
  allowOverflow: boolean;
}

export function countUnicodeChars(str: string): number {
  return Array.from(str.replace(/\s+/g, '')).length;
}

export function computeAnswerSlotCount(
  acceptedAnswers: string[],
  overrideCount?: number | null
): AnswerSlotInfo {
  const cleaned = acceptedAnswers.map((a) => a.trim()).filter(Boolean);
  const lengths = cleaned.map((a) => countUnicodeChars(a));
  if (!lengths.length) return { slotCount: 0, maxAcceptedLength: 0, hasLengthMismatch: false, allowOverflow: false };
  const primaryLength = lengths[0];
  const maxAcceptedLength = Math.max(...lengths);
  const slotCount =
    typeof overrideCount === 'number' && overrideCount >= 1
      ? Math.min(24, Math.floor(overrideCount))
      : Math.max(1, Math.min(24, primaryLength));
  const hasLengthMismatch = lengths.some((len) => len !== slotCount);
  const allowOverflow = maxAcceptedLength > slotCount;
  return {
    slotCount,
    maxAcceptedLength,
    hasLengthMismatch,
    allowOverflow,
  };
}

export function computeStageScore(params: {
  baseScore: number;
  firstBloodBonus: number;
  isFirstBlood: boolean;
  puzzlePenalty: number;
  routePenalty: number;
}): number {
  return params.baseScore + (params.isFirstBlood ? params.firstBloodBonus : 0) - params.puzzlePenalty - params.routePenalty;
}

export function progressScore(stage: StageBlueprint, progress: StageProgress | undefined, isFirstBlood: boolean) {
  const puzzlePenalty = stage.puzzleHints.reduce((sum, hint) => sum + (progress?.unlockedHintIds.includes(hint.id) ? hint.penaltyPoints : 0), 0);
  const routePenalty = stage.routeHints.reduce((sum, hint) => sum + (progress?.unlockedRouteHintIds.includes(hint.id) ? hint.penaltyPoints : 0), 0);
  return {
    penalty: puzzlePenalty + routePenalty,
    earnedScore: computeStageScore({ ...stage, isFirstBlood, puzzlePenalty, routePenalty }),
  };
}

export function computeEffectiveElapsedMs(room: Pick<RoomSession, 'startedAt' | 'pausedAt' | 'totalPausedMs' | 'endedAt'>, nowMs = Date.now()): number {
  if (!room.startedAt) return 0;
  const startMs = new Date(room.startedAt).getTime();
  const endRef = room.endedAt ? new Date(room.endedAt).getTime() : room.pausedAt ? new Date(room.pausedAt).getTime() : nowMs;
  return Math.max(0, endRef - startMs - room.totalPausedMs);
}

export function computeRemainingSeconds(room: Pick<RoomSession, 'startedAt' | 'pausedAt' | 'totalPausedMs' | 'endedAt' | 'timeLimitSec'>, nowMs = Date.now()): number {
  if (room.timeLimitSec <= 0) return 0;
  if (!room.startedAt) return room.timeLimitSec;
  const elapsedSec = Math.floor(computeEffectiveElapsedMs(room, nowMs) / 1000);
  return Math.max(0, room.timeLimitSec - elapsedSec);
}

export function remainingBroadcastMs(message: BroadcastMessage, nowMs: number) {
  const ageMs = nowMs - Date.parse(message.createdAt);
  return Number.isFinite(ageMs) ? Math.max(0, 30_000 - Math.max(0, ageMs)) : 0;
}

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function buildLeaderboard(params: {
  room: RoomSession;
  teams: Team[];
  players: Player[];
  progress: StageProgress[];
  nowMs?: number;
}): LeaderboardEntry[] {
  const { room, teams, players, progress, nowMs = Date.now() } = params;
  const stages = room.blueprintSnapshot.stages;
  const totalRequired = stages.length;
  const completionBonus = room.blueprintSnapshot.scoringConfig.completionBonus;
  const activePlayers = players.filter((p) => !p.isKicked);

  const entries: LeaderboardEntry[] =
    room.playMode === 'TEAM'
      ? teams.filter(team => activePlayers.some(player => player.teamId === team.id)).map((team) => {
          const teamMembers = activePlayers.filter((p) => p.teamId === team.id).map((p) => p.displayName);
          const teamProg = progress.filter((pr) => pr.participantId === team.id);
          return toLeaderboardEntry({
            participantId: team.id,
            name: team.name,
            memberNames: teamMembers,
            progressRows: teamProg,
            scoreAdjustment: team.scoreAdjustment,
            totalRequired,
            completionBonus,
            room,
            nowMs,
          });
        })
      : activePlayers.map((player) => {
          const pProg = progress.filter((pr) => pr.participantId === player.id);
          return toLeaderboardEntry({
            participantId: player.id,
            name: player.displayName,
            memberNames: [player.displayName],
            progressRows: pProg,
            scoreAdjustment: player.scoreAdjustment ?? 0,
            totalRequired,
            completionBonus,
            room,
            nowMs,
          });
        });

  return sortLeaderboard(entries);
}

function toLeaderboardEntry(params: {
  participantId: string;
  name: string;
  memberNames: string[];
  progressRows: StageProgress[];
  scoreAdjustment: number;
  totalRequired: number;
  completionBonus: number;
  room: RoomSession;
  nowMs: number;
}): LeaderboardEntry {
  const { participantId, name, memberNames, progressRows, scoreAdjustment, totalRequired, completionBonus, room, nowMs } = params;
  const cleared = progressRows.filter((p) => p.status === 'CLEARED');
  const clearedCount = cleared.length;
  const isCompleted = totalRequired > 0 && clearedCount >= totalRequired;
  const stageScoreSum = cleared.reduce((acc, row) => acc + row.earnedScore, 0);
  const completionBonusEarned = isCompleted ? completionBonus : 0;
  const lastClearedAt = cleared
    .map((c) => c.clearedAt)
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1) ?? null;

  const effectiveElapsedMs =
    isCompleted && lastClearedAt && room.startedAt
      ? cleared.find(row => row.clearedAt === lastClearedAt)?.clearedElapsedMs
        ?? Math.max(0, Date.parse(lastClearedAt) - Date.parse(room.startedAt) - room.totalPausedMs)
      : computeEffectiveElapsedMs(room, nowMs);

  return {
    participantId,
    name,
    memberNames,
    clearedCount,
    totalRequired,
    isCompleted,
    totalScore: stageScoreSum + completionBonusEarned + scoreAdjustment,
    scoreAdjustment,
    completionBonusEarned,
    effectiveElapsedMs,
    lastClearedAt,
    totalWrongAttempts: progressRows.reduce((acc, r) => acc + r.wrongAttempts, 0),
    totalHintsUnlocked: progressRows.reduce((acc, row) => acc + row.unlockedHintIds.length + row.unlockedRouteHintIds.length, 0),
  };
}

export function sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    // 1. Completed before incomplete
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? -1 : 1;
    // If neither completed, sort by badges cleared descending first
    if (!a.isCompleted && a.clearedCount !== b.clearedCount) {
      return b.clearedCount - a.clearedCount;
    }
    // 2. Higher total score
    if (a.totalScore !== b.totalScore) return b.totalScore - a.totalScore;
    // 3. Shorter effective elapsed time
    if (a.effectiveElapsedMs !== b.effectiveElapsedMs) return a.effectiveElapsedMs - b.effectiveElapsedMs;
    // 4. Earlier last cleared timestamp
    if (a.lastClearedAt && b.lastClearedAt && a.lastClearedAt !== b.lastClearedAt) {
      return new Date(a.lastClearedAt).getTime() - new Date(b.lastClearedAt).getTime();
    }
    return a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0;
  });
}

export function printableLayers(prop: Pick<PropAsset, 'usageType' | 'clueSpec' | 'aspectRatio'>) {
  if (prop.usageType !== 'PRINTABLE_POSTER' || prop.clueSpec.length !== 3 || !prop.clueSpec.every(isReusableArt)) return;
  const [library, base, distractors] = prop.clueSpec.map(prompt => prompt.replace(/\b(?:3:4|4:3|1:1|16:9)\b/g, prop.aspectRatio));
  return { library, base, distractors };
}

export function buildPropImagePrompt(
  prop: Pick<PropAsset, 'title' | 'usageType' | 'clueSpec' | 'aspectRatio' | 'textOverlayMode' | 'overlayText'>,
  blueprint: Pick<GameBlueprint, 'themeId' | 'styleAnchor' | 'targetAudience'>,
  format: 'natural' | 'tagged' = 'natural'
): { promptEn: string; negativePrompt: string } {
  const theme = THEMES[blueprint.themeId];
  const anchor = blueprint.styleAnchor.trim() || theme.styleAnchor;
  const printable = prop.usageType === 'PRINTABLE_POSTER';
  const layers = printableLayers(prop);
  const title = printable ? '' : prop.title;
  const style = layers ? '' : printable && !isReusableArt(anchor) ? theme.englishName : anchor;
  const clues = printable
    ? layers?.library ?? 'Reusable A4 cutout assets mixed with varied distractors, flat front view, plain solid background for removal, cut margins and bleed. No fixed layout, groupings, hands, tabletop or 3D render.'
    : prop.clueSpec.join(format === 'tagged' ? ', ' : '; ');
  const cluePart = !printable && clues ? `Key visual clues that must be clearly depicted: ${clues}.` : clues;
  const usageDesc =
    prop.usageType === 'BADGE'
      ? 'Clean centered emblem icon suitable for a collectible game badge.'
      : prop.usageType === 'PRINTABLE_POSTER'
      ? 'High-contrast printable A4 puzzle material with crisp readable details.'
      : 'Digital clue illustration optimized for mobile screen zoom inspection.';

  const textRule =
    prop.textOverlayMode === 'BLANK_ZONE_OVERLAY'
      ? 'Leave a clean uncluttered blank parchment or panel zone in the center for later Chinese text overlay. Do NOT generate any letters, words, numbers, or characters anywhere on the image.'
      : 'Pure visual storytelling clue with zero text, zero letters, zero numbers, zero captions, and zero watermarks.';

  const ratioDesc = `Aspect ratio ${prop.aspectRatio}.`;
  const negativePrompt =
    'text, letters, chinese characters, garbled typography, watermark, signature, blurry details, low contrast, distorted hands, extra fingers, neon purple-blue gradient, photorealistic clutter';

  if (format === 'tagged') {
    const promptEn = [
      title,
      style,
      clues,
      prop.textOverlayMode === 'BLANK_ZONE_OVERLAY' ? 'blank clean center space for overlay' : 'no text',
      'high contrast, print-ready',
      `--ar ${prop.aspectRatio}`,
      `--no text, letters, watermark, garbled typography`,
    ]
      .filter(Boolean)
      .join(', ');
    return { promptEn, negativePrompt };
  }

  const promptEn = [usageDesc, title && `${title}.`, cluePart, style && `Visual style: ${style}.`, textRule, ratioDesc]
    .filter(Boolean)
    .join(' ');
  return { promptEn, negativePrompt };
}

export function recordWrongAnswer(
  progress: Pick<StageProgress, 'wrongAttempts' | 'consecutiveWrong' | 'cooldownUntil'>,
  { cooldownThreshold, cooldownSeconds }: AntiCheatConfig,
  now: number
): SubmitAnswerResult {
  const streak = progress.cooldownUntil ? 1 : progress.consecutiveWrong + 1;
  const remaining = Math.max(0, cooldownThreshold - streak);
  progress.wrongAttempts++;
  progress.consecutiveWrong = remaining ? streak : 0;
  progress.cooldownUntil = !remaining && cooldownSeconds > 0 ? new Date(now + cooldownSeconds * 1000).toISOString() : null;
  return {
    correct: false,
    cooldownUntil: progress.cooldownUntil,
    remainingAttemptsBeforeCooldown: remaining,
    message: progress.cooldownUntil ? `答案不正確，已啟動 ${cooldownSeconds} 秒冷卻保護。` : `答案不正確，再試試看（再錯 ${remaining} 次將冷卻）。`,
  };
}

export function exportLeaderboardCsv(_room: RoomSession, entries: LeaderboardEntry[]): string {
  const header = ['排名', '名稱', '隊員', '狀態', '徽章數', '總關卡數', '總積分', '手動調分', '完賽獎勵分', '有效耗時', '答錯次數', '開啟提示數'];
  const rows = entries.map((e, idx) => [
    String(idx + 1),
    e.name,
    e.memberNames.join(' / '),
    e.isCompleted ? '已完賽' : '未完賽',
    String(e.clearedCount),
    String(e.totalRequired),
    String(e.totalScore),
    String(e.scoreAdjustment),
    String(e.completionBonusEarned),
    formatDurationMs(e.effectiveElapsedMs),
    String(e.totalWrongAttempts),
    String(e.totalHintsUnlocked),
  ]);
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const lines = [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
  // UTF-8 BOM ensures Excel / Google Sheets open Traditional Chinese cleanly
  return `\uFEFF${lines}\r\n`;
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;'): void {
  downloadBlob(filename, new Blob([content], { type: mimeType }));
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function isStageUnlockedForParticipant(
  stage: Pick<StageBlueprint, 'id' | 'isFinalStage' | 'orderIndex'>,
  allStages: Pick<StageBlueprint, 'id' | 'isFinalStage' | 'orderIndex'>[],
  clearedStageIds: Set<string>,
  orderMode: 'FREE' | 'SEQUENTIAL'
): boolean {
  if (clearedStageIds.has(stage.id)) return true;
  const normalStages = allStages.filter((s) => !s.isFinalStage).sort((a, b) => a.orderIndex - b.orderIndex);
  if (stage.isFinalStage) {
    return normalStages.every((s) => clearedStageIds.has(s.id));
  }
  if (orderMode === 'FREE') return true;
  return normalStages.every(previous => previous.orderIndex >= stage.orderIndex || clearedStageIds.has(previous.id));
}

export function presetTeamError(names: string[]) {
  if (!names.length) return '請至少設定一支預設隊伍。';
  if (new Set(names).size !== names.length) return '隊伍名稱不可重複。';
  return '';
}

export function presetTeamNames(params: CreateRoomParams): string[] {
  if (params.playMode !== 'TEAM' || params.teamRule !== 'PRESET_SELECT') return [];
  const names = (params.presetTeamNames ?? []).map(name => name.trim()).filter(Boolean);
  const error = presetTeamError(names);
  if (error) throw new Error(error);
  return names;
}

export function recommendedStart(blueprint: GameBlueprint, index: number) {
  const stages = blueprint.stages.filter(stage => !stage.isFinalStage).sort((left, right) => left.orderIndex - right.orderIndex);
  return stages[blueprint.orderMode === 'SEQUENTIAL' ? 0 : index % stages.length]?.id ?? null;
}
