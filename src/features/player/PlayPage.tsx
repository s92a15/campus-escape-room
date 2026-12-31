import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  Clock,
  Compass,
  Lightbulb,
  Lock,
  LogOut,
  Map,
  Megaphone,
  PauseCircle,
  QrCode,
  ShieldAlert,
  Sparkles,
  Trophy,
  X,
  ZoomIn,
} from 'lucide-react';
import { backend } from '../../services/backend';
import { startPlayerSync } from '../../services/playerSync';
import { errorMessage, useAction } from '../../lib/useAction';
import { computeRemainingSeconds, formatDurationMs } from '../../lib/gameLogic';
import { applyTheme } from '../../themes/themes';
import type { PlayerSafeStageView, PlayerSessionState } from '../../types/domain';
import { clearPlayerSession, loadPlayerSession } from './JoinPage';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { ImageLightbox } from '../../components/ui/ImageLightbox';
import { AudioCluePlayer } from '../../components/ui/AudioCluePlayer';
import { ModalDialog } from '../../components/ui/ModalDialog';

type PlayerTab = 'map' | 'stage' | 'badges';

export function PlayPage() {
  const navigate = useNavigate();
  const [session] = useState(() => loadPlayerSession());
  const [state, setState] = useState<PlayerSessionState | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [syncFailed, setSyncFailed] = useState(false);
  const sync = useRef<ReturnType<typeof startPlayerSync> | null>(null);
  const clockOffset = useRef(0);
  useEffect(() => {
    if (!session) {
      navigate('/');
      return;
    }
    const current = startPlayerSync({
      backend,
      session,
      onState(next) {
        clockOffset.current = next.serverNowMs === undefined ? 0 : next.serverNowMs - Date.now();
        setNowMs(Date.now() + clockOffset.current);
        setState(next);
        setSyncFailed(false);
        applyTheme(next.room.themeId);
      },
      onError: () => setSyncFailed(true),
      onInvalid() {
        clearPlayerSession();
        navigate('/');
      },
    });
    sync.current = current;
    const tick = setInterval(() => setNowMs(Date.now() + clockOffset.current), 1000);
    return () => {
      sync.current = null;
      current.stop();
      clearInterval(tick);
    };
  }, [session, navigate]);

  const refresh = () => sync.current?.refresh();
  const syncWarning = syncFailed && (
    <div role="status" className="p-3 text-center text-sm bg-[var(--warning-bg)] text-[var(--warning)]">
      暫時無法同步進度，正在重新連線。<button type="button" className="underline" onClick={refresh}>立即重試</button>
    </div>
  );

  if (!state || !session) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 text-[var(--ink-muted)]">
        {syncWarning || '載入冒險進度中...'}
      </div>
    );
  }

  return <PlayerGame state={state} session={session} nowMs={nowMs} refresh={refresh} syncWarning={syncWarning} />;
}

interface PlayerGameProps {
  state: PlayerSessionState;
  session: NonNullable<ReturnType<typeof loadPlayerSession>>;
  nowMs: number;
  refresh: () => Promise<void> | undefined;
  syncWarning: ReactNode;
}

export function PlayerGame({ state, session, nowMs, refresh, syncWarning }: PlayerGameProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<PlayerTab>('map');
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);
  const [dismissedBroadcastId, setDismissedBroadcastId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState('');
  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);
  const [arrivalCode, setArrivalCode] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const [hintConfirm, setHintConfirm] = useState<{ id: string; title: string; penalty: number; kind: 'puzzle' | 'route' } | null>(null);
  const { pending, run } = useAction(error => {
    setHintConfirm(null);
    setFeedback({ kind: 'err', text: errorMessage(error) });
    void refresh();
  });

  const remainingSec = computeRemainingSeconds(state.room, nowMs);
  const timedOut = !state.isCompleted && Boolean(state.room.startedAt) && remainingSec === 0;
  useEffect(() => {
    if (timedOut || state.room.status !== 'PLAYING') {
      setHintConfirm(null);
      setQrOpen(false);
      setLightbox(null);
    }
  }, [timedOut, state.room.status]);
  const teamStage = state.room.playMode === 'TEAM' && !state.room.allowSplitTeam
    ? state.stages.find(stage => stage.status === 'SOLVING' || stage.status === 'NAVIGATING') : undefined;
  const activeStage = state.stages.find(stage => stage.id === selectedStageId) ?? teamStage
    ?? state.stages.find(stage => stage.status === 'SOLVING') ?? state.stages[0];
  const myRank = state.leaderboard.findIndex(entry => entry.participantId === state.participantId) + 1;
  const latestBroadcast = state.broadcasts[0];
  const showBroadcast = latestBroadcast && latestBroadcast.id !== dismissedBroadcastId;
  const broadcast = showBroadcast && (
    <div className="bg-[var(--warning-bg)] border-t border-[var(--border)] px-3 py-2">
      <div className="max-w-2xl mx-auto flex items-center justify-between gap-2 text-sm text-[var(--warning)]">
        <div className="flex items-center gap-2 min-w-0">
          <Megaphone size={16} className="shrink-0" />
          <span className="font-medium break-words">廣播：{latestBroadcast.content}</span>
        </div>
        <button
          type="button"
          aria-label="關閉廣播通知"
          className="p-1 cursor-pointer shrink-0"
          onClick={() => setDismissedBroadcastId(latestBroadcast.id)}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );

  const cooldownRemainingSec =
    activeStage?.cooldownUntil ? Math.max(0, Math.ceil((new Date(activeStage.cooldownUntil).getTime() - nowMs) / 1000)) : 0;

  const handleSelectStage = (stage: PlayerSafeStageView) => run(async () => {
    if (stage.status === 'LOCKED') return;
    if (stage.status !== 'CLEARED') await backend.selectStage(session.roomId, session.sessionToken, stage.id);
    setSelectedStageId(stage.id);
    setAnswerText('');
    setSelectedChoices([]);
    setArrivalCode('');
    setFeedback(null);
    setActiveTab('stage');
    await refresh();
  });

  const handleVerifyArrival = (proof: { qrToken?: string; locationCode?: string; selfConfirm?: boolean }) => run(async () => {
    if (!activeStage) return;
    const res = await backend.verifyArrival(session.roomId, session.sessionToken, activeStage.id, proof);
    setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
    await refresh();
  });

  const handleSubmitAnswer = () => run(async () => {
    if (!activeStage || cooldownRemainingSec > 0) return;
    const payload = activeStage.questionType === 'PASSWORD' ? answerText : selectedChoices;
    const res = await backend.submitAnswer(session.roomId, session.sessionToken, activeStage.id, payload);
    setFeedback({ kind: res.correct ? 'ok' : 'err', text: res.message });
    if (res.correct) {
      setAnswerText('');
      setSelectedChoices([]);
    }
    await refresh();
  });

  const handleUnlockHint = () => run(async () => {
    if (!hintConfirm || !activeStage) return;
    const res = await backend.unlockHint(session.roomId, session.sessionToken, activeStage.id, hintConfirm.id, hintConfirm.kind);
    setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
    setHintConfirm(null);
    await refresh();
  });

  if (timedOut) {
    return (
      <main className="min-h-dvh flex items-center justify-center p-6">
        <section className="surface-panel max-w-md p-6 flex flex-col gap-4 text-center" role="status">
          {syncWarning}
          {broadcast}
          <Clock className="mx-auto text-[var(--primary)]" size={36} />
          <h1 className="text-2xl font-bold">遊戲時間已到</h1>
          <p className="whitespace-pre-wrap">{state.room.outroTimeoutContent}</p>
          <p>總積分：{state.totalScore} 分｜徽章 {state.clearedCount} / {state.totalRequired}</p>
          {myRank > 0 && <p>目前排名：第 {myRank} 名</p>}
          {state.room.status !== 'ENDED' && state.room.status !== 'ARCHIVED' && (
            <p className="text-sm text-[var(--ink-muted)]">若主持人加時，將自動回到遊戲。</p>
          )}
          <button type="button" className="btn-outline" onClick={() => { clearPlayerSession(); navigate('/'); }}>離開房間</button>
        </section>
      </main>
    );
  }

  if (state.room.status === 'WAITING') {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-10">
        <div className="surface-panel max-w-[460px] w-full p-6 flex flex-col gap-5 text-center">
          {syncWarning}
          {broadcast}
          <div className="mx-auto w-14 h-14 rounded-full border-2 border-[var(--primary)] text-[var(--primary)] flex items-center justify-center">
            <Compass size={28} />
          </div>
          <div>
            <h1 className="text-2xl font-bold">{state.room.title}</h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              房間代碼 <span className="font-mono-code font-bold text-[var(--ink)]">{state.room.roomCode}</span>
            </p>
          </div>
          <div className="surface-muted p-4 text-sm">
            <p className="font-semibold">
              {state.player.teamName ? `${state.player.teamName}｜${state.player.displayName}` : state.player.displayName}
            </p>
            <p className="text-[var(--ink-muted)] mt-1">等待主持人統一開始遊戲，開始後畫面將自動進入冒險。</p>
          </div>
          <button
            type="button"
            className="btn-outline"
            onClick={() => {
              clearPlayerSession();
              navigate('/');
            }}
          >
            離開房間
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col pb-24">
      <header className="sticky top-0 z-30 bg-[var(--surface)] border-b border-[var(--border)]">
        {state.room.status !== 'PAUSED' && syncWarning}
        <div className="max-w-2xl mx-auto px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock size={16} className="text-[var(--primary)] shrink-0" />
            <span className="font-mono-code font-bold text-base">
              {formatDurationMs(remainingSec * 1000)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
            <Sparkles size={15} className="text-[var(--secondary)]" />
            <span>{state.totalScore} 分</span>
          </div>
          <div className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
            <Award size={16} className="text-[var(--primary)]" />
            <span>
              徽章 {state.clearedCount} / {state.totalRequired}
            </span>
          </div>
          <button
            type="button"
            aria-label="離開房間"
            className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-sm)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
            onClick={() => {
              clearPlayerSession();
              navigate('/');
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
        {state.room.status !== 'PAUSED' && broadcast}
      </header>

      {state.room.status === 'PAUSED' && (
        <div className="fixed inset-0 z-50 bg-[var(--backdrop)] flex items-center justify-center p-6">
          <div className="surface-panel max-w-sm w-full p-6 text-center flex flex-col items-center gap-3">
            <PauseCircle size={40} className="text-[var(--primary)]" />
            <h2 className="text-xl font-bold">遊戲已暫停</h2>
            {syncWarning}
            {broadcast}
            <p className="text-sm text-[var(--ink-muted)]">全場計時已凍結，請聽從主持人指示，恢復後將自動解鎖作答。</p>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-5 flex flex-col gap-5">
        {activeTab !== 'stage' && feedback?.kind === 'err' && (
          <p role="alert" className="p-3 text-sm text-[var(--danger)] bg-[var(--danger-bg)]">{feedback.text}</p>
        )}
        {state.isCompleted && (
          <div className="surface-panel p-5 border-2 border-[var(--success)] bg-[var(--success-bg)] flex flex-col gap-2">
            <div className="flex items-center gap-2 text-[var(--success)] font-bold text-lg">
              <Trophy size={22} />
              恭喜全員通關！
            </div>
            <p className="text-sm">{state.room.outroSuccessContent}</p>
            <p className="text-sm font-semibold tabular-nums">
              總積分：{state.totalScore} 分｜已集滿 {state.clearedCount} / {state.totalRequired} 枚徽章
            </p>
          </div>
        )}

        {activeTab === 'map' && (
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-xl font-bold">{state.room.title}</h1>
                <p className="text-sm text-[var(--ink-muted)]">
                  {state.player.teamName ? `${state.player.teamName}（${state.player.teamMembers.join('、')}）` : state.player.displayName}
                </p>
              </div>
            </div>

            {teamStage && <p role="status" className="text-sm text-[var(--ink-muted)]">
              本場不可分頭挑戰，請與隊友一起完成「{teamStage.title}」。
            </p>}
            <div className="grid grid-cols-1 gap-3">
              {state.stages.map((stage) => {
                const teamBlocked = Boolean(teamStage) && stage.status === 'AVAILABLE';
                const locked = stage.status === 'LOCKED' || teamBlocked;
                const statusLabel =
                  stage.status === 'CLEARED'
                    ? '已獲得徽章'
                    : stage.status === 'SOLVING'
                    ? '解題中'
                    : stage.status === 'NAVIGATING'
                    ? '前往中'
                    : stage.status === 'LOCKED'
                    ? '未解鎖'
                    : teamBlocked
                    ? '請先完成隊伍目前的關卡'
                    : '可前往挑戰';
                const badgeClass =
                  stage.status === 'CLEARED'
                    ? 'bg-[var(--success-bg)] text-[var(--success)]'
                    : stage.status === 'SOLVING'
                    ? 'bg-[var(--warning-bg)] text-[var(--warning)]'
                    : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]';

                return (
                  <button
                    key={stage.id}
                    type="button"
                    disabled={pending || locked}
                    onClick={() => handleSelectStage(stage)}
                    className={`surface-panel p-4 flex items-center gap-4 text-left w-full ${
                      locked ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer hover:border-[var(--primary)]'
                    }`}
                  >
                    <BadgeEmblem badge={stage.badgeConfig} themeId={state.room.themeId} unlocked={stage.status === 'CLEARED'} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-base">
                          {stage.isFinalStage ? '最終壓軸關' : `第 ${stage.orderIndex + 1} 關`} · {stage.title}
                        </span>
                        {stage.isRecommendedStart && !locked && (
                          <span className="text-xs px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--primary)] text-[var(--primary-ink)]">
                            推薦起點
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap text-xs">
                        <span className={`px-2 py-0.5 rounded-[var(--radius-sm)] font-medium ${badgeClass}`}>
                          {statusLabel}
                        </span>
                        <span className="text-[var(--ink-muted)] tabular-nums">基礎 {stage.baseScore} 分</span>
                        {stage.status === 'CLEARED' && (
                          <span className="text-[var(--success)] font-semibold tabular-nums">{stage.earnedScore} 分</span>
                        )}
                      </div>
                    </div>
                    {locked && <Lock size={18} className="text-[var(--ink-muted)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {activeTab === 'stage' && activeStage && (
          <section className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold">
                  {activeStage.isFinalStage ? '最終壓軸關' : `第 ${activeStage.orderIndex + 1} 關`} · {activeStage.title}
                </h1>
                <p className="text-sm text-[var(--ink-muted)] mt-0.5">
                  {state.player.teamName || state.player.displayName}（
                  {activeStage.status === 'CLEARED'
                    ? '已過關'
                    : activeStage.status === 'SOLVING'
                    ? '已抵達驗證'
                    : '前往目的地中'}
                  ）
                </p>
              </div>
              <button type="button" className="btn-outline text-sm shrink-0" onClick={() => setActiveTab('map')}>
                切換關卡
              </button>
            </div>

            {feedback && (
              <div
                role="status"
                className={`px-4 py-3 rounded-[var(--radius-sm)] text-sm font-medium ${
                  feedback.kind === 'ok'
                    ? 'bg-[var(--success-bg)] text-[var(--success)]'
                    : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* 前往階段 */}
            {activeStage.status === 'NAVIGATING' && (
              <div className="surface-panel p-5 flex flex-col gap-4">
                <h2 className="font-bold text-base">前往目的地謎語</h2>
                <p className="text-base leading-relaxed whitespace-pre-wrap">{activeStage.routeRiddle}</p>

                {activeStage.routeHints.map((rh) => (
                  <div key={rh.id} className="surface-muted p-3 text-sm">
                    {rh.unlocked ? (
                      <p>{rh.content}</p>
                    ) : (
                      <button
                        type="button"
                        className="text-[var(--primary)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        onClick={() =>
                          setHintConfirm({ id: rh.id, title: '地點防迷路提示', penalty: rh.penaltyPoints, kind: 'route' })
                        }
                      >
                        <Lightbulb size={16} />
                        查看地點提示（{rh.penaltyPoints > 0 ? `扣 ${rh.penaltyPoints} 分` : '免費'}）
                      </button>
                    )}
                  </div>
                ))}

                <div className="border-t border-[var(--border)] pt-4 flex flex-col gap-3">
                  <p className="text-sm font-semibold">到達目的地驗證</p>
                  {activeStage.arrivalMode === 'QR_CODE' && (
                    <button type="button" className="btn-primary w-full" onClick={() => setQrOpen(true)}>
                      <QrCode size={18} />
                      掃描現場關卡 QR Code 解鎖題目
                    </button>
                  )}
                  {activeStage.arrivalMode === 'LOCATION_CODE' && (
                    <div className="flex flex-col gap-3">
                      <CharacterSlotInput
                        id="arrival-code-input"
                        label="輸入現場地點暗號"
                        value={arrivalCode}
                        onChange={setArrivalCode}
                        slotCount={activeStage.arrivalSlotCount ?? 4}
                        mode={activeStage.arrivalInputMode}
                        uppercase
                      />
                      <button
                        type="button"
                        className="btn-primary w-full"
                        disabled={pending || state.room.status !== 'PLAYING'}
                        onClick={() => handleVerifyArrival({ locationCode: arrivalCode })}
                      >
                        驗證抵達並看題
                      </button>
                    </div>
                  )}
                  {activeStage.arrivalMode === 'SELF_CONFIRM' && (
                    <button
                      type="button"
                      className="btn-primary w-full"
                      disabled={pending || state.room.status !== 'PLAYING'}
                      onClick={() => handleVerifyArrival({ selfConfirm: true })}
                    >
                      我已到達目的地，開始解謎
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 解題與已通關階段 */}
            {(activeStage.status === 'SOLVING' || activeStage.status === 'CLEARED') && (
              <>
                <div className="flex flex-col gap-4 pb-4 border-b border-[var(--border)]">
                  <h2 className="font-bold text-base">現場線索與題目</h2>
                  <p className="text-base leading-relaxed whitespace-pre-wrap">{activeStage.questionContent}</p>

                  {activeStage.mediaAttachments.map((att) =>
                    att.type === 'image' ? (
                      <div key={att.id} className="relative rounded-[var(--radius-sm)] overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]">
                        <img src={att.url} alt={att.title} className="w-full max-h-[300px] object-contain" />
                        <button
                          type="button"
                          onClick={() => setLightbox({ src: att.url, title: att.title })}
                          className="absolute bottom-3 right-3 btn-outline min-h-[38px] text-sm px-3"
                        >
                          <ZoomIn size={16} />
                          點擊放大線索圖
                        </button>
                      </div>
                    ) : att.type === 'audio' ? (
                      <AudioCluePlayer key={att.id} src={att.url} title={att.title} />
                    ) : (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-outline justify-start"
                      >
                        開啟附件：{att.title}
                      </a>
                    )
                  )}
                </div>

                {/* 漸進提示區 */}
                <div className="flex flex-col gap-2.5 pb-4 border-b border-[var(--border)]">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base inline-flex items-center gap-1.5">
                      <Lightbulb size={18} className="text-[var(--primary)]" />
                      解題提示（開啟將扣分）
                    </h2>
                    <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                      已開啟 {activeStage.puzzleHints.filter((h) => h.unlocked).length} / {activeStage.puzzleHints.length}
                    </span>
                  </div>
                  {activeStage.puzzleHints.map((hint) => {
                    const waitSec =
                      !hint.unlocked && activeStage.arrivedAt && hint.unlockDelaySec > 0
                        ? Math.max(0, Math.ceil((new Date(activeStage.arrivedAt).getTime() + hint.unlockDelaySec * 1000 - nowMs) / 1000))
                        : 0;
                    return (
                      <div key={hint.id} className="surface-panel p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">
                            {hint.title}（{hint.penaltyPoints > 0 ? `-${hint.penaltyPoints} 分` : '免費'}）
                          </span>
                          {hint.unlocked ? (
                            <span className="text-xs text-[var(--success)] font-medium">已開啟</span>
                          ) : waitSec > 0 ? (
                            <span className="text-xs font-mono-code text-[var(--ink-muted)]">
                              尚需等待 {formatDurationMs(waitSec * 1000)}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="text-xs font-semibold text-[var(--primary)] underline underline-offset-2 cursor-pointer"
                              onClick={() =>
                                setHintConfirm({ id: hint.id, title: hint.title, penalty: hint.penaltyPoints, kind: 'puzzle' })
                              }
                            >
                              開啟提示
                            </button>
                          )}
                        </div>
                        {hint.unlocked && <p className="mt-2 text-sm text-[var(--ink)]">{hint.content}</p>}
                      </div>
                    );
                  })}
                </div>

                {/* 已通關慶祝或作答區 */}
                {activeStage.status === 'CLEARED' ? (
                  <div className="surface-panel p-5 bg-[var(--success-bg)] border-[var(--success)] flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <BadgeEmblem badge={activeStage.badgeConfig} themeId={state.room.themeId} unlocked size="md" />
                      <div>
                        <p className="font-bold text-[var(--success)] flex items-center gap-1.5">
                          <CheckCircle2 size={18} />
                          已獲得「{activeStage.badgeConfig.label}」
                        </p>
                        <p className="text-sm font-semibold tabular-nums">
                          本關得分 {activeStage.earnedScore} 分{activeStage.isFirstBlood ? '（含首殺加分）' : ''}
                        </p>
                      </div>
                    </div>
                    {activeStage.storyFragment && <p className="text-sm font-medium">{activeStage.storyFragment}</p>}
                    {activeStage.explanation && <p className="text-sm text-[var(--ink-muted)]">解答說明：{activeStage.explanation}</p>}
                  </div>
                ) : (
                  <div className="surface-panel p-4 flex flex-col gap-4">
                    {activeStage.questionType === 'PASSWORD' ? (
                      <CharacterSlotInput
                        id="puzzle-answer-input"
                        label="輸入通關答案"
                        value={answerText}
                        onChange={setAnswerText}
                        slotCount={activeStage.answerSlotCount}
                        mode={activeStage.answerInputMode}
                        allowOverflow={activeStage.allowAnswerOverflow}
                        disabled={pending || cooldownRemainingSec > 0 || state.room.status !== 'PLAYING'}
                        onEnter={handleSubmitAnswer}
                      />
                    ) : (
                      <div className="flex flex-col gap-2">
                        <p className="text-sm font-medium text-[var(--ink-muted)]">
                          {activeStage.questionType === 'MULTI_CHOICE' ? '請選擇所有正確選項（複選）' : '請選擇一個答案'}
                        </p>
                        {activeStage.choices.map((choice) => {
                          const checked = selectedChoices.includes(choice);
                          return (
                            <button
                              key={choice}
                              type="button"
                              onClick={() => {
                                if (activeStage.questionType === 'SINGLE_CHOICE') {
                                  setSelectedChoices([choice]);
                                } else {
                                  setSelectedChoices((prev) =>
                                    prev.includes(choice) ? prev.filter((c) => c !== choice) : [...prev, choice]
                                  );
                                }
                              }}
                              className={`min-h-[46px] px-4 py-2 rounded-[var(--radius-sm)] border text-left font-medium cursor-pointer ${
                                checked
                                  ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                                  : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border-strong)]'
                              }`}
                            >
                              {choice}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      className="btn-primary w-full text-base"
                      disabled={pending || cooldownRemainingSec > 0 || state.room.status !== 'PLAYING'}
                      onClick={handleSubmitAnswer}
                    >
                      {pending ? '提交中…' : cooldownRemainingSec > 0 ? `冷卻鎖定中（${cooldownRemainingSec}s）` : '提交答案驗證'}
                    </button>

                    <p className="text-xs text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
                      <ShieldAlert size={14} />
                      連續答錯 {state.room.antiCheatConfig.cooldownThreshold} 次將冷卻 {state.room.antiCheatConfig.cooldownSeconds} 秒
                    </p>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {activeTab === 'badges' && (
          <section className="flex flex-col gap-5">
            <div>
              <h1 className="text-xl font-bold">徽章收藏牆</h1>
              <p className="text-sm text-[var(--ink-muted)] mt-0.5 tabular-nums">
                已收集 {state.clearedCount} / {state.totalRequired} 枚 · 目前排名第{' '}
                {Math.max(1, state.leaderboard.findIndex((e) => e.participantId === state.participantId) + 1)} 名
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {state.stages.map((s) => (
                <div key={s.id} className="surface-panel p-4 flex flex-col items-center text-center gap-2">
                  <BadgeEmblem badge={s.badgeConfig} themeId={state.room.themeId} unlocked={s.status === 'CLEARED'} size="lg" />
                  <p className="font-bold text-sm">{s.badgeConfig.label}</p>
                  <p className="text-xs text-[var(--ink-muted)]">{s.title}</p>
                </div>
              ))}
            </div>
            <div className="surface-panel p-4 flex flex-col gap-2">
              <h2 className="font-bold text-base">即時排行榜{myRank > 0 && `｜目前第 ${myRank} 名`}</h2>
              {state.leaderboard.slice(0, 8).map((entry, idx) => (
                <div
                  key={entry.participantId}
                  className={`flex items-center justify-between gap-2 py-2 border-b last:border-b-0 border-[var(--border)] text-sm ${
                    entry.participantId === state.participantId ? 'font-bold text-[var(--primary)]' : ''
                  }`}
                >
                  <span>
                    #{idx + 1} {entry.name}
                  </span>
                  <span className="tabular-nums">
                    {entry.clearedCount}/{entry.totalRequired} 章 · {entry.totalScore} 分
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)] border-t border-[var(--border)]">
        <div className="max-w-2xl mx-auto grid grid-cols-3">
          {[
            { id: 'map' as const, label: '選關地圖', icon: Map },
            { id: 'stage' as const, label: '目前關卡', icon: Compass },
            { id: 'badges' as const, label: `徽章牆 (${state.clearedCount}/${state.totalRequired})`, icon: Award },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[58px] flex flex-col items-center justify-center gap-0.5 text-xs font-medium cursor-pointer ${
                  active ? 'bg-[var(--warning-bg)] text-[var(--primary)] font-bold' : 'text-[var(--ink-muted)]'
                }`}
              >
                <Icon size={20} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onScan={(text) => handleVerifyArrival({ qrToken: text })}
        title="掃描現場關卡 QR Code"
        manualHint={
          activeStage?.id === 'st_library'
            ? '示範模式提示：可輸入 qr_lib_demo_03 測試掃碼通過。'
            : '請掃描張貼於關卡現場的驗證 QR Code。'
        }
      />

      {lightbox && (
        <ImageLightbox open={true} onClose={() => setLightbox(null)} src={lightbox.src} title={lightbox.title} />
      )}

      <ModalDialog open={Boolean(hintConfirm)} onClose={() => setHintConfirm(null)} title="確認開啟提示">
        {hintConfirm && (
          <div className="flex flex-col gap-4">
            <p className="text-sm">
              確定要開啟「<strong>{hintConfirm.title}</strong>」嗎？
              {hintConfirm.penalty > 0 ? ` 開啟後本關將扣除 ${hintConfirm.penalty} 分（全隊只扣一次）。` : ' 此提示免費。'}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setHintConfirm(null)}>
                取消
              </button>
              <button type="button" className="btn-primary" disabled={pending || state.room.status !== 'PLAYING'} onClick={handleUnlockHint}>
                確定開啟
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
