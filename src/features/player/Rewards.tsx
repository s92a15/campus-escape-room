import { useEffect, useRef } from 'react';
import { Award, CheckCircle2, Clock, Trophy } from 'lucide-react';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { SoundButton, WindRose } from '../../components/ui/Adventure';
import { Standings } from '../../components/ui/Standings';
import { isEnded } from '../../components/ui/RoomCountdown';
import { formatDurationMs } from '../../lib/gameLogic';
import { effectsTier } from './effects';
import type { PlayerSafeStageView, PlayerSessionState } from '../../types/domain';
import type { GameUpdate } from '../../services/offlineGame';

function ScoreLines({ state, stage, pending }: {
  state: PlayerSessionState; stage?: PlayerSafeStageView; pending: boolean;
}) {
  const entry = state.leaderboard.find(item => item.participantId === state.participantId);
  const stages = stage ? [stage] : state.stages.filter(item => item.status === 'CLEARED');
  const base = stages.reduce((sum, item) => sum + item.baseScore, 0);
  const first = stages.reduce((sum, item) => sum + (item.isFirstBlood ? item.firstBloodBonus : 0), 0);
  const penalty = stages.flatMap(item => [...item.routeHints, ...item.puzzleHints])
    .reduce((sum, hint) => sum + (hint.unlocked ? hint.penaltyPoints : 0), 0);
  const manual = entry?.scoreAdjustment ?? 0;
  const completion = entry?.completionBonusEarned ?? 0;
  const previous = state.totalScore - manual - completion - (stage?.earnedScore ?? 0);
  return <dl className="score-lines">
    <dt>{stage ? '' : '各關'}基礎分</dt><dd>{base}</dd>
    <dt>提示扣分</dt><dd>{penalty ? `−${penalty}` : '0'}</dd>
    <dt>首通獎勵</dt><dd>+{first}</dd>
    {stage && <><dt>{pending ? '本關暫計' : '本關總分'}</dt><dd>{stage.earnedScore} 分</dd>
      <dt>其他已通關得分</dt><dd>{previous}</dd></>}
    <dt>主持人{manual < 0 ? '扣分' : '加分'}（全場累計）</dt><dd>{manual >= 0 ? '+' : ''}{manual}</dd>
    {state.isCompleted && <><dt>完賽獎勵</dt><dd>+{completion}</dd></>}
    <dt>{pending ? '暫計總分' : '總積分'}</dt><dd>{state.totalScore} 分</dd>
  </dl>;
}

function isPending(connection?: GameUpdate['connection']) {
  return connection !== undefined && !['synced', 'closed'].includes(connection);
}

export function StageReward({ stage, state, connection }: {
  stage: PlayerSafeStageView; state: PlayerSessionState; connection?: GameUpdate['connection'];
}) {
  const pending = isPending(connection);
  return <>
    <div role="status" data-feedback="ok" className="px-4 py-3 rounded-[var(--radius-sm)] bg-[var(--success-bg)] text-[var(--success)] text-sm tabular-nums">
      <ScoreLines state={state} stage={stage} pending={pending}/>
      {pending && stage.firstBloodBonus > 0 && <p>首通獎勵依最後同步的紀錄預估，連線後確認。</p>}
    </div>
    <div className="reward-note surface-panel p-5 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <BadgeEmblem badge={stage.badgeConfig} themeId={state.room.themeId} unlocked size="md" />
        <p className="font-bold text-[var(--success)] flex items-center gap-1.5">
          <CheckCircle2 size={18} />已獲得「{stage.badgeConfig.label}」
        </p>
      </div>
      {stage.storyFragment && <p className="text-sm font-medium">{stage.storyFragment}</p>}
      {stage.explanation && <p className="text-sm text-[var(--ink-muted)]">解答說明：{stage.explanation}</p>}
    </div>
  </>;
}

export function Report({ state, seconds, leave, settlement }: {
  state: PlayerSessionState; seconds: number; leave: () => void; settlement?: Pick<GameUpdate, 'connection'>;
}) {
  const ended = isEnded(state.room);
  const pending = !ended && isPending(settlement?.connection);
  const entry = state.leaderboard.find(item => item.participantId === state.participantId);
  const observedElapsed = useRef(Math.max(0, state.room.timeLimitSec - seconds) * 1000);
  const elapsed = entry?.isCompleted || (ended && state.room.endedAt) ? entry?.effectiveElapsedMs : undefined;
  const everyone = state.leaderboard.length > 0 && state.leaderboard.every(item => item.isCompleted);
  const result = everyone && state.leaderboard.length > 1 ? '全員通關' : state.room.playMode === 'TEAM' ? '全隊通關' : '你已通關';
  return <section className="report-scroll surface-panel">
    <WindRose wax />
    <h1>{ended ? '遊戲已結束' : '恭喜完成挑戰！'}</h1>
    <p>{state.room.title} · {state.player.teamName || state.player.displayName}</p>
    {state.isCompleted && <p className="whitespace-pre-wrap">{state.room.outroSuccessContent}</p>}
    <div className="report-stamp"><Trophy size={21}/>{state.isCompleted ? result : '探險結束'}</div>
    <strong className="final-score">{pending ? '暫計分數' : ended ? '最終分數' : '完賽分數'}：{state.totalScore} 分</strong>
    {settlement?.connection === 'closed' && <p>部分紀錄未能計入本場成績。徽章保留在這台裝置，排行榜採用主持台確認的分數。</p>}
    {pending && <p>已儲存本機進度，連線後確認首通獎勵與成績。</p>}
    <details className="report-details">
      <summary>查看{settlement?.connection !== 'closed' && '計分明細與'}徽章</summary>
      {settlement?.connection !== 'closed' && <ScoreLines state={state} pending={pending}/>}
      {ended && !state.isCompleted && <p>結束時剩餘 {formatDurationMs(seconds * 1000)}</p>}
      <div className="report-badges">
        {state.stages.map(stage => <div key={stage.id}>
          <BadgeEmblem badge={stage.badgeConfig} themeId={state.room.themeId} unlocked={stage.status === 'CLEARED'} />
          <span>{stage.badgeConfig.label}</span>
        </div>)}
      </div>
    </details>
    <div className="flex flex-wrap justify-center gap-4 tabular-nums text-sm">
      <span className="inline-flex gap-1 items-center"><Clock size={16}/>{state.isCompleted ? '完賽耗時' : '遊戲耗時'} {formatDurationMs(elapsed ?? observedElapsed.current)}</span>
      <span className="inline-flex gap-1 items-center"><Award size={16}/>徽章 {state.clearedCount} / {state.totalRequired}</span>
    </div>
    <div className="flex justify-center gap-3 flex-wrap"><SoundButton/><button className="btn-secondary" type="button" onClick={leave}>離開房間</button></div>
    <Standings entries={state.leaderboard} final={ended || everyone} self={state.participantId}/>
  </section>;
}

export function StarPool({ count }: { count: number }) {
  const layer = useRef<HTMLDivElement>(null);
  const previous = useRef(count);
  useEffect(() => {
    const gained = count > previous.current;
    previous.current = count;
    if (!gained || !layer.current || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const pool = layer.current;
    const total = effectsTier(navigator) === 'full' ? pool.childElementCount : 8;
    let frame = 0;
    let elapsed = 0;
    let last = performance.now();
    const tick = (now: number) => {
      elapsed += Math.min(50, now - last);
      last = now;
      const progress = Math.min(1, elapsed / 1150);
      const reach = 1 - (1 - progress) ** 4;
      for (let index = 0; index < total; index++) {
        const particle = pool.children[index];
        if (!(particle instanceof HTMLElement)) continue;
        const angle = index * 2.4;
        const radius = reach * (80 + (index * 37) % 115);
        const left = Math.cos(angle) * radius;
        const top = Math.sin(angle) * radius + progress ** 2 * 165 - 55 * reach;
        particle.style.transform = `translate(${left}px,${top}px) rotate(${angle * reach}rad) scale(${Math.min(1, progress * 8)})`;
        particle.style.opacity = String(1 - progress ** 3);
      }
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    const resume = () => {
      cancelAnimationFrame(frame);
      last = performance.now();
      if (!document.hidden && elapsed < 1150) frame = requestAnimationFrame(tick);
    };
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [count]);
  return <div ref={layer} className="star-pool" aria-hidden="true">{Array.from({ length: 24 }, (_, index) => <i key={index}/>)}</div>;
}
