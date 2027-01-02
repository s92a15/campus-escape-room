import { Reading, ReadingName, ReadingTitle, useReading, ZhuyinButton } from '../../components/ui/Reading';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  ChevronsDown,
  Clock,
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
import { formatDurationMs, remainingBroadcastMs } from '../../lib/gameLogic';
import { isEnded, useRoomSeconds } from '../../components/ui/RoomCountdown';
import { chime, SoundButton, WindRose } from '../../components/ui/Adventure';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { GameBackdrop } from './GameBackdrop';
import { Report, StageReward, StarPool } from './Rewards';
import { PlayerDisclosure } from './PlayerDisclosure';
import { stageHeading } from './stageTitle';
import { FittedStageTitle } from './FittedStageTitle';
import { ExpeditionMap } from './map/ExpeditionMap';
import './player.css';
import { applyTheme } from '../../themes/themes';
import type { PlayerSafeStageView, PlayerSessionState } from '../../types/domain';
import { clearPlayerSession, loadPlayerSession } from './playerSession';
import { useKeyboardViewport } from './useKeyboardViewport';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { answerLabel, CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { ImageLightbox } from '../../components/ui/ImageLightbox';
import { AudioCluePlayer } from '../../components/ui/AudioCluePlayer';
import { ModalDialog } from '../../components/ui/ModalDialog';

type PlayerTab = 'map' | 'stage' | 'badges';

function useHelpCancellation(stage: PlayerSafeStageView | undefined) {
  const stageId = stage?.status === 'NAVIGATING' && stage.arrivalMode === 'QR_CODE' ? stage.id : null;
  const requested = !!stage?.helpRequested;
  const [lastRequestStageId, setLastRequestStageId] = useState<string | null>(null);
  const cancelled = stageId !== null && stageId === lastRequestStageId && !requested;
  useEffect(() => {
    if (!cancelled) {
      setLastRequestStageId(requested ? stageId : null);
      return;
    }
    const timer = setTimeout(() => setLastRequestStageId(null), 4000);
    return () => clearTimeout(timer);
  }, [stageId, requested, cancelled]);
  return cancelled;
}

function ScrollCue({ content }: { content: RefObject<HTMLElement | null> }) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const panel = content.current;
    if (!panel || typeof ResizeObserver === 'undefined') return;
    const update = () => setMore(panel.scrollHeight - panel.clientHeight - panel.scrollTop > 2);
    const resize = new ResizeObserver(update);
    resize.observe(panel);
    for (const child of panel.children) resize.observe(child);
    panel.addEventListener('scroll', update, { passive: true });
    return () => {
      resize.disconnect();
      panel.removeEventListener('scroll', update);
    };
  }, [content]);
  return more ? <span className="player-scroll-cue" aria-hidden="true"><ChevronsDown size={20}/></span> : null;
}

function GameRules({ state }: { state: PlayerSessionState }) {
  const { room, stages } = state;
  const hasFirst = stages.some(stage => stage.firstBloodBonus > 0);
  return <details className="game-rules text-sm text-left">
    <summary><Reading>{room.orderMode === 'FREE' ? '自由選關' : '依序闖關'} · 計分規則</Reading></summary>
    <p><Reading>答對得本關基礎分。</Reading></p>
    {room.hasFinalStage && <p><Reading>集滿徽章，開啟最終關。</Reading></p>}
    {hasFirst && <p><Reading>每關最先答對有首通獎勵。</Reading></p>}
    {stages.some(stage => [...stage.puzzleHints, ...stage.routeHints].some(hint => hint.penaltyPoints > 0)) && <p><Reading>提示按標示扣分。</Reading></p>}
    {room.scoringConfig.completionBonus > 0 && <p><Reading>全部過關加 {room.scoringConfig.completionBonus} 分。</Reading></p>}
  </details>;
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
        <Reading>正在載入冒險進度…</Reading>
      </div>
    );
  }

  const { connection, state } = game;
  const Icon = connection === 'offline' ? CloudOff : CloudUpload;
  const labels = { offline: '離線 · 已存本機', sending: '同步中', pending: '已存本機 · 等待同步', limited: '儲存空間不足 · 請保持連線', preparing: '準備離線資料 · 請保持連線', closed: '徽章已存 · 分數以主持台為準' };
  const manual = state.leaderboard.find(entry => entry.participantId === state.participantId)?.scoreAdjustment ?? 0;
  const syncWarning = (connection !== 'synced' || manual !== 0) && <div role="status" className="sync-chip">
    {connection !== 'synced' && <><Icon size={14}/><Reading>{labels[connection]}</Reading></>}
    {manual !== 0 && <span><Reading>主持人調分 {manual > 0 ? '+' : ''}{manual}</Reading></span>}
  </div>;
  return <>
    <StarPool count={state.clearedCount}/>
    <PlayerGame state={state} session={session} nowMs={nowMs} refresh={refresh} syncWarning={syncWarning} dispatch={sync.current.dispatch} settlement={game} />
  </>;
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
  const reading = useReading();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const navigate = useNavigate();
  const keyboardViewport = useKeyboardViewport();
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
  const [qrMode, setQrMode] = useState<'camera' | 'manual' | null>(null);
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
  }, [state, ended]);
  const timedOut = !state.isCompleted && Boolean(state.room.startedAt) && remainingSec === 0;
  useEffect(() => {
    if (timedOut || state.room.status !== 'PLAYING') {
      setHintConfirm(null);
      setQrMode(null);
      setLightbox(null);
    }
  }, [timedOut, state.room.status]);
  const sequential = state.room.orderMode === 'SEQUENTIAL';
  const inProgress = state.stages.find(stage => stage.status === 'SOLVING' || stage.status === 'NAVIGATING');
  const teamStage = state.room.playMode === 'TEAM' && !state.room.allowSplitTeam ? inProgress : undefined;
  const nextStage = inProgress ?? state.stages.find(stage => stage.status === 'AVAILABLE');
  const activeStage = state.stages.find(stage => stage.id === selectedStageId) ?? teamStage
    ?? state.stages.find(stage => stage.status === 'SOLVING') ?? state.stages[0];
  const mapStages = sequential ? state.stages.filter(stage => stage.status === 'CLEARED' || stage === nextStage) : state.stages;
  const content = useRef<HTMLElement>(null);
  const codeKeyboardOpen = activeStage?.arrivalMode === 'LOCATION_CODE' && activeStage.status === 'NAVIGATING' && !!keyboardViewport;
  useLayoutEffect(() => {
    content.current?.scrollTo?.(0, 0);
  }, [activeTab, activeStage?.id, activeStage?.status, codeKeyboardOpen]);
  useLayoutEffect(() => {
    setAnswerText('');
    setSelectedChoices([]);
    setArrivalCode('');
    setQrMode(null);
  }, [activeTab, activeStage?.id, activeStage?.status]);
  useLayoutEffect(() => {
    if (activeStage?.status === 'AVAILABLE' || activeStage?.status === 'LOCKED') {
      setActiveTab(current => current === 'stage' ? 'map' : current);
    }
    setHintConfirm(null);
    setFeedback(null);
  }, [activeStage?.id, activeStage?.status]);
  const myRank = state.leaderboard.findIndex(entry => entry.participantId === state.participantId) + 1;
  const latestBroadcast = state.broadcasts[0];
  const remainingNoticeMs = latestBroadcast ? remainingBroadcastMs(latestBroadcast, nowMs) : 0;
  const showBroadcast = latestBroadcast && latestBroadcast.id !== dismissedBroadcastId && remainingNoticeMs > 0;
  useEffect(() => {
    if (!showBroadcast || state.room.status === 'PLAYING') return;
    const timer = setTimeout(() => setDismissedBroadcastId(latestBroadcast.id), remainingNoticeMs);
    return () => clearTimeout(timer);
  }, [latestBroadcast?.id, remainingNoticeMs, showBroadcast, state.room.status]);
  const broadcast = showBroadcast && (
    <div key={latestBroadcast.id} className="player-broadcast bg-[var(--warning-bg)] border-t border-[var(--border)]">
      <div className="max-w-2xl mx-auto flex items-center gap-2 text-[var(--warning)]">
        <Megaphone size={18} className="shrink-0" />
        <p role="status" className="font-medium"><Reading>廣播：{latestBroadcast.content}</Reading></p>
        <button
          type="button"
          aria-label="關閉廣播通知"
          className="inline-flex items-center justify-center cursor-pointer shrink-0"
          onClick={() => setDismissedBroadcastId(latestBroadcast.id)}
        >
          <X size={20} />
        </button>
      </div>
    </div>
  );

  const cooldownRemainingSec =
    activeStage?.cooldownUntil ? Math.max(0, Math.ceil((new Date(activeStage.cooldownUntil).getTime() - nowMs) / 1000)) : 0;
  const coolingDown = cooldownRemainingSec > 0;
  useEffect(() => {
    if (activeStage?.cooldownUntil && !coolingDown) {
      setFeedback(current => current?.kind === 'err' ? null : current);
    }
  }, [activeStage?.cooldownUntil, coolingDown]);

  const handleSelectStage = (stage: PlayerSafeStageView, transition: Promise<void>) => run(async () => {
    if (!dispatch || stage.status === 'LOCKED') return;
    if (stage.status !== 'CLEARED') await dispatch({ type: 'select', stageId: stage.id });
    await transition;
    setUnlocked([]);
    setSelectedStageId(stage.id);
    setFeedback(null);
    setActiveTab('stage');
  });

  const leaveMessage = ended ? '遊戲已結束。離開成績頁？'
    : `離開房間 ${state.room.roomCode}？進度會保留，換裝置需主持人核准。`;
  const leave = () => {
    if (ended) clearPlayerSession(session);
    navigate('/', { replace: true });
  };
  const leaveRoom = () => {
    if (reading) setConfirmLeave(true);
    else if (confirm(leaveMessage)) leave();
  };
  const leaveDialog = confirmLeave && <ModalDialog open title="離開房間" onClose={() => setConfirmLeave(false)}>
    <p><Reading>{leaveMessage}</Reading></p>
    <div className="flex justify-end gap-2 mt-4">
      <button type="button" className="btn-outline" onClick={() => setConfirmLeave(false)}><Reading>取消</Reading></button>
      <button type="button" className="btn-primary" onClick={leave}><Reading>確定離開</Reading></button>
    </div>
  </ModalDialog>;

  const helpNotice = useHelpCancellation(activeStage) && (
    <p role="status" className="bg-[var(--surface-muted)] px-3 py-2 text-center text-sm font-medium">
      <Reading>{state.room.status === 'PAUSED'
        ? '主持人已取消協助請求，遊戲繼續後可重新申請。'
        : '主持人已取消協助請求，可重新申請。'}</Reading>
    </p>
  );
  const assistance = activeStage?.helpRequested ? <p role="status"><Reading>已通知主持人，請在原地等候。</Reading></p> : (
    <button type="button" className="btn-outline w-full" disabled={pending} onClick={() => run(async () => {
      setQrMode(null);
      if (navigator.onLine === false) throw new Error('目前離線，無法送出通知。請直接向主持人出示此關畫面。');
      await refresh();
      await backend.requestArrivalHelp(session, activeStage.id);
      setFeedback(null);
      await refresh();
    })}><Reading>請主持人協助解鎖</Reading></button>
  );

  const handleVerifyArrival = (proof: { qrToken?: string; locationCode?: string; selfConfirm?: boolean }) => run(async () => {
    if (!dispatch || !activeStage) return;
    const res = await dispatch({ type: 'arrive', stageId: activeStage.id, proof });
    setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
  });

  const submitted = activeStage?.questionType === 'PASSWORD' ? answerText : selectedChoices;
  const hasAnswer = typeof submitted === 'string' ? Boolean(submitted.trim()) : submitted.length > 0;
  const handleSubmitAnswer = () => run(async () => {
    if (!dispatch || !activeStage || coolingDown || !hasAnswer) return;
    const res = await dispatch({ type: 'answer', stageId: activeStage.id, submitted });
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
      <GameBackdrop theme={state.room.themeId} />
      {leaveDialog}
      {syncWarning}
      <Report state={state} seconds={remainingSec} settlement={settlement} leave={leaveRoom} />
    </main>;
  }

  if (timedOut) {
    return (
      <main className="atlas-page timeout-page flex items-center justify-center p-6">
        <GameBackdrop theme={state.room.themeId} />
        {leaveDialog}
        <section className="surface-panel max-w-md p-6 flex flex-col gap-4 text-center" role="status">
          {syncWarning}
          <div className="flex items-center justify-between"><Clock className="text-[var(--primary)]" size={36} /><FullscreenButton /></div>
          <h1 className="text-2xl font-bold"><Reading>遊戲時間已到</Reading></h1>
          {state.room.outroTimeoutContent && <p className="ending-story whitespace-pre-wrap"><Reading>{state.room.outroTimeoutContent}</Reading></p>}
          <p><Reading>總積分：{state.totalScore} 分｜徽章 {state.clearedCount} / {state.totalRequired}</Reading></p>
          {myRank > 0 && <p><Reading>目前排名：第 {myRank} 名</Reading></p>}
          <p className="text-sm text-[var(--ink-muted)]"><Reading>加時後自動繼續。</Reading></p>
          <ZhuyinButton />
          <button type="button" className="btn-outline" onClick={leaveRoom}><Reading>離開房間</Reading></button>
        </section>
      </main>
    );
  }

  if (state.room.status === 'WAITING') {
    const ownTeam = state.leaderboard.find(entry => entry.participantId === state.player.teamId);
    const teammates = new Set([...state.player.teamMembers, ...(ownTeam?.memberNames ?? [])]);
    teammates.delete(state.player.displayName);
    const roster = new Set([...(state.joinedNames ?? []), ...state.leaderboard.flatMap(entry => entry.memberNames)]);
    roster.add(state.player.displayName);
    for (const name of teammates) roster.add(name);
    const otherTeams = state.room.playMode === 'TEAM'
      ? state.leaderboard.filter(entry => entry.participantId !== state.player.teamId && entry.memberNames.length)
      : [];
    const grouped = new Set(otherTeams.flatMap(entry => entry.memberNames));
    const ownNames = [state.player.displayName, ...teammates];
    if (state.player.teamName) for (const name of ownNames) grouped.add(name);
    const others = [...roster].filter(name => !grouped.has(name));
    return (
      <div className="atlas-page lobby-page flex flex-col items-center justify-center px-4 py-10">
        <GameBackdrop theme={state.room.themeId} />
        {leaveDialog}
        <div className="lobby surface-panel max-w-[460px] w-full p-6 flex flex-col gap-5 text-center">
          {syncWarning}
          {broadcast}
          <WindRose/>
          <div>
            <h1 className="text-2xl font-bold"><ReadingTitle>{state.room.title}</ReadingTitle></h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              <Reading>房間代碼</Reading> <span className="font-mono-code font-bold text-[var(--ink)]">{state.room.roomCode}</span>
            </p>
          </div>
          <div className="squad-flag">
            <Flag size={24}/>
            <p className="font-semibold">
              <ReadingName>{state.player.teamName ? `${state.player.teamName}｜${state.player.displayName}` : state.player.displayName}</ReadingName>
            </p>
            {state.player.teamName && teammates.size > 0 && <p><Reading>隊友：</Reading><ReadingName>{[...teammates].join('、')}</ReadingName></p>}
          </div>
          <strong role="status"><Reading>等待主持人開始</Reading></strong>
          <section className="text-left grid gap-2 border-y border-[var(--border)] py-3">
            <h2 className="font-bold"><Reading>{state.room.playMode === 'TEAM' ? '團隊賽' : '個人賽'} · 共 {state.totalRequired} 關 · 限時 {formatDurationMs(state.room.timeLimitSec * 1000)}</Reading></h2>
            <GameRules state={state}/>
          </section>
          <details className="lobby-roster text-sm text-left">
            <summary><Reading>已加入 {roster.size} 人 · 玩家名單</Reading></summary>
            {state.player.teamName && <p><strong><ReadingName>{state.player.teamName}</ReadingName>：</strong><ReadingName>{ownNames.join('、')}</ReadingName></p>}
            {otherTeams.map(team => <p key={team.participantId}><strong><ReadingName>{team.name}</ReadingName>：</strong><ReadingName>{team.memberNames.join('、')}</ReadingName></p>)}
            {others.length > 0 && <p><Reading>{state.room.playMode === 'TEAM' ? '尚未分隊' : '個人賽'}：</Reading><ReadingName>{others.join('、')}</ReadingName></p>}
          </details>
          <div className="lobby-tools flex justify-center gap-1.5"><SoundButton /><ZhuyinButton /><FullscreenButton /></div>
          <button
            type="button"
            className="btn-outline"
            onClick={leaveRoom}
          >
            <Reading>離開房間</Reading>
          </button>
        </div>
      </div>
    );
  }

  if (state.room.status === 'PAUSED') {
    return <main className="atlas-page fixed inset-0 overflow-auto grid place-items-center p-5">
      {leaveDialog}
      <section className="surface-panel max-w-sm w-full p-6 text-center grid justify-items-center gap-3" role="status">
        <PauseCircle size={40} className="text-[var(--primary)]" />
        <h1 className="text-xl font-bold"><Reading>遊戲已暫停</Reading></h1>
        <strong className="font-mono-code text-2xl">{formatDurationMs(remainingSec * 1000)}</strong>
        {syncWarning}
        {broadcast}
        {helpNotice}
        <p><Reading>等待主持人繼續</Reading></p>
        <div className="flex items-center gap-2"><ZhuyinButton /><FullscreenButton compact /></div>
        <button type="button" className="entry-link" onClick={leaveRoom}><Reading>離開房間</Reading></button>
      </section>
    </main>;
  }

  const answering = activeTab === 'stage' && activeStage?.status === 'SOLVING' && state.room.status === 'PLAYING';
  const answerDisabled = pending || coolingDown;
  return (
    <div className="player-shell flex flex-col" style={keyboardViewport}>
      <GameBackdrop theme={state.room.themeId} flat={activeTab === 'map'} />
      {leaveDialog}
      <header className="player-hud sticky top-0 z-30">
        {syncWarning}
        <div className="hud-row">
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock size={16} className="text-[var(--primary)] shrink-0" />
            <span className="font-mono-code font-bold text-base">
              {formatDurationMs(remainingSec * 1000)}
            </span>
            {settlement?.connection === 'synced' && <span role="status" title="已同步" className="inline-flex shrink-0 text-[var(--success)]">
              <CheckCheck size={16} aria-hidden="true"/><span className="sr-only">已同步</span>
            </span>}
          </div>
          <div className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
            <Sparkles size={15} className="text-[var(--secondary)]" />
            <span><Reading>{state.totalScore} 分</Reading></span>
          </div>
          <SoundButton compact />
          <ZhuyinButton compact />
          <FullscreenButton compact />
          <button
            type="button"
            aria-label="離開房間"
            className="inline-flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
            onClick={leaveRoom}
          >
            <LogOut size={17} /><span><Reading>離開</Reading></span>
          </button>
        </div>
      </header>
      {broadcast}
      {!qrMode && helpNotice}

      <main ref={content} className="player-content flex-1 w-full mx-auto px-4 py-5 flex flex-col gap-5">
        {activeTab !== 'stage' && feedback?.kind === 'err' && (
          <p role="alert" className="p-3 text-sm text-[var(--danger)] bg-[var(--danger-bg)]"><Reading>{feedback.text}</Reading></p>
        )}
        {activeTab === 'map' && (
          <section className="map-section flex flex-col gap-4">
            <div className="map-heading flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h1 className="text-xl font-bold"><ReadingTitle>{state.room.title}</ReadingTitle></h1>
              <p className="text-sm text-[var(--ink-muted)]">
                <ReadingName>{state.player.teamName || state.player.displayName}</ReadingName>
              </p>
            </div>

            <div className="map-rules">
              <GameRules state={state}/>
              {state.room.introContent && <details className="map-intro">
                <summary><Reading>故事開場</Reading></summary>
                {state.room.introTitle && <strong><ReadingTitle>{state.room.introTitle}</ReadingTitle></strong>}
                <p className="whitespace-pre-wrap"><Reading>{state.room.introContent}</Reading></p>
              </details>}
            </div>
            {teamStage && <p role="status" className="text-sm text-[var(--ink-muted)]">
              <Reading>不可分頭 · 全隊挑戰第 {teamStage.orderIndex + 1} 關</Reading>
            </p>}
            <ExpeditionMap room={state.room} stages={mapStages} totalStages={state.stages.length} teamBusy={Boolean(teamStage)} pending={pending} unlocked={unlocked} onSelect={handleSelectStage}/>
          </section>
        )}

        {activeTab === 'stage' && activeStage && (
          <section className="stage-page flex flex-col gap-5">
            <h1 className="text-xl font-bold">
              <FittedStageTitle>{stageHeading(activeStage, activeStage.isFinalStage ? '最終關' : undefined)}</FittedStageTitle>
            </h1>

            {activeStage.status === 'CLEARED' ? (
              <>
                <StageReward stage={activeStage} state={state} connection={settlement?.connection} />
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
                <Reading>{feedback.text}</Reading>
              </div>
            )}

            {/* 前往階段 */}
            {activeStage.status === 'NAVIGATING' && (
              <div className="puzzle-note surface-panel p-5 flex flex-col gap-4">
                <h2 className="font-bold text-base"><Reading>地點線索</Reading></h2>
                <p className="text-base leading-relaxed whitespace-pre-wrap"><Reading>{activeStage.routeRiddle}</Reading></p>
                {activeStage.routeRiddleImageUrl && <button type="button" className="clue-image" onClick={() => setLightbox({ src: activeStage.routeRiddleImageUrl || '', title: '地點線索' })}>
                  <img src={activeStage.routeRiddleImageUrl} alt="地點線索"/><span><ZoomIn size={16}/><Reading>放大地點線索</Reading></span>
                </button>}

                {activeStage.routeHints.map((rh) => (
                  <div key={rh.id} className="hint-strip surface-muted p-3 text-sm">
                    {rh.unlocked ? (
                      <p><Reading>{rh.content}</Reading></p>
                    ) : (
                      <button
                        type="button"
                        className="text-[var(--primary)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        onClick={() =>
                          setHintConfirm({ id: rh.id, title: '地點提示', penalty: rh.penaltyPoints, kind: 'route' })
                        }
                      >
                        <Lightbulb size={16} />
                        <Reading>查看地點提示（{rh.penaltyPoints > 0 ? `扣 ${rh.penaltyPoints} 分` : '免費'}）</Reading>
                      </button>
                    )}
                  </div>
                ))}

              </div>
            )}

            {/* 解題與已通關階段 */}
            {(activeStage.status === 'SOLVING' || activeStage.status === 'CLEARED') && (
              <>
                <div className="puzzle-note surface-panel p-5 flex flex-col gap-4">
                  <h2 className="font-bold text-base"><Reading>{activeStage.status === 'CLEARED' ? '回顧題目'
                    : activeStage.questionType === 'PASSWORD' ? '解謎線索'
                    : activeStage.questionType === 'MULTI_CHOICE' ? '選出所有正確答案' : '選一個答案'}</Reading></h2>
                  <p className="text-base leading-relaxed whitespace-pre-wrap"><Reading>{activeStage.questionContent}</Reading></p>

                  {activeStage.mediaAttachments.map((att) =>
                    att.type === 'image' ? (
                      <button key={att.id} type="button" className="clue-image" onClick={() => setLightbox({ src: att.url, title: att.title })}>
                        <img src={att.url} alt={att.title} />
                        <span><ZoomIn size={16}/><Reading>放大線索圖</Reading></span>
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
                        <Reading>開啟附件：{att.title}</Reading>
                      </a>
                    )
                  )}
                </div>

                {activeStage.status === 'SOLVING' && activeStage.questionType !== 'PASSWORD' && (
                  <div className="puzzle-choices grid grid-cols-2 gap-2">
                    {activeStage.choices.map((choice) => {
                      const checked = selectedChoices.includes(choice);
                      return (
                        <button
                          key={choice}
                          type="button"
                          aria-pressed={checked}
                          data-long={Array.from(choice).length > (reading ? 6 : 12)}
                          onClick={() => {
                            if (activeStage.questionType === 'SINGLE_CHOICE') {
                              setSelectedChoices([choice]);
                            } else {
                              setSelectedChoices((prev) =>
                                prev.includes(choice) ? prev.filter((c) => c !== choice) : [...prev, choice]
                              );
                            }
                          }}
                          className={`min-h-[46px] px-2 py-1.5 rounded-[var(--radius-sm)] border text-left font-medium cursor-pointer ${
                            checked
                              ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                              : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border-strong)]'
                          }`}
                        >
                          <Reading>{choice}</Reading>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 漸進提示區 */}
                {activeStage.puzzleHints.length > 0 && activeStage.status === 'SOLVING' && <PlayerDisclosure key={activeStage.id} className="puzzle-hints" label={<>
                    <span className="font-bold text-base inline-flex items-center gap-1.5">
                      <Lightbulb size={18} className="text-[var(--primary)]" />
                      <Reading>解題提示</Reading>
                    </span>
                    <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                      <Reading>{activeStage.puzzleHints.filter((hint) => hint.unlocked).length} / {activeStage.puzzleHints.length}</Reading>
                    </span>
                  </>}>
                  {activeStage.puzzleHints.map((hint, index) => {
                    const title = hint.title.trim() || `提示 ${index + 1}`;
                    const waitSec =
                      !hint.unlocked && activeStage.arrivedAt && hint.unlockDelaySec > 0
                        ? Math.max(0, Math.ceil((new Date(activeStage.arrivedAt).getTime() + hint.unlockDelaySec * 1000 - nowMs) / 1000))
                        : 0;
                    return (
                      <div key={hint.id} className="hint-strip p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm min-w-0 wrap-anywhere">
                            <Reading>{title}（{hint.penaltyPoints > 0 ? `-${hint.penaltyPoints} 分` : '免費'}）</Reading>
                          </span>
                          {hint.unlocked ? (
                            <span className="text-xs text-[var(--success)] font-medium"><Reading>已開啟</Reading></span>
                          ) : waitSec > 0 ? (
                            <span className="text-xs font-mono-code text-[var(--ink-muted)]">
                              <Reading>尚需等待 {formatDurationMs(waitSec * 1000)}</Reading>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="text-xs font-semibold text-[var(--primary)] underline underline-offset-2 cursor-pointer"
                              onClick={() =>
                                setHintConfirm({ id: hint.id, title, penalty: hint.penaltyPoints, kind: 'puzzle' })
                              }
                            >
                              <Reading>開啟提示</Reading>
                            </button>
                          )}
                        </div>
                        {hint.unlocked && <p className="mt-2 text-sm text-[var(--ink)]"><Reading>{hint.content}</Reading></p>}
                        {hint.unlocked && hint.imageUrl && <button type="button" className="clue-image" onClick={() => setLightbox({ src: hint.imageUrl || '', title })}>
                          <img src={hint.imageUrl} alt={title}/><span><ZoomIn size={16}/><Reading>放大提示圖片</Reading></span>
                        </button>}
                      </div>
                    );
                  })}
                </PlayerDisclosure>}
                {answering && activeStage.consecutiveWrong > 0 && !activeStage.cooldownUntil && <p className="text-sm text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
                  <ShieldAlert size={16} />
                  <Reading>連續答錯 {state.room.antiCheatConfig.cooldownThreshold} 次將冷卻 {state.room.antiCheatConfig.cooldownSeconds} 秒</Reading>
                </p>}
              </>
            )}
          </section>
        )}

        {activeTab === 'badges' && (
          <section className="badge-collection flex flex-col gap-5">
            <div>
              <h1 className="text-xl font-bold"><Reading>徽章收藏牆</Reading></h1>
              <p className="text-sm text-[var(--ink-muted)] mt-0.5 tabular-nums">
                <Reading>已收集 {state.clearedCount} / {state.totalRequired} 枚 · 目前排名第{' '}
                {Math.max(1, state.leaderboard.findIndex((e) => e.participantId === state.participantId) + 1)} 名</Reading>
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {state.stages.map((s) => (
                <div key={s.id} className="surface-panel p-4 flex flex-col items-center text-center gap-2">
                  <BadgeEmblem badge={s.badgeConfig} themeId={state.room.themeId} unlocked={s.status === 'CLEARED'} size={reading ? 'sm' : 'lg'} />
                  <p className="font-bold text-sm"><Reading>{s.badgeConfig.label}</Reading></p>
                  <p className="text-xs text-[var(--ink-muted)]"><ReadingTitle>{s.title}</ReadingTitle></p>
                  {s.status === 'CLEARED' && <button type="button" className="btn-outline" disabled={pending}
                    aria-label={`回顧${stageHeading(s)}`}
                    onClick={() => handleSelectStage(s, Promise.resolve())}><Reading>回顧</Reading></button>}
                </div>
              ))}
            </div>
            <div className="surface-panel p-4 flex flex-col gap-2">
              <h2 className="font-bold text-base"><Reading>即時排行榜{myRank > 0 && `｜目前第 ${myRank} 名`}</Reading></h2>
              {state.leaderboard.slice(0, 8).map((entry, idx) => (
                <div
                  key={entry.participantId}
                  className={`flex items-center justify-between gap-2 py-2 border-b last:border-b-0 border-[var(--border)] text-sm ${
                    entry.participantId === state.participantId ? 'font-bold text-[var(--primary)]' : ''
                  }`}
                >
                  <span>
                    #{idx + 1} <ReadingName>{entry.name}</ReadingName>
                  </span>
                  <span className="tabular-nums">
                    <Reading>{entry.clearedCount}/{entry.totalRequired} 章 · {entry.totalScore} 分</Reading>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
        {activeTab === 'stage' && activeStage?.status === 'NAVIGATING' && <div className="arrival-bar">
          {activeStage.arrivalMode === 'QR_CODE' && (
            <>
            <button type="button" className="btn-primary w-full" disabled={pending} onClick={() => setQrMode('camera')}>
              <QrCode size={18} />
              <Reading>掃描關卡 QR Code</Reading>
            </button>
            <button type="button" className="btn-outline" disabled={pending} onClick={() => setQrMode('manual')}>
              <Reading>手動輸入驗證碼</Reading>
            </button>
            {assistance}
            </>
          )}
          {activeStage.arrivalMode === 'LOCATION_CODE' && (
            <div className="flex flex-col gap-3">
              <CharacterSlotInput
                key={activeStage.id}
                id="arrival-code-input"
                compact
                label="輸入現場地點暗號"
                value={arrivalCode}
                onChange={setArrivalCode}
                slotCount={activeStage.arrivalSlotCount ?? 4}
                mode={activeStage.arrivalInputMode}
                uppercase
                placeholder="輸入現場地點暗號"
                onEnter={() => { if (!pending && arrivalCode.trim()) void handleVerifyArrival({ locationCode: arrivalCode }); }}
              />
              <button
                type="button"
                className="btn-primary w-full"
                disabled={pending || !arrivalCode.trim() || state.room.status !== 'PLAYING'}
                onClick={() => handleVerifyArrival({ locationCode: arrivalCode })}
              >
                <Reading>送出暗號</Reading>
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
              <Reading>我到了，開始解謎</Reading>
            </button>
          )}
        </div>}
        {activeTab === 'stage' && activeStage?.status === 'CLEARED' && <div className="arrival-bar">
          <button className="btn-primary" type="button" disabled={pending}
            onClick={() => setActiveTab('map')}><Reading>繼續冒險</Reading></button>
        </div>}
      </main>

      <ScrollCue key={`${activeTab}:${activeStage?.status}`} content={content} />
      {answering && <div className="player-dock">
        <div className="answer-bar">
          {feedback && <p role="status" key={attempt} data-feedback={feedback.kind}><Reading>{feedback.text}</Reading></p>}
          {activeStage.questionType === 'PASSWORD' ? (
            <CharacterSlotInput
              key={activeStage.id}
              id="puzzle-answer-input"
              compact
              label={answerLabel(activeStage.answerSlotCount, activeStage.numericAnswer, activeStage.allowAnswerOverflow)}
              value={answerText}
              onChange={setAnswerText}
              slotCount={activeStage.answerSlotCount}
              mode={activeStage.answerInputMode}
              allowOverflow={activeStage.allowAnswerOverflow}
              disabled={answerDisabled}
              onEnter={handleSubmitAnswer}
            />
          ) : <span className="text-sm" role="status"><Reading>已選 {selectedChoices.length} 項</Reading></span>}
          <button type="button" className="btn-primary" disabled={answerDisabled || !hasAnswer} onClick={handleSubmitAnswer}>
            <Reading>{pending ? '提交中…' : coolingDown ? `冷卻 ${cooldownRemainingSec} 秒` : '提交答案'}</Reading>
          </button>
        </div>
      </div>}
      <nav hidden={Boolean(keyboardViewport)} className="player-nav bg-[var(--surface)] border-t border-[var(--border)]">
          <div className="max-w-2xl mx-auto grid grid-cols-3">
            {[
              { id: 'map' as const, label: sequential ? '闖關地圖' : '選關地圖', icon: Map },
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
                    if (item.id !== 'stage' || activeStage?.status === 'SOLVING' || activeStage?.status === 'NAVIGATING') setActiveTab(item.id);
                    else if (inProgress) {
                      setSelectedStageId(inProgress.id);
                      setActiveTab('stage');
                    }
                    else setActiveTab('map');
                  }}
                  className={`min-h-[58px] flex flex-col items-center justify-center gap-0.5 text-xs font-medium cursor-pointer ${
                    active ? 'bg-[var(--warning-bg)] text-[var(--primary)] font-bold' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <Icon size={20} />
                  <span><Reading>{item.label}</Reading></span>
                </button>
              );
            })}
          </div>
      </nav>

      <QrScannerModal
        open={qrMode !== null}
        initialMode={qrMode ?? 'camera'}
        onClose={() => setQrMode(null)}
        onScan={(text) => handleVerifyArrival({ qrToken: text })}
        title={qrMode === 'manual' ? '手動輸入驗證碼' : '掃描現場關卡 QR Code'}
        assistance={<>{helpNotice}{assistance}</>}
        manualHint={
          activeStage?.id === 'st_library'
            ? '示範碼：qr_lib_demo_03'
            : '現場驗證代碼'
        }
      />

      {lightbox && (
        <ImageLightbox open={true} onClose={() => setLightbox(null)} src={lightbox.src} title={lightbox.title} />
      )}

      <ModalDialog open={Boolean(hintConfirm)} onClose={() => setHintConfirm(null)} title="確認開啟提示">
        {hintConfirm && (
          <div className="flex flex-col gap-4">
            <p className="text-sm">
              <Reading>開啟「</Reading><strong><Reading>{hintConfirm.title}</Reading></strong><Reading>」
              {hintConfirm.penalty > 0 ? `扣 ${hintConfirm.penalty} 分${state.room.playMode === 'TEAM' ? '（全隊只扣一次）' : ''}。` : '免費。'}</Reading>
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setHintConfirm(null)}>
                <Reading>取消</Reading>
              </button>
              <button type="button" className="btn-primary" disabled={pending || state.room.status !== 'PLAYING'} onClick={handleUnlockHint}>
                <Reading>確定開啟</Reading>
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
