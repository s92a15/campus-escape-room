import { useEffect, useRef } from 'react';
import { Award, Clock, Trophy } from 'lucide-react';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { SoundButton, WindRose } from '../../components/ui/Adventure';
import { Standings } from '../../components/ui/Standings';
import { formatDurationMs } from '../../lib/gameLogic';
import { effectsTier } from './effects';
import type { PlayerSessionState } from '../../types/domain';
import type { GameUpdate } from '../../services/offlineGame';

export function Report({ state, seconds, leave, settlement }: {
  state: PlayerSessionState; seconds: number; leave?: () => void; settlement?: Pick<GameUpdate, 'connection' | 'adjustment'>;
}) {
  const pending = settlement && !leave && settlement.connection !== 'synced' && settlement.connection !== 'closed';
  const correction = settlement?.adjustment ?? 0;
  return <section className="report-scroll surface-panel">
    <WindRose wax />
    <h1>{leave ? '遊戲已結束' : '恭喜全員通關！'}</h1>
    <p>{state.room.title} · {state.player.teamName || state.player.displayName}</p>
    {state.isCompleted && <p className="whitespace-pre-wrap">{state.room.outroSuccessContent}</p>}
    <div className="report-stamp"><Trophy size={21}/>{state.isCompleted ? '全員通關' : '探險結束'}</div>
    <strong className="final-score">{pending ? '暫計分數' : '最終分數'}：{state.totalScore} 分</strong>
    {pending ? <p>通關紀錄已保存在裝置上，連線後會確認首破加分和隊伍成績。</p>
      : settlement?.connection === 'closed' ? <p>部分紀錄未能計入本場成績。徽章保留在這台裝置，排行榜採用主持台確認的分數。</p>
      : correction !== 0 && <p>已依主持台的首破與隊伍紀錄校正 {correction > 0 ? '+' : ''}{correction} 分，已包含在總分內。</p>}
    <div className="flex justify-center gap-4 tabular-nums text-sm">
      {leave && <span className="inline-flex gap-1 items-center"><Clock size={16}/>剩餘 {formatDurationMs(seconds * 1000)}</span>}
      <span className="inline-flex gap-1 items-center"><Award size={16}/>徽章 {state.clearedCount} / {state.totalRequired}</span>
    </div>
    <div className="report-badges">
      {state.stages.map(stage => <div key={stage.id}>
        <BadgeEmblem badge={stage.badgeConfig} themeId={state.room.themeId} unlocked={stage.status === 'CLEARED'} />
        <span>{stage.badgeConfig.label}</span>
      </div>)}
    </div>
    <Standings entries={state.leaderboard} final self={state.participantId}/>
    {leave && <div className="flex justify-center gap-3 flex-wrap"><SoundButton/><button className="btn-secondary" type="button" onClick={leave}>離開房間</button></div>}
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
