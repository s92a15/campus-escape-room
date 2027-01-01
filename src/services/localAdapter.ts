import {
  buildLeaderboard,
  buildPropImagePrompt,
  checkAnswer,
  computeAnswerSlotCount,
  computeEffectiveElapsedMs,
  computeRemainingSeconds,
  progressScore,
  countUnicodeChars,
  generateCode,
  generateId,
  getCooldownDurationSec,
  hostRescueBlock,
  isStageUnlockedForParticipant,
  normalizeAnswer,
  presetTeamNames,
  recommendedStart,
} from '../lib/gameLogic';
import { prepareNewBlueprint } from './importBlueprint';
import { checkPublishable, publishIssues } from '../lib/blueprint';
import { playerDetails } from '../lib/joinForm';
import { createSeedBlueprint, createSeedDemoRoom } from '../data/seedBlueprint';
import type {
  AiFieldAssistRequest,
  AiFieldAssistResult,
  AiQaIssue,
  AiQaReport,
  BackendAdapter,
  BroadcastMessage,
  CreateRoomParams,
  EventLog,
  GameBlueprint,
  HostAccount,
  HostAiSettings,
  HostConsoleState,
  JoinRoomParams,
  Player,
  PlayerSafeStageView,
  PlayerSessionState,
  PropAsset,
  RoomSession,
  RoomStatus,
  StageBlueprint,
  StageProgress,
  SubmitAnswerResult,
  Team,
} from '../types/domain';
import { makeOfflineKit } from './offlineRules';
import { THEMES } from '../themes/themes';

const STORAGE_KEY = 'campus_escape_room_local_db_v1';
const HOST_KEY = 'campus_escape_room_local_host_v1';
const CHANNEL_NAME = 'campus-escape-sync-v1';
const LOCAL_CHANGE_CHECK_MS = 2000;

interface LocalDb {
  rescues?: { id: string; roomId: string; participantId: string; stageId: string; before?: StageProgress; after: string }[];
  receipts?: string[];
  resumeRequests?: { id: string; playerId: string; receipt: string; expires: number; status: 'pending' | 'approved' | 'denied' }[];
  firstClears?: Record<string, string>;
  blueprints: GameBlueprint[];
  rooms: RoomSession[];
  teams: Team[];
  players: Player[];
  progress: StageProgress[];
  broadcasts: BroadcastMessage[];
  eventLogs: EventLog[];
  aiSettings: HostAiSettings;
}

const DEFAULT_AI_SETTINGS: HostAiSettings = {
  useByok: false,
  provider: 'gemini',
  apiBaseUrl: 'https://api.openai.com/v1',
  model: 'gemini-2.5-flash',
  reviewModel: 'gemini-2.5-pro',
  apiKey: '',
  enableDirectImageApi: false,
  platformQuotaUsed: 8,
  platformQuotaLimit: 120,
};

function createInitialDb(): LocalDb {
  const bp = createSeedBlueprint('host_demo');
  const demo = createSeedDemoRoom(bp);
  return {
    blueprints: [bp],
    rooms: [demo.room],
    teams: demo.teams,
    players: demo.players,
    progress: demo.progress,
    broadcasts: demo.broadcasts,
    eventLogs: [
      {
        id: 'ev_seed_1',
        roomId: demo.room.id,
        actorType: 'SYSTEM',
        actorId: 'system',
        eventType: 'BROADCAST',
        payload: { content: '示範場次 K7M9P2 已就緒' },
        createdAt: demo.room.createdAt,
      },
    ],
    aiSettings: DEFAULT_AI_SETTINGS,
  };
}

function loadDb(): LocalDb {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const init = createInitialDb();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
    return init;
  }
  const db: LocalDb = JSON.parse(raw);
  if (!db.firstClears) {
    db.firstClears = {};
    for (const row of db.progress) {
      if (!row.clearedAt || row.status !== 'CLEARED') continue;
      const room = db.rooms.find(item => item.id === row.roomId);
      if (room?.startedAt) row.clearedElapsedMs ??= Math.max(0, Date.parse(row.clearedAt) - Date.parse(room.startedAt) - room.totalPausedMs);
      db.firstClears[JSON.stringify([row.roomId, row.stageId])] ??= row.participantId;
    }
  }
  return db;
}

function stageBlock(db: LocalDb, room: RoomSession, participantId: string, stageId: string, override = false): string | null {
  if (!override && room.status !== 'PLAYING') return '遊戲暫停、尚未開始或已結束。';
  if (!override && computeRemainingSeconds(room) === 0) return '遊戲時間已到，請等待主持人加時。';
  const { stages, orderMode } = room.blueprintSnapshot;
  const stage = stages.find(item => item.id === stageId);
  if (!stage) return '找不到關卡';
  const rows = db.progress.filter(row => row.roomId === room.id && row.participantId === participantId);
  const current = rows.find(row => row.stageId === stageId);
  if (room.playMode === 'SOLO' && !db.players.some(player => player.roomId === room.id && player.id === participantId && !player.isKicked)) return '找不到參賽者';
  if (current?.status === 'CLEARED') return null;
  if (room.playMode === 'TEAM') {
    if (!db.teams.some(team => team.roomId === room.id && team.id === participantId)) return '請等待主持人分組。';
    if (!room.allowSplitTeam && rows.some(row => row.stageId !== stageId && ['NAVIGATING', 'SOLVING'].includes(row.status))) {
      return '本場不可分頭挑戰，請先與隊友完成進行中的關卡。';
    }
  }
  const cleared = new Set(rows.filter(row => row.status === 'CLEARED').map(row => row.stageId));
  if (!override && !current?.hostOverrideNote && !isStageUnlockedForParticipant(stage, stages, cleared, orderMode)) return '此關尚未解鎖。';
  return null;
}

function recordClear(db: LocalDb, room: RoomSession, stage: StageBlueprint, progress: StageProgress, byPlayer: boolean) {
  const now = Date.now();
  const key = JSON.stringify([room.id, stage.id]);
  const firstClears = db.firstClears ??= {};
  const isFirstBlood = byPlayer && !firstClears[key] && stage.firstBloodBonus > 0;
  firstClears[key] ??= progress.participantId;
  progress.status = 'CLEARED';
  progress.clearedAt = new Date(now).toISOString();
  progress.clearedElapsedMs = computeEffectiveElapsedMs(room, now);
  progress.cooldownUntil = null;
  progress.consecutiveWrong = 0;
  progress.isFirstBlood = isFirstBlood;
  progress.earnedScore = progressScore(stage, progress, isFirstBlood).earnedScore;
  return { isFirstBlood, earnedScore: progress.earnedScore, clearedAt: progress.clearedAt };
}

const listeners = new Map<string, Set<() => void>>();
let channel: BroadcastChannel | null = null;
if (typeof BroadcastChannel !== 'undefined') {
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (e) => {
    const roomId = e.data?.roomId as string | undefined;
    if (roomId) notifyLocal(roomId);
    else {
      for (const set of listeners.values()) {
        for (const fn of set) fn();
      }
    }
  };
}

function notifyLocal(roomId: string): void {
  const set = listeners.get(roomId);
  if (set) {
    for (const fn of set) fn();
  }
}

function saveDb(db: LocalDb, changedRoomId?: string): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  if (changedRoomId) {
    notifyLocal(changedRoomId);
    channel?.postMessage({ roomId: changedRoomId });
  } else {
    channel?.postMessage({ all: true });
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('檔案讀取失敗'));
    reader.readAsDataURL(file);
  });
}

function playerActions(db: LocalDb, commit: () => void): Pick<BackendAdapter, 'selectStage' | 'verifyArrival' | 'submitAnswer' | 'unlockHint'> {
  return {
    async selectStage(roomId: string, sessionToken: string, stageId: string): Promise<void> {
      const room = db.rooms.find((r) => r.id === roomId);
      const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
      if (!room || !player) throw new Error('無效的玩家身分');
      const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
      const blocked = stageBlock(db, room, participantId, stageId);
      if (blocked) throw new Error(blocked);
      let prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
      if (!prog) {
        prog = {
          id: generateId('pr'),
          roomId,
          participantId,
          stageId,
          status: 'NAVIGATING',
          startedNavigatingAt: new Date().toISOString(),
          arrivedAt: null,
          clearedAt: null,
          wrongAttempts: 0,
          consecutiveWrong: 0,
          cooldownUntil: null,
          unlockedHintIds: [],
          unlockedRouteHintIds: [],
          earnedScore: 0,
          isFirstBlood: false,
          clearedByPlayerId: null,
        };
        db.progress.push(prog);
        commit();
      } else if (prog.status === 'AVAILABLE' || prog.status === 'LOCKED') {
        prog.status = 'NAVIGATING';
        prog.startedNavigatingAt = new Date().toISOString();
        commit();
      }
    },

    async verifyArrival(roomId, sessionToken, stageId, proof) {
      const room = db.rooms.find((r) => r.id === roomId);
      const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
      const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
      if (!room || !player || !stage) return { ok: false, message: '找不到關卡' };
      const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
      const blocked = stageBlock(db, room, participantId, stageId);
      if (blocked) return { ok: false, message: blocked };

      if (stage.arrivalMode === 'QR_CODE') {
        if (!proof.qrToken || proof.qrToken.trim() !== stage.arrivalToken) {
          return { ok: false, message: 'QR Code 不符合本關卡，請確認現場海報標示' };
        }
      } else if (stage.arrivalMode === 'LOCATION_CODE') {
        const ok =
          normalizeAnswer(proof.locationCode ?? '', stage.matchOptions) ===
          normalizeAnswer(stage.arrivalCode, stage.matchOptions);
        if (!ok) return { ok: false, message: '地點暗號不正確，請再查看現場線索' };
      }

      const now = new Date().toISOString();
      let prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
      if (!prog) {
        prog = {
          id: generateId('pr'),
          roomId,
          participantId,
          stageId,
          status: 'SOLVING',
          startedNavigatingAt: now,
          arrivedAt: now,
          clearedAt: null,
          wrongAttempts: 0,
          consecutiveWrong: 0,
          cooldownUntil: null,
          unlockedHintIds: [],
          unlockedRouteHintIds: [],
          earnedScore: 0,
          isFirstBlood: false,
          clearedByPlayerId: null,
        };
        db.progress.push(prog);
      } else if (prog.status !== 'CLEARED') {
        prog.status = 'SOLVING';
        prog.helpRequested = false;
        prog.arrivedAt = prog.arrivedAt ?? now;
      }
      db.eventLogs.unshift({
        id: generateId('ev'),
        roomId,
        actorType: 'PLAYER',
        actorId: player.id,
        eventType: 'ARRIVE',
        payload: { stageId, stageTitle: stage.title },
        createdAt: now,
      });
      commit();
      return { ok: true, message: '抵達驗證成功，題目已解鎖！' };
    },

    async submitAnswer(roomId, sessionToken, stageId, submitted): Promise<SubmitAnswerResult> {
      const room = db.rooms.find((r) => r.id === roomId);
      const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
      const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
      if (!room || !player || !stage) throw new Error('無效的請求');
      const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
      const blocked = stageBlock(db, room, participantId, stageId);
      if (blocked) return { correct: false, cooldownUntil: null, remainingAttemptsBeforeCooldown: 0, message: blocked };
      const prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
      if (!prog || prog.status === 'NAVIGATING' || prog.status === 'AVAILABLE' || prog.status === 'LOCKED') {
        return { correct: false, cooldownUntil: null, remainingAttemptsBeforeCooldown: 0, message: '請先完成抵達驗證再作答。' };
      }
      if (prog.status === 'CLEARED') {
        return { correct: true, alreadyCleared: true, cooldownUntil: null, remainingAttemptsBeforeCooldown: 0, earnedScore: prog.earnedScore, message: '本關已經通關！' };
      }

      if (prog.cooldownUntil && new Date(prog.cooldownUntil).getTime() > Date.now()) {
        return { correct: false, cooldownUntil: prog.cooldownUntil, remainingAttemptsBeforeCooldown: 0, message: '答錯冷卻中，請稍候再試。' };
      }

      const ac = room.blueprintSnapshot.antiCheatConfig;
      const ok = checkAnswer(submitted, stage.acceptedAnswers, stage.matchOptions, stage.questionType);

      if (!ok) {
        prog.wrongAttempts += 1;
        prog.consecutiveWrong += 1;
        const cdSec = getCooldownDurationSec(
          prog.consecutiveWrong,
          ac.cooldownThreshold,
          ac.cooldownSeconds,
          ac.progressiveCooldown
        );
        if (cdSec > 0) {
          prog.cooldownUntil = new Date(Date.now() + cdSec * 1000).toISOString();
        }
        const rem = cdSec > 0 ? 0 : Math.max(0, ac.cooldownThreshold - (prog.consecutiveWrong % ac.cooldownThreshold));
        db.eventLogs.unshift({
          id: generateId('ev'),
          roomId,
          actorType: 'PLAYER',
          actorId: player.id,
          eventType: 'ANSWER_WRONG',
          payload: { stageId, wrongAttempts: prog.wrongAttempts },
          createdAt: new Date().toISOString(),
        });
        commit();
        return {
          correct: false,
          cooldownUntil: prog.cooldownUntil,
          remainingAttemptsBeforeCooldown: rem,
          message: cdSec > 0 ? `答案不正確，已啟動 ${cdSec} 秒冷卻保護。` : `答案不正確，再試試看（再錯 ${rem} 次將冷卻）。`,
        };
      }

      const { earnedScore, isFirstBlood, clearedAt } = recordClear(db, room, stage, prog, true);
      prog.clearedByPlayerId = player.id;

      const totalRequired = room.blueprintSnapshot.stages.length;
      const clearedNow = db.progress.filter((p) => p.roomId === roomId && p.participantId === participantId && p.status === 'CLEARED').length;
      const isRoomCompleted = clearedNow >= totalRequired;

      db.eventLogs.unshift({
        id: generateId('ev'),
        roomId,
        actorType: 'PLAYER',
        actorId: player.id,
        eventType: 'ANSWER_CORRECT',
        payload: { stageId, earnedScore, isFirstBlood },
        createdAt: clearedAt,
      });
      commit();
      return {
        correct: true,
        cooldownUntil: null,
        remainingAttemptsBeforeCooldown: ac.cooldownThreshold,
        earnedScore,
        isFirstBlood,
        isRoomCompleted,
        message: `${isFirstBlood ? '首殺通關' : '答對了'}！獲得「${stage.badgeConfig.label}」，本關 ${earnedScore} 分！`,
      };
    },

    async unlockHint(roomId, sessionToken, stageId, hintId, kind) {
      const room = db.rooms.find((r) => r.id === roomId);
      const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
      const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
      if (!room || !player || !stage) return { ok: false, message: '無效的提示請求' };
      const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
      const blocked = stageBlock(db, room, participantId, stageId);
      if (blocked) return { ok: false, message: blocked };
      const prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
      if (!prog || (prog.status !== 'SOLVING' && !(kind === 'route' && prog.status === 'NAVIGATING'))) {
        return { ok: false, message: '目前無法開啟此提示。' };
      }

      if (kind === 'route') {
        if (!stage.routeHints.some(hint => hint.id === hintId)) return { ok: false, message: '找不到提示' };
        if (!prog.unlockedRouteHintIds.includes(hintId)) {
          prog.unlockedRouteHintIds.push(hintId);
          commit();
        }
        return { ok: true, message: '已開啟地點提示' };
      }

      const hint = stage.puzzleHints.find((h) => h.id === hintId);
      if (!hint) return { ok: false, message: '找不到提示' };
      if (prog.unlockedHintIds.includes(hintId)) return { ok: true, message: '此提示已開啟' };

      if (prog.arrivedAt && hint.unlockDelaySec > 0) {
        const waitMs = new Date(prog.arrivedAt).getTime() + hint.unlockDelaySec * 1000 - Date.now();
        if (waitMs > 0) {
          return { ok: false, message: `尚需等待 ${Math.ceil(waitMs / 1000)} 秒才能解鎖此提示` };
        }
      }

      prog.unlockedHintIds.push(hintId);
      db.eventLogs.unshift({
        id: generateId('ev'),
        roomId,
        actorType: 'PLAYER',
        actorId: player.id,
        eventType: 'HINT_OPEN',
        payload: { stageId, hintId, penaltyPoints: hint.penaltyPoints },
        createdAt: new Date().toISOString(),
      });
      commit();
      return { ok: true, message: '提示已解鎖！' };
    },
  };
}

function directActions(roomId: string) {
  const db = loadDb();
  return playerActions(db, () => saveDb(db, roomId));
}

const hostListeners = new Set<() => void>();

function readHostAccount(): HostAccount | null {
  try {
    const raw = localStorage.getItem(HOST_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveHostAccount(account: HostAccount | null) {
  if (account) localStorage.setItem(HOST_KEY, JSON.stringify(account));
  else localStorage.removeItem(HOST_KEY);
  hostListeners.forEach(notify => notify());
}

function participantProgress(db: LocalDb, roomId: string, participantId: string) {
  return JSON.stringify(db.progress.filter(row => row.roomId === roomId && row.participantId === participantId));
}

function rescueStage(roomId: string, participantId: string, stageId: string, clear: boolean) {
  const db = loadDb();
  const room = db.rooms.find(item => item.id === roomId);
  const stage = room?.blueprintSnapshot.stages.find(item => item.id === stageId);
  if (!room || !stage) throw new Error('找不到關卡');
  const blocked = hostRescueBlock(room.status) ?? stageBlock(db, room, participantId, stageId, true);
  if (blocked) throw new Error(blocked);
  const previous = db.progress.find(row => row.roomId === roomId && row.participantId === participantId && row.stageId === stageId);
  if (previous?.status === 'CLEARED' || (!clear && previous?.status === 'SOLVING')) return null;
  const before = previous && structuredClone(previous);
  const now = new Date().toISOString();
  const progress: StageProgress = previous ?? {
    id: generateId('pr'), roomId, participantId, stageId, status: 'SOLVING', startedNavigatingAt: now,
    arrivedAt: now, clearedAt: null, wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null,
    unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 0, isFirstBlood: false, clearedByPlayerId: null,
  };
  if (!previous) db.progress.push(progress);
  progress.status = 'SOLVING';
  progress.arrivedAt ??= now;
  progress.helpRequested = false;
  progress.hostOverrideNote = clear ? '主持人補發徽章通關' : '主持人手動解鎖到達';
  if (clear) recordClear(db, room, stage, progress, false);
  const id = generateId('rescue');
  db.rescues = (db.rescues ?? []).filter(item => item.roomId !== roomId || item.participantId !== participantId);
  db.rescues.push({ id, roomId, participantId, stageId, before, after: participantProgress(db, roomId, participantId) });
  saveDb(db, roomId);
  return id;
}

const updateLastSeen = serialized(async (roomId: string, sessionToken: string) => {
  const db = loadDb();
  const player = db.players.find(item => item.roomId === roomId && item.sessionToken === sessionToken && !item.isKicked);
  if (!player || Date.now() - Date.parse(player.lastSeenAt) < 20000) return;
  player.lastSeenAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
});

const local: BackendAdapter = {
  mode: 'local',

  async getHostAccount() {
    return readHostAccount();
  },

  subscribeHostSession(onChange) {
    const notify = () => {
      const host = readHostAccount();
      onChange(host?.isApproved ? `${host.id}:${host.email}` : null);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === HOST_KEY || event.key === null) notify();
    };
    hostListeners.add(notify);
    window.addEventListener('storage', onStorage);
    notify();
    return () => {
      hostListeners.delete(notify);
      window.removeEventListener('storage', onStorage);
    };
  },

  async signInHostWithEmail(email: string): Promise<HostAccount> {
    const account: HostAccount = {
      id: 'host_demo',
      email: email.trim() || 'teacher@campus-demo.edu.tw',
      name: email.split('@')[0] || '示範主持人',
      isApproved: true,
      isAdmin: true,
    };
    saveHostAccount(account);
    return account;
  },

  async signUpHostWithEmail(email: string, _password: string, displayName: string) {
    const account: HostAccount = {
      id: 'host_demo',
      email: email.trim(),
      name: displayName.trim() || email.split('@')[0] || '示範主持人',
      isApproved: true,
      isAdmin: true,
    };
    saveHostAccount(account);
    return { account, needsEmailConfirm: false };
  },

  async signOutHost(): Promise<void> {
    saveHostAccount(null);
  },

  async listBlueprints(): Promise<GameBlueprint[]> {
    return loadDb().blueprints;
  },

  async getBlueprint(id: string): Promise<GameBlueprint | null> {
    return loadDb().blueprints.find((b) => b.id === id) ?? null;
  },

  async saveBlueprint(bp, mode = 'update') {
    const db = loadDb();
    const idx = db.blueprints.findIndex((b) => b.id === bp.id);
    if (mode === 'insert' && idx >= 0) throw new Error('劇本 ID 已存在，請重新匯入。');
    if (mode === 'update' && db.blueprints[idx]?.updatedAt !== bp.updatedAt) throw new Error('劇本已更新或已刪除，請比對版本。');
    const ids = new Set(bp.stages.map(stage => stage.id));
    if (ids.size !== bp.stages.length || new Set(bp.props.map(prop => prop.id)).size !== bp.props.length
      || bp.props.some(prop => !ids.has(prop.stageId))) throw new Error('關卡或道具關聯無效。');
    const updated: GameBlueprint = {
      ...bp, updatedAt: new Date(Math.max(Date.now(), idx < 0 ? 0 : Date.parse(bp.updatedAt) + 1)).toISOString(),
      stages: bp.stages.map((stage, orderIndex) => ({ ...stage, orderIndex })),
    };
    if (idx >= 0) db.blueprints[idx] = updated;
    else db.blueprints.unshift(updated);
    saveDb(db);
    return updated;
  },

  async duplicateBlueprint(id: string): Promise<GameBlueprint> {
    const db = loadDb();
    const orig = db.blueprints.find((b) => b.id === id);
    if (!orig) throw new Error('找不到劇本');
    const copy = prepareNewBlueprint(orig, orig.ownerId);
    return local.saveBlueprint({ ...copy, title: `${orig.title}（副本）` }, 'insert');
  },

  async deleteBlueprint(id: string): Promise<void> {
    const db = loadDb();
    db.blueprints = db.blueprints.filter((b) => b.id !== id);
    saveDb(db);
  },

  async listRooms(): Promise<RoomSession[]> {
    return loadDb().rooms.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async createRoom(params: CreateRoomParams): Promise<RoomSession> {
    const db = loadDb();
    const bp = db.blueprints.find((b) => b.id === params.blueprintId);
    if (!bp) throw new Error('找不到劇本');
    checkPublishable(bp);
    const roomId = generateId('room');
    const roomCode = generateCode(6);
    const now = new Date().toISOString();
    const room: RoomSession = {
      id: roomId,
      roomCode,
      blueprintId: bp.id,
      blueprintSnapshot: structuredClone(bp),
      hostId: 'host_demo',
      playMode: params.playMode,
      teamRule: params.teamRule,
      allowSplitTeam: params.allowSplitTeam,
      allowLateJoin: params.allowLateJoin,
      status: 'WAITING',
      timeLimitSec: params.timeLimitSec ?? bp.timeLimitSec,
      startedAt: null,
      pausedAt: null,
      totalPausedMs: 0,
      endedAt: null,
      createdAt: now,
    };
    db.rooms.unshift(room);

    presetTeamNames(params).forEach((name, index) => {
      db.teams.push({
        id: generateId('tm'),
        roomId,
        name,
        recommendedStartStageId: recommendedStart(bp, index),
        scoreAdjustment: 0,
        createdAt: now,
      });
    });
    saveDb(db, roomId);
    return room;
  },

  async getHostConsoleState(roomId: string): Promise<HostConsoleState> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) throw new Error('找不到房間');
    const teams = db.teams.filter((t) => t.roomId === roomId);
    const players = db.players.filter((p) => p.roomId === roomId);
    const progress = db.progress.filter((pr) => pr.roomId === roomId);
    const broadcasts = db.broadcasts
      .filter((b) => b.roomId === roomId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const eventLogs = db.eventLogs
      .filter((e) => e.roomId === roomId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 60);
    const leaderboard = buildLeaderboard({ room, teams, players, progress });
    return { room, teams, players, progress, broadcasts, eventLogs, leaderboard };
  },

  async updateRoomStatus(roomId: string, status: RoomStatus): Promise<void> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) return;
    const now = Date.now();
    if (status === 'PLAYING') {
      if (room.playMode === 'TEAM' && db.players.some(player => player.roomId === roomId && !player.isKicked && !player.teamId)) {
        throw new Error('請先完成隨機分組。');
      }
      if (!room.startedAt) room.startedAt = new Date(now).toISOString();
      if (room.pausedAt) {
        room.totalPausedMs += Math.max(0, now - new Date(room.pausedAt).getTime());
        room.pausedAt = null;
      }
    } else if (status === 'PAUSED' && !room.pausedAt) {
      room.pausedAt = new Date(now).toISOString();
    } else if (status === 'ENDED') {
      if (room.pausedAt) {
        room.totalPausedMs += Math.max(0, now - new Date(room.pausedAt).getTime());
        room.pausedAt = null;
      }
      room.endedAt = new Date(now).toISOString();
    }
    room.status = status;
    saveDb(db, roomId);
  },

  async extendRoomTime(roomId: string, addSeconds: number): Promise<void> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) return;
    const elapsedSec = Math.floor(computeEffectiveElapsedMs(room) / 1000);
    room.timeLimitSec = Math.max(0, Math.max(room.timeLimitSec, elapsedSec) + addSeconds);
    db.broadcasts.unshift({
      id: generateId('br'),
      roomId,
      content: `主持人已延長遊戲時間 ${Math.round(addSeconds / 60)} 分鐘！`,
      createdAt: new Date().toISOString(),
    });
    saveDb(db, roomId);
  },

  async randomizeTeams(roomId: string, teamCount: number): Promise<void> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) return;
    const count = Math.max(1, teamCount);
    if (room.playMode !== 'TEAM' || room.teamRule !== 'HOST_RANDOM' || room.status !== 'WAITING') throw new Error('此場次無法隨機分組。');
    const activePlayers = db.players.filter((p) => p.roomId === roomId && !p.isKicked);
    db.teams = db.teams.filter((t) => t.roomId !== roomId);
    const newTeams: Team[] = Array.from({ length: count }, (_, i) => ({
      id: generateId('tm'),
      roomId,
      name: `第 ${i + 1} 小隊`,
      recommendedStartStageId: recommendedStart(room.blueprintSnapshot, i),
      scoreAdjustment: 0,
      createdAt: new Date().toISOString(),
    }));
    db.teams.push(...newTeams);
    const shuffled = [...activePlayers].sort(() => Math.random() - 0.5);
    shuffled.forEach((p, idx) => {
      p.teamId = newTeams[idx % newTeams.length].id;
    });
    saveDb(db, roomId);
  },

  async sendBroadcast(roomId: string, content: string): Promise<void> {
    const db = loadDb();
    const clean = content.trim();
    if (!clean) return;
    db.broadcasts.unshift({
      id: generateId('br'),
      roomId,
      content: clean,
      createdAt: new Date().toISOString(),
    });
    db.eventLogs.unshift({
      id: generateId('ev'),
      roomId,
      actorType: 'HOST',
      actorId: 'host_demo',
      eventType: 'BROADCAST',
      payload: { content: clean },
      createdAt: new Date().toISOString(),
    });
    saveDb(db, roomId);
  },

  async requestArrivalHelp({ roomId, sessionToken }, stageId) {
    const db = loadDb();
    const room = db.rooms.find(item => item.id === roomId);
    const player = db.players.find(item => item.roomId === roomId && item.sessionToken === sessionToken && !item.isKicked);
    const participantId = player?.teamId ?? player?.id;
    if (!room || !participantId) throw new Error('無效的玩家身分');
    const blocked = stageBlock(db, room, participantId, stageId);
    if (blocked) throw new Error(blocked);
    const progress = db.progress.find(row => row.roomId === roomId && row.participantId === participantId && row.stageId === stageId);
    if (progress?.status !== 'NAVIGATING' || !room.blueprintSnapshot.stages.some(stage => stage.id === stageId && stage.arrivalMode === 'QR_CODE')) {
      throw new Error('請先選擇需要掃碼的關卡。');
    }
    if (progress.helpRequested) return;
    progress.helpRequested = true;
    saveDb(db, roomId);
  },

  async overrideForceArrive(roomId, participantId, stageId) {
    return rescueStage(roomId, participantId, stageId, false);
  },

  async overrideForceClear(roomId, participantId, stageId) {
    return rescueStage(roomId, participantId, stageId, true);
  },

  async undoOverride(roomId, rescueId) {
    const db = loadDb();
    const rescue = db.rescues?.find(item => item.roomId === roomId && item.id === rescueId);
    const room = db.rooms.find(item => item.id === roomId);
    if (!room || ['ENDED', 'ARCHIVED'].includes(room.status)) throw new Error('遊戲已結束。');
    if (!rescue || rescue.after !== participantProgress(db, roomId, rescue.participantId)) {
      throw new Error('已有新進度，無法復原這次救援。');
    }
    const { participantId, stageId, before } = rescue;
    const index = db.progress.findIndex(row => row.roomId === roomId && row.participantId === participantId && row.stageId === stageId);
    if (before) db.progress[index] = before;
    else db.progress.splice(index, 1);
    const key = JSON.stringify([roomId, stageId]);
    if (db.firstClears?.[key] === participantId && !db.progress.some(row => row.roomId === roomId && row.stageId === stageId && row.status === 'CLEARED')) {
      delete db.firstClears[key];
    }
    db.rescues = db.rescues?.filter(item => item.id !== rescueId);
    saveDb(db, roomId);
  },

  async adjustParticipantScore(roomId: string, participantId: string, delta: number, note?: string): Promise<void> {
    const db = loadDb();
    const room = db.rooms.find(item => item.id === roomId);
    const participant = room?.playMode === 'TEAM'
      ? db.teams.find(team => team.roomId === roomId && team.id === participantId)
      : db.players.find(player => player.roomId === roomId && player.id === participantId && !player.isKicked);
    if (!room || !participant) throw new Error('找不到參賽者');
    const blocked = hostRescueBlock(room.status);
    if (blocked) throw new Error(blocked);
    participant.scoreAdjustment = (participant.scoreAdjustment ?? 0) + delta;
    db.eventLogs.unshift({
      id: generateId('ev'),
      roomId,
      actorType: 'HOST',
      actorId: 'host_demo',
      eventType: 'HOST_OVERRIDE',
      payload: { participantId, delta, note: note || '手動調分' },
      createdAt: new Date().toISOString(),
    });
    saveDb(db, roomId);
  },

  async kickPlayer(roomId: string, playerId: string): Promise<void> {
    const db = loadDb();
    const player = db.players.find((p) => p.roomId === roomId && p.id === playerId);
    if (player) player.isKicked = true;
    saveDb(db, roomId);
  },

  async uploadMediaFile(file: File): Promise<string> {
    return fileToDataUrl(file);
  },

  async getProjectorState(roomCode: string): Promise<HostConsoleState | null> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.roomCode.toUpperCase() === roomCode.trim().toUpperCase());
    if (!room) return null;
    return this.getHostConsoleState(room.id);
  },

  async peekRoomInfo(roomCode: string) {
    const db = loadDb();
    const room = db.rooms.find((r) => r.roomCode.toUpperCase() === roomCode.trim().toUpperCase());
    if (!room) return null;
    const teams = db.teams
      .filter((t) => t.roomId === room.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        memberCount: db.players.filter((p) => p.teamId === t.id && !p.isKicked).length,
      }));
    return {
      roomId: room.id,
      players: ['ENDED', 'ARCHIVED'].includes(room.status) ? [] : db.players
        .filter(player => player.roomId === room.id && !player.isKicked)
        .map(({ id, displayName }) => ({ id, displayName })),
      roomCode: room.roomCode,
      title: room.blueprintSnapshot.title,
      themeId: room.blueprintSnapshot.themeId,
      playMode: room.playMode,
      teamRule: room.teamRule,
      allowLateJoin: room.allowLateJoin,
      status: room.status,
      teams,
    };
  },

  async requestResume(roomCode, playerId) {
    const db = loadDb();
    const room = db.rooms.find(item => item.roomCode === roomCode.trim().toUpperCase());
    if (!room || ['ENDED', 'ARCHIVED'].includes(room.status) ||
        !db.players.some(player => player.roomId === room.id && player.id === playerId && !player.isKicked)) {
      throw new Error('這位玩家已不在場內，請重新掃描房間 QR Code。');
    }
    db.resumeRequests = (db.resumeRequests ?? []).filter(item => item.expires > Date.now() && item.status !== 'denied');
    if (db.resumeRequests.some(item => item.playerId === playerId)) {
      throw new Error('這個名字已有接續申請，請找主持人確認或 5 分鐘後再試。');
    }
    const receipt = crypto.randomUUID();
    db.resumeRequests.push({ id: crypto.randomUUID(), playerId, receipt, expires: Date.now() + 300_000, status: 'pending' });
    saveDb(db, room.id);
    return receipt;
  },

  async listResumeRequests(roomId) {
    const db = loadDb();
    if (!db.rooms.some(room => room.id === roomId && !['ENDED', 'ARCHIVED'].includes(room.status))) return [];
    return (db.resumeRequests ?? []).flatMap(request => {
      const player = db.players.find(item => item.roomId === roomId && item.id === request.playerId && !item.isKicked);
      return player && request.status === 'pending' && request.expires > Date.now()
        ? [{ id: request.id, displayName: player.displayName }] : [];
    });
  },

  async decideResume(roomId, requestId, approve) {
    const db = loadDb();
    const request = db.resumeRequests?.find(item => item.id === requestId && item.status === 'pending' && item.expires > Date.now());
    const player = db.players.find(item => item.roomId === roomId && item.id === request?.playerId && !item.isKicked);
    if (!request || !player || !db.rooms.some(room => room.id === roomId && !['ENDED', 'ARCHIVED'].includes(room.status))) {
      throw new Error('申請已失效，請重新確認名單。');
    }
    request.status = approve ? 'approved' : 'denied';
    if (approve) player.sessionToken = `tok_${crypto.randomUUID()}`;
    saveDb(db, roomId);
  },

  async checkResume(receipt, cancel = false) {
    const db = loadDb();
    const request = db.resumeRequests?.find(item => item.receipt === receipt && item.expires > Date.now());
    const player = db.players.find(item => item.id === request?.playerId && !item.isKicked);
    if (!request || !player || !db.rooms.some(room => room.id === player.roomId && !['ENDED', 'ARCHIVED'].includes(room.status))) {
      return { status: 'expired' };
    }
    if (request.status === 'pending' && !cancel) return { status: 'pending' };
    db.resumeRequests = db.resumeRequests?.filter(item => item !== request);
    saveDb(db, player.roomId);
    if (request.status !== 'approved') return { status: 'denied' };
    return { status: 'approved', session: { playerId: player.id, roomId: player.roomId, sessionToken: player.sessionToken } };
  },

  async joinRoom(params: JoinRoomParams) {
    const db = loadDb();
    const room = db.rooms.find((r) => r.roomCode.toUpperCase() === params.roomCode.trim().toUpperCase());
    if (!room) throw new Error('找不到此房間代碼');
    if (room.status === 'ENDED' || room.status === 'ARCHIVED') throw new Error('此場次已結束');
    if (room.status !== 'WAITING' && !room.allowLateJoin) throw new Error('本場次已開賽，不開放遲到加入');
    const { displayName: cleanName } = playerDetails(params);
    const dup = db.players.find(
      (p) => p.roomId === room.id && !p.isKicked && p.displayName.toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) throw new Error('此暱稱已有人使用，請換一個名稱');

    let teamId: string | null = null;
    if (room.playMode === 'TEAM') {
      const teams = db.teams.filter(team => team.roomId === room.id);
      const name = params.newTeamName?.trim();
      if (name) {
        if (room.teamRule !== 'PLAYER_CREATE') throw new Error('本場不開放自行建隊。');
        if (teams.some(team => team.name === name)) throw new Error('隊伍名稱不可重複。');
        const newTeam: Team = {
          id: generateId('tm'),
          roomId: room.id,
          name,
          recommendedStartStageId: recommendedStart(room.blueprintSnapshot, teams.length),
          scoreAdjustment: 0,
          createdAt: new Date().toISOString(),
        };
        db.teams.push(newTeam);
        teamId = newTeam.id;
      } else if (room.teamRule === 'HOST_RANDOM') {
        if (params.teamId) throw new Error('本場由主持人隨機分組。');
        teamId = teams[Math.floor(Math.random() * teams.length)]?.id ?? null;
        if (!teamId && room.status !== 'WAITING') throw new Error('尚未分組。');
      } else {
        const selected = params.teamId ? teams.find(team => team.id === params.teamId) : teams[0];
        if (!selected) throw new Error('請選擇本場隊伍或建立隊伍。');
        teamId = selected.id;
      }
    }

    const player: Player = {
      id: generateId('pl'),
      roomId: room.id,
      teamId,
      displayName: cleanName,
      sessionToken: `tok_${generateCode(16).toLowerCase()}`,
      lastSeenAt: new Date().toISOString(),
      isKicked: false,
    };
    db.players.push(player);
    db.eventLogs.unshift({
      id: generateId('ev'),
      roomId: room.id,
      actorType: 'PLAYER',
      actorId: player.id,
      eventType: 'JOIN',
      payload: { displayName: cleanName },
      createdAt: new Date().toISOString(),
    });
    saveDb(db, room.id);
    return { roomId: room.id, playerId: player.id, sessionToken: player.sessionToken };
  },

  async getPlayerState(roomId: string, sessionToken: string): Promise<PlayerSessionState | null> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) return null;
    const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
    if (!player) return null;

    if (Date.now() - Date.parse(player.lastSeenAt) >= 20000) await updateLastSeen(roomId, sessionToken);
    const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
    const team = player.teamId ? db.teams.find((t) => t.id === player.teamId) : null;
    const teamMembers = team
      ? db.players.filter((p) => p.teamId === team.id && !p.isKicked).map((p) => p.displayName)
      : [player.displayName];

    const allStages = room.blueprintSnapshot.stages.slice().sort((a, b) => a.orderIndex - b.orderIndex);
    const progRows = db.progress.filter((pr) => pr.roomId === roomId && pr.participantId === participantId);
    const clearedSet = new Set(progRows.filter((p) => p.status === 'CLEARED').map((p) => p.stageId));

    const stages: PlayerSafeStageView[] = allStages.map((s) => {
      const pr = progRows.find((r) => r.stageId === s.id);
      const unlocked = isStageUnlockedForParticipant(s, allStages, clearedSet, room.blueprintSnapshot.orderMode);
      const effectiveStatus = pr && ['NAVIGATING', 'SOLVING', 'CLEARED'].includes(pr.status)
        ? pr.status : unlocked ? 'AVAILABLE' : 'LOCKED';
      const canSeeRiddle = effectiveStatus === 'NAVIGATING' || effectiveStatus === 'SOLVING' || effectiveStatus === 'CLEARED';
      const canSeePuzzle = effectiveStatus === 'SOLVING' || effectiveStatus === 'CLEARED';
      const slotInfo = computeAnswerSlotCount(s.acceptedAnswers, s.answerSlotCountOverride);
      const unlockedIds = new Set(pr?.unlockedHintIds ?? []);
      const unlockedRouteIds = new Set(pr?.unlockedRouteHintIds ?? []);

      return {
        id: s.id,
        orderIndex: s.orderIndex,
        isFinalStage: s.isFinalStage,
        title: s.title,
        locationNote: s.locationNote,
        firstClearAvailable: !db.firstClears?.[JSON.stringify([roomId, s.id])],
        helpRequested: pr?.status === 'NAVIGATING' && !!pr.helpRequested,
        badgeConfig: s.badgeConfig,
        status: effectiveStatus,
        isRecommendedStart: Boolean(team) && (room.blueprintSnapshot.orderMode === 'SEQUENTIAL'
          ? recommendedStart(room.blueprintSnapshot, 0) : team?.recommendedStartStageId) === s.id && clearedSet.size === 0,
        arrivalMode: s.arrivalMode,
        arrivalInputMode: s.arrivalInputMode,
        arrivalSlotCount: s.arrivalMode === 'LOCATION_CODE' ? countUnicodeChars(s.arrivalCode) : null,
        routeRiddle: canSeeRiddle ? s.routeRiddle : null,
        routeRiddleImageUrl: canSeeRiddle ? s.routeRiddleImageUrl : null,
        routeHints: s.routeHints.map((rh) => ({
          id: rh.id,
          penaltyPoints: rh.penaltyPoints,
          unlocked: unlockedRouteIds.has(rh.id),
          content: unlockedRouteIds.has(rh.id) ? rh.content : null,
        })),
        questionContent: canSeePuzzle ? s.questionContent : null,
        mediaAttachments: canSeePuzzle ? s.mediaAttachments : [],
        questionType: s.questionType,
        choices: canSeePuzzle ? s.choices : [],
        answerInputMode: s.answerInputMode,
        answerSlotCount: slotInfo.slotCount,
        allowAnswerOverflow: slotInfo.allowOverflow,
        puzzleHints: s.puzzleHints
          .slice()
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map((h) => ({
            id: h.id,
            orderIndex: h.orderIndex,
            title: h.title,
            unlockDelaySec: h.unlockDelaySec,
            penaltyPoints: h.penaltyPoints,
            unlocked: unlockedIds.has(h.id),
            content: unlockedIds.has(h.id) ? h.content : null,
            imageUrl: unlockedIds.has(h.id) ? h.imageUrl : null,
          })),
        baseScore: s.baseScore,
        firstBloodBonus: s.firstBloodBonus,
        wrongAttempts: pr?.wrongAttempts ?? 0,
        consecutiveWrong: pr?.consecutiveWrong ?? 0,
        cooldownUntil: pr?.cooldownUntil ?? null,
        arrivedAt: pr?.arrivedAt ?? null,
        clearedAt: pr?.clearedAt ?? null,
        earnedScore: pr?.earnedScore ?? 0,
        isFirstBlood: pr?.isFirstBlood ?? false,
        explanation: effectiveStatus === 'CLEARED' ? s.explanation : null,
        storyFragment: effectiveStatus === 'CLEARED' ? s.storyFragment : null,
      };
    });

    const leaderboard = buildLeaderboard({
      room,
      teams: db.teams.filter((t) => t.roomId === roomId),
      players: db.players.filter((p) => p.roomId === roomId),
      progress: db.progress.filter((pr) => pr.roomId === roomId),
    });
    const myEntry = leaderboard.find((e) => e.participantId === participantId);

    return {
      joinedNames: db.players.filter(item => item.roomId === roomId && !item.isKicked).map(item => item.displayName),
      room: {
        id: room.id,
        roomCode: room.roomCode,
        title: room.blueprintSnapshot.title,
        themeId: room.blueprintSnapshot.themeId,
        styleAnchor: room.blueprintSnapshot.styleAnchor,
        introTitle: room.blueprintSnapshot.introTitle,
        introContent: room.blueprintSnapshot.introContent,
        outroSuccessContent: room.blueprintSnapshot.outroSuccessContent,
        outroTimeoutContent: room.blueprintSnapshot.outroTimeoutContent,
        playMode: room.playMode,
        teamRule: room.teamRule,
        allowSplitTeam: room.allowSplitTeam,
        orderMode: room.blueprintSnapshot.orderMode,
        hasFinalStage: room.blueprintSnapshot.hasFinalStage,
        status: room.status,
        timeLimitSec: room.timeLimitSec,
        startedAt: room.startedAt,
        pausedAt: room.pausedAt,
        totalPausedMs: room.totalPausedMs,
        endedAt: room.endedAt,
        scoringConfig: room.blueprintSnapshot.scoringConfig,
        antiCheatConfig: room.blueprintSnapshot.antiCheatConfig,
      },
      player: {
        id: player.id,
        displayName: player.displayName,
        teamId: player.teamId,
        teamName: team?.name ?? null,
        teamMembers,
      },
      participantId,
      stages,
      totalScore: myEntry?.totalScore ?? 0,
      clearedCount: clearedSet.size,
      totalRequired: allStages.length,
      isCompleted: allStages.length > 0 && clearedSet.size >= allStages.length,
      broadcasts: db.broadcasts
        .filter((b) => b.roomId === roomId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      leaderboard,
      teams: db.teams
        .filter((t) => t.roomId === roomId)
        .map((t) => ({
          id: t.id,
          name: t.name,
          memberCount: db.players.filter((p) => p.teamId === t.id && !p.isKicked).length,
        })),
    };
  },

  selectStage: (...args) => directActions(args[0]).selectStage(...args),
  verifyArrival: (...args) => directActions(args[0]).verifyArrival(...args),
  submitAnswer: (...args) => directActions(args[0]).submitAnswer(...args),
  unlockHint: (...args) => directActions(args[0]).unlockHint(...args),

  async getOfflineKit({ roomId, sessionToken }) {
    const db = loadDb();
    const room = db.rooms.find(item => item.id === roomId);
    if (!room || !db.players.some(item => item.roomId === roomId && item.sessionToken === sessionToken && !item.isKicked)) {
      throw new Error('無效的玩家身分');
    }
    return makeOfflineKit(room);
  },

  async syncPlayEvent({ roomId, sessionToken }, event) {
    const db = loadDb();
    const room = db.rooms.find(item => item.id === roomId);
    const player = db.players.find(item => item.roomId === roomId && item.sessionToken === sessionToken && !item.isKicked);
    if (!room || !player) return 'invalid';
    const receipt = JSON.stringify([player.id, event.id]);
    if (db.receipts?.includes(receipt)) return 'accepted';
    const participant = room.playMode === 'TEAM' ? player.teamId : player.id;
    if (participant !== event.participantId || room.status === 'ENDED' || room.status === 'ARCHIVED') return 'closed';
    const { action } = event;
    if (stageBlock(db, room, participant, action.stageId)) return 'retry';
    const progress = db.progress.find(row => row.roomId === roomId && row.participantId === participant && row.stageId === action.stageId);
    const actions = playerActions(db, () => {});
    if (progress?.status !== 'CLEARED') {
      switch (action.type) {
        case 'select': await actions.selectStage(roomId, sessionToken, action.stageId); break;
        case 'arrive': {
          const result = await actions.verifyArrival(roomId, sessionToken, action.stageId, action.proof);
          if (!result.ok && event.success) return 'closed';
          break;
        }
        case 'answer': {
          if (progress?.status !== 'SOLVING' || (progress.cooldownUntil && Date.parse(progress.cooldownUntil) > Date.now())) return 'retry';
          const result = await actions.submitAnswer(roomId, sessionToken, action.stageId, action.submitted);
          if (!result.correct && event.success) return 'closed';
          break;
        }
        case 'hint': {
          const result = await actions.unlockHint(roomId, sessionToken, action.stageId, action.hintId, action.kind);
          if (!result.ok) return 'retry';
          break;
        }
      }
    }
    (db.receipts ??= []).push(receipt);
    player.lastSeenAt = new Date().toISOString();
    saveDb(db, roomId);
    return 'accepted';
  },

  async getAiSettings(): Promise<HostAiSettings> {
    return loadDb().aiSettings;
  },

  async saveAiSettings(settings: HostAiSettings): Promise<HostAiSettings> {
    const db = loadDb();
    db.aiSettings = settings;
    saveDb(db);
    return settings;
  },

  async runFieldAssist(req: AiFieldAssistRequest): Promise<AiFieldAssistResult> {
    const db = loadDb();
    const { field, blueprint, stage, tone = 'standard' } = req;
    const toneLabel = tone === 'easy' ? '簡單直白' : tone === 'hard' ? '進階推理' : '適中趣味';
    const fallbackPrompt = [
      `你是校園實境密室逃脫關卡設計師。`,
      `劇本：${blueprint.title}｜主題：${THEMES[blueprint.themeId].name}｜對象：${blueprint.targetAudience}｜難度：${toneLabel}`,
      stage ? `目前關卡：${stage.title}（地點：${stage.locationNote}｜標準答案：${stage.acceptedAnswers[0] ?? '未設定'}）` : '',
      `任務：協助生成/優化「${field}」，請提供 3 個繁體中文候選方案。`,
    ]
      .filter(Boolean)
      .join('\n');

    db.aiSettings.platformQuotaUsed = Math.min(db.aiSettings.platformQuotaLimit, db.aiSettings.platformQuotaUsed + 1);
    saveDb(db);

    const providerLabel = db.aiSettings.useByok
      ? `示範預覽（已設定 BYOK: ${db.aiSettings.provider}）`
      : '本機智慧示範助手（連上 Supabase Edge Function 後改走真實 API）';

    if (field === 'routeRiddle') {
      const loc = stage?.locationNote || '指定教室門口';
      return {
        providerLabel,
        fallbackPrompt,
        isFallbackCopyOnly: false,
        suggestions: [
          `【韻文版】順著廊道仔細尋，答案靜靜待光臨。記下現場的小線索，${loc.slice(0, 4)}附近藏著門。`,
          `【偵探版】根據遺失手帳的註記，下一位證人就在「${loc.slice(0, 2)}」周邊的醒目位置，仔細觀察牆面與標示牌。`,
          `【簡潔版】跟著腳步尋找校園裡最具代表性的角落，當你看見與「${stage?.title || '本關'}」相符的景物時，就抵達目的地了。`,
        ],
      };
    }
    if (field === 'acceptedAnswers') {
      const base = (stage?.acceptedAnswers[0] || '').trim();
      const drafts = base ? [base, `${base}年`, `西元${base}`].filter((v, i, arr) => arr.indexOf(v) === i) : ['1928', '1928年'];
      return {
        providerLabel,
        fallbackPrompt,
        isFallbackCopyOnly: false,
        suggestions: drafts,
        answersDraft: drafts,
      };
    }
    if (field === 'puzzleHints') {
      return {
        providerLabel,
        fallbackPrompt,
        isFallbackCopyOnly: false,
        suggestions: ['已自動切分三段漸進式提示（不暴雷 → 提示方法 → 臨門一腳）'],
        hintsDraft: [
          { title: '提示 1 · 觀察方向', content: `先仔細檢查「${stage?.title || '現場'}」的邊角標記與顏色排列。`, unlockDelaySec: 0, penaltyPoints: 10 },
          { title: '提示 2 · 解碼線索', content: '把找到的線索依照由左至右或由上至下的順序重新排列組合。', unlockDelaySec: 30, penaltyPoints: 20 },
          { title: '提示 3 · 臨門一腳', content: stage?.acceptedAnswers.length
            ? `將整理好的結果轉化為 ${computeAnswerSlotCount(stage.acceptedAnswers).slotCount} 個字元輸入下方答案格。`
            : '核對線索的順序，再輸入整理好的答案。', unlockDelaySec: 60, penaltyPoints: 30 },
        ],
      };
    }
    if (field === 'locationCode') {
      return {
        providerLabel,
        fallbackPrompt,
        isFallbackCopyOnly: false,
        suggestions: ['BELL', 'GATE', 'STAR', 'BOOK'],
      };
    }
    return {
      providerLabel,
      fallbackPrompt,
      isFallbackCopyOnly: false,
      suggestions: [
        `結合「${blueprint.title}」的${THEMES[blueprint.themeId].name}氛圍，將原本的敘述改寫得更有臨場感，並引導玩家注意現場細節。`,
        `【精簡版】${stage?.questionContent || blueprint.introContent}`,
      ],
    };
  },

  async planStageProps(blueprint: GameBlueprint, stage: StageBlueprint): Promise<PropAsset[]> {
    const basePoster: Omit<PropAsset, 'promptEn' | 'negativePrompt'> = {
      id: generateId('prop'),
      blueprintId: blueprint.id,
      stageId: stage.id,
      usageType: 'PRINTABLE_POSTER',
      title: `張貼海報：${stage.title}線索圖`,
      clueSpec: [
        `visual motif matching ${stage.title}`,
        'clear focal landmarks for observation puzzle',
        'high contrast ink linework suitable for A4 printing',
      ],
      aspectRatio: '3:4',
      textOverlayMode: 'BLANK_ZONE_OVERLAY',
      overlayTitle: `${stage.title}｜現場線索卡`,
      overlayText: stage.acceptedAnswers.length ? `請仔細觀察海報細節，找出關鍵密碼（共 ${computeAnswerSlotCount(stage.acceptedAnswers).slotCount} 字）。` : '請仔細觀察海報細節，找出關鍵密碼。',
      promptZh: `配合「${THEMES[blueprint.themeId].name}」畫風的 A4 直式線索海報，中央保留乾淨留白區供系統自動疊加繁體中文說明。`,
      status: 'PROMPT_ONLY',
      printNote: `建議彩印 A4 直式 1 張，張貼於：${stage.locationNote || '關卡現場'}`,
    };
    const promptData = buildPropImagePrompt(basePoster, blueprint, 'natural');
    return [{ ...basePoster, ...promptData }];
  },

  async runBlueprintQa(blueprint: GameBlueprint): Promise<AiQaReport> {
    const issues: AiQaIssue[] = publishIssues(blueprint).map(({ stage, message }) => ({
      id: generateId('qa'), severity: 'error', stageId: stage?.id ?? null, stageTitle: stage?.title || '發布前檢查',
      category: 'preflight', title: '尚未完成', detail: message,
    }));
    const estimatedMinutes = Math.max(15, blueprint.stages.length * 9);

    if (estimatedMinutes * 60 > blueprint.timeLimitSec) {
      issues.push({
        id: generateId('qa'),
        severity: 'warning',
        stageId: null,
        stageTitle: '全劇本時長',
        category: 'pacing',
        title: '預估通關時間接近或超過限時',
        detail: `依 ${blueprint.stages.length} 關預估約需 ${estimatedMinutes} 分鐘，但設定限時為 ${Math.round(blueprint.timeLimitSec / 60)} 分鐘。建議拉長限時或增加提示協助。`,
      });
    } else {
      issues.push({
        id: generateId('qa'),
        severity: 'pass',
        stageId: null,
        stageTitle: '全劇本時長',
        category: 'pacing',
        title: '關卡數與限時分配合理',
        detail: `預估約 ${estimatedMinutes} 分鐘，限時 ${Math.round(blueprint.timeLimitSec / 60)} 分鐘，留有緩衝空間。`,
      });
    }

    for (const s of blueprint.stages) {
      if (s.acceptedAnswers.length && s.questionType === 'PASSWORD') {
        const slot = computeAnswerSlotCount(s.acceptedAnswers, s.answerSlotCountOverride);
        if (s.answerInputMode === 'BOXED' && slot.hasLengthMismatch) {
          issues.push({
            id: generateId('qa'),
            severity: 'warning',
            stageId: s.id,
            stageTitle: s.title,
            category: 'solvability',
            title: '多組答案字數不一致',
            detail: `目前方格提示為 ${slot.slotCount} 格，但有其他可接受答案長度不同（最長 ${slot.maxAcceptedLength} 字）。系統雖會自動允許延伸輸入，仍建議主持人確認是否改用一般文字框。`,
          });
        }
      }
      if (s.puzzleHints.length < 2) {
        issues.push({
          id: generateId('qa'),
          severity: 'warning',
          stageId: s.id,
          stageTitle: s.title,
          category: 'hints',
          title: '提示段數偏少',
          detail: '建議至少設置 2–3 段漸進提示（方向引導 → 方法揭露 → 臨門一腳），減少現場卡關。',
        });
      }
      const unreadyProps = blueprint.props.filter((p) => p.stageId === s.id && p.status === 'PROMPT_ONLY');
      if (unreadyProps.length > 0) {
        issues.push({
          id: generateId('qa'),
          severity: 'warning',
          stageId: s.id,
          stageTitle: s.title,
          category: 'preflight',
          title: `有 ${unreadyProps.length} 張道具圖尚未上傳`,
          detail: `道具「${unreadyProps[0].title}」仍為 PROMPT_ONLY，開賽前請複製提示詞生圖並上傳入庫。`,
        });
      }
    }

    const errors = issues.filter((i) => i.severity === 'error').length;
    const warnings = issues.filter((i) => i.severity === 'warning').length;
    return {
      generatedAt: new Date().toISOString(),
      providerLabel: '完整度檢查（依欄位規則）',
      summary: errors > 0 ? `發現 ${errors} 項必改錯誤、${warnings} 項建議優化。` : `結構可玩！發現 ${warnings} 項建議優化。`,
      estimatedMinutes,
      issues,
    };
  },

  subscribeRoom(roomId: string, onChange: () => void): () => void {
    let lastSnapshot = localStorage.getItem(STORAGE_KEY);
    const checkForChanges = () => {
      const snapshot = localStorage.getItem(STORAGE_KEY);
      if (snapshot === lastSnapshot) return;
      lastSnapshot = snapshot;
      onChange();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) checkForChanges();
    };

    const subscribers = listeners.get(roomId) ?? new Set<() => void>();
    subscribers.add(checkForChanges);
    listeners.set(roomId, subscribers);
    window.addEventListener('storage', onStorage);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') checkForChanges();
    }, LOCAL_CHANGE_CHECK_MS);

    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', onStorage);
      if (subscribers.delete(checkForChanges) && subscribers.size === 0) listeners.delete(roomId);
    };
  },
};

function serialized<Args extends unknown[], Result>(write: (...args: Args) => Promise<Result>) {
  return async (...args: Args) => globalThis.navigator?.locks
    ? navigator.locks.request(STORAGE_KEY, () => write(...args))
    : write(...args);
}

export const localAdapter: BackendAdapter = {
  ...local,
  saveBlueprint: serialized(local.saveBlueprint),
  duplicateBlueprint: serialized(local.duplicateBlueprint),
  deleteBlueprint: serialized(local.deleteBlueprint),
  createRoom: serialized(local.createRoom),
  updateRoomStatus: serialized(local.updateRoomStatus),
  extendRoomTime: serialized(local.extendRoomTime),
  randomizeTeams: serialized(local.randomizeTeams),
  sendBroadcast: serialized(local.sendBroadcast),
  overrideForceArrive: serialized(local.overrideForceArrive),
  overrideForceClear: serialized(local.overrideForceClear),
  undoOverride: serialized(local.undoOverride),
  requestArrivalHelp: serialized(local.requestArrivalHelp),
  adjustParticipantScore: serialized(local.adjustParticipantScore),
  kickPlayer: serialized(local.kickPlayer),
  requestResume: serialized(local.requestResume),
  checkResume: serialized(local.checkResume),
  decideResume: serialized(local.decideResume),
  joinRoom: serialized(local.joinRoom),
  syncPlayEvent: serialized(local.syncPlayEvent),
  selectStage: serialized(local.selectStage),
  verifyArrival: serialized(local.verifyArrival),
  submitAnswer: serialized(local.submitAnswer),
  unlockHint: serialized(local.unlockHint),
  saveAiSettings: serialized(local.saveAiSettings),
  runFieldAssist: serialized(local.runFieldAssist),
};
