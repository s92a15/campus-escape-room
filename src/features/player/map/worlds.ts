import type { ThemeId } from '../../../types/domain';

interface World {
  fog: string;
  sun: string;
  sky: string;
  ground: string;
  strata: [string, string, string];
  foliage: [string, string, string];
  brass: string;
  wood: string;
  accent: string;
  glow: string;
}

export const worlds = {
  campus: {
    fog: '#ffe5b9', sun: '#ffeaca', sky: '#fff7dc', ground: '#e0a065',
    strata: ['#85562f', '#c78b44', '#ffe1a1'], foliage: ['#28583c', '#668b3a', '#8f9e36'],
    brass: '#efac29', wood: '#653721', accent: '#cb3018', glow: '#fff6a2',
  },
  manor: {
    fog: '#4b253c', sun: '#ffcc8d', sky: '#e9cafa', ground: '#99432f',
    strata: ['#271929', '#884536', '#d39a56'], foliage: ['#20393a', '#486359', '#c5914b'],
    brass: '#f5ba59', wood: '#362137', accent: '#b12232', glow: '#ffdb83',
  },
  cyber: {
    fog: '#092748', sun: '#abebff', sky: '#b7fdff', ground: '#3671bc',
    strata: ['#071531', '#056389', '#46dbe7'], foliage: ['#11608c', '#289dba', '#69f6ff'],
    brass: '#37eae5', wood: '#123963', accent: '#ff922f', glow: '#79fcff',
  },
  archive: {
    fog: '#f6e3b9', sun: '#fff3d5', sky: '#fff7dc', ground: '#b89c73',
    strata: ['#203d55', '#ae4839', '#ffecbc'], foliage: ['#244e62', '#799182', '#b6462e'],
    brass: '#e4ba70', wood: '#163c56', accent: '#c73d26', glow: '#fff7d8',
  },
} satisfies Record<ThemeId, World>;
