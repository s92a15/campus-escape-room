import type { Marker } from './cartography';
import type { Region } from './regions';
import type { ThemeId } from '../../../types/domain';

export interface IslandScene {
  approach: (id: string) => Promise<void>;
  dispose: () => void;
}

interface WorldOptions {
  theme: ThemeId;
  frame: HTMLElement;
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  low: boolean;
  fallback: () => void;
  show: () => void;
}

export function createVista(options: WorldOptions & { hero: boolean }): Pick<IslandScene, 'dispose'>;

export function createIsland(options: WorldOptions & {
  illustration: SVGSVGElement;
  region: Region;
  nodes: Marker[];
  unlocked: string[];
}): IslandScene;
