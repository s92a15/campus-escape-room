import type { Marker, Point } from './cartography';
import type { ThemeId } from '../../../types/domain';

export interface IslandScene {
  approach: (id: string) => Promise<void>;
  dispose: () => void;
}

export function createIsland(options: {
  theme: ThemeId;
  frame: HTMLElement;
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  illustration: SVGSVGElement;
  shore: Point[];
  low: boolean;
  nodes: Marker[];
  unlocked: string[];
  fallback: () => void;
  show: () => void;
}): IslandScene;
