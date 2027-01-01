import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  Clock,
  ChevronDown,
  Compass,
  Lightbulb,
  Flag,
  LogOut,
  Map,
  Megaphone,
  PauseCircle,
  QrCode,
  ShieldAlert,
  Sparkles,
  X,
  ZoomIn,
  CheckCheck,
  CloudOff,
  CloudUpload,
} from 'lucide-react';
import { backend } from '../../services/backend';
import { startOfflineGame, type DispatchAction, type GameUpdate } from '../../services/offlineGame';
import { errorMessage, useAction } from '../../lib/useAction';
import { formatDurationMs } from '../../lib/gameLogic';
import { isEnded, useRoomSeconds } from '../../components/ui/RoomCountdown';
import { chime, SoundButton, WindRose } from '../../components/ui/Adventure';
import { Report, StageReward, StarPool } from './Rewards';
import { ExpeditionMap } from './map/ExpeditionMap';
import './player.css';
import { applyTheme } from '../../themes/themes';
import type { PlayerSafeStageView, PlayerSessionState } from '../../types/domain';
import { clearPlayerSession, loadPlayerSession } from './playerSession';
import { useKeyboardInset } from './useKeyboardInset';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { ImageLightbox } from '../../components/ui/ImageLightbox';
import { AudioCluePlayer } from '../../components/ui/AudioCluePlayer';
import { ModalDialog } from '../../components/ui/ModalDialog';

type PlayerTab = 'map' | 'stage' | 'badges';

function GameRules({ state }: { state: PlayerSessionState }) {
  const { room, stages } = state;
  const hasFirst = stages.some(stage => stage.firstBloodBonus > 0);
  return <div className="text-sm text-left leading-relaxed text-[var(--ink-muted)]">
    <p>{room.orderMode === 'FREE' ? '自由選關：一般關卡可任選，推薦起點不限定順序。' : '依序闖關：通過上一關才能前往下一關。'}
      {room.hasFinalStage && '集齊一般關卡徽章後開放最終關。'}</p>
    <p>抵達後答對即可得分。{hasFirst && `各關最先答對的${room.playMode === 'TEAM' ? '隊伍' : '玩家'}可得該關標示的首通獎勵。`}
      {stages.some(stage => [...stage.puzzleHints, ...stage.routeHints].some(hint => hint.penaltyPoints > 0)) && '開啟提示會依標示扣分。'}
      {room.scoringConfig.completionBonus > 0 && `全部通關再加 ${room.scoringConfig.completionBonus} 分。`}</p>
  </div>;
}

export function PlayPage() {
  const navigate = useNavigate();
  const [session] = useState(() => loadPlayerSession());
  const [game, setGame] = useState<GameUpdate | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const sync = useRef<ReturnType<typeof startOfflineGame> | null>(null);
  const clockOffset = useRef(0);
  useEffect(() => {
    if (!session) {
      navigate('/');
      return;
    }
    const current = startOfflineGame(backend, session, next => {
      clockOffset.current = next.offset;
      setNowMs(Date.now() + next.offset);
      setGame(next);
      applyTheme(next.state.room.themeId);
    }, () => {
      clearPlayerSession(session);
      navigate(`/?room=${encodeURIComponent(localStorage.getItem(`expedition:code:${session.roomId}`) ?? '')}`, { replace: true });
    });
    sync.current = current;
    return () => {
      sync.current = null;
      current.stop();
    };
  }, [session, navigate]);

  const running = game?.state.room.status === 'PLAYING' && !game.state.isCompleted;
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNowMs(Date.now() + clockOffset.current), 1000);
    return () => clearInterval(tick);
  }, [running]);

  const refresh = () => sync.current?.refresh();
  if (!game || !session || !sync.current) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 text-[var(--ink-muted)]">
        載入冒險進度中…
      </div>
    );
  }

  const { connection, state } = game;
  const Icon = connection === 'synced' ? CheckCheck : connection === 'offline' ? CloudOff : CloudUpload;
  const labels = { synced: '已同步', offline: '離線 · 已存本機', sending: '同步中', pending: '已存本機 · 等待同步', limited: '儲存空間不足 · 請保持連線', preparing: '正在準備離線資料 · 請保持連線', closed: '本機徽章已保留 · 分數以主持台為準' };
  const manual = state.leaderboard.find(entry => entry.participantId === state.participantId)?.scoreAdjustment ?? 0;
  const syncWarning = <div role="status" className="sync-chip"><Icon size={14}/>{labels[connection]}
    {manual !== 0 && ` · 主持人調分 ${manual > 0 ? '+' : ''}${manual}`}
  </div>;
  return <PlayerGame state={state} session={session} nowMs={nowMs} refresh={refresh} syncWarning={syncWarning} dispatch={sync.current.dispatch} settlement={game} />;
}

interface PlayerGameProps {
  state: PlayerSessionState;
  session: NonNullable<ReturnType<typeof loadPlayerSession>>;
  nowMs: number;
  refresh: () => Promise<void> | undefined;
  syncWarning: ReactNode;
  dispatch?: DispatchAction;
  settlement?: Pick<GameUpdate, 'connection'>;
}

export function PlayerGame({ state, session, nowMs, refresh, syncWarning, dispatch, settlement }: PlayerGameProps) {
  const navigate = useNavigate();
  const keyboardInset = useKeyboardInset();
  const viewKey = `expedition:view:${session.roomId}:${session.playerId}`;
  const [activeTab, setActiveTab] = useState<PlayerTab>(() => {
    const tab = localStorage.getItem(viewKey);
    return tab === 'stage' || tab === 'badges' ? tab : 'map';
  });
  const [selectedStageId, setSelectedStageId] = useState(() => localStorage.getItem(`${viewKey}:stage`));
  useEffect(() => {
    try {
      localStorage.setItem(viewKey, activeTab);
      if (selectedStageId) localStorage.setItem(`${viewKey}:stage`, selectedStageId);
    } catch { return; }
  }, [activeTab, selectedStageId, viewKey]);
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

  const remainingSec = useRoomSeconds(state.room, nowMs);
  const ended = isEnded(state.room);
  const previous = useRef(state);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (ended || state.room.status !== 'PLAYING') return;
    const opened = state.stages.filter(stage => stage.status === 'AVAILABLE' && before.stages.some(old => old.id === stage.id && old.status === 'LOCKED'));
    if (opened.length) setUnlocked(opened.map(stage => stage.id));
    if (state.isCompleted && !before.isCompleted) chime('finish');
    else if (state.clearedCount > before.clearedCount) chime('correct');
    else if (opened.length) chime('unlock');
    if (state.clearedCount > before.clearedCount) window.scrollTo?.(0, 0);
  }, [state, ended]);
  useEffect(() => { window.scrollTo?.(0, 0); }, [activeTab, ended]);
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
  const nextStage = teamStage ?? state.stages.find(stage => ['SOLVING', 'NAVIGATING'].includes(stage.status))
    ?? state.stages.find(stage => stage.status === 'AVAILABLE');
  useEffect(() => {
    if (activeStage?.status !== 'NAVIGATING') setQrOpen(false);
    if (activeStage?.status === 'AVAILABLE' || activeStage?.status === 'LOCKED') {
      setActiveTab(current => current === 'stage' ? 'map' : current);
    }
    setHintConfirm(null);
    setFeedback(null);
  }, [activeStage?.id, activeStage?.status]);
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

  const handleSelectStage = (stage: PlayerSafeStageView, transition: Promise<void>) => run(async () => {
    if (!dispatch || stage.status === 'LOCKED') return;
    if (stage.status !== 'CLEARED') await dispatch({ type: 'select', stageId: stage.id });
    await transition;
    setUnlocked([]);
    setSelectedStageId(stage.id);
    setAnswerText('');
    setSelectedChoices([]);
    setArrivalCode('');
    setFeedback(null);
    setActiveTab('stage');
    window.scrollTo?.(0, 0);
  });

  const leaveRoom = () => {
    const message = ended ? '確定離開本場成績頁？本場已結束，不能繼續作答。'
      : `離開房間 ${state.room.roomCode}？進度會保留。遊戲結束前，可在此裝置按「回到遊戲」或掃房間 QR Code 接續。換裝置需主持人核准。`;
    if (!confirm(message)) return;
    if (ended) clearPlayerSession(session);
    navigate('/', { replace: true });
  };

  const assistance = activeStage?.helpRequested ? <p role="status">已通知主持人，請在現場等候解鎖。解鎖後會自動顯示題目。</p> : (
    <button type="button" className="btn-outline w-full" disabled={pending} onClick={() => run(async () => {
      setQrOpen(false);
      if (navigator.onLine === false) throw new Error('目前離線，無法送出通知。請直接向主持人出示此關畫面。');
      await refresh();
      await backend.requestArrivalHelp(session, activeStage.id);
      setFeedback({ kind: 'ok', text: '已送出解鎖請求。' });
      await refresh();
    })}>無法掃描？請主持人協助解鎖</button>
  );

  const handleVerifyArrival = (proof: { qrToken?: string; locationCode?: string; selfConfirm?: boolean }) => run(async () => {
    if (!dispatch || !activeStage) return;
    const res = await dispatch({ type: 'arrive', stageId: activeStage.id, proof });
    setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
  });

  const handleSubmitAnswer = () => run(async () => {
    if (!dispatch || !activeStage || cooldownRemainingSec > 0) return;
    const payload = activeStage.questionType === 'PASSWORD' ? answerText : selectedChoices;
    const res = await dispatch({ type: 'answer', stageId: activeStage.id, submitted: payload });
    setAttempt(value => value + 1);
    if (!res.ok) chime('wrong');
    setFeedback(res.ok ? { kind: 'ok', text: '答對了！正在確認本關得分…' } : { kind: 'err', text: res.message });
    if (res.ok) {
      setAnswerText('');
      setSelectedChoices([]);
    }
  });

  const handleUnlockHint = () => run(async () => {
    if (!dispatch || !hintConfirm || !activeStage) return;
    const res = await dispatch({ type: 'hint', stageId: activeStage.id, hintId: hintConfirm.id, kind: hintConfirm.kind });
    if (res.ok) chime('unlock');
    setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
    setHintConfirm(null);
  });

  if (ended || state.isCompleted) {
    return <main className="atlas-page results-page">
      {syncWarning}
      {!ended && broadcast}
      <Report state={state} seconds={remainingSec} settlement={settlement} leave={leaveRoom} />
    </main>;
  }

  if (timedOut) {
    return (
      <main className="atlas-page flex items-center justify-center p-6">
        <section className="surface-panel max-w-md p-6 flex flex-col gap-4 text-center" role="status">
          {syncWarning}
          {broadcast}
          <Clock className="mx-auto text-[var(--primary)]" size={36} />
          <h1 className="text-2xl font-bold">遊戲時間已到</h1>
          <p className="whitespace-pre-wrap">{state.room.outroTimeoutContent}</p>
          <p>總積分：{state.totalScore} 分｜徽章 {state.clearedCount} / {state.totalRequired}</p>
          {myRank > 0 && <p>目前排名：第 {myRank} 名</p>}
          <p className="text-sm text-[var(--ink-muted)]">若主持人加時，將自動回到遊戲。</p>
          <button type="button" className="btn-outline" onClick={leaveRoom}>離開房間</button>
        </section>
      </main>
    );
  }

  if (state.room.status === 'WAITING') {
    const teammates = new Set(state.player.teamName ? state.player.teamMembers : []);
    teammates.delete(state.player.displayName);
    const roster = new Set(state.joinedNames ?? state.leaderboard.flatMap(entry => entry.memberNames));
    roster.add(state.player.displayName);
    for (const name of teammates) roster.add(name);
    const others = [...roster].filter(name => name !== state.player.displayName && !teammates.has(name));
    return (
      <div className="atlas-page flex flex-col items-center justify-center px-4 py-10">
        <div className="lobby surface-panel max-w-[460px] w-full p-6 flex flex-col gap-5 text-center">
          {syncWarning}
          {broadcast}
          <WindRose/>
          <div>
            <h1 className="text-2xl font-bold">{state.room.title}</h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              房間代碼 <span className="font-mono-code font-bold text-[var(--ink)]">{state.room.roomCode}</span>
            </p>
          </div>
          <div className="squad-flag">
            <Flag size={24}/>
            <p className="font-semibold">
              {state.player.teamName ? `${state.player.teamName}｜${state.player.displayName}` : state.player.displayName}
            </p>
            {state.player.teamName && teammates.size > 0 && <p>隊友：{[...teammates].join('、')}</p>}
          </div>
          <p role="status">等待主持人開始，屆時會自動出發。</p>
          <section className="text-left grid gap-2 border-y border-[var(--border)] py-3">
            <h2 className="font-bold">{state.room.playMode === 'TEAM' ? '團隊賽' : '個人賽'} · 共 {state.totalRequired} 關 · 限時 {formatDurationMs(state.room.timeLimitSec * 1000)}</h2>
            <GameRules state={state}/>
          </section>
          <p className="text-sm text-left">已加入 {roster.size} 人{others.length > 0 && ` · 其他玩家：${others.join('、')}`}</p>
          <SoundButton />
          <button
            type="button"
            className="btn-outline"
            onClick={leaveRoom}
          >
            離開房間
          </button>
        </div>
      </div>
    );
  }

  const answering = activeTab === 'stage' && activeStage?.status === 'SOLVING' && state.room.status === 'PLAYING';
  const answerDisabled = pending || cooldownRemainingSec > 0;
  return (
    <div className="player-shell min-h-dvh flex flex-col" style={{ paddingBottom: keyboardInset }}>
      <StarPool count={state.clearedCount}/>
      <header className="player-hud sticky top-0 z-30">
        {state.room.status !== 'PAUSED' && syncWarning}
        <div className="hud-row">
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
            <Award size={16} className="hidden min-[481px]:block text-[var(--primary)]" />
            <span>
              徽章 {state.clearedCount}/{state.totalRequired}
            </span>
          </div>
          <SoundButton compact />
          <button
            type="button"
            aria-label="離開房間"
            className="inline-flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
            onClick={leaveRoom}
          >
            <LogOut size={17} /><span>離開</span>
          </button>
        </div>
      </header>
      {state.room.status !== 'PAUSED' && broadcast}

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

      <main className="player-content flex-1 w-full mx-auto px-4 py-5 flex flex-col gap-5">
        {activeTab !== 'stage' && feedback?.kind === 'err' && (
          <p role="alert" className="p-3 text-sm text-[var(--danger)] bg-[var(--danger-bg)]">{feedback.text}</p>
        )}
        {activeTab === 'map' && (
          <section className="map-section flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-xl font-bold">{state.room.title}</h1>
                <p className="text-sm text-[var(--ink-muted)]">
                  {state.player.teamName ? `${state.player.teamName}（${state.player.teamMembers.join('、')}）` : state.player.displayName}
                </p>
              </div>
            </div>

            <div className="map-rules"><GameRules state={state}/></div>
            {teamStage && <p role="status" className="text-sm text-[var(--ink-muted)]">
              本場不可分頭挑戰，請與隊友一起完成「{teamStage.title}」。
            </p>}
            <ExpeditionMap state={state} teamBusy={Boolean(teamStage)} pending={pending} unlocked={unlocked} onSelect={handleSelectStage}/>
          </section>
        )}

        {activeTab === 'stage' && activeStage && (
          <section className="stage-page flex flex-col gap-5">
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

            {activeStage.status === 'CLEARED' ? (
              <>
                <StageReward stage={activeStage} state={state} connection={settlement?.connection} />
                {nextStage && <button className="btn-primary" type="button" disabled={pending}
                  onClick={() => handleSelectStage(nextStage, Promise.resolve())}>前往下一關：{nextStage.title}</button>}
              </>
            ) : feedback && !answering && (
              <div
                key={attempt}
                role="status"
                data-feedback={feedback.kind}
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
              <div className="puzzle-note surface-panel p-5 flex flex-col gap-4">
                <h2 className="font-bold text-base">前往目的地謎語</h2>
                <p className="text-base leading-relaxed whitespace-pre-wrap">{activeStage.routeRiddle}</p>
                {activeStage.routeRiddleImageUrl && <button type="button" className="clue-image" onClick={() => setLightbox({ src: activeStage.routeRiddleImageUrl || '', title: '地點線索' })}>
                  <img src={activeStage.routeRiddleImageUrl} alt="地點線索"/><span><ZoomIn size={16}/>放大地點線索</span>
                </button>}

                {activeStage.routeHints.map((rh) => (
                  <div key={rh.id} className="hint-strip surface-muted p-3 text-sm">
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
                    <>
                    <button type="button" className="btn-primary w-full" onClick={() => setQrOpen(true)}>
                      <QrCode size={18} />
                      掃描現場關卡 QR Code 解鎖題目
                    </button>
                    {assistance}
                    </>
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
                <div className="puzzle-note surface-panel p-5 flex flex-col gap-4">
                  <h2 className="font-bold text-base">現場線索與題目</h2>
                  <p className="text-base leading-relaxed whitespace-pre-wrap">{activeStage.questionContent}</p>

                  {activeStage.mediaAttachments.map((att) =>
                    att.type === 'image' ? (
                      <button key={att.id} type="button" className="clue-image" onClick={() => setLightbox({ src: att.url, title: att.title })}>
                        <img src={att.url} alt={att.title} />
                        <span><ZoomIn size={16}/>點擊放大線索圖</span>
                      </button>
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

                {activeStage.status === 'SOLVING' && activeStage.questionType !== 'PASSWORD' && (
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
                          aria-pressed={checked}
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

                {/* 漸進提示區 */}
                {activeStage.puzzleHints.length > 0 && activeStage.status === 'SOLVING' && <details key={activeStage.id} className="puzzle-hints">
                  <summary>
                    <span className="font-bold text-base inline-flex items-center gap-1.5">
                      <Lightbulb size={18} className="text-[var(--primary)]" />
                      解題提示
                    </span>
                    <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                      已開啟 {activeStage.puzzleHints.filter((h) => h.unlocked).length} / {activeStage.puzzleHints.length}
                    </span>
                    <ChevronDown size={18}/>
                  </summary>
                  {activeStage.puzzleHints.map((hint, index) => {
                    const title = hint.unlocked && hint.title ? hint.title : `提示 ${index + 1}`;
                    const waitSec =
                      !hint.unlocked && activeStage.arrivedAt && hint.unlockDelaySec > 0
                        ? Math.max(0, Math.ceil((new Date(activeStage.arrivedAt).getTime() + hint.unlockDelaySec * 1000 - nowMs) / 1000))
                        : 0;
                    return (
                      <div key={hint.id} className="hint-strip p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">
                            {title}（{hint.penaltyPoints > 0 ? `-${hint.penaltyPoints} 分` : '免費'}）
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
                                setHintConfirm({ id: hint.id, title, penalty: hint.penaltyPoints, kind: 'puzzle' })
                              }
                            >
                              開啟提示
                            </button>
                          )}
                        </div>
                        {hint.unlocked && <p className="mt-2 text-sm text-[var(--ink)]">{hint.content}</p>}
                        {hint.unlocked && hint.imageUrl && <button type="button" className="clue-image" onClick={() => setLightbox({ src: hint.imageUrl || '', title: hint.title })}>
                          <img src={hint.imageUrl} alt={hint.title}/><span><ZoomIn size={16}/>放大提示圖片</span>
                        </button>}
                      </div>
                    );
                  })}
                </details>}
                {answering && <p className="text-sm text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
                  <ShieldAlert size={16} />
                  連續答錯 {state.room.antiCheatConfig.cooldownThreshold} 次將冷卻 {state.room.antiCheatConfig.cooldownSeconds} 秒
                </p>}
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

      <div className="player-dock" style={{ bottom: keyboardInset }}>
        {answering && <div className="answer-bar">
          {feedback && <p role="status" key={attempt} data-feedback={feedback.kind}>{feedback.text}</p>}
          {activeStage.questionType === 'PASSWORD' ? (
            <CharacterSlotInput
              id="puzzle-answer-input"
              compact
              label="輸入通關答案"
              value={answerText}
              onChange={setAnswerText}
              slotCount={activeStage.answerSlotCount}
              mode={activeStage.answerInputMode}
              allowOverflow={activeStage.allowAnswerOverflow}
              disabled={answerDisabled}
              onEnter={handleSubmitAnswer}
            />
          ) : <span className="text-sm" role="status">已選 {selectedChoices.length} 項</span>}
          <button type="button" className="btn-primary" disabled={answerDisabled} onClick={handleSubmitAnswer}>
            {pending ? '提交中…' : cooldownRemainingSec > 0 ? `冷卻 ${cooldownRemainingSec}s` : <>提交答案<span className="sr-only">驗證</span></>}
          </button>
        </div>}
        <nav hidden={answering && keyboardInset > 0} className="player-nav bg-[var(--surface)] border-t border-[var(--border)]">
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
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    if (item.id === 'stage' && activeStage?.status === 'AVAILABLE') void handleSelectStage(teamStage ?? activeStage, Promise.resolve());
                    else if (item.id === 'stage' && activeStage?.status === 'LOCKED') setActiveTab('map');
                    else setActiveTab(item.id);
                  }}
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
      </div>

      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onScan={(text) => handleVerifyArrival({ qrToken: text })}
        title="掃描現場關卡 QR Code"
        assistance={assistance}
        manualHint={
          activeStage?.id === 'st_library'
            ? '示範模式提示：可輸入 qr_lib_demo_03 測試掃碼通過。'
            : '只有拿到現場代碼時才需輸入；沒有代碼請按上方按鈕通知主持人。'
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
              {hintConfirm.penalty > 0 ? ` 開啟後本關將扣除 ${hintConfirm.penalty} 分${state.room.playMode === 'TEAM' ? '（全隊只扣一次）' : ''}。` : ' 此提示免費。'}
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
