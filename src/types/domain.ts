import type { OfflineKit, PlayEvent } from '../lib/contracts';
import type { PuzzleSpec } from '../../supabase/functions/ai-copilot/spec';

export type ThemeId = 'campus' | 'manor' | 'cyber' | 'archive';
export type OrderMode = 'FREE' | 'SEQUENTIAL';
export type PlayMode = 'SOLO' | 'TEAM';
export type TeamRule = 'PRESET_SELECT' | 'PLAYER_CREATE' | 'HOST_RANDOM';
export type RoomStatus = 'WAITING' | 'INTRO' | 'PLAYING' | 'PAUSED' | 'ENDED' | 'ARCHIVED';
export type StageStatus = 'LOCKED' | 'AVAILABLE' | 'NAVIGATING' | 'SOLVING' | 'CLEARED';
export type ArrivalMode = 'QR_CODE' | 'LOCATION_CODE' | 'SELF_CONFIRM';
export type QuestionType = 'PASSWORD' | 'SINGLE_CHOICE' | 'MULTI_CHOICE';
export type AnswerInputMode = 'BOXED' | 'TEXT';
export type PropUsageType = 'PRINTABLE_POSTER' | 'DIGITAL_CLUE' | 'BADGE';
export type TextOverlayMode = 'NO_TEXT' | 'BLANK_ZONE_OVERLAY';
export type AspectRatioOption = '3:4' | '4:3' | '1:1' | '16:9';
export type PropStatus = 'PROMPT_ONLY' | 'UPLOADED' | 'GENERATED';
export type AiProviderKind = 'gemini' | 'openai_compatible';

export interface ScoringConfig {
  defaultBaseScore: number;
  defaultFirstBloodBonus: number;
  completionBonus: number;
  minStageScore: number;
  wrongAnswerPenalty: number;
  freeWrongAttempts: number;
}

export interface AntiCheatConfig {
  cooldownThreshold: number;
  cooldownSeconds: number;
  progressiveCooldown: boolean;
  stuckAlertMinutes: number;
}

export interface MatchOptions {
  ignoreCase: boolean;
  ignoreWhitespace: boolean;
  normalizeFullWidth: boolean;
  ignorePunctuation: boolean;
}

export interface BadgeConfig {
  label: string;
  iconName: string;
  color: string;
  imageUrl?: string;
}

export interface MediaAttachment {
  id: string;
  type: 'image' | 'audio' | 'pdf' | 'link';
  title: string;
  url: string;
  durationSec?: number;
}

export interface PuzzleHint {
  id: string;
  orderIndex: number;
  title: string;
  content: string;
  imageUrl?: string;
  unlockDelaySec: number;
  penaltyPoints: number;
}

export interface RouteHint {
  id: string;
  content: string;
  penaltyPoints: number;
}

export interface StageBlueprint {
  id: string;
  blueprintId: string;
  orderIndex: number;
  isFinalStage: boolean;
  title: string;
  locationNote: string;
  badgeConfig: BadgeConfig;
  routeRiddle: string;
  routeRiddleImageUrl?: string;
  routeHints: RouteHint[];
  arrivalMode: ArrivalMode;
  arrivalToken: string;
  arrivalCode: string;
  arrivalInputMode: AnswerInputMode;
  questionIdea?: string;
  questionDraft?: string;
  puzzleSpec?: PuzzleSpec;
  questionContent: string;
  mediaAttachments: MediaAttachment[];
  questionType: QuestionType;
  choices: string[];
  acceptedAnswers: string[];
  matchOptions: MatchOptions;
  answerInputMode: AnswerInputMode;
  answerSlotCountOverride: number | null;
  puzzleHints: PuzzleHint[];
  baseScore: number;
  firstBloodBonus: number;
  explanation: string;
  storyFragment: string;
}

export interface PropAsset {
  isDesign?: boolean;
  id: string;
  blueprintId: string;
  stageId: string;
  usageType: PropUsageType;
  title: string;
  clueSpec: string[];
  aspectRatio: AspectRatioOption;
  textOverlayMode: TextOverlayMode;
  overlayTitle?: string;
  overlayText?: string;
  promptEn: string;
  promptZh: string;
  negativePrompt: string;
  status: PropStatus;
  fileUrl?: string;
  printNote: string;
}

export interface GameBlueprint {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  targetAudience: string;
  themeId: ThemeId;
  styleAnchor: string;
  coverImageUrl?: string;
  introTitle: string;
  introContent: string;
  outroSuccessContent: string;
  outroTimeoutContent: string;
  orderMode: OrderMode;
  hasFinalStage: boolean;
  timeLimitSec: number;
  scoringConfig: ScoringConfig;
  antiCheatConfig: AntiCheatConfig;
  stages: StageBlueprint[];
  props: PropAsset[];
  createdAt: string;
  updatedAt: string;
}

export interface RoomSession {
  id: string;
  roomCode: string;
  blueprintId: string;
  blueprintSnapshot: GameBlueprint;
  hostId: string;
  playMode: PlayMode;
  teamRule: TeamRule;
  allowSplitTeam: boolean;
  allowLateJoin: boolean;
  status: RoomStatus;
  timeLimitSec: number;
  startedAt: string | null;
  pausedAt: string | null;
  totalPausedMs: number;
  endedAt: string | null;
  createdAt: string;
}

export interface Team {
  id: string;
  roomId: string;
  name: string;
  recommendedStartStageId: string | null;
  scoreAdjustment: number;
  createdAt: string;
}

export interface Player {
  scoreAdjustment?: number;
  id: string;
  roomId: string;
  teamId: string | null;
  displayName: string;
  sessionToken: string;
  lastSeenAt: string;
  isKicked: boolean;
}

export interface StageProgress {
  clearedElapsedMs?: number;
  id: string;
  roomId: string;
  participantId: string;
  stageId: string;
  status: StageStatus;
  startedNavigatingAt: string | null;
  arrivedAt: string | null;
  clearedAt: string | null;
  wrongAttempts: number;
  consecutiveWrong: number;
  cooldownUntil: string | null;
  unlockedHintIds: string[];
  unlockedRouteHintIds: string[];
  earnedScore: number;
  isFirstBlood: boolean;
  clearedByPlayerId: string | null;
  hostOverrideNote?: string;
  helpRequested?: boolean;
}

export interface BroadcastMessage {
  id: string;
  roomId: string;
  content: string;
  createdAt: string;
}

export interface EventLog {
  id: string;
  roomId: string;
  actorType: 'PLAYER' | 'HOST' | 'SYSTEM';
  actorId: string;
  eventType:
    | 'JOIN'
    | 'SELECT_STAGE'
    | 'ARRIVE'
    | 'ANSWER_WRONG'
    | 'ANSWER_CORRECT'
    | 'HINT_OPEN'
    | 'HOST_OVERRIDE'
    | 'BROADCAST'
    | 'RECOVERY';
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface LeaderboardEntry {
  participantId: string;
  name: string;
  memberNames: string[];
  clearedCount: number;
  totalRequired: number;
  isCompleted: boolean;
  totalScore: number;
  scoreAdjustment: number;
  completionBonusEarned: number;
  effectiveElapsedMs: number;
  lastClearedAt: string | null;
  totalWrongAttempts: number;
  totalHintsUnlocked: number;
}

export interface PlayerSafeHint {
  id: string;
  orderIndex: number;
  title: string;
  unlockDelaySec: number;
  penaltyPoints: number;
  unlocked: boolean;
  content: string | null;
  imageUrl?: string | null;
}

export interface PlayerSafeStageView {
  id: string;
  locationNote?: string;
  firstClearAvailable?: boolean;
  helpRequested?: boolean;
  orderIndex: number;
  isFinalStage: boolean;
  title: string;
  badgeConfig: BadgeConfig;
  status: StageStatus;
  isRecommendedStart: boolean;
  arrivalMode: ArrivalMode;
  arrivalInputMode: AnswerInputMode;
  arrivalSlotCount: number | null;
  routeRiddle: string | null;
  routeRiddleImageUrl?: string | null;
  routeHints: {
    id: string;
    penaltyPoints: number;
    unlocked: boolean;
    content: string | null;
  }[];
  questionContent: string | null;
  mediaAttachments: MediaAttachment[];
  questionType: QuestionType;
  choices: string[];
  answerInputMode: AnswerInputMode;
  answerSlotCount: number;
  numericAnswer?: boolean;
  allowAnswerOverflow: boolean;
  puzzleHints: PlayerSafeHint[];
  baseScore: number;
  firstBloodBonus: number;
  wrongAttempts: number;
  consecutiveWrong: number;
  cooldownUntil: string | null;
  arrivedAt: string | null;
  clearedAt: string | null;
  earnedScore: number;
  isFirstBlood: boolean;
  explanation: string | null;
  storyFragment: string | null;
}

export interface PlayerSessionState {
  joinedNames?: string[];
  serverNowMs?: number;
  room: {
    id: string;
    roomCode: string;
    title: string;
    themeId: ThemeId;
    styleAnchor: string;
    introTitle: string;
    introContent: string;
    outroSuccessContent: string;
    outroTimeoutContent: string;
    playMode: PlayMode;
    teamRule: TeamRule;
    allowSplitTeam: boolean;
    orderMode: OrderMode;
    hasFinalStage: boolean;
    status: RoomStatus;
    timeLimitSec: number;
    startedAt: string | null;
    pausedAt: string | null;
    totalPausedMs: number;
    endedAt: string | null;
    scoringConfig: ScoringConfig;
    antiCheatConfig: AntiCheatConfig;
  };
  player: {
    id: string;
    displayName: string;
    teamId: string | null;
    teamName: string | null;
    teamMembers: string[];
  };
  participantId: string;
  stages: PlayerSafeStageView[];
  totalScore: number;
  clearedCount: number;
  totalRequired: number;
  isCompleted: boolean;
  broadcasts: BroadcastMessage[];
  leaderboard: LeaderboardEntry[];
  teams: { id: string; name: string; memberCount: number }[];
}

export interface AiPromptTemplates {
  questionDraftPrompt: string;
  propDesignPrompt: string;
}

export interface HostAiSettings extends AiPromptTemplates {
  useByok: boolean;
  provider: AiProviderKind;
  apiBaseUrl: string;
  model: string;
  reviewModel: string;
  apiKey: string;
  enableDirectImageApi: boolean;
  platformQuotaUsed: number;
  platformQuotaLimit: number;
}

export interface AiQaIssue {
  id: string;
  severity: 'error' | 'warning' | 'pass';
  stageId: string | null;
  stageTitle: string;
  category: 'routing' | 'solvability' | 'hints' | 'pacing' | 'preflight';
  title: string;
  detail: string;
  suggestedAnswerToAdd?: string;
}

export interface AiQaReport {
  generatedAt: string;
  providerLabel: string;
  summary: string;
  estimatedMinutes: number;
  issues: AiQaIssue[];
}

export interface PropPromptSource {
  userPrompt: string;
  questionDraft: string;
}

export type AiFieldAssistRequest = {
  blueprint: GameBlueprint;
  correction?: string;
  tone?: 'easy' | 'standard' | 'hard';
  userPrompt?: string;
} & (
  | { field: 'hintContent'; stage: StageBlueprint; hintIndex: number }
  | ({ field: 'propPrompt'; stage: StageBlueprint } & PropPromptSource)
  | {
    field: 'scriptTitle' | 'scriptDescription' | 'stageTitle' | 'routeRiddle' | 'routeHint' | 'locationCode'
      | 'puzzleSpec' | 'questionContent' | 'acceptedAnswers' | 'puzzleHints' | 'introOutro' | 'explanation' | 'storyFragment';
    stage?: StageBlueprint;
  }
);

export interface AiFieldAssistResult {
  warnings?: string[];
  providerLabel: string;
  fallbackPrompt: string;
  isFallbackCopyOnly: boolean;
  suggestions: string[];
  puzzleSpec?: PuzzleSpec;
  hintsDraft?: { title: string; content: string; unlockDelaySec: number; penaltyPoints: number }[];
  answersDraft?: string[];
  derivation?: { certain: boolean; reasoning: string; evidence: string[] };
  note?: string;
}

export interface HostConsoleState {
  room: RoomSession;
  teams: Team[];
  players: Player[];
  progress: StageProgress[];
  broadcasts: BroadcastMessage[];
  eventLogs: EventLog[];
  leaderboard: LeaderboardEntry[];
}

export interface JoinRoomParams {
  roomCode: string;
  displayName: string;
  teamId?: string;
  newTeamName?: string;
}

export interface SubmitAnswerResult {
  correct: boolean;
  alreadyCleared?: boolean;
  cooldownUntil: string | null;
  remainingAttemptsBeforeCooldown: number;
  earnedScore?: number;
  isFirstBlood?: boolean;
  isRoomCompleted?: boolean;
  message: string;
}

export interface CreateRoomParams {
  blueprintId: string;
  playMode: PlayMode;
  teamRule: TeamRule;
  presetTeamNames?: string[];
  allowSplitTeam: boolean;
  allowLateJoin: boolean;
  timeLimitSec?: number;
}

export interface HostAccount {
  id: string;
  email: string;
  name: string;
  isApproved: boolean;
  isAdmin: boolean;
}

export interface HostRegistration {
  getStatus(): Promise<{ open: boolean; canManage: boolean }>;
  setOpen(open: boolean): Promise<boolean>;
}

export interface PlayerSession {
  roomId: string;
  playerId: string;
  sessionToken: string;
}

export type ResumeResult = { status: 'pending' | 'denied' | 'expired' } | { status: 'approved'; session: PlayerSession };
export type ResumeEntry = { id: string; displayName: string };

export interface BackendAdapter {
  mode: 'local' | 'supabase';
  // Auth
  getHostAccount(): Promise<HostAccount | null>;
  hostRegistration?: HostRegistration;
  subscribeHostSession(onChange: (identity: string | null) => void): () => void;
  signInHostWithEmail(email: string, password: string): Promise<HostAccount>;
  signUpHostWithEmail(
    email: string,
    password: string,
    displayName: string
  ): Promise<{ account: HostAccount | null; needsEmailConfirm: boolean }>;
  signOutHost(): Promise<void>;
  hostEmail?: {
    requestReset(email: string): Promise<void>;
    finishLink(type: 'signup' | 'recovery'): Promise<void>;
    updatePassword(password: string): Promise<void>;
  };
  // Blueprints
  listBlueprints(): Promise<GameBlueprint[]>;
  getBlueprint(id: string): Promise<GameBlueprint | null>;
  saveBlueprint(bp: GameBlueprint, mode?: 'insert' | 'update'): Promise<GameBlueprint>;
  duplicateBlueprint(id: string): Promise<GameBlueprint>;
  deleteBlueprint(id: string): Promise<void>;
  // Rooms (host)
  listRooms(): Promise<RoomSession[]>;
  createRoom(params: CreateRoomParams): Promise<RoomSession>;
  getHostConsoleState(roomId: string): Promise<HostConsoleState>;
  updateRoomStatus(roomId: string, status: RoomStatus): Promise<void>;
  extendRoomTime(roomId: string, addSeconds: number): Promise<void>;
  randomizeTeams(roomId: string, teamCount: number): Promise<void>;
  sendBroadcast(roomId: string, content: string): Promise<void>;
  overrideForceArrive(roomId: string, participantId: string, stageId: string): Promise<string | null>;
  overrideForceClear(roomId: string, participantId: string, stageId: string): Promise<string | null>;
  undoOverride(roomId: string, rescueId: string): Promise<void>;
  requestArrivalHelp(session: PlayerSession, stageId: string): Promise<void>;
  cancelArrivalHelp(roomId: string, participantId: string, stageId: string): Promise<void>;
  adjustParticipantScore(roomId: string, participantId: string, delta: number, note?: string): Promise<void>;
  kickPlayer(roomId: string, playerId: string): Promise<void>;
  listResumeRequests(roomId: string): Promise<ResumeEntry[]>;
  decideResume(roomId: string, requestId: string, approve: boolean): Promise<void>;
  // Media upload
  uploadMediaFile(file: File, folder: string): Promise<string>;
  // Projector
  getProjectorState(roomCode: string): Promise<HostConsoleState | null>;
  // Player
  peekRoomInfo(
    roomCode: string
  ): Promise<{
    roomId: string;
    players: ResumeEntry[];
    roomCode: string;
    title: string;
    themeId: ThemeId;
    playMode: PlayMode;
    teamRule: TeamRule;
    allowLateJoin: boolean;
    status: RoomStatus;
    teams: { id: string; name: string; memberCount: number }[];
  } | null>;
  joinRoom(params: JoinRoomParams): Promise<PlayerSession>;
  requestResume(roomCode: string, playerId: string): Promise<string>;
  checkResume(receipt: string, cancel?: boolean): Promise<ResumeResult>;
  getPlayerState(roomId: string, sessionToken: string, signal?: AbortSignal): Promise<PlayerSessionState | null>;
  getOfflineKit(session: PlayerSession, signal?: AbortSignal): Promise<OfflineKit>;
  syncPlayEvent(session: PlayerSession, event: PlayEvent, signal?: AbortSignal): Promise<'accepted' | 'retry' | 'invalid' | 'closed'>;
  selectStage(roomId: string, sessionToken: string, stageId: string): Promise<void>;
  verifyArrival(
    roomId: string,
    sessionToken: string,
    stageId: string,
    proof: { qrToken?: string; locationCode?: string; selfConfirm?: boolean }
  ): Promise<{ ok: boolean; message: string }>;
  submitAnswer(
    roomId: string,
    sessionToken: string,
    stageId: string,
    submitted: string | string[]
  ): Promise<SubmitAnswerResult>;
  unlockHint(
    roomId: string,
    sessionToken: string,
    stageId: string,
    hintId: string,
    kind: 'puzzle' | 'route'
  ): Promise<{ ok: boolean; message: string }>;
  // AI Settings & Copilot
  getAiSettings(): Promise<HostAiSettings>;
  saveAiSettings(settings: HostAiSettings): Promise<HostAiSettings>;
  runFieldAssist(req: AiFieldAssistRequest): Promise<AiFieldAssistResult>;
  runBlueprintQa(blueprint: GameBlueprint): Promise<AiQaReport>;
  // Realtime subscription
  subscribeRoom(roomId: string, onChange: () => void, audience?: 'host' | 'player', onDisconnect?: () => void): () => void;
}
