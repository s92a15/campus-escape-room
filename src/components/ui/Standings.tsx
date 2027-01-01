import { Reading, ReadingName } from './Reading';
import { Award, Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '../../types/domain';
import './standings.css';

function badgeProgress(entry: LeaderboardEntry) {
  return `${entry.clearedCount}/${entry.totalRequired}`;
}

export function Standings({ entries, self, podium = false, final = false }: {
  entries: LeaderboardEntry[]; self?: { id: string; label: string }; podium?: boolean; final?: boolean;
}) {
  return <section className="standings">
    <h2><Trophy size={24}/><Reading>{final ? '最終排行榜' : '即時戰況排行榜'}</Reading></h2>
    {!entries.length && <p className="empty-note"><Reading>{final ? '本場沒有參賽紀錄。' : '尚無排名，等待玩家加入。'}</Reading></p>}
    {podium && entries.length > 0 && <div className="podium" role="list" aria-label="前三名頒獎台">
      {entries.slice(0, 3).map((entry, index) => <div key={entry.participantId} className="plinth" role="listitem" data-place={index + 1}>
        <strong title={entry.name}><ReadingName>{entry.name}</ReadingName></strong>
        <span><Reading>{`${entry.totalScore} 分`}</Reading></span>
        <small><Reading>{`徽章 ${badgeProgress(entry)}`}</Reading></small>
        <div><b className="rank-medal"><span className="sr-only">第</span>{index + 1}<span className="sr-only">名</span></b></div>
      </div>)}
    </div>}
    <ol start={podium ? 4 : 1}>
      {entries.slice(podium ? 3 : 0).map((entry, index) => {
        const rank = index + (podium ? 4 : 1);
        const current = entry.participantId === self?.id;
        return <li key={entry.participantId} data-place={rank} aria-current={current}>
          <b className="rank-medal">{rank}</b><strong title={entry.name}><ReadingName>{entry.name}</ReadingName></strong>
          {current ? <b><Reading>{self.label}</Reading></b> : <>
            <small><Award size={16} aria-label="徽章"/>{badgeProgress(entry)}</small>
            <b><Reading>{`${entry.totalScore} 分`}</Reading></b>
          </>}
        </li>;
      })}
    </ol>
  </section>;
}
