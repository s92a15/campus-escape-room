import { isReusableArt } from '../../supabase/functions/ai-copilot/art';
import { mechanism, type PuzzleFacts } from '../../supabase/functions/ai-copilot/puzzle';
import { incompleteProp, propInputs } from '../../supabase/functions/ai-copilot/contract';
import { generateId } from '../lib/gameLogic';
import { THEMES } from '../themes/themes';
import type { GameBlueprint, PropAsset, PropPromptSource, StageBlueprint } from '../types/domain';

const fold = '沿裁切線剪下，依摺線摺合，黏貼翼朝內，試組核對接縫與面向。';
const layouts = {
  dice: {
    title: '骰子展開圖', note: fold,
    scene: '畫正方體骰子展開圖，四格相連，第二格上下各接一格，六面等大且對面點數相加為七。外緣加黏貼翼、實線裁切線與虛線摺線。',
  },
  solid: {
    title: '立體紙模型', note: fold,
    scene: '畫可摺成立體紙屋的完整展開圖。讓墨河紋路跨過接縫，穿插近似但無法銜接的支流，加上黏貼翼、實線裁切線與虛線摺線。',
  },
  overlay: {
    title: '鏤空對位遮罩', note: '分開裁下、挖空內孔，對齊四角試疊，核對圖形。',
    scene: '並排等大的紋章圖與鏤空遮罩，兩者四角有對位星號。對準時透過開孔能看見連續紋章，孔外保留相似碎紋。標示裁切線，不畫疊合結果。',
  },
  cards: {
    title: '可裁切線索卡', note: '沿裁切線剪下並打散，確認能憑紋理排除近似缺口。',
    scene: '把線索圖卡打散排在同頁，卡邊有裁切線與留白。用能相接的缺口和連續筆勢形成配對，穿插相近的缺口，不畫配對連線。',
  },
  map: {
    title: '方位線索圖', note: '確認圖上方位與現場一致，試走路線。',
    scene: '畫俯視地圖，包含指北標記、地標、溪谷、岔路與可辨認的支線。各條小路粗細相同，不標示終點或正確路線。',
  },
  count: {
    title: '現場點數圖', note: '逐一核對數量、方位與輪廓，確認干擾物可排除。',
    scene: '讓不同姿態的物件自然交錯、輪廓清楚、彼此不重疊，可以逐一辨認及計數。',
  },
  detail: {
    title: '現場觀察圖', note: '核對細節可辨再張貼，不圈選特定物件。',
    scene: '同一畫面並列多個輪廓相近的印記，只有一處筆勢反向。細節清楚，所有圖樣等大且對比一致，不圈選差異。',
  },
};

export function propKind(text: string): keyof typeof layouts {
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
  { pattern: /鳥|燕|雀|鴿/, art: '折翼的小鳥', clue: '會替書頁折角的羽翼' },
  { pattern: /兔/, art: '長耳兔', clue: '豎著長耳、翻頁不發聲的旅人' },
  { pattern: /貓/, art: '捲尾貓', clue: '弓著背、懂得守夜的尾巴' },
  { pattern: /狗|犬/, art: '搖尾巴的狗', clue: '吐著舌頭搖尾的守門人' },
  { pattern: /海星/, art: '海星', clue: '五條手臂向外伸展的海底旅人' },
  { pattern: /魚/, art: '魚', clue: '擺尾吐泡的泳者' },
  { pattern: /蝶/, art: '蝴蝶', clue: '薄翼停在花間的舞者' },
  { pattern: /龜/, art: '烏龜', clue: '背著圓屋的慢行客' },
  { pattern: /星星|星形/, art: '星形', clue: '閃爍的夜行燈' },
  { pattern: /月亮|新月/, art: '彎月', clue: '夜空中彎彎的小舟' },
  { pattern: /太陽/, art: '太陽', clue: '四周放射金光的圓盤' },
  { pattern: /花/, art: '花朵', clue: '迎著晨光舒展花瓣的舞者' },
  { pattern: /葉/, art: '葉片', clue: '一脈分出許多細枝的小舟' },
];

const places = ['圖書館', '公園', '花園', '校門', '走廊', '灰牆', '牆', '窗', '石碑'];

function subjects(source: string) {
  const found = traits.flatMap(trait => {
    const literal = source.search(trait.pattern);
    const index = literal < 0 ? source.indexOf(trait.clue) : literal;
    return index < 0 ? [] : [{ ...trait, index }];
  }).sort((first, second) => first.index - second.index);
  if (found.length) return found;
  if (/動物|三扇窗|三道光影/.test(source)) return traits.slice(0, 3);
  return [{ art: '月牙紋', clue: '披著月牙紋的旅人' }];
}

export function countRiddle(source: string) {
  const place = places.find(name => source.includes(name));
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

function countScene(source: string) {
  const items = subjects(source).map(item => item.art);
  const others = /海星|魚/.test(items.join('')) ? '貝殼、螃蟹、海草'
    : /花朵|葉片/.test(items.join('')) ? '蕨類、莓果、花苞'
    : /動物|兔|鳥|貓|狗|羽翼|長耳|尾巴/.test(source) ? '狐狸、松鼠、刺蝟、貓頭鷹' : '菱形、波紋、螺旋';
  const details = source.match(/(?:[左中右]窗?\s*)?[\d一二兩三四五六七八九十]+\s*[隻頭尾匹顆朵棵個片條]?\s*(?:[紅藍黃綠白黑]色)?(?:兔子?|小?鳥|貓|狗|海星|魚|蝴蝶|烏龜|星星|月亮|太陽|花|葉)/g);
  const windows = /三扇窗|三道光影|左.*中.*右/.test(source) ? '以三扇並排的窗戶為構圖。' : '';
  return windows + '畫出' + items.join('、') + '，混入' + others + '作為干擾。'
    + (details ? '畫面配置：' + details.join('、') + '。' : '');
}

export function propPromptInputs({ userPrompt, questionDraft }: PropPromptSource, input: string) {
  const inputs = { instruction: userPrompt, questionDraft, input };
  if (!propInputs.safeParse(inputs).success) throw new Error(incompleteProp);
  return inputs;
}

export function puzzleFacts(blueprint: GameBlueprint, stage: StageBlueprint): PuzzleFacts {
  const assets = blueprint.props.filter(prop => prop.stageId === stage.id && prop.usageType !== 'BADGE');
  return {
    questionIdea: stage.questionIdea ?? '', questionContent: stage.questionContent, locationNote: stage.locationNote,
    props: assets.flatMap(prop => [prop.promptZh || prop.promptEn, prop.overlayText ?? '', ...prop.clueSpec]).filter(Boolean),
    acceptedAnswers: stage.acceptedAnswers, puzzleSpec: stage.puzzleSpec,
  };
}

export function designProps(blueprint: GameBlueprint, stage: StageBlueprint, prompt: string) {
  const design = blueprint.props.find(prop => prop.stageId === stage.id && prop.isDesign);
  if (design) return blueprint.props.map(prop => prop === design ? { ...prop, promptZh: prompt } : prop);
  return [...blueprint.props, { ...printableProp(blueprint, stage, prompt), isDesign: true }];
}

export function textLayout(idea: string) {
  const puzzle = mechanism(idea);
  const { kind, labels } = puzzle;
  if (kind === 'other' || kind === 'count') return '';
  const subject = kind === 'books' ? '依原文順序並排書脊，書名首字清晰' : kind === 'order'
    ? '每人一張同尺寸名牌，打散位置，不標正確順序' : '逐格繪製符號對照表，密文區使用完全相同的符號';
  const lettering = puzzle.kind === 'table' && puzzle.pairs.length ? puzzle.pairs.map(([symbol, target]) => `「${symbol}」對應「${target}」`)
    : labels.map(label => `「${label}」`);
  return `${subject}。必要文字逐字保留：${lettering.join('、') || '依原文逐項標明'}。`;
}

export function questionPropPrompt(blueprint: GameBlueprint, stage: StageBlueprint, context: PropPromptSource): string {
  const { instruction, questionDraft, input } = propPromptInputs(context, stage.questionContent);
  const source = [...new Set([instruction, questionDraft, input].map(withoutSolution))].join('\n');
  const kind = propKind(source);
  const theme = THEMES[blueprint.themeId];
  const place = places.find(name => source.includes(name)) ?? places.find(name => stage.locationNote.includes(name));
  const style = isReusableArt(blueprint.styleAnchor) ? blueprint.styleAnchor : theme.description;
  const lettering = textLayout(instruction);
  return [
    '繪製一張可直接列印的 A4 闖關道具附件，直式 3:4、300 dpi，正視平面構圖，四周保留安全邊界。',
    (place ? '場景：' + place + '。' : '') + theme.name + '風格，' + style.replace(/[。.]+$/, '') + '。',
    !lettering && kind === 'count' ? countScene(source) : '',
    lettering || layouts[kind].scene,
    '將背景、線索和干擾物整合在同一張成品中。' + (lettering ? '不要多餘文字、' : '不要文字、數字、') + '浮水印、手、桌面或解答標記。',
  ].join('');
}

export function printableProp(blueprint: GameBlueprint, stage: StageBlueprint, prompt = '', title?: string): PropAsset {
  const layout = textLayout(stage.questionIdea ?? '') ? { title: '文字線索卡', note: '逐字核對書名、人名或符號與位置。' } : layouts[propKind(stage.questionContent)];
  return {
    id: generateId('prop'), blueprintId: blueprint.id, stageId: stage.id,
    title: title || [stage.title, layout.title].filter(Boolean).join('｜'),
    usageType: 'PRINTABLE_POSTER', textOverlayMode: 'NO_TEXT', aspectRatio: '3:4',
    promptZh: prompt, promptEn: '', negativePrompt: '', clueSpec: [], status: 'PROMPT_ONLY',
    printNote: 'A4 試印。' + layout.note,
  };
}
