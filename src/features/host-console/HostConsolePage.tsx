import { useCallback, useEffect, useState } from 'react';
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
import { applyTheme } from '../../themes/themes';
import { computeRemainingSeconds, downloadTextFile, exportLeaderboardCsv, formatDurationMs } from '../../lib/gameLogic';
import type { HostConsoleState } from '../../types/domain';
import { ModalDialog } from '../../components/ui/ModalDialog';

export function HostConsolePage() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<HostConsoleState | null>(null);
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'stuck' | 'done'>('all');
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [recoveryInfo, setRecoveryInfo] = useState<{ name: string; code: string } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const refresh = useCallback(async () => {
    if (!roomId) return;
    const next = await backend.getHostConsoleState(roomId);
    setState(next);
    applyTheme(next.room.blueprintSnapshot.themeId);
    if (!selectedParticipantId && next.leaderboard[0]) {
      setSelectedParticipantId(next.leaderboard[0].participantId);
    }
  }, [roomId, selectedParticipantId]);

  useEffect(() => {
    if (!roomId) return;
    refresh();
    const unsub = backend.subscribeRoom(roomId, refresh);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      unsub();
      clearInterval(tick);
    };
  }, [roomId, refresh]);

  if (!state || !roomId) {
    return <div className="min-h-dvh flex items-center justify-center text-[var(--ink-muted)]">載入控場台中...</div>;
  }

  const { room, teams, players, progress, broadcasts, leaderboard } = state;
  const stages = room.blueprintSnapshot.stages;
  const remainingSec = computeRemainingSeconds(room, nowMs);
  const stuckMs = room.blueprintSnapshot.antiCheatConfig.stuckAlertMinutes * 60_000;
  const activePlayers = players.filter((p) => !p.isKicked);

  const isParticipantStuck = (participantId: string) =>
    progress.some((pr) => {
      if (pr.participantId !== participantId || pr.status === 'CLEARED') return false;
      const ref = pr.arrivedAt ?? pr.startedNavigatingAt;
      return ref ? nowMs - new Date(ref).getTime() >= stuckMs : false;
    });

  const filteredEntries = leaderboard.filter((e) => {
    if (filter === 'done') return e.isCompleted;
    if (filter === 'stuck') return isParticipantStuck(e.participantId);
    return true;
  });

  const selectedEntry = leaderboard.find((e) => e.participantId === selectedParticipantId) ?? leaderboard[0];
  const selectedMembers = selectedEntry
    ? room.playMode === 'TEAM'
      ? activePlayers.filter((p) => p.teamId === selectedEntry.participantId)
      : activePlayers.filter((p) => p.id === selectedEntry.participantId)
    : [];

  const stuckCount = leaderboard.filter((e) => isParticipantStuck(e.participantId)).length;
  const doneCount = leaderboard.filter((e) => e.isCompleted).length;

  const handleExportCsv = () => {
    const csv = exportLeaderboardCsv(room, leaderboard);
    downloadTextFile(`${room.blueprintSnapshot.title}_${room.roomCode}_戰績.csv`, csv);
  };

  return (
    <div className="min-h-dvh flex flex-col">
      {/* 頂部指令列 */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="max-w-[1600px] mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" className="btn-outline min-h-[38px] px-2.5" onClick={() => navigate('/host/dashboard')}>
              <ArrowLeft size={16} />
            </button>
            <h1 className="font-bold text-lg truncate">{room.blueprintSnapshot.title}</h1>
            <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)] font-mono-code font-bold text-sm">
              {room.roomCode}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-code font-bold text-base text-[var(--primary)]">
              <Clock size={16} />
              {formatDurationMs(remainingSec * 1000)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {room.status === 'WAITING' && (
              <>
                {room.playMode === 'TEAM' && (
                  <button
                    type="button"
                    className="btn-outline text-sm min-h-[38px]"
                    onClick={async () => {
                      const count = Math.max(2, Math.ceil(activePlayers.length / 4));
                      await backend.randomizeTeams(roomId, count);
                      refresh();
                    }}
                  >
                    <Shuffle size={15} />
                    隨機分組
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary text-sm min-h-[38px]"
                  onClick={async () => {
                    await backend.updateRoomStatus(roomId, 'PLAYING');
                    refresh();
                  }}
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
                onClick={async () => {
                  await backend.updateRoomStatus(roomId, 'PAUSED');
                  refresh();
                }}
              >
                <Pause size={15} />
                暫停全場
              </button>
            )}
            {room.status === 'PAUSED' && (
              <button
                type="button"
                className="btn-primary text-sm min-h-[38px]"
                onClick={async () => {
                  await backend.updateRoomStatus(roomId, 'PLAYING');
                  refresh();
                }}
              >
                <Play size={15} />
                繼續遊戲
              </button>
            )}
            <button
              type="button"
              className="btn-outline text-sm min-h-[38px]"
              onClick={async () => {
                await backend.extendRoomTime(roomId, 300);
                refresh();
              }}
            >
              <Plus size={15} />
              加時 5 分
            </button>
            <button type="button" className="btn-outline text-sm min-h-[38px]" onClick={() => setBroadcastOpen(true)}>
              <Megaphone size={15} />
              發送廣播
            </button>
            <button
              type="button"
              className="btn-outline text-sm min-h-[38px]"
              onClick={() => navigate(`/projector/${room.roomCode}`)}
            >
              <MonitorPlay size={15} />
              投影大螢幕看板
            </button>
            {room.status !== 'ENDED' && (
              <button
                type="button"
                className="btn-outline text-sm min-h-[38px] text-[var(--danger)]"
                onClick={async () => {
                  if (confirm('確定要結束本場遊戲並鎖定作答嗎？')) {
                    await backend.updateRoomStatus(roomId, 'ENDED');
                    refresh();
                  }
                }}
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
        <section className="surface-panel grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
          <div className="p-4">
            <p className="text-xs text-[var(--ink-muted)]">在線單位</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">
              {room.playMode === 'TEAM' ? `${teams.length} 隊（${activePlayers.length} 人）` : `${activePlayers.length} 人`}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[var(--ink-muted)]">已完賽</p>
            <p className="text-2xl font-bold mt-1 text-[var(--success)] tabular-nums">{doneCount}</p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[var(--ink-muted)]">卡關預警（逾 {room.blueprintSnapshot.antiCheatConfig.stuckAlertMinutes} 分）</p>
            <p className="text-2xl font-bold mt-1 text-[var(--danger)] tabular-nums">{stuckCount}</p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[var(--ink-muted)]">目前領先</p>
            <p className="text-xl font-bold mt-1 truncate tabular-nums">
              {leaderboard[0] ? `${leaderboard[0].name} · ${leaderboard[0].totalScore} 分` : '尚無紀錄'}
            </p>
          </div>
        </section>

        {/* 左 70% 即時戰況矩陣 / 右 30% 隊伍救援抽屜 */}
        <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-bold text-lg">各隊即時進度矩陣</h2>
              <div className="flex gap-1.5">
                {[
                  { id: 'all' as const, label: '全部' },
                  { id: 'stuck' as const, label: `卡關預警 (${stuckCount})` },
                  { id: 'done' as const, label: `已完賽 (${doneCount})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] border cursor-pointer ${
                      filter === f.id
                        ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                        : 'bg-[var(--surface)] border-[var(--border-strong)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="matrix-table-wrapper" tabIndex={0} role="region" aria-label="即時進度矩陣">
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th>名稱</th>
                    <th>積分</th>
                    <th>有效耗時</th>
                    {stages.map((s, idx) => (
                      <th key={s.id}>{s.isFinalStage ? '最終壓軸' : `第 ${idx + 1} 關`}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredEntries.map((entry) => {
                    const selected = entry.participantId === selectedEntry?.participantId;
                    return (
                      <tr
                        key={entry.participantId}
                        className={`cursor-pointer ${selected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedParticipantId(entry.participantId)}
                      >
                        <th>{entry.name}</th>
                        <td data-label="積分" className="font-mono-code font-bold">{entry.totalScore}</td>
                        <td data-label="有效耗時" className="font-mono-code">{formatDurationMs(entry.effectiveElapsedMs)}</td>
                        {stages.map((s, idx) => {
                          const pr = progress.find((p) => p.participantId === entry.participantId && p.stageId === s.id);
                          const stuck =
                            pr &&
                            pr.status !== 'CLEARED' &&
                            (pr.arrivedAt ?? pr.startedNavigatingAt) &&
                            nowMs - new Date(pr.arrivedAt ?? pr.startedNavigatingAt!).getTime() >= stuckMs;
                          const label = !pr
                            ? '未開始'
                            : pr.status === 'CLEARED'
                            ? '已過關'
                            : pr.status === 'SOLVING'
                            ? stuck
                              ? '解題中·卡關'
                              : '解題中'
                            : '前往中';
                          const cls =
                            pr?.status === 'CLEARED'
                              ? 'bg-[var(--success-bg)] text-[var(--success)]'
                              : stuck
                              ? 'bg-[var(--danger-bg)] text-[var(--danger)] font-bold'
                              : pr?.status === 'NAVIGATING' || pr?.status === 'SOLVING'
                              ? 'bg-[var(--warning-bg)] text-[var(--warning)]'
                              : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]';
                          return (
                            <td key={s.id} data-label={s.isFinalStage ? '最終壓軸' : `第 ${idx + 1} 關`}>
                              <span className={`px-2 py-0.5 text-xs rounded-[var(--radius-sm)] ${cls}`}>{label}</span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <aside className="surface-panel p-5 flex flex-col gap-4">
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
                        {m.displayName}
                        <button
                          type="button"
                          title={`產生 ${m.displayName} 重連碼`}
                          className="text-[var(--primary)] cursor-pointer"
                          onClick={async () => {
                            const code = await backend.generateRecoveryCode(roomId, m.id);
                            setRecoveryInfo({ name: m.displayName, code });
                          }}
                        >
                          <KeyRound size={13} />
                        </button>
                        <button
                          type="button"
                          title={`移除 ${m.displayName}`}
                          className="text-[var(--danger)] cursor-pointer"
                          onClick={async () => {
                            if (confirm(`確定要移除「${m.displayName}」嗎？`)) {
                              await backend.kickPlayer(roomId, m.id);
                              refresh();
                            }
                          }}
                        >
                          <UserX size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">關卡救援操作</p>
                  {stages.map((s) => {
                    const pr = progress.find((p) => p.participantId === selectedEntry.participantId && p.stageId === s.id);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-[var(--border)]">
                        <span className="truncate">{s.title}</span>
                        <div className="flex gap-1 shrink-0">
                          {pr?.status !== 'SOLVING' && pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title="強制解鎖到達"
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] border border-[var(--border-strong)] hover:bg-[var(--surface-muted)] cursor-pointer"
                              onClick={async () => {
                                await backend.overrideForceArrive(roomId, selectedEntry.participantId, s.id);
                                refresh();
                              }}
                            >
                              <QrCode size={14} />
                            </button>
                          )}
                          {pr?.status !== 'CLEARED' && (
                            <button
                              type="button"
                              title="補發本關徽章"
                              className="px-2 py-1 text-xs rounded-[var(--radius-sm)] bg-[var(--secondary)] text-[var(--secondary-ink)] cursor-pointer"
                              onClick={async () => {
                                await backend.overrideForceClear(roomId, selectedEntry.participantId, s.id);
                                refresh();
                              }}
                            >
                              <Award size={14} />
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
                    onClick={async () => {
                      await backend.adjustParticipantScore(roomId, selectedEntry.participantId, 20, '現場任務獎勵');
                      refresh();
                    }}
                  >
                    +20 分
                  </button>
                  <button
                    type="button"
                    className="btn-outline text-xs flex-1"
                    onClick={async () => {
                      await backend.adjustParticipantScore(roomId, selectedEntry.participantId, -20, '違規扣分');
                      refresh();
                    }}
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
          </aside>
        </section>
      </main>

      <ModalDialog open={broadcastOpen} onClose={() => setBroadcastOpen(false)} title="發送全場廣播公告">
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
              onClick={async () => {
                await backend.sendBroadcast(roomId, broadcastText);
                setBroadcastText('');
                setBroadcastOpen(false);
                refresh();
              }}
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
              請讓 <strong>{recoveryInfo.name}</strong> 在首頁點「輸入 6 碼重連碼接續進度」並輸入以下代碼（15 分鐘內有效，使用一次後舊裝置自動失效）：
            </p>
            <p className="text-4xl font-bold font-mono-code tracking-widest px-6 py-4 rounded-[var(--radius-md)] bg-[var(--surface-muted)] border border-[var(--border-strong)]">
              {recoveryInfo.code}
            </p>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
