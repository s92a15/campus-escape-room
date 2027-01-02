import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSupabaseAdapter } from '../supabaseAdapter';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { blankBlueprint } from '../../lib/blueprint';
import type { RoomSession } from '../../types/domain';
import { localAdapter } from '../localAdapter';
import { defaultAiPrompts } from '../aiPrompts';
import { demoSpec } from '../demoPuzzle';

const client = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() },
  auth: {
    signUp: vi.fn(),
    signOut: vi.fn(), getUser: vi.fn(), initialize: vi.fn(), getSession: vi.fn(),
    resetPasswordForEmail: vi.fn(), updateUser: vi.fn(),
  },
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => client }));
const remote = createSupabaseAdapter('', '');
const failure = { data: null, error: new Error('unavailable') };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.resetAllMocks();
  client.rpc.mockResolvedValue(failure);
  client.auth.signOut.mockResolvedValue(failure);
  client.auth.getUser.mockResolvedValue({ data: { user: { id: 'owner' } }, error: null });
  client.functions.invoke.mockResolvedValue(failure);
  const chain = {
    ...failure, select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), delete: vi.fn().mockReturnThis(),
    upsert: vi.fn().mockReturnThis(), single: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
  };
  client.from.mockReturnValue(chain);
});

it('註冊未開放、讀取失敗或回應格式不符時，不送出教師申請', async () => {
  client.rpc.mockResolvedValueOnce({ data: { open: false, canManage: false }, error: null })
    .mockResolvedValueOnce(failure)
    .mockResolvedValueOnce({ data: { open: 'false', canManage: false }, error: null });
  const apply = () => remote.signUpHostWithEmail('', '', '');
  await expect(apply()).rejects.toMatchObject({ code: 'signup_disabled' });
  await expect(apply()).rejects.toThrow('unavailable');
  await expect(apply()).rejects.toThrow();
  expect(client.auth.signUp).not.toHaveBeenCalled();
});

it('開放時保留驗證流程，若建立帳號前關閉則顯示註冊已停用', async () => {
  vi.stubGlobal('window', { location: { origin: 'https://school.invalid', pathname: '/' } });
  const opened = { data: { open: true, canManage: false }, error: null };
  client.rpc.mockResolvedValueOnce(opened).mockResolvedValueOnce(opened)
    .mockResolvedValueOnce({ data: { open: false, canManage: false }, error: null });
  client.auth.signUp.mockResolvedValueOnce({ data: { session: null }, error: null })
    .mockResolvedValueOnce({ data: null, error: { status: 500 } });
  await expect(remote.signUpHostWithEmail('', '', '')).resolves.toEqual({ account: null, needsEmailConfirm: true });
  await expect(remote.signUpHostWithEmail('', '', '')).rejects.toMatchObject({ code: 'signup_disabled' });
});

it('教師註冊開關只向伺服器傳送新狀態，寫入失敗不回報成功', async () => {
  const registration = remote.hostRegistration;
  if (!registration) throw new Error('缺少教師註冊設定');
  client.rpc.mockResolvedValueOnce({ data: { open: false, canManage: true }, error: null })
    .mockResolvedValueOnce({ data: true, error: null });
  await expect(registration.getStatus()).resolves.toEqual({ open: false, canManage: true });
  expect(client.rpc).toHaveBeenLastCalledWith('rpc_get_host_registration');
  await expect(registration.setOpen(true)).resolves.toBe(true);
  expect(client.rpc).toHaveBeenLastCalledWith('rpc_set_host_registration', { p_open: true });
  await expect(registration.setOpen(false)).rejects.toThrow('unavailable');
});

it('sends reset links to the deployed base path and only updates the account that followed the link', async () => {
  vi.stubGlobal('window', { location: { origin: 'https://school.invalid', pathname: '/game/' } });
  const email = createSupabaseAdapter('', '').hostEmail;
  if (!email) throw new Error('Missing email authentication');
  client.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  client.auth.initialize.mockResolvedValue({ error: null });
  client.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'owner' } } } });
  client.auth.updateUser.mockResolvedValue({ error: null });
  await email.requestReset(' teacher@school.invalid ');
  expect(client.auth.resetPasswordForEmail).toHaveBeenCalledWith('teacher@school.invalid', { redirectTo: 'https://school.invalid/game/' });
  await email.finishLink('signup');
  await expect(email.updatePassword('fixture')).rejects.toThrow('重新申請');
  client.auth.initialize.mockResolvedValueOnce(failure);
  await expect(email.finishLink('recovery')).rejects.toThrow('unavailable');
  await expect(email.updatePassword('fixture')).rejects.toThrow('重新申請');
  await email.finishLink('recovery');
  client.auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'other' } } });
  await expect(email.updatePassword('fixture')).rejects.toThrow('重新申請');
  expect(client.auth.updateUser).not.toHaveBeenCalled();
  await email.updatePassword('fixture');
  expect(client.auth.updateUser).toHaveBeenCalledWith({ password: 'fixture' });
  await expect(email.updatePassword('fixture')).rejects.toThrow('重新申請');
});

it.each([
  ['sign out', () => remote.signOutHost()], ['read blueprint', () => remote.getBlueprint('bp')],
  ['delete blueprint', () => remote.deleteBlueprint('bp')], ['host console', () => remote.getHostConsoleState('room')],
  ['status', () => remote.updateRoomStatus('room', 'PLAYING')], ['extension', () => remote.extendRoomTime('room', 60)],
  ['randomize', () => remote.randomizeTeams('room', 2)], ['broadcast', () => remote.sendBroadcast('room', 'hello')],
  ['arrive override', () => remote.overrideForceArrive('room', 'a', 'b')], ['clear override', () => remote.overrideForceClear('room', 'a', 'b')],
  ['undo rescue', () => remote.undoOverride('room', 'id')],
  ['cancel arrival help', () => remote.cancelArrivalHelp('room', 'a', 'b')],
  ['request help', () => remote.requestArrivalHelp({ roomId: 'room', sessionToken: 'test', playerId: 'a' }, 'stage')],
  ['adjust', () => remote.adjustParticipantScore('room', 'a', 20)], ['kick', () => remote.kickPlayer('room', 'a')],
  ['projector', () => remote.getProjectorState('room')], ['peek', () => remote.peekRoomInfo('room')],
  ['select', () => remote.selectStage('room', 'a', 'b')], ['arrival', () => remote.verifyArrival('room', 'a', 'b', {})],
  ['hint', () => remote.unlockHint('room', 'a', 'b', 'c', 'route')], ['settings', () => remote.getAiSettings()],
  ['AI suggestions', () => remote.runFieldAssist({ field: 'routeHint', blueprint: createSeedBlueprint() })],
  ['save settings', () => remote.saveAiSettings({
    ...defaultAiPrompts,
    useByok: false, provider: 'gemini', apiBaseUrl: '', model: '', reviewModel: '', apiKey: '',
    enableDirectImageApi: false, platformQuotaUsed: 0, platformQuotaLimit: 0,
  })],
] as const)('propagates remote errors: %s', async (_name, operation) => {
  await expect(operation()).rejects.toThrow('unavailable');
});

it.each([
  ['join', () => remote.joinRoom({ roomCode: 'ABCDEF', displayName: 'A' })],
  ['request resume', () => remote.requestResume('ABCDEF', 'player')],
  ['check resume', () => remote.checkResume('receipt')],
  ['pending requests', () => remote.listResumeRequests('room')],
  ['offline kit', () => remote.getOfflineKit({ roomId: 'room', sessionToken: 'session', playerId: 'A' })],
  ['offline acknowledgement', () => remote.syncPlayEvent({ roomId: 'room', sessionToken: 'session', playerId: 'A' }, {
    id: 'event', at: 1234, participantId: 'A', success: true, action: { type: 'select', stageId: 'gate' },
  })],
  ['arrival', () => remote.verifyArrival('room', 'session', 'stage', {})],
  ['hint', () => remote.unlockHint('room', 'session', 'stage', 'hint', 'route')],
  ['answer', () => remote.submitAnswer('room', 'session', 'stage', 'yes')],
] as const)('rejects missing or malformed RPC results: %s', async (_name, operation) => {
  for (const data of [null, { roomId: 'room', ok: 'false', correct: 'false' }]) {
    client.rpc.mockResolvedValueOnce({ data, error: null });
    await expect(operation()).rejects.toThrow();
  }
});

it('preserves valid sessions, rejected actions and first-clear results returned by the RPCs', async () => {
  const session = { roomId: 'room', playerId: 'A', sessionToken: 'session' };
  const denied = { ok: false, message: '時間已到' };
  const clear = { correct: true, cooldownUntil: null, remainingAttemptsBeforeCooldown: 3,
    earnedScore: 120, isFirstBlood: true, isRoomCompleted: true, message: '首殺通關！' };
  for (const data of [session, denied, clear]) client.rpc.mockResolvedValueOnce({ data, error: null });
  await expect(remote.joinRoom({ roomCode: 'ABCDEF', displayName: 'A' })).resolves.toEqual(session);
  await expect(remote.verifyArrival('room', 'session', 'stage', {})).resolves.toEqual(denied);
  await expect(remote.submitAnswer('room', 'session', 'stage', 'yes')).resolves.toEqual(clear);
});

it('does not treat a malformed AI response as usable suggestions', async () => {
  const request = { field: 'routeHint', blueprint: createSeedBlueprint() } as const;
  client.functions.invoke.mockResolvedValueOnce({ data: {}, error: null });
  await expect(remote.runFieldAssist(request)).rejects.toThrow();
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: ['go north'] }, error: null });
  await expect(remote.runFieldAssist(request)).resolves.toMatchObject({ suggestions: ['go north'] });
});

it.each([
  ['routeRiddle', { suggestions: [] }], ['routeRiddle', { suggestions: ['OK', '  '] }],
  ['routeRiddle', { suggestions: ['OK'], error: 'failed' }],
  ['questionContent', { suggestions: ['數一數窗前的訪客。'] }],
  ['questionContent', { suggestions: ['排成三位數。'] }],
  ['questionContent', { suggestions: ['輸入 密碼。'] }],
  ['questionContent', { suggestions: ['暮色降臨。', '依序填入。'] }],
  ['acceptedAnswers', { suggestions: ['OK'], answersDraft: [''] }],
  ['puzzleHints', { suggestions: ['OK'] }],
  ['puzzleHints', { suggestions: ['OK'], hintsDraft: [{ title: 'one', content: 'x', unlockDelaySec: 1, penaltyPoints: 0 }] }],
  ['puzzleHints', { suggestions: ['OK'], hintsDraft: [{ title: 'one', content: 'x', unlockDelaySec: 1, penaltyPoints: -1 }] }],
] as const)('rejects unusable %s responses: %j', async (field, data) => {
  if (field === 'questionContent') mockPrompts();
  client.functions.invoke.mockResolvedValueOnce({ data, error: null });
  await expect(remote.runFieldAssist({ field, blueprint: createSeedBlueprint() })).rejects.toThrow(/格式/);
});

it.each([
  ['questionContent', '當陌生的點數出現，對面的窗也悄悄熄了燈。'],
  ['explanation', '數一數每扇窗裡符合特徵的訪客，依序填入就能開鎖。'],
] as const)('不把 %s 的正常敘述當成謎面操作指令', async (field, text) => {
  if (field === 'questionContent') mockPrompts();
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: [text] }, error: null });
  const result = await remote.runFieldAssist({ field, blueprint: createSeedBlueprint() });
  expect(result.suggestions).toEqual([text]);
});

it('preserves actionable AI errors for both HTTP and JSON failures', async () => {
  const failure = { error: 'QUOTA_EXCEEDED', message: '今日平台 AI 配額已達上限。' };
  for (const result of [
    { data: null, error: { message: 'non-2xx', context: Response.json(failure, { status: 429 }) } },
    { data: failure, error: null },
  ]) {
    client.functions.invoke.mockResolvedValueOnce(result);
    await expect(remote.runFieldAssist({ field: 'routeRiddle', blueprint: createSeedBlueprint() })).rejects.toThrow(failure.message);
  }
});

it('checks the latest stored blueprint before creating a room, even if the dashboard showed an older version', async () => {
  const draft = blankBlueprint('owner');
  vi.spyOn(remote, 'getBlueprint').mockResolvedValueOnce(draft);
  await expect(remote.createRoom({ blueprintId: draft.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false })).rejects.toThrow(/標題/);
  expect(client.from).not.toHaveBeenCalled();
});

it('遠端開房前拒絕已儲存但無規格、正解無法驗算的關卡', async () => {
  const draft = createSeedBlueprint();
  draft.stages[1].questionIdea = '依圖上的暗記找出植物名稱。';
  vi.spyOn(remote, 'getBlueprint').mockResolvedValueOnce(draft);
  await expect(remote.createRoom({ blueprintId: draft.id, playMode: 'SOLO', teamRule: 'PRESET_SELECT',
    allowLateJoin: true, allowSplitTeam: false })).rejects.toThrow(/第 2 關.*無法獨立驗算/);
  expect(client.from).not.toHaveBeenCalled();
});

it('returns usable AI drafts with provider, prompt and application metadata', async () => {
  const hintsDraft = ['向北看', '找出星座', '連線'].map(content => ({ title: '觀察', content, unlockDelaySec: 5, penaltyPoints: 0 }));
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: ['提示'], hintsDraft, providerLabel: 'Gemini' }, error: null });
  const result = await remote.runFieldAssist({ field: 'puzzleHints', blueprint: createSeedBlueprint() });
  expect(result).toMatchObject({ hintsDraft, suggestions: ['提示'], providerLabel: 'Gemini', isFallbackCopyOnly: false });
  expect(result.fallbackPrompt).toContain('puzzleHints');
});

it.each(['scriptTitle', 'scriptDescription'] as const)('依已填關卡撰寫 %s，不夾帶整份劇本', async field => {
  const blueprint = createSeedBlueprint();
  const input = field === 'scriptTitle' ? blueprint.title : blueprint.description;
  blueprint.stages.push(blankBlueprint('owner').stages[0]);
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: ['石碑與生態池的百年來信'] }, error: null });
  await remote.runFieldAssist({ field, blueprint });
  const { userPrompt, systemPrompt } = client.functions.invoke.mock.calls[0][1].body;
  const payload = JSON.parse(userPrompt);
  expect(systemPrompt).toContain('以原文為基礎改寫');
  expect(payload.input).toBe(input);
  expect(payload.stages.map((stage: { questionContent: string }) => stage.questionContent))
    .toEqual(blueprint.stages.slice(0, -1).map(stage => stage.questionContent));
  expect(Object.keys(payload.stages[0])).toEqual(['title', 'locationNote', 'routeRiddle', 'questionContent', 'storyFragment']);
  expect(payload).not.toHaveProperty('blueprint');
});

function mockPrompts(data: Record<string, unknown> | null = null) {
  const query = {
    data, error: null, select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), upsert: vi.fn().mockReturnThis(),
  };
  client.from.mockReturnValueOnce(query);
  return query;
}

it('讀寫主持人兩份提示詞，舊設定也能套用預設值', async () => {
  mockPrompts();
  mockPrompts();
  mockPrompts();
  const original = await remote.getAiSettings();
  expect(original.questionDraftPrompt).toBe(defaultAiPrompts.questionDraftPrompt);
  expect(original.propDesignPrompt).toBe(defaultAiPrompts.propDesignPrompt);
  const templates = { questionDraftPrompt: '像童謠', propDesignPrompt: '像水彩' };
  const write = mockPrompts();
  await remote.saveAiSettings({ ...original, ...templates });
  const row = write.upsert.mock.calls[0][0];
  expect(row.host_id).toBe('owner');
  expect(row.question_draft_prompt).toBe(templates.questionDraftPrompt);
  expect(row.prop_design_prompt).toBe(templates.propDesignPrompt);
  mockPrompts(row);
  mockPrompts();
  mockPrompts();
  const saved = await remote.getAiSettings();
  expect(saved.questionDraftPrompt).toBe(templates.questionDraftPrompt);
  expect(saved.propDesignPrompt).toBe(templates.propDesignPrompt);
});

it('先用出題指令取得草稿，再把原文、草稿與目前題目交給道具設計師', async () => {
  const blueprint = createSeedBlueprint();
  const stage = blueprint.stages[0];
  const idea = '  我想讓學生依序找出石碑上的三種樹葉\n保留右上角的缺口。  ';
  const questionDraft = '石碑上有哪些葉形？';
  const propPrompt = '畫一張 A4 石碑拓印，三種葉脈混在落葉裡，留出頁邊。';
  const query = mockPrompts({ question_draft_prompt: '改寫為童謠', prop_design_prompt: '採用水彩畫法' });
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: [questionDraft], propPrompt }, error: null });
  const result = await remote.runFieldAssist({ field: 'questionContent', blueprint, stage, userPrompt: idea });
  const { userPrompt, systemPrompt } = client.functions.invoke.mock.calls[0][1].body;
  expect(JSON.parse(userPrompt)).toMatchObject({ instruction: idea, input: stage.questionContent, style: blueprint.styleAnchor });
  expect(systemPrompt).toContain('舊題僅供參考');
  expect(query.select).toHaveBeenCalledWith('question_draft_prompt, prop_design_prompt');
  expect(query.eq).toHaveBeenCalledWith('host_id', blueprint.ownerId);
  expect(systemPrompt).toContain('改寫為童謠');
  expect(systemPrompt).not.toMatch(/採用水彩畫法|propPrompt/);
  expect(result).not.toHaveProperty('propPrompt');
  const edited = { ...stage, questionContent: '石碑旁有哪些葉形？' };
  mockPrompts(query.data);
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: [propPrompt] }, error: null });
  await remote.runFieldAssist({ field: 'propPrompt', blueprint, stage: edited, userPrompt: idea, questionDraft: result.suggestions[0] });
  const prop = client.functions.invoke.mock.calls[1][1].body;
  expect(prop.systemPrompt).toContain('採用水彩畫法');
  expect(prop.systemPrompt).not.toContain('改寫為童謠');
  expect(JSON.parse(prop.userPrompt)).toMatchObject({ instruction: idea, questionDraft, input: edited.questionContent,
    stage: { questionContent: edited.questionContent } });
});

it.each([['  ', '有效草稿', '目前題目'], ['有效想法', '\n', '目前題目'], ['有效想法', '有效草稿', '  ']])(
  '道具輸入不完整時不呼叫模型：%j、%j、%j', async (userPrompt, questionDraft, questionContent) => {
    const blueprint = createSeedBlueprint();
    mockPrompts();
    const stage = { ...blueprint.stages[0], questionContent };
    await expect(remote.runFieldAssist({ field: 'propPrompt', blueprint, stage, userPrompt, questionDraft })).rejects.toThrow(/說想法.*草稿/);
    expect(client.functions.invoke).not.toHaveBeenCalled();
  });

it.each(['答案：243', 'print 243 on the poster', '  ', ['底圖', '道具'], { base: '舊格式' },
  '底圖提示詞：留白。\n干擾層提示詞：落葉。', '{"base":"背景","prop":"物件"}'])(
  '道具提示詞無效時保留有效謎面：%j', async propPrompt => {
    const blueprint = blankBlueprint('author');
    mockPrompts();
    client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: ['窗邊的帳本聽見了晚風。'], propPrompt }, error: null });
    const result = await remote.runFieldAssist({ field: 'questionContent', blueprint, stage: blueprint.stages[0] });
    expect(result.suggestions).toEqual(['窗邊的帳本聽見了晚風。']);
    expect(result).not.toHaveProperty('propPrompt');
  });

it('單獨重產道具只用道具指令，拒絕多段或明示正解的回覆', async () => {
  const blueprint = createSeedBlueprint();
  const request = { field: 'propPrompt', blueprint, stage: blueprint.stages[0], userPrompt: '觀察石碑', questionDraft: '石碑上的缺口' } as const;
  for (const suggestions of [['一張版畫'], ['底圖', '圖卡'], ['正解為貓']]) {
    mockPrompts({ question_draft_prompt: '改成詩句', prop_design_prompt: '改成版畫' });
    client.functions.invoke.mockResolvedValueOnce({ data: { suggestions }, error: null });
    if (suggestions[0] === '一張版畫') {
      expect((await remote.runFieldAssist(request)).suggestions).toEqual(suggestions);
      const { systemPrompt } = client.functions.invoke.mock.calls[0][1].body;
      expect(systemPrompt).toContain('改成版畫');
      expect(systemPrompt).not.toContain('改成詩句');
    } else await expect(remote.runFieldAssist(request)).rejects.toThrow(/格式/);
  }
});

it('無法讀取自訂指令時，不用錯誤的設定消耗 AI 額度', async () => {
  await expect(remote.runFieldAssist({ field: 'questionContent', blueprint: createSeedBlueprint() })).rejects.toThrow('unavailable');
  expect(client.functions.invoke).not.toHaveBeenCalled();
});

it('只在指定段落空白時自行設計，並參考同關的其他提示', async () => {
  const blueprint = createSeedBlueprint();
  const stage = blueprint.stages[0];
  stage.puzzleHints[1].content = '  \n';
  client.functions.invoke.mockResolvedValueOnce({ data: { suggestions: ['成稿'] }, error: null });
  await remote.runFieldAssist({ field: 'hintContent', hintIndex: 1, blueprint, stage });
  const { userPrompt, systemPrompt } = client.functions.invoke.mock.calls[0][1].body;
  expect(systemPrompt).toContain('原文空白');
  expect(JSON.parse(userPrompt)).toMatchObject({ input: '', hintNumber: 2, stage: { questionContent: stage.questionContent } });
  expect(userPrompt).toContain(stage.puzzleHints[0].content);
});

it.each(['PRESET_SELECT', 'PLAYER_CREATE', 'HOST_RANDOM'] as const)('creates only configured Supabase teams in %s', async teamRule => {
  const bp = createSeedBlueprint();
  vi.spyOn(remote, 'getBlueprint').mockResolvedValue(bp);
  const addTeams = vi.fn().mockResolvedValue({ error: null });
  client.from.mockImplementation((table: string) => table === 'teams' ? { insert: addTeams } : {
    insert: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), single: () => ({ data: { id: 'room' }, error: null }),
  });
  const create = () => remote.createRoom({ playMode: 'TEAM', teamRule, presetTeamNames: ['A', 'B'],
    blueprintId: bp.id, allowLateJoin: true, allowSplitTeam: false });
  await create();
  if (teamRule === 'PRESET_SELECT') {
    expect(addTeams.mock.calls[0][0]).toMatchObject([
      { name: 'A', recommended_start_stage_id: bp.stages[0].id }, { name: 'B', recommended_start_stage_id: bp.stages[1].id },
    ]);
    addTeams.mockResolvedValueOnce(failure);
    await expect(create()).rejects.toThrow('unavailable');
  } else expect(addTeams).not.toHaveBeenCalled();
});

it.each([[' ', ''], ['A', ' A ']])('rejects invalid presets (%s, %s) before inserting the room', async (first, second) => {
  const blueprint = createSeedBlueprint();
  vi.spyOn(remote, 'getBlueprint').mockResolvedValue(blueprint);
  await expect(remote.createRoom({ playMode: 'TEAM', teamRule: 'PRESET_SELECT', presetTeamNames: [first, second],
    blueprintId: blueprint.id, allowLateJoin: true, allowSplitTeam: false })).rejects.toThrow(/隊伍/);
  expect(client.from).not.toHaveBeenCalledWith('room_sessions');
});

it('round-trips design inputs through the stage and asset rows, including legacy records', async () => {
  const bp = createSeedBlueprint('owner');
  const stage = bp.stages[2];
  stage.questionIdea = '  原文\n保留空白  ';
  stage.questionDraft = '最初草稿';
  stage.puzzleSpec = demoSpec('左窗3隻鳥、中窗4尾魚、右窗2隻貓，排成密碼。');
  bp.props[0].isDesign = true;
  bp.props[0].promptZh = '新道具提示詞';
  client.rpc.mockResolvedValueOnce({ data: { ownerId: 'owner', createdAt: bp.createdAt, updatedAt: bp.updatedAt }, error: null });
  await remote.saveBlueprint(bp);
  const { p_blueprint, p_stages, p_props } = client.rpc.mock.calls[0][1];
  expect(p_stages[2]).toMatchObject({ question_idea: stage.questionIdea, question_draft: stage.questionDraft, puzzle_spec: stage.puzzleSpec });
  expect(p_props[0]).toMatchObject({ is_design: true, prompt_zh: '新道具提示詞' });
  delete p_stages[0].question_idea;
  delete p_stages[0].question_draft;
  delete p_stages[0].puzzle_spec;
  client.from.mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: { ...p_blueprint, stages: p_stages, props: p_props }, error: null }) });
  const saved = await remote.getBlueprint(bp.id);
  expect(saved?.stages[0]).toMatchObject({ questionIdea: '', questionDraft: '' });
  expect(saved?.stages[2]).toMatchObject({ questionIdea: stage.questionIdea, questionDraft: stage.questionDraft, puzzleSpec: stage.puzzleSpec });
  expect(saved?.props[0]).toMatchObject({ isDesign: true, promptZh: '新道具提示詞', stageId: stage.id });
});

it('passes the whole versioned graph to one atomic RPC and propagates rollback', async () => {
  const bp = createSeedBlueprint('owner');
  await expect(remote.saveBlueprint(bp)).rejects.toThrow('unavailable');
  expect(client.from).not.toHaveBeenCalled();
  expect(client.rpc).toHaveBeenCalledExactlyOnceWith('rpc_save_blueprint', expect.objectContaining({
    p_expected_updated_at: bp.updatedAt, p_blueprint: expect.objectContaining({ id: bp.id }),
    p_stages: expect.arrayContaining([expect.objectContaining({ id: bp.stages[0].id })]),
    p_props: expect.arrayContaining([expect.objectContaining({ stage_id: bp.props[0].stageId })]),
  }));
});

function mockRoomReads(room: RoomSession) {
  const roomRow = { id: room.id, blueprint_snapshot: room.blueprintSnapshot, play_mode: room.playMode };
  client.from.mockImplementation((name: string) => ({
    data: name === 'room_sessions' ? roomRow : [], error: null,
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
  }));
}

it('控場台和投影收到已完賽但徽章仍為零的排行時，保留分數並只補正完賽者', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  const { room, leaderboard } = await localAdapter.getHostConsoleState('room_demo_k7m9p2');
  mockRoomReads(room);
  const board = [
    { ...leaderboard[0], participantId: 'late', totalRequired: 3, clearedCount: 0, isCompleted: true,
      totalScore: 410, completionBonusEarned: 50 },
    { ...leaderboard[1], totalRequired: 3, clearedCount: 0, isCompleted: false,
      totalScore: 410, scoreAdjustment: 410 },
  ];
  client.rpc.mockResolvedValueOnce({ data: board, error: null })
    .mockResolvedValueOnce({ data: { room, leaderboard: board, progress: [] }, error: null });
  const host = await remote.getHostConsoleState(room.id);
  const projector = await remote.getProjectorState(room.roomCode);
  const expected = [{ ...board[0], clearedCount: 3 }, board[1]];
  expect(host.leaderboard).toEqual(expected);
  expect(projector?.leaderboard).toEqual(expected);
});

it('uses the server ranking on every screen, not incomplete client-side progress rows', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  const state = await localAdapter.getHostConsoleState('room_demo_k7m9p2');
  const player = await localAdapter.getPlayerState(state.room.id, state.players[0].sessionToken);
  if (!player) throw new Error('missing demo player');
  const board = player.leaderboard.map((entry, index) => ({ ...entry, totalScore: 1000 - index }));
  const unfiltered = [{ ...board[0], participantId: 'empty', memberNames: [] }, ...board];
  mockRoomReads(state.room);
  client.rpc.mockImplementation((name: string) => {
    if (name === 'rpc_host_leaderboard') return { data: unfiltered, error: null };
    if (name === 'rpc_get_player_state') return { data: { ...player, leaderboard: unfiltered }, error: null };
    return { data: { ...state, progress: [], leaderboard: unfiltered }, error: null };
  });
  expect((await remote.getHostConsoleState(state.room.id)).leaderboard).toEqual(board);
  expect((await remote.getPlayerState(state.room.id, 'fixture'))?.leaderboard).toEqual(board);
  expect((await remote.getProjectorState(state.room.roomCode))?.leaderboard).toEqual(board);
});

it('keeps the old save token on failure and uses the precise server revision on the next save', async () => {
  const blueprint = createSeedBlueprint('owner');
  const version = { ownerId: 'owner', createdAt: blueprint.createdAt, updatedAt: '2026-12-31T00:00:00.123456+00:00' };
  client.rpc.mockResolvedValueOnce({ data: version, error: null });
  const saved = await remote.saveBlueprint(blueprint);
  expect(saved.updatedAt).toBe(version.updatedAt);
  await expect(remote.saveBlueprint(saved)).rejects.toThrow('unavailable');
  expect(client.rpc.mock.lastCall?.[1].p_expected_updated_at).toBe(version.updatedAt);
  expect(saved.updatedAt).toBe(version.updatedAt);
});
