import type { ThemeId } from '../../../types/domain';

interface World {
  zenith: string;
  horizon: string;
  water: [string, string];
  masonry: string;
  roof: string;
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
    zenith: '#5aafc9', horizon: '#ffedbb', water: ['#20788c', '#6fcab2'], masonry: '#ffdf9a', roof: '#b53820',
    fog: '#ffe5b9', sun: '#ffeaca', sky: '#fff7dc', ground: '#e0a065',
    strata: ['#85562f', '#c78b44', '#ffe1a1'], foliage: ['#28583c', '#668b3a', '#8f9e36'],
    brass: '#efac29', wood: '#653721', accent: '#cb3018', glow: '#fff6a2',
  },
  manor: {
    zenith: '#150f22', horizon: '#b35049', water: ['#1f1933', '#744057'], masonry: '#975f68', roof: '#34223e',
    fog: '#4b253c', sun: '#ffcc8d', sky: '#e9cafa', ground: '#99432f',
    strata: ['#271929', '#884536', '#d39a56'], foliage: ['#20393a', '#486359', '#c5914b'],
    brass: '#f5ba59', wood: '#362137', accent: '#b12232', glow: '#ffdb83',
  },
  cyber: {
    zenith: '#040d1b', horizon: '#156883', water: ['#061327', '#046380'], masonry: '#294a72', roof: '#0e1c39',
    fog: '#092748', sun: '#abebff', sky: '#b7fdff', ground: '#3671bc',
    strata: ['#071531', '#056389', '#46dbe7'], foliage: ['#11608c', '#289dba', '#69f6ff'],
    brass: '#37eae5', wood: '#123963', accent: '#ff922f', glow: '#79fcff',
  },
  archive: {
    zenith: '#e6bb79', horizon: '#fff4d4', water: ['#365a65', '#98b7a9'], masonry: '#ffefca', roof: '#234452',
    fog: '#f6e3b9', sun: '#fff3d5', sky: '#fff7dc', ground: '#b89c73',
    strata: ['#203d55', '#ae4839', '#ffecbc'], foliage: ['#244e62', '#799182', '#b6462e'],
    brass: '#e4ba70', wood: '#163c56', accent: '#c73d26', glow: '#fff7d8',
  },
} satisfies Record<ThemeId, World>;
