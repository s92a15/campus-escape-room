import {
  buildLeaderboard,
  buildPropImagePrompt,
  checkAnswer,
  computeAnswerSlotCount,
  computeStageScore,
  countUnicodeChars,
  generateArrivalToken,
  generateCode,
  generateId,
  getCooldownDurationSec,
  isStageUnlockedForParticipant,
  normalizeAnswer,
} from '../lib/gameLogic';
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
import { THEMES } from '../themes/themes';

const STORAGE_KEY = 'campus_escape_room_local_db_v1';
const HOST_KEY = 'campus_escape_room_local_host_v1';
const CHANNEL_NAME = 'campus-escape-sync-v1';

interface LocalDb {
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
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const init = createInitialDb();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    return JSON.parse(raw) as LocalDb;
  } catch {
    return createInitialDb();
  }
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

export const localAdapter: BackendAdapter = {
  mode: 'local',

  async getHostAccount(): Promise<HostAccount | null> {
    const raw = localStorage.getItem(HOST_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as HostAccount;
    } catch {
      return null;
    }
  },

  async signInHostWithGoogle(): Promise<HostAccount> {
    const account: HostAccount = {
      id: 'host_demo',
      email: 'teacher@campus-demo.edu.tw',
      name: '示範主持人（老師）',
      isApproved: true,
      isAdmin: true,
    };
    localStorage.setItem(HOST_KEY, JSON.stringify(account));
    return account;
  },

  async signInHostWithEmail(email: string): Promise<HostAccount> {
    const account: HostAccount = {
      id: 'host_demo',
      email: email.trim() || 'teacher@campus-demo.edu.tw',
      name: email.split('@')[0] || '示範主持人',
      isApproved: true,
      isAdmin: true,
    };
    localStorage.setItem(HOST_KEY, JSON.stringify(account));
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
    localStorage.setItem(HOST_KEY, JSON.stringify(account));
    return { account, needsEmailConfirm: false };
  },

  async signOutHost(): Promise<void> {
    localStorage.removeItem(HOST_KEY);
  },

  async listBlueprints(): Promise<GameBlueprint[]> {
    return loadDb().blueprints;
  },

  async getBlueprint(id: string): Promise<GameBlueprint | null> {
    return loadDb().blueprints.find((b) => b.id === id) ?? null;
  },

  async saveBlueprint(bp: GameBlueprint): Promise<GameBlueprint> {
    const db = loadDb();
    const updated: GameBlueprint = { ...bp, updatedAt: new Date().toISOString() };
    const idx = db.blueprints.findIndex((b) => b.id === bp.id);
    if (idx >= 0) db.blueprints[idx] = updated;
    else db.blueprints.unshift(updated);
    saveDb(db);
    return updated;
  },

  async duplicateBlueprint(id: string): Promise<GameBlueprint> {
    const db = loadDb();
    const orig = db.blueprints.find((b) => b.id === id);
    if (!orig) throw new Error('找不到劇本');
    const now = new Date().toISOString();
    const newId = generateId('bp');
    const copy: GameBlueprint = {
      ...structuredClone(orig),
      id: newId,
      title: `${orig.title}（副本）`,
      createdAt: now,
      updatedAt: now,
      stages: orig.stages.map((s) => ({
        ...structuredClone(s),
        id: generateId('st'),
        blueprintId: newId,
        arrivalToken: generateArrivalToken(),
      })),
      props: orig.props.map((p) => ({
        ...structuredClone(p),
        id: generateId('prop'),
        blueprintId: newId,
      })),
    };
    db.blueprints.unshift(copy);
    saveDb(db);
    return copy;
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
      requireClassSeat: params.requireClassSeat,
      status: 'WAITING',
      timeLimitSec: params.timeLimitSec ?? bp.timeLimitSec,
      startedAt: null,
      pausedAt: null,
      totalPausedMs: 0,
      endedAt: null,
      createdAt: now,
    };
    db.rooms.unshift(room);

    if (params.playMode === 'TEAM' && params.presetTeamNames && params.presetTeamNames.length > 0) {
      const normalStages = bp.stages.filter((s) => !s.isFinalStage);
      params.presetTeamNames.forEach((name, idx) => {
        const clean = name.trim();
        if (!clean) return;
        db.teams.push({
          id: generateId('tm'),
          roomId,
          name: clean,
          recommendedStartStageId: normalStages.length > 0 ? normalStages[idx % normalStages.length].id : null,
          scoreAdjustment: 0,
          createdAt: now,
        });
      });
    }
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
    room.timeLimitSec = Math.max(60, room.timeLimitSec + addSeconds);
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
    const activePlayers = db.players.filter((p) => p.roomId === roomId && !p.isKicked);
    db.teams = db.teams.filter((t) => t.roomId !== roomId);
    const normalStages = room.blueprintSnapshot.stages.filter((s) => !s.isFinalStage);
    const newTeams: Team[] = Array.from({ length: count }, (_, i) => ({
      id: generateId('tm'),
      roomId,
      name: `第 ${i + 1} 小隊`,
      recommendedStartStageId: normalStages.length > 0 ? normalStages[i % normalStages.length].id : null,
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

  async overrideForceArrive(roomId: string, participantId: string, stageId: string): Promise<void> {
    const db = loadDb();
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
        hostOverrideNote: '主持人手動解鎖到達',
      };
      db.progress.push(prog);
    } else if (prog.status !== 'CLEARED') {
      prog.status = 'SOLVING';
      prog.arrivedAt = prog.arrivedAt ?? now;
      prog.hostOverrideNote = '主持人手動解鎖到達';
    }
    saveDb(db, roomId);
  },

  async overrideForceClear(roomId: string, participantId: string, stageId: string): Promise<void> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
    if (!room || !stage) return;
    const now = new Date().toISOString();
    let prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
    if (!prog) {
      prog = {
        id: generateId('pr'),
        roomId,
        participantId,
        stageId,
        status: 'CLEARED',
        startedNavigatingAt: now,
        arrivedAt: now,
        clearedAt: now,
        wrongAttempts: 0,
        consecutiveWrong: 0,
        cooldownUntil: null,
        unlockedHintIds: [],
        unlockedRouteHintIds: [],
        earnedScore: stage.baseScore,
        isFirstBlood: false,
        clearedByPlayerId: 'host_demo',
        hostOverrideNote: '主持人補發徽章通關',
      };
      db.progress.push(prog);
    } else {
      prog.status = 'CLEARED';
      prog.arrivedAt = prog.arrivedAt ?? now;
      prog.clearedAt = now;
      prog.earnedScore = Math.max(prog.earnedScore, stage.baseScore);
      prog.cooldownUntil = null;
      prog.hostOverrideNote = '主持人補發徽章通關';
    }
    saveDb(db, roomId);
  },

  async adjustParticipantScore(roomId: string, participantId: string, delta: number, note?: string): Promise<void> {
    const db = loadDb();
    const team = db.teams.find((t) => t.roomId === roomId && t.id === participantId);
    if (team) {
      team.scoreAdjustment += delta;
    }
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

  async generateRecoveryCode(roomId: string, playerId: string): Promise<string> {
    const db = loadDb();
    const player = db.players.find((p) => p.roomId === roomId && p.id === playerId);
    if (!player) throw new Error('找不到玩家');
    const code = generateCode(6);
    player.recoveryCode = code;
    player.recoveryExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    saveDb(db, roomId);
    return code;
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
      roomCode: room.roomCode,
      title: room.blueprintSnapshot.title,
      themeId: room.blueprintSnapshot.themeId,
      playMode: room.playMode,
      teamRule: room.teamRule,
      requireClassSeat: room.requireClassSeat,
      allowLateJoin: room.allowLateJoin,
      status: room.status,
      teams,
    };
  },

  async joinRoom(params: JoinRoomParams) {
    const db = loadDb();
    const room = db.rooms.find((r) => r.roomCode.toUpperCase() === params.roomCode.trim().toUpperCase());
    if (!room) throw new Error('找不到此房間代碼');
    if (room.status === 'ENDED' || room.status === 'ARCHIVED') throw new Error('此場次已結束');
    if (room.status !== 'WAITING' && !room.allowLateJoin) throw new Error('本場次已開賽，不開放遲到加入');
    const cleanName = params.displayName.trim();
    if (!cleanName) throw new Error('請輸入你的冒險暱稱');
    const dup = db.players.find(
      (p) => p.roomId === room.id && !p.isKicked && p.displayName.toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) throw new Error('此暱稱已有人使用，請換一個名稱');

    let teamId: string | null = null;
    if (room.playMode === 'TEAM') {
      if (params.newTeamName && params.newTeamName.trim()) {
        const normalStages = room.blueprintSnapshot.stages.filter((s) => !s.isFinalStage);
        const existingCount = db.teams.filter((t) => t.roomId === room.id).length;
        const newTeam: Team = {
          id: generateId('tm'),
          roomId: room.id,
          name: params.newTeamName.trim(),
          recommendedStartStageId: normalStages.length > 0 ? normalStages[existingCount % normalStages.length].id : null,
          scoreAdjustment: 0,
          createdAt: new Date().toISOString(),
        };
        db.teams.push(newTeam);
        teamId = newTeam.id;
      } else if (params.teamId) {
        teamId = params.teamId;
      } else {
        const first = db.teams.find((t) => t.roomId === room.id);
        if (first) teamId = first.id;
        else {
          const fallback: Team = {
            id: generateId('tm'),
            roomId: room.id,
            name: '冒險小隊 1',
            recommendedStartStageId: room.blueprintSnapshot.stages[0]?.id ?? null,
            scoreAdjustment: 0,
            createdAt: new Date().toISOString(),
          };
          db.teams.push(fallback);
          teamId = fallback.id;
        }
      }
    }

    const player: Player = {
      id: generateId('pl'),
      roomId: room.id,
      teamId,
      displayName: cleanName,
      studentMeta: (params.studentMeta ?? '').trim(),
      sessionToken: `tok_${generateCode(16).toLowerCase()}`,
      recoveryCode: null,
      recoveryExpiresAt: null,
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

  async recoverSession(roomCode: string, recoveryCode: string) {
    const db = loadDb();
    const room = db.rooms.find((r) => r.roomCode.toUpperCase() === roomCode.trim().toUpperCase());
    if (!room) throw new Error('找不到此房間代碼');
    const player = db.players.find(
      (p) =>
        p.roomId === room.id &&
        !p.isKicked &&
        p.recoveryCode &&
        p.recoveryCode.toUpperCase() === recoveryCode.trim().toUpperCase() &&
        p.recoveryExpiresAt &&
        new Date(p.recoveryExpiresAt).getTime() > Date.now()
    );
    if (!player) throw new Error('重連碼無效或已過期，請向主持人索取');
    player.sessionToken = `tok_${generateCode(16).toLowerCase()}`;
    player.recoveryCode = null;
    player.recoveryExpiresAt = null;
    player.lastSeenAt = new Date().toISOString();
    saveDb(db, room.id);
    return { roomId: room.id, playerId: player.id, sessionToken: player.sessionToken };
  },

  async getPlayerState(roomId: string, sessionToken: string): Promise<PlayerSessionState | null> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) return null;
    const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
    if (!player) return null;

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
      const effectiveStatus = pr?.status ?? (unlocked ? 'AVAILABLE' : 'LOCKED');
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
        badgeConfig: s.badgeConfig,
        status: effectiveStatus,
        isRecommendedStart: team?.recommendedStartStageId === s.id && clearedSet.size === 0,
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
        studentMeta: player.studentMeta,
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

  async selectStage(roomId: string, sessionToken: string, stageId: string): Promise<void> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
    if (!room || !player) throw new Error('無效的玩家身分');
    const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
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
      saveDb(db, roomId);
    } else if (prog.status === 'AVAILABLE' || prog.status === 'LOCKED') {
      prog.status = 'NAVIGATING';
      prog.startedNavigatingAt = new Date().toISOString();
      saveDb(db, roomId);
    }
  },

  async verifyArrival(roomId, sessionToken, stageId, proof) {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
    const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
    if (!room || !player || !stage) return { ok: false, message: '找不到關卡' };
    if (room.status !== 'PLAYING') return { ok: false, message: '目前遊戲暫停或尚未開始' };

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

    const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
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
    saveDb(db, roomId);
    return { ok: true, message: '抵達驗證成功，題目已解鎖！' };
  },

  async submitAnswer(roomId, sessionToken, stageId, submitted): Promise<SubmitAnswerResult> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
    const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
    if (!room || !player || !stage) throw new Error('無效的請求');
    if (room.status !== 'PLAYING') {
      return { correct: false, cooldownUntil: null, remainingAttemptsBeforeCooldown: 0, message: '遊戲目前暫停中，暫時無法送出答案。' };
    }

    const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
    let prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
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
    const sc = room.blueprintSnapshot.scoringConfig;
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
      saveDb(db, roomId);
      return {
        correct: false,
        cooldownUntil: prog.cooldownUntil,
        remainingAttemptsBeforeCooldown: rem,
        message: cdSec > 0 ? `答案不正確，已啟動 ${cdSec} 秒冷卻保護。` : `答案不正確，再試試看（再錯 ${rem} 次將冷卻）。`,
      };
    }

    const existingFirstBlood = db.progress.some((p) => p.roomId === roomId && p.stageId === stageId && p.status === 'CLEARED');
    const isFirstBlood = !existingFirstBlood && stage.firstBloodBonus > 0;
    const hintPenaltyTotal =
      stage.puzzleHints
        .filter((h) => prog!.unlockedHintIds.includes(h.id))
        .reduce((acc, h) => acc + h.penaltyPoints, 0) +
      stage.routeHints
        .filter((h) => prog!.unlockedRouteHintIds.includes(h.id))
        .reduce((acc, h) => acc + h.penaltyPoints, 0);

    const earnedScore = computeStageScore({
      baseScore: stage.baseScore,
      firstBloodBonus: stage.firstBloodBonus,
      isFirstBlood,
      hintPenaltyTotal,
      wrongAttempts: prog.wrongAttempts,
      freeWrongAttempts: sc.freeWrongAttempts,
      wrongAnswerPenalty: sc.wrongAnswerPenalty,
      minStageScore: sc.minStageScore,
    });

    prog.status = 'CLEARED';
    prog.clearedAt = new Date().toISOString();
    prog.cooldownUntil = null;
    prog.consecutiveWrong = 0;
    prog.earnedScore = earnedScore;
    prog.isFirstBlood = isFirstBlood;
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
      createdAt: prog.clearedAt,
    });
    saveDb(db, roomId);
    return {
      correct: true,
      cooldownUntil: null,
      remainingAttemptsBeforeCooldown: ac.cooldownThreshold,
      earnedScore,
      isFirstBlood,
      isRoomCompleted,
      message: isFirstBlood ? `首殺通關！獲得「${stage.badgeConfig.label}」＋${earnedScore} 分！` : `答對了！獲得「${stage.badgeConfig.label}」＋${earnedScore} 分！`,
    };
  },

  async unlockHint(roomId, sessionToken, stageId, hintId, kind) {
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    const player = db.players.find((p) => p.roomId === roomId && p.sessionToken === sessionToken && !p.isKicked);
    const stage = room?.blueprintSnapshot.stages.find((s) => s.id === stageId);
    if (!room || !player || !stage) return { ok: false, message: '無效的提示請求' };
    const participantId = room.playMode === 'TEAM' && player.teamId ? player.teamId : player.id;
    const prog = db.progress.find((p) => p.roomId === roomId && p.participantId === participantId && p.stageId === stageId);
    if (!prog) return { ok: false, message: '請先進入關卡' };

    if (kind === 'route') {
      if (!prog.unlockedRouteHintIds.includes(hintId)) {
        prog.unlockedRouteHintIds.push(hintId);
        saveDb(db, roomId);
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
    saveDb(db, roomId);
    return { ok: true, message: '提示已解鎖！' };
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
          { title: '提示 3 · 臨門一腳', content: `將整理好的結果轉化為 ${computeAnswerSlotCount(stage?.acceptedAnswers ?? ['1928']).slotCount} 個字元輸入下方答案格。`, unlockDelaySec: 60, penaltyPoints: 30 },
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
      overlayText: `請仔細觀察海報細節，找出關鍵密碼（共 ${computeAnswerSlotCount(stage.acceptedAnswers).slotCount} 字）。`,
      promptZh: `配合「${THEMES[blueprint.themeId].name}」畫風的 A4 直式線索海報，中央保留乾淨留白區供系統自動疊加繁體中文說明。`,
      status: 'PROMPT_ONLY',
      printNote: `建議彩印 A4 直式 1 張，張貼於：${stage.locationNote || '關卡現場'}`,
    };
    const promptData = buildPropImagePrompt(basePoster, blueprint, 'natural');
    return [{ ...basePoster, ...promptData }];
  },

  async runBlueprintQa(blueprint: GameBlueprint): Promise<AiQaReport> {
    const issues: AiQaIssue[] = [];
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
      if (s.arrivalMode === 'LOCATION_CODE' && !s.arrivalCode.trim()) {
        issues.push({
          id: generateId('qa'),
          severity: 'error',
          stageId: s.id,
          stageTitle: s.title,
          category: 'preflight',
          title: '尚未設定地點暗號',
          detail: '到達驗證選擇「輸入地點暗號」，但暗號欄位為空，玩家將無法解鎖題目。',
        });
      }
      if (s.acceptedAnswers.length === 0) {
        issues.push({
          id: generateId('qa'),
          severity: 'error',
          stageId: s.id,
          stageTitle: s.title,
          category: 'solvability',
          title: '缺少標準答案',
          detail: '本關尚未填入任何可接受答案，請至少填入一組標準答案。',
        });
      } else {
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
      providerLabel: 'AI 品質檢核（規則＋情境試玩審查）',
      summary: errors > 0 ? `發現 ${errors} 項必改錯誤、${warnings} 項建議優化。` : `結構可玩！發現 ${warnings} 項建議優化。`,
      estimatedMinutes,
      issues,
    };
  },

  subscribeRoom(roomId: string, onChange: () => void): () => void {
    if (!listeners.has(roomId)) listeners.set(roomId, new Set());
    listeners.get(roomId)!.add(onChange);
    return () => {
      listeners.get(roomId)?.delete(onChange);
    };
  },
};
