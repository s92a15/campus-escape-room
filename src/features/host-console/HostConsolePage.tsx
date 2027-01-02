import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Ellipsis,
  Clock,
  Download,
  Megaphone,
  MonitorPlay,
  Pause,
  Play,
  Plus,
  QrCode,
  Shuffle,
  Square,
  UserX,
} from 'lucide-react';
import { backend } from '../../services/backend';
import { startHostSync } from '../../services/hostSync';
import { useHostProgress } from './useHostProgress';
import { ProgressMatrix } from './ProgressMatrix';
import '../../styles/host.css';
import { errorMessage, useAction } from '../../lib/useAction';
import { applyTheme } from '../../themes/themes';
import { downloadTextFile, exportLeaderboardCsv, hostRescueBlock, progressScore } from '../../lib/gameLogic';
import { isEnded, RoomCountdown } from '../../components/ui/RoomCountdown';
import { Standings } from '../../components/ui/Standings';
import type { HostConsoleState, LeaderboardEntry, StageBlueprint } from '../../types/domain';
import { ResumeQueue } from './ResumeQueue';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';
import { roomJoinUrl } from '../../lib/joinForm';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { HostSession } from '../auth/HostSession';
import { HostLoading } from '../../components/ui/HostLoading';

export function HostConsolePage() {
  const { roomId } = useParams();
  return roomId ? <HostSession page="room"><RoomConsole key={roomId} roomId={roomId} /></HostSession> : null;
}

type ClockTarget = 'PLAYING' | 'PAUSED' | 'ENDED';
type Confirmation = { action: string; message: string; execute: () => Promise<void>; current?: (latest: HostConsoleState) => boolean };

function rescueGuard(state: HostConsoleState, participantId: string) {
  function snapshot(data: HostConsoleState) {
    const entry = data.leaderboard.find(item => item.participantId === participantId);
    const progress = data.progress.filter(row => row.participantId === participantId)
      .sort((first, second) => first.stageId.localeCompare(second.stageId))
      .map(row => [row.stageId, row.status, row.wrongAttempts, row.unlockedHintIds, row.unlockedRouteHintIds, !!row.helpRequested]);
    return JSON.stringify([data.room.status, entry?.name, entry?.totalScore, progress]);
  }
  const before = snapshot(state);
  return (latest: HostConsoleState) => snapshot(latest) === before;
}
const splitDeskWidth = 740;
const clockControls = {
  WAITING: { target: 'PLAYING', label: '統一開始遊戲', busy: '開始中…', Icon: Play },
  PLAYING: { target: 'PAUSED', label: '暫停全場', busy: '暫停中…', Icon: Pause },
  PAUSED: { target: 'PLAYING', label: '繼續遊戲', busy: '恢復中…', Icon: Play },
} as const;

function revealPanel(panel: HTMLElement | null) {
  panel?.focus({ preventScroll: true });
  panel?.scrollIntoView({ block: 'start' });
}

function RoomConsole({ roomId }: { roomId: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<HostConsoleState | null>(null);
  const ended = state !== null && isEnded(state.room);
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  const progressPanel = useRef<HTMLElement>(null);
  const rescuePanel = useRef<HTMLElement>(null);
  const [rescueOpen, setRescueOpen] = useState(false);
  const selectParticipant = useCallback((id: string) => {
    setSelectedParticipantId(id);
    if (window.innerWidth < splitDeskWidth) setRescueOpen(true);
  }, []);
  const closeRescue = useCallback(() => {
    setRescueOpen(false);
    revealPanel(progressPanel.current);
  }, []);
  useEffect(() => {
    if (!rescueOpen) return;
    const panel = rescuePanel.current;
    if (!panel || !selectedParticipantId) {
      setRescueOpen(false);
      return;
    }
    panel.scrollTop = 0;
    panel.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) closeRescue();
    };
    const resize = () => { if (window.innerWidth >= splitDeskWidth) setRescueOpen(false); };
    window.addEventListener('keydown', escape);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('resize', resize);
    };
  }, [rescueOpen, selectedParticipantId, closeRescue, ended]);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const closeOutside = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest('#desk-more, [aria-controls="desk-more"]')) setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setMoreOpen(false);
      moreButton.current?.focus();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [moreOpen]);
  const [broadcastText, setBroadcastText] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [clockAction, setClockAction] = useState<ClockTarget | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [lastRescue, setLastRescue] = useState<{ participantId: string; label: string; undo: () => Promise<void> } | null>(null);
  const { pending, run } = useAction();
  const [loadError, setLoadError] = useState('');
  const sync = useRef<ReturnType<typeof startHostSync> | null>(null);
  const refresh = () => sync.current?.refresh();
  const progress = useHostProgress(state);
  const { byParticipant, stuckCount, doneCount } = progress;
  const activePlayers = useMemo(() => state?.players.filter(player => !player.isKicked) ?? [], [state]);

  useEffect(() => {
    const current = startHostSync({
      backend, roomId,
      onState(next) {
        setLoadError('');
        setState(next);
        applyTheme(next.room.blueprintSnapshot.themeId);
        setSelectedParticipantId(selected => next.leaderboard.some(entry => entry.participantId === selected) ? selected : null);
      },
      onError: error => setLoadError(errorMessage(error)),
    });
    sync.current = current;
    return () => {
      sync.current = null;
      current.stop();
    };
  }, [roomId]);

  if (!state) {
    return loadError ? <div role="alert" className="min-h-dvh grid place-items-center p-4 text-[var(--ink-muted)]">{loadError}</div>
      : <HostLoading page="room"/>;
  }

  const { room, teams, broadcasts, leaderboard } = state;
  const control = room.status === 'WAITING' || room.status === 'PLAYING' || room.status === 'PAUSED'
    ? clockControls[room.status] : null;
  const stages = room.blueprintSnapshot.stages;
  const rescueBlock = loadError ? '同步失敗，請重新同步後再救援或調分。'
    : pending ? '正在處理上一個操作，請稍候。' : hostRescueBlock(room.status);
  const rescueDisabled = !!rescueBlock;
  const staleConfirmation = confirmation?.current && !confirmation.current(state);

  const requests = state.progress.flatMap(row => {
    if (!row.helpRequested || row.status !== 'NAVIGATING') return [];
    const entry = leaderboard.find(item => item.participantId === row.participantId);
    const stage = stages.find(item => item.id === row.stageId);
    return entry && stage ? [{ entry, stage }] : [];
  });
  const activeStages = (entry: LeaderboardEntry) => stages.filter(stage => {
    const status = byParticipant.get(entry.participantId)?.get(stage.id)?.status;
    return status === 'NAVIGATING' || status === 'SOLVING';
  });
  const selectedEntry = leaderboard.find(entry => entry.participantId === selectedParticipantId)
    ?? requests[0]?.entry ?? leaderboard.find(entry => activeStages(entry).length > 0)
    ?? leaderboard.find(entry => !entry.isCompleted) ?? leaderboard[0];
  const requiredStage = selectedEntry && room.playMode === 'TEAM' && !room.allowSplitTeam
    ? activeStages(selectedEntry)[0] : undefined;
  const stageBlock = requiredStage && `本場不可分頭，請先完成「${requiredStage.title}」。`;
  const selectedMembers = selectedEntry
    ? room.playMode === 'TEAM'
      ? activePlayers.filter((p) => p.teamId === selectedEntry.participantId)
      : activePlayers.filter((p) => p.id === selectedEntry.participantId)
    : [];

  const handleExportCsv = () => {
    const csv = exportLeaderboardCsv(room, leaderboard);
    downloadTextFile(`${room.blueprintSnapshot.title}_${room.roomCode}_戰績.csv`, csv);
  };

  const changeClock = async (status: ClockTarget) => {
    setClockAction(status);
    try {
      await backend.updateRoomStatus(roomId, status);
      await refresh();
    } finally { setClockAction(null); }
  };

  const rescue = (entry: LeaderboardEntry, stage: StageBlueprint, clear: boolean) => {
    const { participantId, name } = entry;
    const { earnedScore, penalty } = progressScore(stage, byParticipant.get(participantId)?.get(stage.id), false);
    const label = `「${name}」的「${stage.title}」${clear ? '判定過關' : '強制抵達'}`;
    const completion = entry.clearedCount + 1 === entry.totalRequired ? room.blueprintSnapshot.scoringConfig.completionBonus : 0;
    const effect = clear ? `補發徽章 · ${earnedScore} 分（${stage.baseScore} − 提示 ${penalty}）· 不發首通獎勵。${completion ? `完賽另加 ${completion} 分。` : ''}`
      : '只解鎖題目，不加分、不發徽章。';
    setConfirmation({
      action: clear ? '判定過關' : '核准解鎖',
      current: rescueGuard(state, participantId),
      message: `將${label}？\n${effect}\n有新進度前可復原。`,
      execute: async () => {
        const id = await (clear ? backend.overrideForceClear : backend.overrideForceArrive)(roomId, participantId, stage.id);
        if (!id) {
          await refresh();
          throw new Error('進度已變更，未執行救援。');
        }
        setLastRescue({ participantId, label, undo: () => backend.undoOverride(roomId, id) });
        setQrOpen(false);
        selectParticipant(participantId);
        await refresh();
      },
    });
  };

  const adjust = (entry: LeaderboardEntry, delta: number) => {
    const context = activeStages(entry).map(stage => stage.title).join('、') || '無進行中關卡';
    const label = `「${entry.name}」${delta > 0 ? '加' : '扣'} 20 分`;
    setConfirmation({
      action: '調整分數',
      current: rescueGuard(state, entry.participantId),
      message: `為${label}？\n${context} · 只調整全場總分，可復原。`,
      execute: async () => {
        await backend.adjustParticipantScore(roomId, entry.participantId, delta, delta > 0 ? '現場任務獎勵' : '違規扣分');
        setLastRescue({ participantId: entry.participantId, label, undo: () => backend.adjustParticipantScore(roomId, entry.participantId, -delta, '復原手動調分') });
        await refresh();
      },
    });
  };

  const randomize = async () => {
    await backend.randomizeTeams(roomId, Math.max(2, Math.ceil(activePlayers.length / 4)));
    await refresh();
  };

  const notifications = <>
    <ResumeQueue roomId={roomId} />
    {requests.length > 0 && <section className="resume-queue" aria-live="polite">
      <h2>掃碼解鎖求助（{requests.length}）</h2>
      {rescueBlock && <p id="help-block" className="rescue-reason">{rescueBlock}</p>}
      {requests.map(({ entry, stage }) => <div key={`${entry.participantId}:${stage.id}`} className="help-request">
        <strong>{entry.name} · {stage.title}</strong>
        <button className="btn-outline" type="button" disabled={rescueDisabled} aria-describedby={rescueDisabled ? 'help-block' : undefined}
          onClick={() => rescue(entry, stage, false)}>協助抵達</button>
        <button className="btn-outline" type="button" disabled={rescueDisabled} aria-describedby={rescueDisabled ? 'help-block' : undefined}
          onClick={() => run(async () => {
            await backend.cancelArrivalHelp(roomId, entry.participantId, stage.id);
            await refresh();
          })}>取消請求</button>
      </div>)}
    </section>}
  </>;

  return (
    <div className="command-desk flex flex-col">
      {/* 頂部指令列 */}
      <header className="field-bar">
        {loadError && <p role="alert" className="p-3 text-[var(--danger)]">同步失敗：{loadError} 救援已停用。
          <button type="button" className="entry-link" onClick={refresh}>重新同步</button></p>}
        <div className="max-w-[1600px] mx-auto px-4 py-3 flex flex-col gap-3">
          <div className="desk-title">
            <button type="button" className="btn-outline px-2.5" onClick={() => navigate('/host/dashboard?view=rooms')}>
              <ArrowLeft size={16} />返回
            </button>
            <h1 className="font-bold text-lg">{room.blueprintSnapshot.title} {ended && <strong>已結束</strong>}</h1>
            <FullscreenButton compact />
            <span className="desk-code px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)] font-mono-code font-bold text-sm">
              房碼 {room.roomCode}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-code font-bold text-base text-[var(--primary)]">
              <Clock size={16} />
              <RoomCountdown room={room} />
            </span>
          </div>

          <div className="desk-actions">
            {!ended && <div className="desk-clock" aria-busy={!!clockAction}>
              {control && <button
                type="button"
                className="btn-primary text-sm"
                disabled={pending}
                onClick={() => run(() => changeClock(control.target))}
              >
                <control.Icon size={15} />
                {clockAction === control.target ? control.busy : control.label}
              </button>}
              <button
                type="button"
                className="btn-outline text-sm text-[var(--danger)]"
                disabled={pending}
                onClick={() => setConfirmation({
                  action: '結束遊戲',
                  message: `停止房間 ${room.roomCode} 作答？結束後無法重新開賽。`,
                  execute: () => changeClock('ENDED'),
                })}
              >
                <Square size={14} />
                {clockAction === 'ENDED' ? '結束中…' : '結束'}
              </button>
            </div>}
            {!ended && <>
              <button type="button" className="btn-secondary text-sm" onClick={() => setQrOpen(true)}>
                <QrCode size={18}/>加入 QR／接續
              </button>
              <button type="button" className="desk-icon" title="發送廣播" onClick={() => setBroadcastOpen(true)}>
                <Megaphone size={20} aria-hidden="true"/><span className="sr-only">發送廣播</span>
              </button>
            </>}
            {!ended && <button ref={moreButton} type="button" className="desk-icon" title="更多" aria-expanded={moreOpen}
              aria-controls={moreOpen ? 'desk-more' : undefined} onClick={() => setMoreOpen(open => !open)}>
              <Ellipsis size={22} aria-hidden="true"/><span className="sr-only">更多</span>
            </button>}
            {(moreOpen || ended) && <div className="desk-more" id="desk-more">
              {!ended && <button type="button" className="btn-outline text-sm" disabled={pending}
                onClick={() => run(async () => {
                  await backend.extendRoomTime(roomId, 300);
                  await refresh();
                })}>
                <Plus size={15} />加時 5 分
              </button>}
              <button type="button" className="btn-outline text-sm" onClick={() => navigate(`/projector/${room.roomCode}`)}>
                <MonitorPlay size={15} />投影大螢幕看板
              </button>
              <button type="button" className="btn-outline text-sm" onClick={handleExportCsv}>
                <Download size={15} />匯出 CSV
              </button>
            </div>}
          </div>
          {room.status === 'WAITING' && room.playMode === 'TEAM' && room.teamRule === 'HOST_RANDOM' && (
            <button type="button" className="btn-outline text-sm" disabled={pending} onClick={() => teams.length ? setConfirmation({
              action: '重置分組',
              message: '原分組與隊伍加扣分將清除，無法復原。',
              execute: randomize,
            }) : run(randomize)}>
              <Shuffle size={15} />{teams.length ? '重置分組' : '隨機分組'}
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-5 flex flex-col gap-5">
        {!ended && !qrOpen && <div className="desk-requests">{notifications}</div>}
        <section ref={progressPanel} tabIndex={-1} className="desk-workspace grid grid-cols-1">
        <section className="desk-stats grid grid-cols-4">
          <div className="p-4">
            <p>已加入人數<span>{room.playMode === 'TEAM' ? ` · ${leaderboard.length} 隊` : ' · 個人賽'}</span></p>
            <p className="text-2xl font-bold mt-1 tabular-nums">
              {activePlayers.length} 人
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[var(--ink-muted)]">已完賽</p>
            <p className="text-2xl font-bold mt-1 text-[var(--success)] tabular-nums">{doneCount}</p>
          </div>
          <div className="p-4">
            <p>{ended ? '未完賽' : <>卡關<span>預警 · </span>逾{room.blueprintSnapshot.antiCheatConfig.stuckAlertMinutes}分</>}</p>
            <p className="text-2xl font-bold mt-1 text-[var(--danger)] tabular-nums">{ended ? leaderboard.length - doneCount : stuckCount}</p>
          </div>
          <div className="p-4">
            <p className="truncate">{ended ? '冠軍' : '領先'} · {leaderboard[0]?.name ?? '尚無紀錄'}</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">
              {leaderboard[0] ? `${leaderboard[0].totalScore} 分` : '—'}
            </p>
          </div>
        </section>

          <ProgressMatrix state={state} progress={progress} selectedId={selectedEntry?.participantId} onSelect={selectParticipant} />

          {ended ? <aside className="surface-panel p-4"><Standings entries={leaderboard} final/></aside> : <aside id="rescue-panel" ref={rescuePanel} tabIndex={-1} aria-label="即時救援" data-open={rescueOpen} className="rescue surface-panel p-5 flex flex-col gap-4">
            <div className="rescue-title flex items-center justify-between gap-2">
              <h2 className="font-bold text-lg">{selectedEntry && `${selectedEntry.name} · `}即時救援</h2>
              <button type="button" className="entry-link" onClick={closeRescue}>
                <ArrowLeft size={16}/>返回進度
              </button>
            </div>
            {selectedEntry ? (
              <>
                <div>
                  <p className="text-sm">總分 {selectedEntry.totalScore} 分，含主持人調分 {selectedEntry.scoreAdjustment} 分</p>
                  {(rescueBlock || stageBlock) && <p id="rescue-block" className="rescue-reason">{rescueBlock || stageBlock}</p>}
                  <div className="rescue-members flex flex-wrap gap-1.5 mt-2">
                    {selectedMembers.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)]"
                      >
                        <strong>{m.displayName}</strong>
                        <button
                          type="button"
                          title={`移除 ${m.displayName}`}
                          className="text-[var(--danger)] cursor-pointer"
                          disabled={pending}
                          onClick={() => setConfirmation({
                            action: '移除玩家',
                            message: `移除「${m.displayName}」？此操作無法復原。`,
                            execute: async () => {
                              await backend.kickPlayer(roomId, m.id);
                              await refresh();
                            },
                          })}
                        >
                          <UserX size={14} />移除
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {lastRescue?.participantId === selectedEntry.participantId && <div className="surface-muted p-3 grid gap-2 text-sm" role="status">
                  已為{lastRescue.label}。
                  <button type="button" className="btn-outline" disabled={rescueDisabled} aria-describedby={rescueDisabled ? 'rescue-block' : undefined} onClick={() => setConfirmation({
                    action: '復原',
                    current: rescueGuard(state, lastRescue.participantId),
                    message: `復原${lastRescue.label}？`,
                    execute: async () => {
                      await lastRescue.undo();
                      setLastRescue(null);
                      await refresh();
                    },
                  })}>復原上次操作</button>
                </div>}
                <div className="rescue-stages flex flex-col border-t border-[var(--border)]">
                  {stages.map((s) => {
                    const pr = byParticipant.get(selectedEntry.participantId)?.get(s.id);
                    const reason = rescueBlock || (requiredStage?.id !== s.id ? stageBlock : undefined);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-[var(--border)]">
                        <span>{s.title}{pr?.status === 'CLEARED' && ` · 已過關 ${pr.earnedScore} 分`}</span>
                        <div className="flex gap-1 shrink-0">
                          {pr?.status !== 'SOLVING' && pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title={reason || '強制解鎖到達'}
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] border border-[var(--border-strong)] hover:bg-[var(--surface-muted)] cursor-pointer"
                              disabled={!!reason}
                              aria-describedby={reason ? 'rescue-block' : undefined}
                              onClick={() => rescue(selectedEntry, s, false)}
                            >
                              <QrCode size={14} />解鎖題目
                            </button>
                          )}
                          {pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title={reason || '直接判定過關並補發徽章'}
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] bg-[var(--secondary)] text-[var(--secondary-ink)] cursor-pointer"
                              disabled={!!reason}
                              aria-describedby={reason ? 'rescue-block' : undefined}
                              onClick={() => rescue(selectedEntry, s, true)}
                            >
                              <Award size={14} />判定過關
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-outline text-xs flex-1"
                    disabled={rescueDisabled}
                    aria-describedby={rescueDisabled ? 'rescue-block' : undefined}
                    onClick={() => adjust(selectedEntry, 20)}
                  >
                    +20 分
                  </button>
                  <button
                    type="button"
                    className="btn-outline text-xs flex-1"
                    disabled={rescueDisabled}
                    aria-describedby={rescueDisabled ? 'rescue-block' : undefined}
                    onClick={() => adjust(selectedEntry, -20)}
                  >
                    -20 分
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">尚無玩家加入房間。</p>
            )}

            {broadcasts.length > 0 && <details className="border-t border-[var(--border)] text-sm">
              <summary>最近廣播</summary>
              {broadcasts.slice(0, 3).map((b) => (
                <div key={b.id} className="text-xs bg-[var(--surface-muted)] p-2.5 rounded-[var(--radius-sm)]">
                  <p>{b.content}</p>
                </div>
              ))}
            </details>}
          </aside>}
        </section>
      </main>

      {!ended && <><ModalDialog open={broadcastOpen} onClose={() => setBroadcastOpen(false)} title="全場廣播">
        <div className="flex flex-col gap-4">
          <textarea
            aria-label="廣播內容"
            rows={3}
            className="field-input"
            placeholder="例如：最後 10 分鐘，請大家留意移動安全！"
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={() => setBroadcastOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={pending || !broadcastText.trim()}
              onClick={() => run(async () => {
                await backend.sendBroadcast(roomId, broadcastText);
                setBroadcastText('');
                setBroadcastOpen(false);
                await refresh();
              })}
            >
              立即廣播
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={qrOpen} onClose={() => setQrOpen(false)} title="掃描加入或接續遊戲">
        {qrOpen && <>
          {notifications}
          <div className="desk-qr grid justify-items-center text-center gap-3">
            <QrCodeCanvas value={roomJoinUrl(room.roomCode)} size={512} />
            <p>房間代碼 <strong className="font-mono-code">{room.roomCode}</strong></p>
          </div>
        </>}
      </ModalDialog>

      <ModalDialog open={!!confirmation} onClose={() => setConfirmation(null)} title={confirmation?.action ?? ''} busy={pending}>
        {confirmation && <div className="grid gap-4">
          <p className="whitespace-pre-line">{confirmation.message}</p>
          {staleConfirmation && <p role="alert">進度已變更，請取消後重新確認。</p>}
          {confirmation.current && loadError && <p role="alert">同步失敗，請取消後重新同步。</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-outline" disabled={pending} onClick={() => setConfirmation(null)}>取消</button>
            <button type="button" className="btn-primary" disabled={pending || staleConfirmation || (!!confirmation.current && !!loadError)} onClick={() => run(async () => {
              if (confirmation.current) {
                const latest = await refresh();
                if (!latest || !confirmation.current(latest)) return;
              }
              await confirmation.execute();
              setConfirmation(null);
            })}>{pending ? '處理中…' : `確認${confirmation.action}`}</button>
          </div>
        </div>}
      </ModalDialog></>}
    </div>
  );
}
