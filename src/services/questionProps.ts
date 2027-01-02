import { buildPropImagePrompt, generateId } from '../lib/gameLogic';
import { THEMES } from '../themes/themes';
import type { GameBlueprint, PropAsset, StageBlueprint } from '../types/domain';

const assembly = '沿實線裁切、沿虛線摺起，將黏貼翼黏合後放置於';
const layouts = {
  dice: {
    title: '骰子展開圖',
    art: '畫可裁剪組合的平面十字展開圖，不畫立體成品。六個等大正方形，直排四格，第二格左右各接一格。標準骰子直排由上至下為二、一、五、六點，左三點、右四點；若題目另有圖案則依指定面配置。外緣實線裁切線、共邊虛線摺線、接縫留梯形黏貼翼。',
    setup: assembly,
  },
  solid: {
    title: '立體紙模型附件',
    art: '依物件的實際面形與相鄰關係畫可裁剪組合的等比例展開圖。各面圖案摺起後方向正確，外緣標實線裁切線，共邊標虛線摺線，接縫留黏貼翼。勿畫成品透視圖。',
    setup: assembly,
  },
  overlay: {
    title: '鏤空對位遮罩',
    art: '將底圖與等尺寸遮罩分區並排，四角加對位記號。遮罩的開孔精準對準底圖線索，標出外框與內孔裁切線，不展示疊合結果。',
    setup: '分別裁下底圖與遮罩，挖空內孔，分開放置於',
  },
  cards: {
    title: '可裁切線索卡',
    art: '把每個線索分成獨立卡片或拼圖碎片，平鋪留間距，畫清楚的裁切線。讓配對特徵或接縫能互相核對，打散版面，不印配對連線或完成圖。',
    setup: '沿裁切線剪開各片，打散後放置於',
  },
  map: {
    title: '方位線索圖',
    art: '以俯視圖呈現題目指定的地標、岔路、相對距離和指北記號，位置不可互換。不加行進箭頭、解答路徑或終點標記。',
    setup: '確認圖上方位與現場一致，張貼於',
  },
  count: {
    title: '現場點數圖',
    art: '只畫供現場張貼佈置的圖案原稿，不畫張貼情境。各組特徵分明，個體完整、不重疊、不遮擋，背景不可出現同類裝飾、倒影或額外個體。',
    setup: '核對各組數量與位置，按原方向張貼於',
  },
  detail: {
    title: '現場觀察圖',
    art: '將題目中的關鍵物件畫成正視細節圖，保留可供比對的紋理、輪廓與相對位置。線索融入物件，不圈選或加箭頭。',
    setup: '張貼於',
  },
};

export function propKind(text: string): keyof typeof layouts {
  if (/骰|色子/.test(text)) return 'dice';
  if (/立體|紙模型|正方體|立方體|長方體|角柱|角錐|展開圖/.test(text)) return 'solid';
  if (/鏤空|遮罩|疊合|疊圖|透明片/.test(text)) return 'overlay';
  if (/配對|拼圖|拼合|碎片|卡片|圖卡|字卡|排序卡/.test(text)) return 'cards';
  if (/地圖|平面圖|方位|指北|羅盤|迷宮|路線圖/.test(text)) return 'map';
  if (/點數圖|動物|海星|幾[隻頭尾匹顆朵棵個]|[\d一二兩三四五六七八九十每]\s*[隻頭尾匹]|數量|數一數|計數|清點|總共|各有幾/.test(text)) return 'count';
  return 'detail';
}

export function observedSubject(text: string) {
  const clauses = text.split(/[，,。；！？\n]/);
  const item = clauses.find(clause => /動物|海星|、|[隻頭尾匹]/.test(clause)) || clauses[0];
  return item.replace(/\s*(?:有?幾|[\d一二兩三四五六七八九十]+)\s*[隻頭尾匹顆朵棵個]/g, '')
    .replace(/^(?:我想要?|請|讓|學生|玩家|小朋友|們|把|在|先|[從由][左右][到至][左右]|按順序|依序|找出|觀察|數一數|數數看|數出|數|清點|計算|看看|尋找)+/, '')
    .replace(/(?:的?數量|並|然後|再把|[從由][左右][到至][左右]|依序|排成|排列|都來|都收到).*$/, '');
}

export function withoutSolution(text: string) {
  return text.replace(/[（(]?\s*(?:正解|答案|謎底)\s*[：:]\s*[^，。；）)\n]+[）)]?/g, '').trim();
}

export function countScene(source: string, answer?: string) {
  const reverse = /[從由]右[到至]左|右窗最早/.test(source);
  const specified = [...source.matchAll(/([\d一二兩三四五六七八九十]+)\s*([隻頭尾匹顆朵棵])\s*([^，,。；、和與！？\n]+)/g)];
  if (specified.length === 3) {
    const subject = specified.map(match => match[3].trim()).join('、');
    const groups = specified.map(([, count, unit, item]) => `${count} ${unit}${item.trim()}`);
    return { subject, groups, reverse };
  }
  const subject = observedSubject(source) || '牆上的動物';
  if (specified.length) return { subject, specified: specified.map(match => match[0]).join('、'), reverse };
  const names = subject.split(/[、和與]/).map(item => item.replace(/^.*(?:上|裡|前)的?/, '').trim()).filter(Boolean);
  if (names.length !== 3 && !/[三3][種群]動物|[三3]扇窗|動物.*(?:[三3][位碼]|順序|排成|排序)/.test(source)) {
    return { subject, reverse };
  }
  const counts = [...(answer?.match(/^\d{3}$/)?.[0] ?? '243')];
  if (reverse) counts.reverse();
  const animals = names.length === 3 ? names : ['兔子', '小鳥', '貓'];
  const groups = animals.map((animal, index) => `${counts[index]} 隻${animal}`);
  return { subject, groups, reverse };
}

function countLayout(source: string, stage: StageBlueprint) {
  const answer = stage.questionType === 'PASSWORD' ? stage.acceptedAnswers[0]?.trim() : undefined;
  const { groups, specified } = countScene(source, answer);
  if (specified) return `嚴格依指定數量繪製：${specified}。`;
  if (groups) {
    const windows = groups.map((group, index) => `${'左中右'[index]}窗 ${group}`);
    return `三個並排的窗格，各有一種動物：${windows.join('、')}。`;
  }
  if (/^[1-9]\d?$/.test(answer ?? '')) return `主體恰好 ${answer} 個，不多不少。`;
  return '畫一個可獨立剪下、重複印製的主體，方便依關卡需要分散佈置。';
}

export function questionImagePrompts(blueprint: GameBlueprint, stage: StageBlueprint, idea = '') {
  const theme = THEMES[blueprint.themeId];
  const scene = [blueprint.title, stage.title, stage.locationNote].filter(text => text.trim()).join('，');
  const subject = withoutSolution(stage.questionContent).replace(/[。！？]+$/, '');
  const source = withoutSolution(idea) || subject || stage.title;
  const primary = propKind(source);
  const kind = primary === 'detail' && !idea ? propKind(stage.title) : primary;
  const layout = layouts[kind];
  const detail = kind === 'count' ? countLayout(source, stage) : '';
  const focus = kind === 'dice' ? '遊戲桌上的骰子，朝下的面被桌面遮住' : observedSubject(subject);
  const visual = kind === 'count' ? focus : kind === 'dice' && /點/.test(subject) ? '標準六面點數骰子' : subject;
  const setting = scene ? `${scene}。` : '';
  const style = `${theme.name}風格，${theme.description}不印題目、文字、數字、浮水印或解答。`;
  return {
    prop: `繪製 A4 直式可列印的${layout.title}。${setting}${visual ? `題材：${visual}。` : ''}${detail}${layout.art}輪廓清晰、對比鮮明，四周留白。${style}`,
    stage: `繪製 4:3 橫式手機關卡場景圖。${setting}視覺焦點：${focus || '現場地標'}。以玩家視角呈現周遭環境，不重現完整道具、確切數量或解題順序。${style}`,
  };
}

export function printableProp(blueprint: GameBlueprint, stage: StageBlueprint, promptZh = questionImagePrompts(blueprint, stage).prop, title?: string): PropAsset {
  const layout = layouts[propKind(promptZh)];
  const asset = {
    id: generateId('prop'), blueprintId: blueprint.id, stageId: stage.id,
    title: title || [stage.title, layout.title].filter(Boolean).join('｜'),
    usageType: 'PRINTABLE_POSTER', textOverlayMode: 'NO_TEXT', aspectRatio: '3:4',
    promptZh, clueSpec: [promptZh], status: 'PROMPT_ONLY',
    printNote: `A4 列印，${layout.setup}：${stage.locationNote || '關卡現場'}`,
  } satisfies Omit<PropAsset, 'promptEn' | 'negativePrompt'>;
  return { ...asset, ...buildPropImagePrompt(asset, blueprint) };
}
