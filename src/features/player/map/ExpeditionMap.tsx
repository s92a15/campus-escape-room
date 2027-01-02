import { Reading } from '../../../components/ui/Reading';
import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, BookOpen, Castle, ChevronLeft, ChevronRight, Flag, Lock, MapPin, Navigation, Flame, Radar, LibraryBig, RadioTower, ScrollText } from 'lucide-react';
import { WindRose } from '../../../components/ui/Adventure';
import { effectsTier } from '../effects';
import { stageHeading, stageName } from '../stageTitle';
import { FittedStageTitle } from '../FittedStageTitle';
import type { PlayerSafeStageView, PlayerSessionState, ThemeId } from '../../../types/domain';
import { Island } from './Island';
import { markers, pageStarts, type Marker } from './cartography';
import { regionFor, type Region } from './regions';
import type { IslandScene } from './scene';

const symbols = { LOCKED: Lock, AVAILABLE: Flag, SOLVING: BookOpen, NAVIGATING: Navigation, CLEARED: BadgeCheck };

interface MapProps extends Pick<PlayerSessionState, 'room' | 'stages'> {
  totalStages: number;
  teamBusy: boolean;
  pending: boolean;
  unlocked: string[];
  onSelect: (stage: PlayerSafeStageView, transition: Promise<void>) => void;
}

export function ExpeditionMap({ room, stages, totalStages, pending, teamBusy, unlocked, onSelect }: MapProps) {
  const starts = pageStarts(totalStages).filter(start => start < stages.length);
  const [chosen, setChosen] = useState<number>();
  const scene = useRef<IslandScene | null>(null);
  if (!stages.length) return <p className="empty-note"><Reading>目前沒有可挑戰的關卡，請洽主持人。</Reading></p>;
  const focus = stages.findIndex(stage => room.orderMode === 'SEQUENTIAL'
    ? stage.status !== 'CLEARED' : unlocked.includes(stage.id) || stage.status === 'SOLVING' || stage.status === 'NAVIGATING');
  const page = Math.min(starts.length - 1, chosen ?? starts.filter(start => start > 0 && start <= focus).length);
  const region = regionFor(room.themeId, page);
  const nodes = markers(stages.slice(starts[page], starts[page + 1]), teamBusy, region.layout);
  const select = ({ stage, status }: Marker) => {
    if (pending || status === 'LOCKED' || room.status === 'PAUSED') return;
    onSelect(stage, scene.current?.approach(stage.id) ?? Promise.resolve());
  };
  return <>
    <div className="map-frame">
      <MapViewport key={JSON.stringify([room.themeId, page, ...nodes.map(node => [node.stage.id, node.status])])} theme={room.themeId} region={region}
        name={room.orderMode === 'FREE' ? '探險選關地圖' : '目前關卡地圖'} nodes={nodes} scene={scene}
        pending={pending} paused={room.status === 'PAUSED'} unlocked={unlocked} select={select}/>
    </div>
    {starts.length > 1 && <div className="map-pages">
      <button type="button" className="btn-outline" disabled={!page || pending} onClick={() => setChosen(page - 1)}><ChevronLeft size={16}/><Reading>上一區</Reading></button>
      <strong aria-live="polite"><Reading>{region.name}</Reading></strong>
      <span aria-live="polite">{page + 1} / {starts.length}</span>
      <button type="button" className="btn-outline" disabled={page + 1 === starts.length || pending} onClick={() => setChosen(page + 1)}><Reading>下一區</Reading><ChevronRight size={16}/></button>
    </div>}
  </>;
}

function MapViewport({ name, nodes, scene, select, pending, paused, unlocked, theme, region }: {
  name: string;
  theme: ThemeId;
  region: Region;
  nodes: Marker[]; scene: React.RefObject<IslandScene | null>; select: (node: Marker) => void;
  pending: boolean; paused: boolean; unlocked: string[];
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const initial = useRef({ nodes, unlocked, region });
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
      scene.current = createIsland({ frame, canvas, context, illustration, low, theme, ...initial.current, fallback, show: () => setReady(true) });
    }).catch(fallback);
    return () => { stop(); setReady(false); };
  }, [scene, paused, reduced, theme]);

  return <div className="island" data-ready={ready} data-pins={nodes.length} ref={viewport} role="group" aria-label={name}>
    <Island nodes={nodes} theme={theme} region={region}/>
    {!paused && !reduced && <canvas key={theme} aria-hidden="true"/>}
    <WindRose/>
    {nodes.map(node => {
      const { stage, point, label, status } = node;
      const Icon = symbols[status];
      const location = stage.locationNote?.trim();
      const caption = location && Array.from(location).length <= 6 ? location : stageName(stage) || stage.title;
      const description = [stageHeading(stage, stage.isFinalStage ? '最終壓軸關' : undefined),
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
        <small><FittedStageTitle>{caption}</FittedStageTitle></small>
      </button>;
    })}
  </div>;
}
