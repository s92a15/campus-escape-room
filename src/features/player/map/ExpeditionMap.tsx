import { Reading, ReadingTitle, useReading } from '../../../components/ui/Reading';
import { useEffect, useRef, useState } from 'react';
import { Award, BookOpen, Castle, ChevronLeft, ChevronRight, Flag, Lock, MapPin, Navigation, Flame, Radar, LibraryBig, RadioTower, ScrollText } from 'lucide-react';
import { BadgeEmblem } from '../../../components/ui/BadgeEmblem';
import { WindRose } from '../../../components/ui/Adventure';
import { effectsTier } from '../effects';
import type { PlayerSafeStageView, PlayerSessionState, ThemeId } from '../../../types/domain';
import { Island } from './Island';
import { markers, perIsland, shore, type Marker } from './cartography';
import type { IslandScene } from './scene';

const symbols = { LOCKED: Lock, AVAILABLE: Flag, SOLVING: BookOpen, NAVIGATING: Navigation, CLEARED: Award };

interface MapProps extends Pick<PlayerSessionState, 'room' | 'stages'> {
  teamBusy: boolean;
  pending: boolean;
  unlocked: string[];
  onSelect: (stage: PlayerSafeStageView, transition: Promise<void>) => void;
}

export function ExpeditionMap({ room, stages, pending, teamBusy, unlocked, onSelect }: MapProps) {
  const pageSize = useReading() ? 3 : perIsland;
  const all = markers(stages, teamBusy, pageSize);
  const [first, setFirst] = useState(0);
  const pages = Math.ceil(all.length / pageSize);
  const page = Math.floor(first / pageSize);
  const nodes = all.slice(page * pageSize, (page + 1) * pageSize);
  const scene = useRef<IslandScene | null>(null);
  const select = ({ stage, status }: Marker) => {
    if (pending || status === 'LOCKED' || room.status === 'PAUSED') return;
    onSelect(stage, scene.current?.approach(stage.id) ?? Promise.resolve());
  };
  if (!all.length) return <p className="empty-note"><Reading>目前沒有可挑戰的關卡，請洽主持人。</Reading></p>;
  return <>
    <div className="map-frame">
      <MapViewport key={JSON.stringify(nodes.map(node => [node.stage.id, node.status]))} theme={room.themeId}
        name={room.orderMode === 'FREE' ? '探險選關地圖' : '目前關卡地圖'} nodes={nodes} scene={scene}
        pending={pending} paused={room.status === 'PAUSED'} unlocked={unlocked} select={select}/>
    </div>
    {pages > 1 && <div className="map-pages flex justify-center items-center gap-3">
      <button type="button" className="btn-outline" disabled={!page} onClick={() => setFirst((page - 1) * pageSize)}><ChevronLeft size={16}/><Reading>上一區</Reading></button>
      <span>{page + 1} / {pages}</span>
      <button type="button" className="btn-outline" disabled={page + 1 === pages} onClick={() => setFirst((page + 1) * pageSize)}><Reading>下一區</Reading><ChevronRight size={16}/></button>
    </div>}
    <div className="stage-choices">
      {all.map(node => {
        const { stage, status, label } = node;
        const Icon = symbols[status];
        return <button type="button" className="surface-panel stage-choice" key={stage.id} data-stage={status}
          disabled={pending || status === 'LOCKED'} onClick={() => select(node)}>
          {status === 'CLEARED' ? <BadgeEmblem badge={stage.badgeConfig} themeId={room.themeId} unlocked size="sm"/> :
            <span className="route-sign"><Icon size={22}/></span>}
          <span className="stage-description">
            <strong><ReadingTitle>{`${stage.isFinalStage ? '最終壓軸關' : `第 ${stage.orderIndex + 1} 關`} · ${stage.title}`}</ReadingTitle></strong>
            {stage.locationNote && <span><MapPin size={16}/><Reading>{stage.locationNote}</Reading></span>}
            <span><b><Reading>{label}</Reading></b><span><Reading>基礎 {stage.baseScore} 分</Reading></span>
              {stage.firstBloodBonus > 0 && status !== 'CLEARED' && <span><Reading>{stage.firstClearAvailable === false ? '首通已結算' : `首通 +${stage.firstBloodBonus} 分`}</Reading></span>}
              {status === 'CLEARED' && <b><Reading>得分 {stage.earnedScore} 分</Reading></b>}
              {room.orderMode === 'FREE' && stage.isRecommendedStart && status === 'AVAILABLE' && <b className="text-[var(--primary)]"><Reading>推薦起點</Reading></b>}
            </span>
          </span>
          {status !== 'LOCKED' && <ChevronRight size={19}/>}
        </button>;
      })}
    </div>
  </>;
}

function MapViewport({ name, nodes, scene, select, pending, paused, unlocked, theme }: {
  name: string;
  theme: ThemeId;
  nodes: Marker[]; scene: React.RefObject<IslandScene | null>; select: (node: Marker) => void;
  pending: boolean; paused: boolean; unlocked: string[];
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const initial = useRef({ nodes, unlocked });
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
  useEffect(() => {
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!motion) return;
    const update = () => setReduced(motion.matches);
    motion.addEventListener('change', update);
    return () => motion.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const frame = viewport.current;
    if (!frame || paused || reduced || !window.WebGL2RenderingContext || !window.ResizeObserver) return;
    const tier = effectsTier(navigator);
    if (tier === 'paper') return;
    const canvas = frame.querySelector('canvas');
    const illustration = frame.querySelector<SVGSVGElement>('.island-art');
    if (!canvas || !illustration) return;
    const low = tier === 'light';
    let context: WebGL2RenderingContext | null;
    try {
      context = canvas.getContext('webgl2', { alpha: true, antialias: !low });
    } catch { return; }
    if (!context) return;
    let cancelled = false;
    const stop = () => {
      if (cancelled) return;
      cancelled = true;
      canvas.removeEventListener('webglcontextlost', fallback);
      scene.current?.dispose();
      scene.current = null;
      frame.querySelectorAll<HTMLElement>('.map-pin').forEach(pin => { pin.style.removeProperty('--project-x'); pin.style.removeProperty('--project-y'); });
    };
    const fallback = () => {
      if (cancelled) return;
      stop();
      setReady(false);
    };
    canvas.addEventListener('webglcontextlost', fallback);
    void import('./scene').then(({ createIsland }) => {
      if (cancelled) return;
      scene.current = createIsland({ frame, canvas, context, illustration, shore, low, theme, ...initial.current, fallback, show: () => setReady(true) });
    }).catch(fallback);
    return () => { stop(); setReady(false); };
  }, [scene, paused, reduced, theme]);

  return <div className="island" data-ready={ready} ref={viewport} role="group" aria-label={name}>
    <Island nodes={nodes} theme={theme}/>
    {!paused && !reduced && <canvas key={theme} aria-hidden="true"/>}
    <WindRose/>
    {nodes.map(node => {
      const { stage, point, label, status } = node;
      const Icon = symbols[status];
      const location = stage.locationNote?.trim();
      const limit = nodes.length > 4 ? 3 : 6;
      const place = location && Array.from(location).length <= limit ? location : stage.title.split(/[（(]/)[0].trim() || stage.title;
      const caption = Array.from(place).length <= limit ? place : `第 ${stage.orderIndex + 1} 關`;
      const Landmark = stage.isFinalStage ? { campus: Castle, manor: Castle, cyber: RadioTower, archive: LibraryBig }[theme]
        : status === 'AVAILABLE' ? { campus: Flag, manor: Flame, cyber: Radar, archive: ScrollText }[theme]
        : status === 'NAVIGATING' ? MapPin : Icon;
      return <button key={stage.id} type="button" data-stage={status} data-opened={unlocked.includes(stage.id)} className="map-pin"
        style={{ left: `var(--project-x, ${point[0] / 6.4}%)`, top: `var(--project-y, ${point[1] / 4.4}%)` }}
        disabled={pending || status === 'LOCKED'} onClick={() => select(node)} title={stage.title}
        aria-label={`${stage.title}${stage.title.includes(place) ? '' : ` · ${place}`} · ${label}`}>
        <span>
          <Landmark className="flat-landmark" size={stage.isFinalStage ? 43 : 34}/>
          <Icon size={15}/><Reading>{status === 'CLEARED' ? '回顧' : stage.isFinalStage ? '終' : stage.orderIndex + 1}</Reading>
        </span>
        <small><Reading>{caption}</Reading></small>
      </button>;
    })}
  </div>;
}
