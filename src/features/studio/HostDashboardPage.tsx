import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Compass,
  Copy,
  Download,
  LogOut,
  MonitorPlay,
  Play,
  Plus,
  Printer,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import { backend, isDemoMode } from '../../services/backend';
import { applyTheme, THEMES } from '../../themes/themes';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { downloadTextFile, generateArrivalToken, generateId } from '../../lib/gameLogic';
import type { AiProviderKind, GameBlueprint, HostAccount, HostAiSettings, PlayMode, RoomSession, TeamRule } from '../../types/domain';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { SwitchControl } from '../../components/ui/SwitchControl';

export function HostDashboardPage() {
  const navigate = useNavigate();
  const [blueprints, setBlueprints] = useState<GameBlueprint[]>([]);
  const [rooms, setRooms] = useState<RoomSession[]>([]);
  const [hostAccount, setHostAccount] = useState<HostAccount | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [createRoomBp, setCreateRoomBp] = useState<GameBlueprint | null>(null);
  const [playMode, setPlayMode] = useState<PlayMode>('TEAM');
  const [teamRule, setTeamRule] = useState<TeamRule>('PRESET_SELECT');
  const [presetTeamsText, setPresetTeamsText] = useState('微風小隊\n星辰小隊\n松林探險隊\n鐘樓守護者');
  const [allowSplitTeam, setAllowSplitTeam] = useState(true);
  const [allowLateJoin, setAllowLateJoin] = useState(true);
  const [requireClassSeat, setRequireClassSeat] = useState(false);
  const [timeLimitMin, setTimeLimitMin] = useState(60);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiSettings, setAiSettings] = useState<HostAiSettings | null>(null);

  const loadAll = useCallback(async () => {
    const [bps, rms, ai] = await Promise.all([
      backend.listBlueprints(),
      backend.listRooms(),
      backend.getAiSettings(),
    ]);
    setBlueprints(bps);
    setRooms(rms);
    setAiSettings(ai);
  }, []);

  const buildFreshSeedBlueprint = useCallback((ownerId: string): GameBlueprint => {
    const raw = createSeedBlueprint(ownerId);
    const bpId = generateId('bp');
    const stageIdMap = new Map<string, string>();
    const stages = raw.stages.map((s) => {
      const nextStageId = generateId('st');
      stageIdMap.set(s.id, nextStageId);
      return {
        ...structuredClone(s),
        id: nextStageId,
        blueprintId: bpId,
        arrivalToken: generateArrivalToken(),
      };
    });
    const props = raw.props.map((p) => ({
      ...structuredClone(p),
      id: generateId('prop'),
      blueprintId: bpId,
      stageId: stageIdMap.get(p.stageId) ?? stages[0]?.id ?? '',
    }));
    const now = new Date().toISOString();
    return { ...raw, id: bpId, ownerId, stages, props, createdAt: now, updatedAt: now };
  }, []);

  const handleImportDemoBlueprint = async () => {
    const ownerId = hostAccount?.id ?? 'host_demo';
    setSeeding(true);
    try {
      await backend.saveBlueprint(buildFreshSeedBlueprint(ownerId));
      await loadAll();
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    applyTheme('campus');
    backend.getHostAccount().then(async (acc) => {
      if (!acc?.isApproved) {
        navigate('/host');
        return;
      }
      setHostAccount(acc);
      const [bps, rms, ai] = await Promise.all([
        backend.listBlueprints(),
        backend.listRooms(),
        backend.getAiSettings(),
      ]);
      const seedFlagKey = `campus_escape_seeded_${acc.id}`;
      if (bps.length === 0 && !localStorage.getItem(seedFlagKey)) {
        try {
          const seeded = await backend.saveBlueprint(buildFreshSeedBlueprint(acc.id));
          localStorage.setItem(seedFlagKey, '1');
          setBlueprints([seeded]);
        } catch {
          setBlueprints(bps);
        }
      } else {
        setBlueprints(bps);
      }
      setRooms(rms);
      setAiSettings(ai);
    });
  }, [navigate, buildFreshSeedBlueprint]);

  const handleCreateBlueprint = async () => {
    const now = new Date().toISOString();
    const id = generateId('bp');
    const bp: GameBlueprint = {
      id,
      ownerId: 'host_demo',
      title: '全新校園密室劇本',
      description: '請填寫劇本簡介與背景故事。',
      targetAudience: '國小高年級',
      themeId: 'campus',
      styleAnchor: THEMES.campus.styleAnchor,
      introTitle: '任務開始',
      introContent: '請與隊友合作解開每一個關卡的謎題，集滿所有徽章！',
      outroSuccessContent: '恭喜你們成功完成所有關卡挑戰！',
      outroTimeoutContent: '時間到了，請返回集合地點觀看解答。',
      orderMode: 'FREE',
      hasFinalStage: false,
      timeLimitSec: 3000,
      scoringConfig: {
        defaultBaseScore: 100,
        defaultFirstBloodBonus: 20,
        completionBonus: 50,
        minStageScore: 10,
        wrongAnswerPenalty: 5,
        freeWrongAttempts: 2,
      },
      antiCheatConfig: {
        cooldownThreshold: 3,
        cooldownSeconds: 20,
        progressiveCooldown: true,
        stuckAlertMinutes: 8,
      },
      stages: [
        {
          id: generateId('st'),
          blueprintId: id,
          orderIndex: 0,
          isFinalStage: false,
          title: '第一關：起點線索',
          locationNote: '教室前方佈告欄',
          badgeConfig: { label: '啟程徽章', iconName: 'Compass', color: '#D96B27' },
          routeRiddle: '請寫下引導玩家前往此關卡所在地的謎語。',
          routeHints: [],
          arrivalMode: 'QR_CODE',
          arrivalToken: generateArrivalToken(),
          arrivalCode: 'CODE',
          arrivalInputMode: 'BOXED',
          questionContent: '請輸入解謎題目內容。',
          mediaAttachments: [],
          questionType: 'PASSWORD',
          choices: [],
          acceptedAnswers: ['1234'],
          matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
          answerInputMode: 'BOXED',
          answerSlotCountOverride: null,
          puzzleHints: [
            { id: generateId('h'), orderIndex: 0, title: '提示 1 · 觀察方向', content: '先看題目關鍵字。', unlockDelaySec: 0, penaltyPoints: 10 },
          ],
          baseScore: 100,
          firstBloodBonus: 20,
          explanation: '答對後顯示的解答說明。',
          storyFragment: '答對後解鎖的故事碎片。',
        },
      ],
      props: [],
      createdAt: now,
      updatedAt: now,
    };
    await backend.saveBlueprint(bp);
    navigate(`/host/studio/${id}`);
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as GameBlueprint;
      parsed.id = generateId('bp');
      parsed.title = `${parsed.title || '匯入劇本'}（匯入）`;
      await backend.saveBlueprint(parsed);
      await loadAll();
    } catch {
      alert('JSON 格式錯誤，無法匯入劇本。');
    }
  };

  const handleCreateRoom = async () => {
    if (!createRoomBp) return;
    const room = await backend.createRoom({
      blueprintId: createRoomBp.id,
      playMode,
      teamRule,
      presetTeamNames: presetTeamsText.split('\n').map((s) => s.trim()).filter(Boolean),
      allowSplitTeam,
      allowLateJoin,
      requireClassSeat,
      timeLimitSec: Math.max(60, timeLimitMin * 60),
    });
    setCreateRoomBp(null);
    navigate(`/host/room/${room.id}`);
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-full border-2 border-[var(--primary)] text-[var(--primary)] shrink-0">
              <Compass size={19} />
            </span>
            <span className="font-display font-bold text-lg truncate">謎境校園 · 主持人後台</span>
            {isDemoMode && (
              <span className="hidden md:inline-flex text-xs px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] text-[var(--ink-muted)] border border-[var(--border)]">
                本機示範模式
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" className="btn-outline text-sm" onClick={() => setAiOpen(true)}>
              <Settings size={16} />
              <span className="hidden sm:inline">AI 與金鑰設定</span>
            </button>
            <button
              type="button"
              className="btn-outline text-sm"
              onClick={async () => {
                await backend.signOutHost();
                navigate('/');
              }}
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">登出</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-10">
        {/* 劇本庫 */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">劇本庫（設計期）</h1>
              <p className="text-sm text-[var(--ink-muted)]">事先建立並測試多場劇本；活動當天點「建立房間」即會凍結快照。</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-outline text-sm" disabled={seeding} onClick={handleImportDemoBlueprint}>
                <BookOpen size={16} />
                {seeding ? '匯入中...' : '匯入範例劇本'}
              </button>
              <label className="btn-outline text-sm cursor-pointer">
                <Upload size={16} />
                匯入 JSON
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportJson(f);
                  }}
                />
              </label>
              <button type="button" className="btn-primary text-sm" onClick={handleCreateBlueprint}>
                <Plus size={16} />
                新增劇本
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {blueprints.map((bp) => {
              const theme = THEMES[bp.themeId];
              return (
                <article key={bp.id} className="surface-panel p-5 flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-bold text-lg truncate">{bp.title}</h2>
                      <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                        主題：{theme.name} · 共 {bp.stages.length} 關 · 限時 {Math.round(bp.timeLimitSec / 60)} 分鐘
                      </p>
                    </div>
                    <span
                      className="w-7 h-7 rounded-[var(--radius-sm)] border border-[var(--border)] shrink-0"
                      style={{ backgroundColor: theme.previewPrimary }}
                      title={theme.name}
                    />
                  </div>
                  <p className="text-sm text-[var(--ink-muted)] line-clamp-2 flex-1">{bp.description}</p>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
                    <button
                      type="button"
                      className="btn-primary text-sm flex-1 min-w-[110px]"
                      onClick={() => {
                        setCreateRoomBp(bp);
                        setTimeLimitMin(Math.round(bp.timeLimitSec / 60));
                      }}
                    >
                      <Play size={15} />
                      建立房間
                    </button>
                    <button type="button" className="btn-outline text-sm" onClick={() => navigate(`/host/studio/${bp.id}`)}>
                      <BookOpen size={15} />
                      編輯
                    </button>
                    <button type="button" className="btn-outline text-sm" aria-label="列印道具包" onClick={() => navigate(`/host/print/${bp.id}`)}>
                      <Printer size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-outline text-sm"
                      aria-label="複製劇本"
                      onClick={async () => {
                        await backend.duplicateBlueprint(bp.id);
                        loadAll();
                      }}
                    >
                      <Copy size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-outline text-sm"
                      aria-label="匯出 JSON"
                      onClick={() => downloadTextFile(`${bp.title}.json`, JSON.stringify(bp, null, 2), 'application/json')}
                    >
                      <Download size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-outline text-sm text-[var(--danger)]"
                      aria-label="刪除劇本"
                      onClick={async () => {
                        if (confirm(`確定要刪除劇本「${bp.title}」嗎？`)) {
                          await backend.deleteBlueprint(bp.id);
                          loadAll();
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 進行中與歷史房間 */}
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-bold">活動場次（進行中與歷史）</h2>
          <div className="matrix-table-wrapper" tabIndex={0} role="region" aria-label="活動場次清單">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th>場次劇本</th>
                  <th>房間代碼</th>
                  <th>賽制</th>
                  <th>狀態</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rooms.map((rm) => (
                  <tr key={rm.id}>
                    <th>{rm.blueprintSnapshot.title}</th>
                    <td data-label="房間代碼" className="font-mono-code font-bold">{rm.roomCode}</td>
                    <td data-label="賽制">{rm.playMode === 'TEAM' ? '分組團隊賽' : '個人競速賽'}</td>
                    <td data-label="狀態">
                      <span className="text-xs px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--surface-muted)]">
                        {rm.status === 'WAITING'
                          ? '候場中'
                          : rm.status === 'PLAYING'
                          ? '進行中'
                          : rm.status === 'PAUSED'
                          ? '已暫停'
                          : '已結束'}
                      </span>
                    </td>
                    <td data-label="操作">
                      <div className="flex gap-2">
                        <button type="button" className="btn-primary text-sm min-h-[38px]" onClick={() => navigate(`/host/room/${rm.id}`)}>
                          進入控場台
                        </button>
                        <button
                          type="button"
                          className="btn-outline text-sm min-h-[38px]"
                          onClick={() => navigate(`/projector/${rm.roomCode}`)}
                        >
                          <MonitorPlay size={15} />
                          大螢幕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* 建立房間彈窗 */}
      <ModalDialog open={Boolean(createRoomBp)} onClose={() => setCreateRoomBp(null)} title={`建立房間：${createRoomBp?.title ?? ''}`}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-[var(--ink-muted)]">賽制選擇</span>
            <div className="grid grid-cols-2 gap-2">
              {(['TEAM', 'SOLO'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlayMode(m)}
                  className={`min-h-[44px] rounded-[var(--radius-sm)] border font-medium cursor-pointer ${
                    playMode === m
                      ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                      : 'bg-[var(--surface)] border-[var(--border-strong)]'
                  }`}
                >
                  {m === 'TEAM' ? '分組團隊賽' : '個人競速賽'}
                </button>
              ))}
            </div>
          </div>

          {playMode === 'TEAM' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-[var(--ink-muted)]">分組規則</label>
                <select className="field-input" value={teamRule} onChange={(e) => setTeamRule(e.target.value as TeamRule)}>
                  <option value="PRESET_SELECT">主持人預建隊伍，玩家自行選擇加入</option>
                  <option value="PLAYER_CREATE">玩家自由建隊或加入既有隊伍</option>
                  <option value="HOST_RANDOM">大廳到齊後由主持人一鍵隨機分組</option>
                </select>
              </div>
              {teamRule === 'PRESET_SELECT' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-[var(--ink-muted)]">預設隊伍名單（每行一隊）</label>
                  <textarea
                    rows={4}
                    className="field-input"
                    value={presetTeamsText}
                    onChange={(e) => setPresetTeamsText(e.target.value)}
                  />
                </div>
              )}
              <SwitchControl checked={allowSplitTeam} onChange={setAllowSplitTeam} label="允許隊員分頭挑戰不同關卡（加速活動節奏）" />
            </>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="time-limit-min" className="text-sm font-medium text-[var(--ink-muted)]">
              本場限時（分鐘）
            </label>
            <input
              id="time-limit-min"
              type="number"
              min={5}
              max={240}
              className="field-input"
              value={timeLimitMin}
              onChange={(e) => setTimeLimitMin(Number(e.target.value) || 60)}
            />
          </div>

          <SwitchControl checked={allowLateJoin} onChange={setAllowLateJoin} label="開放開賽後遲到補進" />
          <SwitchControl checked={requireClassSeat} onChange={setRequireClassSeat} label="要求填寫班級座號" />

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button type="button" className="btn-outline" onClick={() => setCreateRoomBp(null)}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={handleCreateRoom}>
              建立並進入控場台
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* AI 與金鑰雙軌設定 */}
      <ModalDialog open={aiOpen} onClose={() => setAiOpen(false)} title="AI 助手供應商與金鑰設定">
        {aiSettings && (
          <div className="flex flex-col gap-4">
            <div className="surface-muted p-3.5 text-sm border border-[var(--border)]">
              <p className="font-semibold">平台預設配額狀態</p>
              <p className="text-[var(--ink-muted)] mt-0.5 tabular-nums">
                今日已使用 {aiSettings.platformQuotaUsed} / {aiSettings.platformQuotaLimit} 次（配額用盡自動退回「複製提示詞」模式）。
              </p>
            </div>

            <SwitchControl
              checked={aiSettings.useByok}
              onChange={(v) => setAiSettings({ ...aiSettings, useByok: v })}
              label="啟用自帶 API Key（BYOK，改走個人額度）"
            />

            {aiSettings.useByok && (
              <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-3">
                <div className="flex flex-col gap-1">
                  <label className="text-sm font-medium text-[var(--ink-muted)]">供應商格式</label>
                  <select
                    className="field-input"
                    value={aiSettings.provider}
                    onChange={(e) => {
                      const p = e.target.value as AiProviderKind;
                      setAiSettings({
                        ...aiSettings,
                        provider: p,
                        model: p === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini',
                        reviewModel: p === 'gemini' ? 'gemini-2.5-pro' : 'gpt-4o',
                      });
                    }}
                  >
                    <option value="gemini">Google Gemini API</option>
                    <option value="openai_compatible">OpenAI 相容介面（OpenAI / OpenRouter / Groq）</option>
                  </select>
                </div>

                {aiSettings.provider === 'openai_compatible' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium text-[var(--ink-muted)]">API Base URL</label>
                    <input
                      type="url"
                      className="field-input font-mono-code text-sm"
                      value={aiSettings.apiBaseUrl}
                      onChange={(e) => setAiSettings({ ...aiSettings, apiBaseUrl: e.target.value })}
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium text-[var(--ink-muted)]">欄位輔助模型</label>
                    <input
                      type="text"
                      className="field-input font-mono-code text-sm"
                      value={aiSettings.model}
                      onChange={(e) => setAiSettings({ ...aiSettings, model: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium text-[var(--ink-muted)]">品質審查模型</label>
                    <input
                      type="text"
                      className="field-input font-mono-code text-sm"
                      value={aiSettings.reviewModel}
                      onChange={(e) => setAiSettings({ ...aiSettings, reviewModel: e.target.value })}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-sm font-medium text-[var(--ink-muted)]">API Key（實際上線時加密儲存於後端）</label>
                  <input
                    type="password"
                    className="field-input font-mono-code text-sm"
                    placeholder="填入您的金鑰"
                    value={aiSettings.apiKey}
                    onChange={(e) => setAiSettings({ ...aiSettings, apiKey: e.target.value })}
                  />
                </div>
              </div>
            )}

            <SwitchControl
              checked={aiSettings.enableDirectImageApi}
              onChange={(v) => setAiSettings({ ...aiSettings, enableDirectImageApi: v })}
              label="顯示直連生圖 API 擴充開關（預留接口）"
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" className="btn-outline" onClick={() => setAiOpen(false)}>
                關閉
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={async () => {
                  await backend.saveAiSettings(aiSettings);
                  setAiOpen(false);
                }}
              >
                儲存設定
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
