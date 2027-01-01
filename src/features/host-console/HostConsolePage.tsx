import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  ChevronDown,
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
import { downloadTextFile, exportLeaderboardCsv, progressScore } from '../../lib/gameLogic';
import { isEnded, RoomCountdown } from '../../components/ui/RoomCountdown';
import { Standings } from '../../components/ui/Standings';
import type { HostConsoleState, LeaderboardEntry, StageBlueprint } from '../../types/domain';
import { ResumeQueue } from './ResumeQueue';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';
import { roomJoinUrl } from '../../lib/joinForm';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { HostSession } from '../auth/HostSession';

export function HostConsolePage() {
  const { roomId } = useParams();
  return roomId ? <HostSession><RoomConsole key={roomId} roomId={roomId} /></HostSession> : null;
}

type ClockTarget = 'PLAYING' | 'PAUSED' | 'ENDED';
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
  const [broadcastText, setBroadcastText] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [clockAction, setClockAction] = useState<ClockTarget | null>(null);
  const [lastRescue, setLastRescue] = useState<{ label: string; undo: () => Promise<void> } | null>(null);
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
    return <div className="min-h-dvh grid place-items-center p-4 text-[var(--ink-muted)]">
      <p role={loadError ? 'alert' : 'status'}>{loadError || '載入控場台中…'}</p>
    </div>;
  }

  const { room, teams, broadcasts, leaderboard } = state;
  const control = room.status === 'WAITING' || room.status === 'PLAYING' || room.status === 'PAUSED'
    ? clockControls[room.status] : null;
  const stages = room.blueprintSnapshot.stages;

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
  const selectedMembers = selectedEntry
    ? room.playMode === 'TEAM'
      ? activePlayers.filter((p) => p.teamId === selectedEntry.participantId)
      : activePlayers.filter((p) => p.id === selectedEntry.participantId)
    : [];

  const handleExportCsv = () => {
    const csv = exportLeaderboardCsv(room, leaderboard);
    downloadTextFile(`${room.blueprintSnapshot.title}_${room.roomCode}_戰績.csv`, csv);
  };

  const changeClock = (status: ClockTarget) => run(async () => {
    if (status === 'ENDED' && !confirm('確定要結束本場遊戲並鎖定作答嗎？結束後無法重新開賽。')) return;
    setClockAction(status);
    try {
      await backend.updateRoomStatus(roomId, status);
      await refresh();
    } finally { setClockAction(null); }
  });

  const rescue = (entry: LeaderboardEntry, stage: StageBlueprint, clear: boolean) => run(async () => {
    const { participantId, name } = entry;
    const { earnedScore, penalty } = progressScore(stage, byParticipant.get(participantId)?.get(stage.id), false);
    const label = `「${name}」的「${stage.title}」${clear ? '判定過關' : '強制抵達'}`;
    const completion = entry.clearedCount + 1 === entry.totalRequired ? room.blueprintSnapshot.scoringConfig.completionBonus : 0;
    const effect = clear ? `補發徽章，本關 ${earnedScore} 分（基礎 ${stage.baseScore}，提示扣 ${penalty}），不發首通獎勵。${completion ? `另計完賽獎勵 ${completion} 分。` : ''}`
      : '略過抵達驗證，仍需答題，不加分、不發徽章。';
    if (!confirm(`確認將${label}？\n${effect}\n有新進度前可復原。`)) return;
    const id = await (clear ? backend.overrideForceClear : backend.overrideForceArrive)(roomId, participantId, stage.id);
    if (id) setLastRescue({ label, undo: () => backend.undoOverride(roomId, id) });
    setQrOpen(false);
    selectParticipant(participantId);
    await refresh();
  });

  const adjust = (entry: LeaderboardEntry, delta: number) => run(async () => {
    const context = activeStages(entry).map(stage => stage.title).join('、') || '無進行中關卡';
    const label = `「${entry.name}」${delta > 0 ? '加' : '扣'} 20 分`;
    if (!confirm(`確認為${label}？\n目前：${context}。只調整全場總分，不改關卡分數或徽章，可復原。`)) return;
    await backend.adjustParticipantScore(roomId, entry.participantId, delta, delta > 0 ? '現場任務獎勵' : '違規扣分');
    setLastRescue({ label, undo: () => backend.adjustParticipantScore(roomId, entry.participantId, -delta, '復原手動調分') });
    await refresh();
  });

  const notifications = <>
    <ResumeQueue roomId={roomId} />
    {requests.length > 0 && <section className="resume-queue" aria-live="polite">
      <h2>掃碼解鎖求助（{requests.length}）</h2>
      {requests.map(({ entry, stage }) => <div key={`${entry.participantId}:${stage.id}`} className="help-request">
        <strong>{entry.name} · {stage.title}</strong>
        <button className="btn-outline" type="button" disabled={pending} onClick={() => rescue(entry, stage, false)}>協助抵達</button>
      </div>)}
    </section>}
  </>;

  return (
    <div className="command-desk min-h-dvh flex flex-col">
      {/* 頂部指令列 */}
      <header className="field-bar">
        {loadError && <p role="alert" className="p-3 text-[var(--danger)]">同步失敗：{loadError}</p>}
        <div className="max-w-[1600px] mx-auto px-4 py-3 flex flex-col gap-3">
          <div className="desk-title">
            <button type="button" className="btn-outline px-2.5" onClick={() => navigate('/host/dashboard')}>
              <ArrowLeft size={16} />返回
            </button>
            <h1 className="font-bold text-lg">{room.blueprintSnapshot.title} {ended && <strong>已結束</strong>}</h1>
            <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)] font-mono-code font-bold text-sm">
              房間代碼 {room.roomCode}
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
                onClick={() => changeClock(control.target)}
              >
                <control.Icon size={15} />
                {clockAction === control.target ? control.busy : control.label}
              </button>}
              <button
                type="button"
                className="btn-outline text-sm text-[var(--danger)]"
                disabled={pending}
                onClick={() => changeClock('ENDED')}
              >
                <Square size={14} />
                {clockAction === 'ENDED' ? '結束中…' : '結束'}
              </button>
            </div>}
            {!ended && <>
              <button type="button" className="btn-secondary text-sm" onClick={() => setQrOpen(true)}>
                <QrCode size={18}/>加入 QR／接續
              </button>
              <button type="button" className="btn-outline text-sm" onClick={() => setBroadcastOpen(true)}>
                <Megaphone size={15} />發送廣播
              </button>
            </>}
            {!ended && <button type="button" className="btn-outline text-sm" aria-expanded={moreOpen}
              aria-controls={moreOpen ? 'desk-more' : undefined} onClick={() => setMoreOpen(open => !open)}>
              更多<ChevronDown size={16}/>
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
            <button type="button" className="btn-outline text-sm" disabled={pending} onClick={() => run(async () => {
              if (teams.length && !confirm('重置分組並重新隨機分隊？原隊伍、成員分配與隊伍加扣分會一併清除，無法復原。')) return;
              const count = Math.max(2, Math.ceil(activePlayers.length / 4));
              await backend.randomizeTeams(roomId, count);
              await refresh();
            })}>
              <Shuffle size={15} />{teams.length ? '重置分組' : '隨機分組'}
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-5 flex flex-col gap-5">
        {!ended && !qrOpen && notifications}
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

        <section ref={progressPanel} tabIndex={-1} className="desk-workspace grid grid-cols-1 gap-5 items-start">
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
                  <div className="flex flex-wrap gap-1.5 mt-2">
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
                          onClick={() => run(async () => {
                            if (confirm(`確定要移除「${m.displayName}」嗎？此操作無法復原。`)) {
                              await backend.kickPlayer(roomId, m.id);
                              await refresh();
                            }
                          })}
                        >
                          <UserX size={14} />移除
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {lastRescue && <div className="surface-muted p-3 grid gap-2 text-sm" role="status">
                  已為{lastRescue.label}。
                  <button type="button" className="btn-outline" disabled={pending} onClick={() => run(async () => {
                    if (!confirm(`復原${lastRescue.label}？`)) return;
                    await lastRescue.undo();
                    setLastRescue(null);
                    await refresh();
                  })}>復原上次操作</button>
                </div>}
                <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">關卡救援操作</p>
                  <p className="text-sm">抵達只解鎖題目。判定過關會補章，計入基礎分與提示扣分，不發首通獎勵。可復原上次救援，但有新進度後不能重置本關。</p>
                  {stages.map((s) => {
                    const pr = byParticipant.get(selectedEntry.participantId)?.get(s.id);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-[var(--border)]">
                        <span>{s.title}{pr?.status === 'CLEARED' && ` · 已過關 ${pr.earnedScore} 分`}</span>
                        <div className="flex gap-1 shrink-0">
                          {pr?.status !== 'SOLVING' && pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title="強制解鎖到達"
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] border border-[var(--border-strong)] hover:bg-[var(--surface-muted)] cursor-pointer"
                              disabled={pending}
                              onClick={() => rescue(selectedEntry, s, false)}
                            >
                              <QrCode size={14} />抵達
                            </button>
                          )}
                          {pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title="直接判定過關並補發徽章"
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] bg-[var(--secondary)] text-[var(--secondary-ink)] cursor-pointer"
                              disabled={pending}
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
                    disabled={pending}
                    onClick={() => adjust(selectedEntry, 20)}
                  >
                    +20 分
                  </button>
                  <button
                    type="button"
                    className="btn-outline text-xs flex-1"
                    disabled={pending}
                    onClick={() => adjust(selectedEntry, -20)}
                  >
                    -20 分
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">尚無玩家加入房間。</p>
            )}

            <div className="border-t border-[var(--border)] pt-3 flex flex-col gap-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">即時廣播紀錄</p>
              {broadcasts.slice(0, 3).map((b) => (
                <div key={b.id} className="text-xs bg-[var(--surface-muted)] p-2.5 rounded-[var(--radius-sm)]">
                  <p>{b.content}</p>
                </div>
              ))}
            </div>
          </aside>}
        </section>
      </main>

      {!ended && <><ModalDialog open={broadcastOpen} onClose={() => setBroadcastOpen(false)} title="發送全場廣播公告">
        <div className="flex flex-col gap-4">
          <textarea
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
              disabled={pending}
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
        {qrOpen && notifications}
        <div className="grid justify-items-center text-center gap-3">
          <QrCodeCanvas value={roomJoinUrl(room.roomCode)} size={240} />
          <strong className="text-xl font-mono-code">房間代碼 {room.roomCode}</strong>
          <p>原裝置掃碼會自動接續。換裝置請點選自己的名字，再由主持人核准。</p>
        </div>
      </ModalDialog></>}
    </div>
  );
}
