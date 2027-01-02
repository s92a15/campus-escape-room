import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AiFieldAssistRequest,
  AiFieldAssistResult,
  AiQaReport,
  BackendAdapter,
  BroadcastMessage,
  CreateRoomParams,
  EventLog,
  GameBlueprint,
  HostAccount,
  HostAiSettings,
  HostConsoleState,
  HostRegistration,
  JoinRoomParams,
  Player,
  PlayerSessionState,
  PropAsset,
  RoomSession,
  RoomStatus,
  StageBlueprint,
  StageProgress,
  SubmitAnswerResult,
  Team,
} from '../types/domain';
import { generateCode, generateId, presetTeamNames, recommendedStart } from '../lib/gameLogic';
import { roomBlueprint } from '../lib/blueprint';
import { answerResult, offlineKit, parseLeaderboard, parsePlayerState, playerSession, stageActionResult } from '../lib/contracts';
import { aiFailure, invalidResponse, reviewSuggestions } from '../../supabase/functions/ai-copilot/contract';
import { puzzleSpec } from '../../supabase/functions/ai-copilot/spec';
import { localAdapter } from './localAdapter';
import { fieldAssistPrompt } from './fieldAssist';
import { resolveAiPrompts } from './aiPrompts';
import { prepareNewBlueprint } from './importBlueprint';
import * as z from 'zod/v4/mini';

const savedVersion = z.object({ ownerId: z.string(), createdAt: z.string(), updatedAt: z.string() });
const resumeEntries = z.array(z.object({ id: z.string(), displayName: z.string() }));
const resumeResult = z.union([
  z.object({ status: z.literal(['pending', 'expired', 'denied']) }),
  z.object({ status: z.literal('approved'), session: playerSession }),
]);
const stateMetadata = z.object({ revision: z.optional(z.string().check(z.minLength(1))), unchanged: z.optional(z.literal(true)) });
const stateClock = z.object({ serverNowMs: z.number(), effectiveElapsedMs: z.number() });
const registrationStatus = z.object({ open: z.boolean(), canManage: z.boolean() });

function readPrompts(row: { question_draft_prompt?: unknown; prop_design_prompt?: unknown } | null) {
  return resolveAiPrompts({ questionDraftPrompt: row?.question_draft_prompt, propDesignPrompt: row?.prop_design_prompt });
}

function checkError({ error }: { error: unknown }) {
  if (error) throw error;
}

export function createSupabaseAdapter(url: string, anonKey: string): BackendAdapter {
  const supabase: SupabaseClient = createClient(url, anonKey);
  const emailReturnUrl = () => window.location.origin + window.location.pathname;
  let recoveryUserId: string | undefined;

  const hostRegistration: HostRegistration = {
    async getStatus() {
      const { data, error } = await supabase.rpc('rpc_get_host_registration');
      if (error) throw error;
      return registrationStatus.parse(data);
    },
    async setOpen(open) {
      const { data, error } = await supabase.rpc('rpc_set_host_registration', { p_open: open });
      if (error) throw error;
      return z.boolean().parse(data);
    },
  };

  async function requireRegistrationOpen() {
    if (!(await hostRegistration.getStatus()).open) {
      throw Object.assign(new Error('暫不開放註冊'), { code: 'signup_disabled' });
    }
  }
  let snapshot: { roomId: string; sessionToken: string; revision: string; payload: unknown } | undefined;

  async function rescue(roomId: string, participantId: string, stageId: string, action: 'arrive' | 'clear') {
    const { data, error } = await supabase.rpc('rpc_host_rescue', {
      p_room_id: roomId, p_participant_id: participantId, p_stage_id: stageId, p_action: action,
    });
    if (error) throw error;
    return z.nullable(z.uuid()).parse(data);
  }

  return {
    mode: 'supabase',
    hostRegistration,

    subscribeHostSession(onChange) {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => onChange(session?.user.id ?? null));
      return () => data.subscription.unsubscribe();
    },

    async getHostAccount(): Promise<HostAccount | null> {
      const { data, error } = await supabase.auth.getUser();
      if (error && error.name !== 'AuthSessionMissingError') throw error;
      if (!data.user) return null;
      const { data: profile, error: profileErr } = await supabase
        .from('host_profiles')
        .select('email, display_name, is_approved, is_admin')
        .eq('id', data.user.id)
        .maybeSingle();
      if (profileErr) {
        throw new Error(`讀取主持人權限失敗：${profileErr.message}`);
      }
      return {
        id: data.user.id,
        email: profile?.email ?? data.user.email ?? '',
        name: profile?.display_name ?? data.user.user_metadata?.full_name ?? '主持人',
        isApproved: Boolean(profile?.is_approved),
        isAdmin: Boolean(profile?.is_admin),
      };
    },

    async signInHostWithEmail(email: string, password: string): Promise<HostAccount> {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      const acc = await this.getHostAccount();
      if (!acc) throw new Error('登入成功但無法讀取主持人資料，請稍後再試。');
      return acc;
    },

    async signUpHostWithEmail(email: string, password: string, displayName: string) {
      await requireRegistrationOpen();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: displayName.trim() },
          emailRedirectTo: emailReturnUrl(),
        },
      });
      if (error) {
        if (error.status && error.status >= 500) await requireRegistrationOpen();
        throw error;
      }
      if (!data.session) {
        return { account: null, needsEmailConfirm: true };
      }
      const acc = await this.getHostAccount();
      return { account: acc, needsEmailConfirm: false };
    },

    async signOutHost(): Promise<void> {
      checkError(await supabase.auth.signOut());
      recoveryUserId = undefined;
    },

    hostEmail: {
      async requestReset(email) {
        checkError(await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: emailReturnUrl() }));
      },
      async finishLink(type) {
        recoveryUserId = undefined;
        checkError(await supabase.auth.initialize());
        if (type === 'recovery') {
          const { data, error } = await supabase.auth.getSession();
          if (error || !data.session) throw new Error('重設連結已失效。');
          recoveryUserId = data.session.user.id;
        }
      },
      async updatePassword(password) {
        const { data, error } = await supabase.auth.getUser();
        if (error || !recoveryUserId || data.user?.id !== recoveryUserId) throw new Error('請重新申請重設密碼信。');
        checkError(await supabase.auth.updateUser({ password }));
        recoveryUserId = undefined;
      },
    },

    async listBlueprints(): Promise<GameBlueprint[]> {
      const { data, error } = await supabase
        .from('game_blueprints')
        .select('*, stages:stage_blueprints(*), props:prop_assets(*)')
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map(mapBlueprintRow);
    },

    async getBlueprint(id: string): Promise<GameBlueprint | null> {
      const { data, error } = await supabase
        .from('game_blueprints')
        .select('*, stages:stage_blueprints(*), props:prop_assets(*)')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return mapBlueprintRow(data);
    },

    async saveBlueprint(bp, mode = 'update') {
      const header = {
        id: bp.id,
        title: bp.title,
        description: bp.description,
        target_audience: bp.targetAudience,
        theme_id: bp.themeId,
        style_anchor: bp.styleAnchor,
        cover_image_url: bp.coverImageUrl ?? null,
        intro_title: bp.introTitle,
        intro_content: bp.introContent,
        outro_success_content: bp.outroSuccessContent,
        outro_timeout_content: bp.outroTimeoutContent,
        order_mode: bp.orderMode,
        has_final_stage: bp.hasFinalStage,
        time_limit_sec: bp.timeLimitSec,
        scoring_config: bp.scoringConfig,
        anti_cheat_config: bp.antiCheatConfig,
      };
      const stageRows = bp.stages.map((s, idx) => ({
        id: s.id,
        blueprint_id: bp.id,
        order_index: idx,
        is_final_stage: s.isFinalStage,
        title: s.title,
        location_note: s.locationNote,
        badge_config: s.badgeConfig,
        route_riddle: s.routeRiddle,
        route_riddle_image_url: s.routeRiddleImageUrl ?? null,
        route_hints: s.routeHints,
        arrival_mode: s.arrivalMode,
        arrival_token: s.arrivalToken,
        arrival_code: s.arrivalCode,
        arrival_input_mode: s.arrivalInputMode,
        question_content: s.questionContent,
        question_idea: s.questionIdea ?? '',
        question_draft: s.questionDraft ?? '',
        puzzle_spec: s.puzzleSpec ?? null,
        media_attachments: s.mediaAttachments,
        question_type: s.questionType,
        choices: s.choices,
        accepted_answers: s.acceptedAnswers,
        match_options: s.matchOptions,
        answer_input_mode: s.answerInputMode,
        answer_slot_count_override: s.answerSlotCountOverride,
        puzzle_hints: s.puzzleHints,
        base_score: s.baseScore,
        first_blood_bonus: s.firstBloodBonus,
        explanation: s.explanation,
        story_fragment: s.storyFragment,
      }));
      const propRows = bp.props.map((p) => ({
        id: p.id,
        blueprint_id: bp.id,
        stage_id: p.stageId,
        usage_type: p.usageType,
        title: p.title,
        clue_spec: p.clueSpec,
        aspect_ratio: p.aspectRatio,
        text_overlay_mode: p.textOverlayMode,
        overlay_title: p.overlayTitle ?? null,
        overlay_text: p.overlayText ?? null,
        prompt_en: p.promptEn,
        prompt_zh: p.promptZh,
        is_design: p.isDesign ?? false,
        negative_prompt: p.negativePrompt,
        status: p.status,
        file_url: p.fileUrl ?? null,
        print_note: p.printNote,
      }));
      const { data, error } = await supabase.rpc('rpc_save_blueprint', {
        p_blueprint: header,
        p_stages: stageRows,
        p_props: propRows,
        p_expected_updated_at: mode === 'insert' ? null : bp.updatedAt,
      });
      if (error) throw error;
      return { ...bp, ...savedVersion.parse(data), stages: bp.stages.map((stage, orderIndex) => ({ ...stage, orderIndex })) };
    },

    async duplicateBlueprint(id: string): Promise<GameBlueprint> {
      const orig = await this.getBlueprint(id);
      if (!orig) throw new Error('找不到劇本');
      const copy = prepareNewBlueprint(orig, orig.ownerId);
      return this.saveBlueprint({ ...copy, title: `${orig.title}（副本）` }, 'insert');
    },

    async deleteBlueprint(id: string): Promise<void> {
      checkError(await supabase.from('game_blueprints').delete().eq('id', id).select('id').single());
    },

    async listRooms(): Promise<RoomSession[]> {
      const { data, error } = await supabase
        .from('room_sessions')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map(mapRoomRow);
    },

    async createRoom(params: CreateRoomParams): Promise<RoomSession> {
      const names = presetTeamNames(params);
      const bp = await this.getBlueprint(params.blueprintId);
      if (!bp) throw new Error('找不到劇本');
      const blueprintSnapshot = roomBlueprint(bp);
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error('請先登入主持人帳號。');
      const id = generateId('room');
      const code = generateCode(6);
      const { data, error } = await supabase
        .from('room_sessions')
        .insert({
          id,
          room_code: code,
          blueprint_id: bp.id,
          blueprint_snapshot: blueprintSnapshot,
          host_id: authData.user.id,
          play_mode: params.playMode,
          team_rule: params.teamRule,
          allow_split_team: params.allowSplitTeam,
          allow_late_join: params.allowLateJoin,
          status: 'WAITING',
          time_limit_sec: params.timeLimitSec ?? bp.timeLimitSec,
        })
        .select('*')
        .single();
      if (error) throw error;

      if (names.length) {
        const rows = names.map((name, index) => ({
          id: generateId('tm'),
          room_id: id,
          name,
          recommended_start_stage_id: recommendedStart(bp, index),
          score_adjustment: 0,
        }));
        checkError(await supabase.from('teams').insert(rows));
      }

      return mapRoomRow(data);
    },

    async getHostConsoleState(roomId: string): Promise<HostConsoleState> {
      const [roomRes, teamsRes, playersRes, progRes, brRes, logRes, boardRes] = await Promise.all([
        supabase.from('room_sessions').select('*').eq('id', roomId).single(),
        supabase.from('teams').select('*').eq('room_id', roomId).order('created_at', { ascending: true }),
        supabase.from('players').select('*').eq('room_id', roomId),
        supabase.from('stage_progress').select('*').eq('room_id', roomId),
        supabase.from('broadcasts').select('*').eq('room_id', roomId).order('created_at', { ascending: false }),
        supabase.from('event_logs').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(60),
        supabase.rpc('rpc_host_leaderboard', { p_room_id: roomId }),
      ]);
      [roomRes, teamsRes, playersRes, progRes, brRes, logRes, boardRes].forEach(checkError);
      const room = mapRoomRow(roomRes.data);
      const teams = (teamsRes.data ?? []).map(mapTeamRow);
      const players = (playersRes.data ?? []).map(mapPlayerRow);
      const progress = (progRes.data ?? []).map(mapProgressRow);
      const broadcasts = (brRes.data ?? []).map(mapBroadcastRow);
      const eventLogs = (logRes.data ?? []).map(mapEventLogRow);
      const leaderboard = parseLeaderboard(boardRes.data);
      return { room, teams, players, progress, broadcasts, eventLogs, leaderboard };
    },

    async updateRoomStatus(roomId: string, status: RoomStatus): Promise<void> {
      checkError(await supabase.rpc('rpc_host_room_clock', { p_room_id: roomId, p_status: status }));
    },

    async extendRoomTime(roomId: string, addSeconds: number): Promise<void> {
      checkError(await supabase.rpc('rpc_host_room_clock', { p_room_id: roomId, p_add_seconds: addSeconds }));
    },

    async randomizeTeams(roomId: string, teamCount: number): Promise<void> {
      checkError(await supabase.rpc('rpc_host_randomize_teams', { p_room_id: roomId, p_team_count: teamCount }));
    },

    async sendBroadcast(roomId: string, content: string): Promise<void> {
      checkError(await supabase.from('broadcasts').insert({ id: generateId('br'), room_id: roomId, content }));
    },

    async cancelArrivalHelp(roomId, participantId, stageId) {
      checkError(await supabase.rpc('rpc_host_cancel_arrival_help', {
        p_room_id: roomId, p_participant_id: participantId, p_stage_id: stageId,
      }));
    },

    overrideForceArrive(roomId, participantId, stageId) {
      return rescue(roomId, participantId, stageId, 'arrive');
    },

    overrideForceClear(roomId, participantId, stageId) {
      return rescue(roomId, participantId, stageId, 'clear');
    },

    async undoOverride(roomId, rescueId) {
      checkError(await supabase.rpc('rpc_host_undo_rescue', { p_room_id: roomId, p_rescue_id: rescueId }));
    },

    async requestArrivalHelp({ roomId, sessionToken }, stageId) {
      checkError(await supabase.rpc('rpc_request_arrival_help', {
        p_room_id: roomId, p_session_token: sessionToken, p_stage_id: stageId,
      }));
    },

    async adjustParticipantScore(roomId: string, participantId: string, delta: number, note?: string): Promise<void> {
      checkError(await supabase.rpc('rpc_host_adjust_score', {
        p_room_id: roomId,
        p_participant_id: participantId,
        p_delta: delta,
        p_note: note ?? '',
      }));
    },

    async kickPlayer(roomId: string, playerId: string): Promise<void> {
      checkError(await supabase.from('players').update({ is_kicked: true }).eq('room_id', roomId).eq('id', playerId).select('id').single());
    },

    async uploadMediaFile(file: File, folder: string): Promise<string> {
      const ext = file.name.split('.').pop() || 'bin';
      const path = `${folder}/${generateId('media')}.${ext}`;
      const { error } = await supabase.storage.from('escape-media').upload(path, file, { upsert: true });
      if (error) throw error;
      return supabase.storage.from('escape-media').getPublicUrl(path).data.publicUrl;
    },

    async getProjectorState(roomCode: string): Promise<HostConsoleState | null> {
      const { data, error } = await supabase.rpc('rpc_get_projector_state', { p_room_code: roomCode });
      if (error) throw error;
      if (!data) return null;
      return { ...data, leaderboard: parseLeaderboard(data.leaderboard) };
    },

    async peekRoomInfo(roomCode: string) {
      const { data, error } = await supabase.rpc('rpc_peek_room_info', { p_room_code: roomCode });
      if (error) throw error;
      if (!data) return null;
      return { ...data, players: resumeEntries.parse(data.players) };
    },

    async requestResume(roomCode, playerId) {
      const { data, error } = await supabase.rpc('rpc_request_resume', { p_room_code: roomCode, p_player_id: playerId });
      if (error) throw error;
      return z.uuid().parse(data);
    },

    async checkResume(receipt, cancel = false) {
      const { data, error } = await supabase.rpc('rpc_check_resume', { p_receipt: receipt, p_cancel: cancel });
      if (error) throw error;
      return resumeResult.parse(data);
    },

    async listResumeRequests(roomId) {
      const { data, error } = await supabase.rpc('rpc_host_resume_requests', { p_room_id: roomId });
      if (error) throw error;
      return resumeEntries.parse(data);
    },

    async decideResume(roomId, requestId, approve) {
      checkError(await supabase.rpc('rpc_host_decide_resume', {
        p_room_id: roomId, p_request_id: requestId, p_approve: approve,
      }));
    },

    async joinRoom(params: JoinRoomParams) {
      const { data, error } = await supabase.rpc('rpc_join_room', {
        p_room_code: params.roomCode,
        p_display_name: params.displayName,
        p_team_id: params.teamId ?? null,
        p_new_team_name: params.newTeamName ?? null,
      });
      if (error) throw error;
      return playerSession.parse(data);
    },

    async getPlayerState(roomId: string, sessionToken: string, signal?: AbortSignal): Promise<PlayerSessionState | null> {
      const cached = snapshot?.roomId === roomId && snapshot.sessionToken === sessionToken ? snapshot : undefined;
      const request = supabase.rpc('rpc_get_player_state', {
        p_room_id: roomId,
        p_session_token: sessionToken,
        ...(cached && { p_known_revision: cached.revision }),
      });
      if (signal) request.abortSignal(signal);
      const { data, error, status } = await request;
      signal?.throwIfAborted();
      if (error?.code === 'PGRST202' && cached && snapshot === cached) {
        snapshot = undefined;
        return this.getPlayerState(roomId, sessionToken, signal);
      }
      if (error) throw error;
      if (status !== undefined && status !== 200) throw new Error('未收到玩家狀態，請稍後重試。');
      if (data === null) {
        if (snapshot === cached) snapshot = undefined;
        return null;
      }
      const { revision, unchanged } = stateMetadata.parse(data);
      if (unchanged) {
        if (!cached || cached.revision !== revision) throw new Error('玩家狀態版本不符，請重新同步。');
        const clock = stateClock.parse(data);
        const state = parsePlayerState(cached.payload);
        state.serverNowMs = clock.serverNowMs;
        for (const entry of state.leaderboard) {
          if (!entry.isCompleted) entry.effectiveElapsedMs = clock.effectiveElapsedMs;
        }
        return state;
      }
      const state = parsePlayerState(data);
      if (state.room.id !== roomId) throw new Error('玩家狀態與房間不符。');
      snapshot = revision ? { roomId, sessionToken, revision, payload: data } : undefined;
      return state;
    },

    async getOfflineKit(session, signal) {
      const request = supabase.rpc('rpc_offline_kit', { p_room_id: session.roomId, p_session_token: session.sessionToken });
      if (signal) request.abortSignal(signal);
      const { data, error } = await request;
      if (error) throw error;
      return offlineKit.parse(data);
    },

    async syncPlayEvent(session, event, signal) {
      const request = supabase.rpc('rpc_sync_play_event', {
        p_room_id: session.roomId, p_session_token: session.sessionToken, p_event: event,
      });
      if (signal) request.abortSignal(signal);
      const { data, error } = await request;
      if (error) throw error;
      return z.enum(['accepted', 'retry', 'invalid', 'closed']).parse(data);
    },

    async selectStage(roomId: string, sessionToken: string, stageId: string): Promise<void> {
      checkError(await supabase.rpc('rpc_select_stage', { p_room_id: roomId, p_session_token: sessionToken, p_stage_id: stageId }));
    },

    async verifyArrival(roomId, sessionToken, stageId, proof) {
      const { data, error } = await supabase.rpc('rpc_verify_arrival', {
        p_room_id: roomId,
        p_session_token: sessionToken,
        p_stage_id: stageId,
        p_qr_token: proof.qrToken ?? null,
        p_location_code: proof.locationCode ?? null,
      });
      if (error) throw error;
      return stageActionResult.parse(data);
    },

    async submitAnswer(roomId, sessionToken, stageId, submitted): Promise<SubmitAnswerResult> {
      const { data, error } = await supabase.rpc('rpc_submit_answer', {
        p_room_id: roomId,
        p_session_token: sessionToken,
        p_stage_id: stageId,
        p_submitted: Array.isArray(submitted) ? submitted : [submitted],
      });
      if (error) throw error;
      return answerResult.parse(data);
    },

    async unlockHint(roomId, sessionToken, stageId, hintId, kind) {
      const { data, error } = await supabase.rpc('rpc_unlock_hint', {
        p_room_id: roomId,
        p_session_token: sessionToken,
        p_stage_id: stageId,
        p_hint_id: hintId,
        p_kind: kind,
      });
      if (error) throw error;
      return stageActionResult.parse(data);
    },

    async getAiSettings(): Promise<HostAiSettings> {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error('請先登入主持人帳號。');
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const [settingsRes, profileRes, usageRes] = await Promise.all([
        supabase.from('host_ai_settings').select('*').eq('host_id', authData.user.id).maybeSingle(),
        supabase.from('host_profiles').select('daily_ai_quota').eq('id', authData.user.id).maybeSingle(),
        supabase
          .from('ai_usage_logs')
          .select('id', { count: 'exact', head: true })
          .eq('host_id', authData.user.id)
          .eq('source', 'platform')
          .gte('created_at', startOfDay.toISOString()),
      ]);
      [settingsRes, profileRes, usageRes].forEach(checkError);
      const s = settingsRes.data;
      return {
        ...readPrompts(s),
        useByok: Boolean(s?.use_byok),
        provider: s?.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini',
        apiBaseUrl: String(s?.api_base_url ?? 'https://api.openai.com/v1'),
        model: String(s?.model ?? 'gemini-2.5-flash'),
        reviewModel: String(s?.review_model ?? 'gemini-2.5-pro'),
        apiKey: String(s?.api_key_encrypted ?? ''),
        enableDirectImageApi: Boolean(s?.enable_direct_image_api),
        platformQuotaUsed: Number(usageRes.count ?? 0),
        platformQuotaLimit: Number(profileRes.data?.daily_ai_quota ?? 120),
      };
    },

    async saveAiSettings(settings: HostAiSettings): Promise<HostAiSettings> {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error('請先登入主持人帳號。');
      const prompts = resolveAiPrompts(settings);
      checkError(await supabase.from('host_ai_settings').upsert({
        host_id: authData.user.id,
        question_draft_prompt: prompts.questionDraftPrompt,
        prop_design_prompt: prompts.propDesignPrompt,
        use_byok: settings.useByok,
        provider: settings.provider,
        api_base_url: settings.apiBaseUrl,
        model: settings.model,
        review_model: settings.reviewModel,
        api_key_encrypted: settings.apiKey,
        enable_direct_image_api: settings.enableDirectImageApi,
      }));
      return { ...settings, ...prompts };
    },

    async runFieldAssist(req: AiFieldAssistRequest): Promise<AiFieldAssistResult> {
      let prompts;
      if (req.field === 'questionContent' || req.field === 'propPrompt') {
        const saved = await supabase.from('host_ai_settings').select('question_draft_prompt, prop_design_prompt')
          .eq('host_id', req.blueprint.ownerId).maybeSingle();
        checkError(saved);
        prompts = readPrompts(saved.data);
      }
      const { userPrompt, systemPrompt } = fieldAssistPrompt(req, prompts);
      const { data, error } = await supabase.functions.invoke('ai-copilot', {
        body: { action: 'field_assist', field: req.field, userPrompt, systemPrompt },
      });
      if (error?.context instanceof Response) {
        if (error.context.status === 401) throw new Error('登入憑證已失效。請在另一分頁登入同一個主持人帳號，再回到這裡重試。');
        const failure = aiFailure.safeParse(await error.context.json().catch(() => null));
        throw new Error(failure.success ? failure.data.message : `AI 服務請求失敗（HTTP ${error.context.status}）。`);
      }
      if (error instanceof SyntaxError) throw new Error(invalidResponse);
      if (error) throw new Error(`AI 服務請求失敗：${error.message || '請稍後再試。'}`);
      const failure = aiFailure.safeParse(data);
      if (failure.success) throw new Error(failure.data.message);
      const review = reviewSuggestions(data, req.field, systemPrompt, userPrompt);
      const result = review.value;
      if (!result) throw new Error(`${invalidResponse}${review.error}`);
      return {
        ...result, providerLabel: result.providerLabel ?? 'AI 助手',
        fallbackPrompt: result.fallbackPrompt ?? userPrompt, isFallbackCopyOnly: false,
      };
    },

    async runBlueprintQa(blueprint: GameBlueprint): Promise<AiQaReport> {
      return localAdapter.runBlueprintQa(blueprint);
    },

    subscribeRoom(roomId, onChange, audience = 'host', onDisconnect) {
      if (audience === 'player') return subscribePlayerRoom(supabase, roomId, onChange, onDisconnect);
      let stopped = false;
      const ch = supabase
        .channel(`room:${roomId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'room_sessions', filter: `id=eq.${roomId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'stage_progress', filter: `room_id=eq.${roomId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'broadcasts', filter: `room_id=eq.${roomId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'teams', filter: `room_id=eq.${roomId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${roomId}` }, onChange)
        .subscribe(status => {
          if (stopped) return;
          if (status === 'SUBSCRIBED') onChange();
          else onDisconnect?.();
        });
      return () => {
        stopped = true;
        void supabase.removeChannel(ch);
      };
    },
  };
}

function subscribePlayerRoom(supabase: SupabaseClient, roomId: string, onChange: () => void, onDisconnect?: () => void) {
  let stopped = false;
  let active: RealtimeChannel | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryMs = 2000;

  function connect() {
    if (stopped) return;
    const channel = supabase.channel(`player-room:${roomId}`);
    active = channel;
    channel.on('broadcast', { event: 'changed' }, () => {
      if (active === channel) onChange();
    }).subscribe(status => {
      if (active !== channel) return;
      if (status === 'SUBSCRIBED') {
        clearTimeout(retry);
        retry = undefined;
        retryMs = 2000;
        onChange();
      } else if (!retry) {
        onDisconnect?.();
        retry = setTimeout(async () => {
          retry = undefined;
          active = undefined;
          await supabase.removeChannel(channel).catch(() => { if (!stopped) onDisconnect?.(); });
          connect();
        }, retryMs);
        retryMs = Math.min(retryMs * 2, 30000);
      }
    });
  }

  queueMicrotask(connect);
  return () => {
    stopped = true;
    clearTimeout(retry);
    const channel = active;
    active = undefined;
    if (channel) void supabase.removeChannel(channel);
  };
}

function mapStageRow(row: Record<string, unknown>): StageBlueprint {
  return {
    id: String(row.id),
    blueprintId: String(row.blueprint_id),
    orderIndex: Number(row.order_index ?? 0),
    isFinalStage: Boolean(row.is_final_stage),
    title: String(row.title ?? ''),
    locationNote: String(row.location_note ?? ''),
    badgeConfig: (row.badge_config as StageBlueprint['badgeConfig']) ?? { label: '徽章', iconName: 'Star', color: '#D96B27' },
    routeRiddle: String(row.route_riddle ?? ''),
    routeRiddleImageUrl: row.route_riddle_image_url ? String(row.route_riddle_image_url) : undefined,
    routeHints: (row.route_hints as StageBlueprint['routeHints']) ?? [],
    arrivalMode: (row.arrival_mode as StageBlueprint['arrivalMode']) ?? 'QR_CODE',
    arrivalToken: String(row.arrival_token ?? ''),
    arrivalCode: String(row.arrival_code ?? ''),
    arrivalInputMode: (row.arrival_input_mode as StageBlueprint['arrivalInputMode']) ?? 'BOXED',
    questionContent: String(row.question_content ?? ''),
    questionIdea: String(row.question_idea ?? ''),
    questionDraft: String(row.question_draft ?? ''),
    puzzleSpec: row.puzzle_spec == null ? undefined : puzzleSpec.parse(row.puzzle_spec),
    mediaAttachments: (row.media_attachments as StageBlueprint['mediaAttachments']) ?? [],
    questionType: (row.question_type as StageBlueprint['questionType']) ?? 'PASSWORD',
    choices: (row.choices as string[]) ?? [],
    acceptedAnswers: (row.accepted_answers as string[]) ?? [],
    matchOptions: (row.match_options as StageBlueprint['matchOptions']) ?? {
      ignoreCase: true,
      ignoreWhitespace: true,
      normalizeFullWidth: true,
      ignorePunctuation: true,
    },
    answerInputMode: (row.answer_input_mode as StageBlueprint['answerInputMode']) ?? 'BOXED',
    answerSlotCountOverride: row.answer_slot_count_override != null ? Number(row.answer_slot_count_override) : null,
    puzzleHints: (row.puzzle_hints as StageBlueprint['puzzleHints']) ?? [],
    baseScore: Number(row.base_score ?? 100),
    firstBloodBonus: Number(row.first_blood_bonus ?? 20),
    explanation: String(row.explanation ?? ''),
    storyFragment: String(row.story_fragment ?? ''),
  };
}

function mapPropRow(row: Record<string, unknown>): PropAsset {
  return {
    id: String(row.id),
    blueprintId: String(row.blueprint_id),
    stageId: String(row.stage_id),
    usageType: (row.usage_type as PropAsset['usageType']) ?? 'PRINTABLE_POSTER',
    title: String(row.title ?? ''),
    clueSpec: (row.clue_spec as string[]) ?? [],
    aspectRatio: (row.aspect_ratio as PropAsset['aspectRatio']) ?? '3:4',
    textOverlayMode: (row.text_overlay_mode as PropAsset['textOverlayMode']) ?? 'BLANK_ZONE_OVERLAY',
    overlayTitle: row.overlay_title ? String(row.overlay_title) : undefined,
    overlayText: row.overlay_text ? String(row.overlay_text) : undefined,
    promptEn: String(row.prompt_en ?? ''),
    promptZh: String(row.prompt_zh ?? ''),
    isDesign: row.is_design === true,
    negativePrompt: String(row.negative_prompt ?? ''),
    status: (row.status as PropAsset['status']) ?? 'PROMPT_ONLY',
    fileUrl: row.file_url ? String(row.file_url) : undefined,
    printNote: String(row.print_note ?? ''),
  };
}

function mapBlueprintRow(row: Record<string, unknown>): GameBlueprint {
  const rawStages = Array.isArray(row.stages) ? (row.stages as Record<string, unknown>[]) : [];
  const rawProps = Array.isArray(row.props) ? (row.props as Record<string, unknown>[]) : [];
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    description: String(row.description ?? ''),
    targetAudience: String(row.target_audience ?? '國小高年級'),
    themeId: (row.theme_id as GameBlueprint['themeId']) ?? 'campus',
    styleAnchor: String(row.style_anchor ?? ''),
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : undefined,
    introTitle: String(row.intro_title ?? ''),
    introContent: String(row.intro_content ?? ''),
    outroSuccessContent: String(row.outro_success_content ?? ''),
    outroTimeoutContent: String(row.outro_timeout_content ?? ''),
    orderMode: (row.order_mode as GameBlueprint['orderMode']) ?? 'FREE',
    hasFinalStage: Boolean(row.has_final_stage),
    timeLimitSec: Number(row.time_limit_sec ?? 3600),
    scoringConfig: row.scoring_config as GameBlueprint['scoringConfig'],
    antiCheatConfig: row.anti_cheat_config as GameBlueprint['antiCheatConfig'],
    stages: rawStages.map(mapStageRow).sort((a, b) => a.orderIndex - b.orderIndex),
    props: rawProps.map(mapPropRow),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapRoomRow(row: Record<string, unknown>): RoomSession {
  return {
    id: String(row.id),
    roomCode: String(row.room_code),
    blueprintId: String(row.blueprint_id ?? ''),
    blueprintSnapshot: row.blueprint_snapshot as GameBlueprint,
    hostId: String(row.host_id),
    playMode: row.play_mode as RoomSession['playMode'],
    teamRule: row.team_rule as RoomSession['teamRule'],
    allowSplitTeam: Boolean(row.allow_split_team),
    allowLateJoin: Boolean(row.allow_late_join),
    status: row.status as RoomSession['status'],
    timeLimitSec: Number(row.time_limit_sec ?? 3600),
    startedAt: row.started_at ? String(row.started_at) : null,
    pausedAt: row.paused_at ? String(row.paused_at) : null,
    totalPausedMs: Number(row.total_paused_ms ?? 0),
    endedAt: row.ended_at ? String(row.ended_at) : null,
    createdAt: String(row.created_at),
  };
}

function mapTeamRow(row: Record<string, unknown>): Team {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    name: String(row.name),
    recommendedStartStageId: row.recommended_start_stage_id ? String(row.recommended_start_stage_id) : null,
    scoreAdjustment: Number(row.score_adjustment ?? 0),
    createdAt: String(row.created_at),
  };
}

function mapPlayerRow(row: Record<string, unknown>): Player {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    teamId: row.team_id ? String(row.team_id) : null,
    displayName: String(row.display_name),
    sessionToken: String(row.session_token ?? ''),
    lastSeenAt: String(row.last_seen_at),
    isKicked: Boolean(row.is_kicked),
    scoreAdjustment: Number(row.score_adjustment ?? 0),
  };
}

function mapProgressRow(row: Record<string, unknown>): StageProgress {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    participantId: String(row.participant_id),
    stageId: String(row.stage_id),
    status: row.status as StageProgress['status'],
    startedNavigatingAt: row.started_navigating_at ? String(row.started_navigating_at) : null,
    arrivedAt: row.arrived_at ? String(row.arrived_at) : null,
    clearedAt: row.cleared_at ? String(row.cleared_at) : null,
    wrongAttempts: Number(row.wrong_attempts ?? 0),
    consecutiveWrong: Number(row.consecutive_wrong ?? 0),
    cooldownUntil: row.cooldown_until ? String(row.cooldown_until) : null,
    unlockedHintIds: (row.unlocked_hint_ids as string[]) ?? [],
    unlockedRouteHintIds: (row.unlocked_route_hint_ids as string[]) ?? [],
    earnedScore: Number(row.earned_score ?? 0),
    clearedElapsedMs: row.cleared_elapsed_ms == null ? undefined : Number(row.cleared_elapsed_ms),
    isFirstBlood: Boolean(row.is_first_blood),
    clearedByPlayerId: row.cleared_by_player_id ? String(row.cleared_by_player_id) : null,
    hostOverrideNote: row.host_override_note ? String(row.host_override_note) : undefined,
    helpRequested: row.help_requested === true,
  };
}

function mapBroadcastRow(row: Record<string, unknown>): BroadcastMessage {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    content: String(row.content),
    createdAt: String(row.created_at),
  };
}

function mapEventLogRow(row: Record<string, unknown>): EventLog {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    actorType: row.actor_type as EventLog['actorType'],
    actorId: String(row.actor_id),
    eventType: row.event_type as EventLog['eventType'],
    payload: (row.payload as Record<string, unknown>) ?? {},
    createdAt: String(row.created_at),
  };
}
