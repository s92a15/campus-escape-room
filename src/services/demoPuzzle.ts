import { mechanism, orderedNames, quantities } from '../../supabase/functions/ai-copilot/puzzle';
import { puzzleSpec, solveSpec, specQualityProblem, type PuzzleDesign, type PuzzleSpec } from '../../supabase/functions/ai-copilot/spec';
import type { AiFieldAssistRequest } from '../types/domain';

function design(idea: string): PuzzleDesign {
  const { kind, labels } = mechanism(idea);
  if (kind === 'books') {
    const titles = labels.length ? labels : ['星光', '河岸', '夜行'];
    if (/右到左|右至左/.test(idea)) titles.reverse();
    return { kind, entities: titles.map(name => ({ name, quantity: 1 })) };
  }
  if (kind === 'order') {
    const names = labels.length ? labels : ['小安', '小美', '小明'];
    const order = orderedNames(idea.replace(/[\s「」]/g, ''), names) ?? names;
    const items = ['鉛筆', '水壺', '雨傘', '書包'];
    return { kind, order, readout: /尾字/.test(idea) ? 'last' : /首字/.test(idea) ? 'first' : 'names',
      entities: names.map((name, index) => ({ name, quantity: 1, item: items[index] ?? `圖案${index + 1}` })) };
  }
  const counts = quantities(idea);
  const objects = counts.length ? counts : [{ name: '鳥', count: '3' }, { name: '魚', count: '4' }, { name: '貓', count: '2' }];
  const features = new Map([['鳥', '羽翼'], ['魚', '魚鰭'], ['貓', '捲尾'], ['海星', '五臂'], ['兔', '長耳']]);
  const positions = idea.match(/[左中右]窗/g) ?? [];
  return { kind: 'count', operation: /總共|合計|總數|加起來|加總/.test(idea) ? 'sum' : 'concat',
    entities: objects.map(({ name, count }, index) => ({ name, quantity: Number(count), clue: features.get(name) ?? `${name}的輪廓`, position: positions[index] })) };
}

export function demoSpec(idea: string) {
  const plan = design(idea);
  const answer = solveSpec(plan);
  const result = puzzleSpec.safeParse({ ...plan, answer, format: { type: /^\d+$/.test(answer) ? 'digits' : 'text', slots: Array.from(answer).length } });
  if (!result.success) throw new Error('本機示範無法驗算這份規格，請確認物件、順序與數量。');
  const problem = specQualityProblem(result.data);
  if (problem) throw new Error(problem);
  return result.data;
}

export function demoPuzzle(request: AiFieldAssistRequest, spec: PuzzleSpec) {
  const draft = (text: string) => ({ suggestions: [text] });
  const motif = spec.kind === 'books' ? '書脊' : spec.kind === 'order' ? '名牌' : spec.entities[0].clue;
  const layout = spec.requiredProps.join('、');
  switch (request.field) {
    case 'questionContent':
      if (spec.kind === 'books') return draft('書脊並肩，開頭的微光從左至右接連亮起。');
      if (spec.kind === 'order') return draft(`${spec.order.slice(1).map((name, index) => `${spec.order[index]}早於${name}`).reverse().join('，')}。名牌上，誰的腳步最早響起？`);
      return draft(`${spec.entities.map(entity => entity.clue).join('、')}，從左至右各自成群，${spec.operation === 'sum' ? '最後匯聚成同一群' : '一群接著一群'}。`);
    case 'propPrompt': return draft(`繪製一張直式 A4（3:4），正視平面、安全邊界。${spec.kind === 'order' ? '名牌打散，人物與物品逐卡配對' : spec.kind === 'books' ? '書脊從左到右逐字印上書名' : '各區從左到右分開繪製，不印數字'}：${layout}。輪廓清晰，不加多餘文字。`);
    case 'stageTitle': return draft(`${motif}的暗語`);
    case 'routeRiddle': return draft('熟悉的地方正等著你，你還記得它的模樣嗎？');
    case 'routeHint': return draft('回想目的地原本的模樣。');
    case 'hintContent': case 'puzzleHints': {
      const content = [`${motif}有什麼不同？`, `${motif}與旁邊的排列有什麼關係？`, `回頭核對${motif}的每個細節，是否有遺漏？`];
      if (request.field === 'hintContent') return draft(content[Math.min(request.hintIndex, 2)]);
      return { ...draft('三段提示'), hintsDraft: content.map((content, index) => ({ title: `提示 ${index + 1}`, content, unlockDelaySec: index * 30, penaltyPoints: 10 })) };
    }
    case 'explanation': {
      const rule = spec.kind === 'count' ? spec.operation === 'sum' ? '加總各區數量' : '串接各區數量' : spec.kind === 'books' ? '取書名首字' : `先後順序為${spec.order.join('、')}`;
      return draft(`${layout}。${rule}，正解是「${spec.answer}」。`);
    }
  }
}
