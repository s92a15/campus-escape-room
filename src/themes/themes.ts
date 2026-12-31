import type { ThemeId } from '../types/domain';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  englishName: string;
  description: string;
  badgeFrameStyle: 'stamp-seal' | 'wax-seal' | 'hex-tactical' | 'ink-dossier';
  styleAnchor: string;
  colorMode: 'light' | 'dark';
  previewBg: string;
  previewPrimary: string;
  previewSecondary: string;
  previewInk: string;
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  campus: {
    id: 'campus',
    name: '校園探險',
    englishName: 'Campus Expedition',
    description: '暖紙手帳質感與陶土琥珀色，適合校園實境闖關活動。',
    badgeFrameStyle: 'stamp-seal',
    styleAnchor:
      'warm tactile hand-illustrated field journal style, cream paper texture, terracotta and forest green accents, crisp ink linework, high print clarity',
    colorMode: 'light',
    previewBg: '#FAF7F0',
    previewPrimary: '#D96B27',
    previewSecondary: '#2E6F5E',
    previewInk: '#172B2E',
  },
  manor: {
    id: 'manor',
    name: '神秘古堡',
    englishName: 'Arcane Manor',
    description: '深色書房與黃銅火漆印章，適合推理懸疑或歷史古蹟劇本。',
    badgeFrameStyle: 'wax-seal',
    styleAnchor:
      'atmospheric vintage arcane library illustration, candlelight warm brass gold and deep espresso shadows, aged parchment, fine etching detail',
    colorMode: 'dark',
    previewBg: '#161311',
    previewPrimary: '#D4A351',
    previewSecondary: '#A8383B',
    previewInk: '#F2E9DC',
  },
  cyber: {
    id: 'cyber',
    name: '賽博特務',
    englishName: 'Cyber Agent',
    description: '高對比藍圖戰術終端，適合資訊科技與解密特務劇本。',
    badgeFrameStyle: 'hex-tactical',
    styleAnchor:
      'clean tactical blueprint espionage illustration, deep midnight slate background, crisp cyan and amber schematic lines, high-contrast minimal graphic design',
    colorMode: 'dark',
    previewBg: '#0A0F18',
    previewPrimary: '#00D4C8',
    previewSecondary: '#F5A623',
    previewInk: '#E6F1F5',
  },
  archive: {
    id: 'archive',
    name: '古籍偵探',
    englishName: 'Vintage Archive',
    description: '卷宗檔案夾與雙色墨印，適合圖書館踏查與文史解謎劇本。',
    badgeFrameStyle: 'ink-dossier',
    styleAnchor:
      '1930s detective case dossier illustration, vintage newsprint paper grain, Prussian blue and vermilion stamp ink accents, clean mid-century editorial line art',
    colorMode: 'light',
    previewBg: '#F3ECE1',
    previewPrimary: '#234B6E',
    previewSecondary: '#B33A2B',
    previewInk: '#2A1F18',
  },
};

export const THEME_LIST: ThemeMeta[] = [
  THEMES.campus,
  THEMES.manor,
  THEMES.cyber,
  THEMES.archive,
];

export function applyTheme(themeId: ThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', themeId);
  }
}
