import { Reading, useReading } from '../../../components/ui/Reading';
import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, BookOpen, Castle, ChevronLeft, ChevronRight, Flag, Lock, MapPin, Navigation, Flame, Radar, LibraryBig, RadioTower, ScrollText } from 'lucide-react';
import { WindRose } from '../../../components/ui/Adventure';
import { effectsTier } from '../effects';
import type { PlayerSafeStageView, PlayerSessionState, ThemeId } from '../../../types/domain';
import { Island } from './Island';
import { markers, perIsland, shore, type Marker } from './cartography';
import type { IslandScene } from './scene';

const symbols = { LOCKED: Lock, AVAILABLE: Flag, SOLVING: BookOpen, NAVIGATING: Navigation, CLEARED: BadgeCheck };

interface MapProps extends Pick<PlayerSessionState, 'room' | 'stages'> {
  teamBusy: boolean;
  pending: boolean;
  unlocked: string[];
  onSelect: (stage: PlayerSafeStageView, transition: Promise<void>) => void;
}

export function ExpeditionMap({ room, stages, pending, teamBusy, unlocked, onSelect }: MapProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.innerWidth < 560);
  const reading = useReading();
  const pageSize = compact ? (reading ? 3 : 4) : perIsland;
  const all = markers(stages, teamBusy, pageSize);
  const [first, setFirst] = useState(() => Math.max(0, stages.findIndex(stage => room.orderMode === 'SEQUENTIAL'
    ? stage.status !== 'CLEARED' : unlocked.includes(stage.id))));
  const pages = Math.ceil(all.length / pageSize);
  const page = Math.min(pages - 1, Math.floor(first / pageSize));
  const nodes = all.slice(page * pageSize, (page + 1) * pageSize);
  const scene = useRef<IslandScene | null>(null);
  const hasStages = all.length > 0;
  useEffect(() => {
    if (!frame.current || !window.ResizeObserver) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setCompact(width < 540 || height < 370);
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [hasStages]);
  const select = ({ stage, status }: Marker) => {
    if (pending || status === 'LOCKED' || room.status === 'PAUSED') return;
    onSelect(stage, scene.current?.approach(stage.id) ?? Promise.resolve());
  };
  if (!hasStages) return <p className="empty-note"><Reading>目前沒有可挑戰的關卡，請洽主持人。</Reading></p>;
  return <>
    <div className="map-frame" ref={frame}>
      <MapViewport key={JSON.stringify(nodes.map(node => [node.stage.id, node.status]))} theme={room.themeId}
        name={room.orderMode === 'FREE' ? '探險選關地圖' : '目前關卡地圖'} nodes={nodes} scene={scene}
        pending={pending} paused={room.status === 'PAUSED'} unlocked={unlocked} select={select}/>
    </div>
    {pages > 1 && <div className="map-pages flex justify-center items-center gap-3">
      <button type="button" className="btn-outline" disabled={!page} onClick={() => setFirst((page - 1) * pageSize)}><ChevronLeft size={16}/><Reading>上一區</Reading></button>
      <span aria-live="polite">{page + 1} / {pages}</span>
      <button type="button" className="btn-outline" disabled={page + 1 === pages} onClick={() => setFirst((page + 1) * pageSize)}><Reading>下一區</Reading><ChevronRight size={16}/></button>
    </div>}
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
      const place = location && Array.from(location).length <= 6 ? location : stage.title.split(/[（(]/)[0].trim() || stage.title;
      const letters = Array.from(place);
      const caption = letters.length <= 6 ? place : `${letters.slice(0, 5).join('')}…`;
      const description = [stage.isFinalStage ? '最終壓軸關' : `第 ${stage.orderIndex + 1} 關`, stage.title,
        location, label, `基礎 ${stage.baseScore} 分`,
        status === 'CLEARED' && `得分 ${stage.earnedScore} 分`,
        status !== 'CLEARED' && stage.firstBloodBonus > 0 && (stage.firstClearAvailable === false ? '首通已結算' : `首通 +${stage.firstBloodBonus} 分`),
        status === 'AVAILABLE' && stage.isRecommendedStart && '推薦起點',
      ].filter(Boolean).join(' · ');
      const Landmark = stage.isFinalStage ? { campus: Castle, manor: Castle, cyber: RadioTower, archive: LibraryBig }[theme]
        : status === 'AVAILABLE' ? { campus: Flag, manor: Flame, cyber: Radar, archive: ScrollText }[theme]
        : status === 'NAVIGATING' ? MapPin : Icon;
      return <button key={stage.id} type="button" data-stage={status} data-opened={unlocked.includes(stage.id)} className="map-pin"
        style={{ left: `clamp(${point[0] / 6.4 - 2}%, var(--project-x, ${point[0] / 6.4}%), ${point[0] / 6.4 + 2}%)`,
          top: `clamp(${point[1] / 4.4 - 3}%, var(--project-y, ${point[1] / 4.4}%), ${point[1] / 4.4 + 3}%)` }}
        disabled={pending || status === 'LOCKED'} onClick={() => select(node)} title={description} aria-label={description}>
        <span>
          <Landmark className="flat-landmark" size={stage.isFinalStage ? 43 : 34}/>
          <Icon size={status === 'CLEARED' ? 20 : 15} aria-hidden="true"/>
          <Reading>{stage.isFinalStage ? '終' : stage.orderIndex + 1}</Reading>
          {status === 'CLEARED' && <span className="cleared-label"><Reading>已過關</Reading></span>}
        </span>
        <small><Reading>{caption}</Reading></small>
      </button>;
    })}
  </div>;
}
