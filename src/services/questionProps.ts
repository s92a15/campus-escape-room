import { isReusableArt } from '../../supabase/functions/ai-copilot/art';
import { buildPropImagePrompt, generateId } from '../lib/gameLogic';
import { THEMES } from '../themes/themes';
import type { GameBlueprint, PropAsset, PropPlan, StageBlueprint } from '../types/domain';

const fold = '後製套用驗證過的等比例展開圖，補上實線裁切線、虛線摺線與黏貼翼。依面向貼圖，裁剪、摺合並試組，確認接縫與朝向。';
const layouts = {
  dice: {
    title: '骰子展開圖素材', base: 'blank square face texture with an unmarked center',
    library: 'loose pip symbols, floral stamps, abstract emblems and border swatches',
    mix: 'intermixed rosettes, dots and similar geometric motifs, never printed on faces',
    assembly: `${fold}骰子點位與對面關係由後製決定，不讓模型代排。`, focus: '遊戲區周圍的光影，面上的細節在視野外',
  },
  solid: {
    title: '立體紙模型素材', base: 'seamless paper stock and neutral blank panel borders',
    library: 'detached ornamental surface patches, ink strokes and edge textures',
    mix: 'interleaved similar curved strokes and broken seams, no joined edges or completed form',
    assembly: `${fold}相鄰面與跨面紋路在試組後核對。`, focus: '手作區的紙影，不展示完成品',
  },
  overlay: {
    title: '鏤空對位遮罩素材', base: 'unmarked translucent paper texture with a plain rim',
    library: 'isolated crests, stars and fragments of ornamental silhouettes',
    mix: 'scattered similar heraldic fragments with varied contours, no revealed silhouette',
    assembly: '後製對齊等尺寸底圖與遮罩，再加對位標記、開孔與裁切線。分開裁下、挖空內孔，試疊並排除其他讀法。', focus: '透入室內的微光與紙影',
  },
  cards: {
    title: '可裁切線索卡素材', base: 'reusable blank card border with an empty interior',
    library: 'detached card motifs, brush strokes, torn edges and silhouette fragments',
    mix: 'interspersed lookalike fragments with similar notches and subtly different strokes, no matched pairs',
    assembly: '後製決定配對關係、接縫與裁切線，打散卡片後試拼。確認近似缺口能憑紋理排除，不印連線或完成圖。', focus: '圖案朝下的散落紙片',
  },
  map: {
    title: '方位線索圖素材', base: 'empty top-down terrain canvas with a quiet map border, no plotted routes',
    library: 'detached trees, landmarks, river bends, paths and junctions in overhead projection',
    mix: 'intermixed similar landmarks and alternate forks, disconnected and without destinations or arrows',
    assembly: '後製定位地標、岔路與指北標記，確認圖上方位與現場一致。保留可排除的支路，不標出終點或正確路線。', focus: '路口周圍的景色，不展示路網',
  },
  count: {
    title: '現場點數圖素材', base: 'empty backdrop with a single continuous border, no internal divisions or slots',
    library: 'varied silhouettes, poses and surface patterns',
    mix: 'interleaved lookalikes in varied poses, mixed species or shapes with visible distinguishing traits',
    assembly: '後製才依題意複製、增減、分布及定位素材。讓多種候選交錯混雜、輪廓完整、互不遮擋，逐一核對數量可數，不能靠分區總數猜中。', focus: '遠處的觀察區，細節隱在光影裡',
  },
  detail: {
    title: '現場觀察圖素材', base: 'neutral blank display surface with a subtle empty frame',
    library: 'engraved motifs, contour variants, surface details and ornamental impressions',
    mix: 'near-identical silhouettes with varied textures and stroke directions, no highlighted difference',
    assembly: '後製選用與現場相符的細節，混入輪廓相近的候選，核對差異可辨再張貼。不要圈選或突出特定物件。', focus: '現場地標的遠景，細節留在畫面之外',
  },
} satisfies Record<PropPlan['kind'], Record<'title' | 'base' | 'library' | 'mix' | 'assembly' | 'focus', string>>;

export function propKind(text: string): PropPlan['kind'] {
  if (/骰|色子|六面小屋/.test(text)) return 'dice';
  if (/立體|紙模型|正方體|立方體|長方體|角柱|角錐|展開圖|紙屋站起/.test(text)) return 'solid';
  if (/鏤空|遮罩|疊合|疊圖|透明片|四角的星辰/.test(text)) return 'overlay';
  if (/配對|拼圖|拼合|碎片|卡片|圖卡|字卡|排序卡|裂紋在紙邊/.test(text)) return 'cards';
  if (/地圖|平面圖|方位|指北|羅盤|迷宮|路線圖|岔路口的旅人/.test(text)) return 'map';
  if (/點數圖|幾[隻頭尾匹顆朵棵個]|[\d一二兩三四五六七八九十每]\s*[隻頭尾匹顆朵棵]|數量|數一數|數出|計數|清點|總共|各有幾|[三3]種動物|靜默帳本|左\D*\d+.+中\D*\d+.+右\D*\d+/.test(text)) return 'count';
  return 'detail';
}

export function withoutSolution(text: string) {
  return text.replace(/[（(]?\s*(?:正解|答案|謎底)\s*(?:[：:=]|是|為)\s*[^，。；）)\n]+[）)]?/g, '').trim();
}

const traits = [
  { pattern: /鳥|燕|雀|鴿/, art: 'birds folding their wings over paper', clue: '會替書頁折角的羽翼' },
  { pattern: /兔/, art: 'long-eared rabbits crouching near books', clue: '豎著長耳、翻頁不發聲的旅人' },
  { pattern: /貓/, art: 'watchful cats with curled tails', clue: '弓著背、懂得守夜的尾巴' },
  { pattern: /狗|犬/, art: 'dogs with wagging tails', clue: '吐著舌頭搖尾的守門人' },
  { pattern: /海星/, art: 'starfish', clue: '五條手臂向外伸展的海底旅人' },
  { pattern: /魚/, art: 'fish', clue: '擺尾吐泡的泳者' },
  { pattern: /蝶/, art: 'butterflies', clue: '薄翼停在花間的舞者' },
  { pattern: /龜/, art: 'turtles', clue: '背著圓屋的慢行客' },
  { pattern: /星星|星形/, art: 'stars', clue: '閃爍的夜行燈' },
  { pattern: /月亮|新月/, art: 'moons', clue: '夜空中彎彎的小舟' },
  { pattern: /太陽/, art: 'suns', clue: '四周放射金光的圓盤' },
  { pattern: /花/, art: 'flowers', clue: '迎著晨光舒展花瓣的舞者' },
  { pattern: /葉/, art: 'leaves', clue: '一脈分出許多細枝的小舟' },
];

const settings = [
  ['圖書館', 'library'], ['公園', 'park'], ['花園', 'garden'], ['校門', 'school entrance'],
  ['走廊', 'corridor'], ['灰牆', 'grey wall'], ['牆', 'wall'], ['窗', 'window'], ['石碑', 'stone monument'],
];

function subjects(source: string) {
  const found = traits.flatMap(trait => {
    const index = source.includes(trait.clue) ? source.indexOf(trait.clue) : source.search(trait.pattern);
    return index < 0 ? [] : [{ ...trait, index }];
  }).sort((first, second) => first.index - second.index);
  if (found.length) return found;
  if (/動物|三扇窗|三道光影/.test(source)) return traits.slice(0, 3);
  return [{ art: 'crescent-patterned motifs', clue: '披著月牙紋的旅人' }];
}

export function countRiddle(source: string) {
  const place = settings.find(([name]) => source.includes(name))?.[0];
  const visitors = subjects(source).map(item => item.clue);
  if (visitors.length === 3) {
    const verses = visitors.map((visitor, index) => `${['左窗停著', '中窗躲著', '右窗映著'][index]}${visitor}`);
    if (/[從由]右[到至]左|右窗最早/.test(source)) verses.reverse();
    const setting = place && place !== '窗' ? `${place}的` : '';
    return `暮色壓低了${setting}玻璃，三道光影各自守著一扇窗。${verses.join('；')}。晚風沿著窗緣掠過，門鎖只認得牠們留下的靜默帳本。`;
  }
  const color = source.match(/紅色|藍色|黃色|綠色|白色|黑色/)?.[0];
  return `暮色染上${place || '長廊'}。${color ? `一身${color}、` : ''}${visitors.join('和')}悄悄赴約，微光替來客寫下靜默帳本。`;
}

function mixedSubjects(source: string) {
  const items = subjects(source).map(item => item.art);
  const others = items.includes('starfish') || items.includes('fish') ? ['scallop shells', 'crabs', 'seaweed', 'coral']
    : items.includes('flowers') || items.includes('leaves') ? ['ferns', 'berries', 'buds', 'petals']
    : /動物|兔|鳥|貓|狗|羽翼|長耳|尾巴/.test(source) ? ['foxes', 'squirrels', 'hedgehogs', 'owls', 'mice']
    : ['rosettes', 'wave patterns', 'diamonds', 'spirals'];
  return [...items, ...others].sort().join(', ');
}

export const artRule = 'A4 print sheet, 3:4 artwork within safe margins, 300 dpi, bleed allowance. Flat front-facing orthographic artwork, crisp edges, even lighting, plain solid background for easy removal. No text, labels, numbers, watermark, hands, tabletop, 3D render or mockup.';

export function questionImagePrompts(blueprint: GameBlueprint, stage: StageBlueprint, idea = ''): PropPlan & { stage: string } {
  const theme = THEMES[blueprint.themeId];
  const source = withoutSolution(idea) || withoutSolution(stage.questionContent) || withoutSolution(stage.title);
  const primary = propKind(source);
  const kind = primary === 'detail' && !idea ? propKind(stage.title) : primary;
  const layout = layouts[kind];
  const [place, setting] = settings.find(([name]) => `${source} ${stage.locationNote}`.includes(name)) ?? [];
  const style = isReusableArt(blueprint.styleAnchor) ? blueprint.styleAnchor : theme.styleAnchor.replace(/\d+s\b/g, 'vintage');
  const context = `${setting ? `${setting} theme. ` : ''}${style}. ${artRule}`;
  const motifs = kind === 'count' ? mixedSubjects(source) : layout.library;
  const variety = 'Mix varied poses, shapes and colors at equal scale, fully visible, individually countable, non-overlapping. No groups, fixed quantities, ordering, coordinates, highlights or solution marks.';
  return {
    kind,
    base: `Reusable blank background: ${layout.base}. Empty interior, no objects or predetermined layout. ${context}`,
    prop: `Reusable cutout asset library: ${motifs}. Include varied lookalikes and distractors, with generous cutting space around each silhouette. ${variety} ${context}`,
    distractors: `Dense mixed distractor layer: ${layout.mix}. Scatter ${motifs} naturally with clear gaps. ${variety} ${context}`,
    stage: `繪製 4:3 橫式手機場景圖。${place ? `${place}。` : ''}${layout.focus}。${theme.name}風格，${theme.description}玩家視角，不重現完整道具、目標特徵、確切數量或解題順序，不印文字或浮水印。`,
    breakdown: `${layout.title}：底圖只留無字框線，素材庫提供可去背、可裁切的獨立圖件，干擾層混入特徵相近但能排除的候選。`,
    assembly: `${layout.assembly}精準數量、排列、座標與標記只在後製設定。保留出血及安全邊界，A4 原尺寸試印。`,
    reuse: '保留空白底圖、去背單體與干擾層的原檔。複用時只換合成層，勿採信模型生成的數量；請另一人依謎面盲測，確認無暗示且只有一種合理解讀。',
  };
}

export function printableProp(blueprint: GameBlueprint, stage: StageBlueprint, plan: PropPlan = questionImagePrompts(blueprint, stage), title?: string): PropAsset {
  const asset = {
    id: generateId('prop'), blueprintId: blueprint.id, stageId: stage.id,
    title: title || [stage.title, layouts[plan.kind].title].filter(Boolean).join('｜'),
    usageType: 'PRINTABLE_POSTER', textOverlayMode: 'NO_TEXT', aspectRatio: '3:4',
    promptZh: `道具拆解：${plan.breakdown}\n複用防呆：${plan.reuse}`,
    clueSpec: [plan.prop, plan.base, plan.distractors], status: 'PROMPT_ONLY',
    printNote: `後製合成：${plan.assembly}`,
  } satisfies Omit<PropAsset, 'promptEn' | 'negativePrompt'>;
  return { ...asset, ...buildPropImagePrompt(asset, blueprint) };
}
