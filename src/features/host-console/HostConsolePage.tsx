import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Clock,
  Download,
  KeyRound,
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
import { downloadTextFile, exportLeaderboardCsv } from '../../lib/gameLogic';
import { isEnded, RoomCountdown } from '../../components/ui/RoomCountdown';
import { Standings } from '../../components/ui/Standings';
import type { HostConsoleState } from '../../types/domain';
import { ModalDialog } from '../../components/ui/ModalDialog';

export function HostConsolePage() {
  const { roomId } = useParams();
  return roomId ? <RoomConsole key={roomId} roomId={roomId} /> : null;
}

function RoomConsole({ roomId }: { roomId: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<HostConsoleState | null>(null);
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [recoveryInfo, setRecoveryInfo] = useState<{ name: string; code: string } | null>(null);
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
        setSelectedParticipantId(selected => next.leaderboard.some(entry => entry.participantId === selected)
          ? selected : next.leaderboard[0]?.participantId ?? null);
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
    return <div className="min-h-dvh flex items-center justify-center text-[var(--ink-muted)]">{loadError || '載入控場台中...'}</div>;
  }

  const { room, teams, broadcasts, leaderboard } = state;
  const ended = isEnded(room);
  const stages = room.blueprintSnapshot.stages;

  const selectedEntry = leaderboard.find((e) => e.participantId === selectedParticipantId) ?? leaderboard[0];
  const selectedMembers = selectedEntry
    ? room.playMode === 'TEAM'
      ? activePlayers.filter((p) => p.teamId === selectedEntry.participantId)
      : activePlayers.filter((p) => p.id === selectedEntry.participantId)
    : [];

  const handleExportCsv = () => {
    const csv = exportLeaderboardCsv(room, leaderboard);
    downloadTextFile(`${room.blueprintSnapshot.title}_${room.roomCode}_戰績.csv`, csv);
  };

  return (
    <div className="command-desk min-h-dvh flex flex-col">
      {/* 頂部指令列 */}
      <header className="field-bar">
        {loadError && <p role="alert" className="p-3 text-[var(--danger)]">同步失敗：{loadError}</p>}
        <div className="max-w-[1600px] mx-auto px-4 py-3 flex flex-col gap-3">
          <div className="desk-title">
            <button type="button" className="btn-outline min-h-[38px] px-2.5" onClick={() => navigate('/host/dashboard')}>
              <ArrowLeft size={16} />返回
            </button>
            <h1 className="font-bold text-lg">{room.blueprintSnapshot.title} {ended && <strong>已結束</strong>}</h1>
            <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)] font-mono-code font-bold text-sm">
              {room.roomCode}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-code font-bold text-base text-[var(--primary)]">
              <Clock size={16} />
              <RoomCountdown room={room} />
            </span>
          </div>

          <div className="desk-actions">
            {room.status === 'WAITING' && (
              <>
                {room.playMode === 'TEAM' && room.teamRule === 'HOST_RANDOM' && (
                  <button
                    type="button"
                    className="btn-outline text-sm min-h-[38px]"
                    disabled={pending}
                    onClick={() => run(async () => {
                      const count = Math.max(2, Math.ceil(activePlayers.length / 4));
                      await backend.randomizeTeams(roomId, count);
                      await refresh();
                    })}
                  >
                    <Shuffle size={15} />
                    隨機分組
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary text-sm min-h-[38px]"
                  disabled={pending}
                  onClick={() => run(async () => {
                    await backend.updateRoomStatus(roomId, 'PLAYING');
                    await refresh();
                  })}
                >
                  <Play size={15} />
                  統一開始遊戲
                </button>
              </>
            )}
            {room.status === 'PLAYING' && (
              <button
                type="button"
                className="btn-outline text-sm min-h-[38px]"
                disabled={pending}
                onClick={() => run(async () => {
                  await backend.updateRoomStatus(roomId, 'PAUSED');
                  await refresh();
                })}
              >
                <Pause size={15} />
                暫停全場
              </button>
            )}
            {room.status === 'PAUSED' && (
              <button
                type="button"
                className="btn-primary text-sm min-h-[38px]"
                disabled={pending}
                onClick={() => run(async () => {
                  await backend.updateRoomStatus(roomId, 'PLAYING');
                  await refresh();
                })}
              >
                <Play size={15} />
                繼續遊戲
              </button>
            )}
            {!ended && <><button
              type="button"
              className="btn-outline text-sm min-h-[38px]"
              disabled={pending}
              onClick={() => run(async () => {
                await backend.extendRoomTime(roomId, 300);
                await refresh();
              })}
            >
              <Plus size={15} />
              加時 5 分
            </button>
            <button type="button" className="btn-outline text-sm min-h-[38px]" onClick={() => setBroadcastOpen(true)}>
              <Megaphone size={15} />
              發送廣播
            </button></>}
            <button
              type="button"
              className="btn-outline text-sm min-h-[38px]"
              onClick={() => navigate(`/projector/${room.roomCode}`)}
            >
              <MonitorPlay size={15} />
              投影大螢幕看板
            </button>
            {!ended && (
              <button
                type="button"
                className="btn-outline text-sm min-h-[38px] text-[var(--danger)]"
                disabled={pending}
                onClick={() => run(async () => {
                  if (confirm('確定要結束本場遊戲並鎖定作答嗎？')) {
                    await backend.updateRoomStatus(roomId, 'ENDED');
                    await refresh();
                  }
                })}
              >
                <Square size={14} />
                結束
              </button>
            )}
            <button type="button" className="btn-secondary text-sm min-h-[38px]" onClick={handleExportCsv}>
              <Download size={15} />
              匯出 CSV
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-5 flex flex-col gap-5">
        {/* 單排 KPI 摘要條 */}
        <section className="desk-stats grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4">
            <p>已加入人數{room.playMode === 'TEAM' && ` · ${teams.length} 隊`}</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">
              {activePlayers.length} 人
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[var(--ink-muted)]">已完賽</p>
            <p className="text-2xl font-bold mt-1 text-[var(--success)] tabular-nums">{doneCount}</p>
          </div>
          <div className="p-4">
            <p>{ended ? '未完賽' : `卡關預警 · 逾 ${room.blueprintSnapshot.antiCheatConfig.stuckAlertMinutes} 分`}</p>
            <p className="text-2xl font-bold mt-1 text-[var(--danger)] tabular-nums">{ended ? leaderboard.length - doneCount : stuckCount}</p>
          </div>
          <div className="p-4">
            <p className="truncate">{ended ? '冠軍' : '領先'} · {leaderboard[0]?.name ?? '尚無紀錄'}</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">
              {leaderboard[0] ? `${leaderboard[0].totalScore} 分` : '—'}
            </p>
          </div>
        </section>

        {/* 左 70% 即時戰況矩陣 / 右 30% 隊伍救援抽屜 */}
        <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          <ProgressMatrix state={state} progress={progress} selectedId={selectedEntry?.participantId} onSelect={setSelectedParticipantId} />

          {ended ? <aside className="surface-panel p-4"><Standings entries={leaderboard} final/></aside> : <aside className="rescue surface-panel p-5 flex flex-col gap-4">
            {selectedEntry ? (
              <>
                <div>
                  <h2 className="font-bold text-lg">{selectedEntry.name} · 即時救援</h2>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {selectedMembers.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)]"
                      >
                        <strong>{m.displayName}</strong>
                        <button
                          type="button"
                          title={`產生 ${m.displayName} 重連碼`}
                          className="text-[var(--primary)] cursor-pointer"
                          disabled={pending}
                          onClick={() => run(async () => {
                            const code = await backend.generateRecoveryCode(roomId, m.id);
                            setRecoveryInfo({ name: m.displayName, code });
                          })}
                        >
                          <KeyRound size={14} />重連碼
                        </button>
                        <button
                          type="button"
                          title={`移除 ${m.displayName}`}
                          className="text-[var(--danger)] cursor-pointer"
                          disabled={pending}
                          onClick={() => run(async () => {
                            if (confirm(`確定要移除「${m.displayName}」嗎？`)) {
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

                <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">關卡救援操作</p>
                  {stages.map((s) => {
                    const pr = byParticipant.get(selectedEntry.participantId)?.get(s.id);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-[var(--border)]">
                        <span>{s.title}</span>
                        <div className="flex gap-1 shrink-0">
                          {pr?.status !== 'SOLVING' && pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title="強制解鎖到達"
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] border border-[var(--border-strong)] hover:bg-[var(--surface-muted)] cursor-pointer"
                              disabled={pending}
                              onClick={() => run(async () => {
                                await backend.overrideForceArrive(roomId, selectedEntry.participantId, s.id);
                                await refresh();
                              })}
                            >
                              <QrCode size={14} />抵達
                            </button>
                          )}
                          {pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title="補發本關徽章"
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] bg-[var(--secondary)] text-[var(--secondary-ink)] cursor-pointer"
                              disabled={pending}
                              onClick={() => run(async () => {
                                await backend.overrideForceClear(roomId, selectedEntry.participantId, s.id);
                                await refresh();
                              })}
                            >
                              <Award size={14} />補章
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
                    onClick={() => run(async () => {
                      await backend.adjustParticipantScore(roomId, selectedEntry.participantId, 20, '現場任務獎勵');
                      await refresh();
                    })}
                  >
                    +20 分
                  </button>
                  <button
                    type="button"
                    className="btn-outline text-xs flex-1"
                    disabled={pending}
                    onClick={() => run(async () => {
                      await backend.adjustParticipantScore(roomId, selectedEntry.participantId, -20, '違規扣分');
                      await refresh();
                    })}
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
            placeholder="例如：最後 10 分鐘，請各小隊留意移動安全！"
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

      <ModalDialog open={Boolean(recoveryInfo)} onClose={() => setRecoveryInfo(null)} title="一次性 6 碼重連碼">
        {recoveryInfo && (
          <div className="flex flex-col items-center gap-4 text-center py-2">
            <p className="text-sm text-[var(--ink-muted)]">
              請讓 <strong>{recoveryInfo.name}</strong> 在首頁點「使用重連碼接續進度」並輸入以下代碼（15 分鐘內有效，使用一次後舊裝置自動失效）：
            </p>
            <p className="text-4xl font-bold font-mono-code tracking-widest px-6 py-4 rounded-[var(--radius-md)] bg-[var(--surface-muted)] border border-[var(--border-strong)]">
              {recoveryInfo.code}
            </p>
          </div>
        )}
      </ModalDialog></>}
    </div>
  );
}
