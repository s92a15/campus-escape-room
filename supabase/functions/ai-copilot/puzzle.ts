import { specTerms, type PuzzleSpec } from './spec.ts';

export interface PuzzleFacts {
  puzzleSpec?: PuzzleSpec;
  questionIdea: string;
  questionContent: string;
  locationNote: string;
  props: string[];
  acceptedAnswers: string[];
}

export function titleKey(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
}

function unique(values: string[]) {
  return [...new Set(values)];
}

function numerals(value: string) {
  return value.normalize('NFKC').replace(/兩/g, '二').replace(/[零一二三四五六七八九十]+/g, word => {
    const digits = '零一二三四五六七八九';
    if (!word.includes('十')) return Array.from(word, digit => digits.indexOf(digit)).join('');
    const [tens, ones] = word.split('十');
    return String((tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0));
  });
}

export function quantities(value: string) {
  const text = numerals(value).replace(/\s+/g, '');
  const objects = '海星|蝴蝶|兔子?|小?鳥|魚|貓|狗|烏龜|星星|月亮|太陽|花朵?|葉片?|蘋果|鉛筆|氣球|書本?|球|樹';
  const numberFirst = new RegExp(`(\\d+)[隻頭尾匹顆朵棵個片本枚條支台]?(?:[紅藍黃綠白黑]色?)?(${objects})`, 'g');
  const nameFirst = new RegExp(`(?<![\\d隻頭尾匹顆朵棵個片本枚條支台])(${objects})(?:有|共|各|為|×|:|x)?(\\d+)[隻頭尾匹顆朵棵個片本枚條支台]`, 'gi');
  return [...Array.from(text.matchAll(numberFirst), match => ({ name: match[2], count: match[1], index: match.index })),
    ...Array.from(text.matchAll(nameFirst), match => ({ name: match[1], count: match[2], index: match.index }))]
    .sort((first, second) => first.index - second.index).map(item => ({ ...item, name: item.name.replace(/^小鳥$/, '鳥').replace(/兔子/, '兔') }));
}

export function orderedNames(idea: string, names: string[]) {
  idea = idea.replace(/(?:卻|則|還|剛好|恰好|就|反而|總是|明明)(?=排在|站在|比|在|早於|晚於|先於|緊跟)/g, '');
  const edges = new Map(names.map(name => [name, new Set<string>()]));
  for (const first of names) for (const second of names) {
    if (first === second) continue;
    if (['在', '排在', '站在', '比'].some(link => ['前', '之前', '的前', '左', '的左', '早', '先', '高'].some(end => idea.includes(first + link + second + end)))
      || ['先於', '早於', '高於', '→', '>'].some(link => idea.includes(first + link + second))) edges.get(second)?.add(first);
    if (['在', '排在', '站在', '比'].some(link => ['後', '之後', '的後', '右', '的右', '晚', '矮'].some(end => idea.includes(first + link + second + end)))
      || ['緊跟', '晚於', '跟在', '後於'].some(link => idea.includes(first + link + second))) edges.get(first)?.add(second);
  }
  const ordered: string[] = [];
  while (edges.size) {
    const ready = [...edges].filter(([, before]) => !before.size);
    if (ready.length !== 1) return;
    const name = ready[0][0];
    ordered.push(name);
    edges.delete(name);
    for (const before of edges.values()) before.delete(name);
  }
  if (/矮到高|低到高|右到左|晚到早|後到前/.test(idea)) ordered.reverse();
  return ordered;
}

export function mechanism(idea: string) {
  const source = idea.replace(/(?:正解|答案|謎底)\s*(?:[：:=]|是|為)\s*[^，。；\n]+/g, '');
  const books = Array.from(source.matchAll(/《([^》]+)》/g), match => match[1]);
  const quoted = Array.from(source.matchAll(/[「“"]([^」”"\n]+)[」”"]/g), match => match[1]);
  const list = source.match(/(?:書名|人名|名字|人物|學生|角色|名牌|排序)(?:(?:分別)?(?:為|是|有|如下)[：: ]*|[：: ]+)([\p{L}]{1,12}(?:[、,，][\p{L}]{1,12})+)/u)?.[1];
  const items = list?.split(/[、,，]/).filter(item => !/^(?:依|按|排|從|由|用|照)|在.+[前後]|比.+[早晚高矮]/.test(item)) ?? [];
  const names = unique(source.match(/(?:小|阿)[\u4e00-\u9fff]/g) ?? []);
  if (/藏頭|書名/.test(source) || books.length) return { kind: 'books', labels: books.length ? books : quoted.length ? quoted : items } as const;
  const counting = /計數|數一數|數量|清點|數出|幾隻|幾個|總數|加總|各有多少/.test(source) || quantities(source).length > 0;
  if (/人名|人物排序|排隊|高矮|站位|名次/.test(source) || (!counting && (/排序|排出|先後|排在/.test(source) || names.length >= 2))) {
    return { kind: 'order', labels: items.length >= 2 ? unique(items) : names.length >= 2 ? names : unique(quoted) } as const;
  }
  if (/對照表|符號表|對應表|符號對照|字母表/.test(source)) {
    const pairs = Array.from(source.matchAll(/([\p{L}\d★▲●◆■○△☆]{1,5})\s*(?:=|＝|→|對應)\s*([\p{L}\d★▲●◆■○△☆]{1,5})/gu), match => [match[1], match[2]]);
    return { kind: 'table', labels: unique([...quoted, ...pairs.flat()]), pairs } as const;
  }
  if (counting) return { kind: 'count', labels: [] } as const;
  return { kind: 'other', labels: [] } as const;
}

export function deriveAnswer({ questionIdea, questionContent, props, puzzleSpec }: PuzzleFacts) {
  if (puzzleSpec) return puzzleSpec.answer;
  const { kind, labels } = mechanism(questionIdea);
  const layout = props.join('\n');
  const explicit = questionIdea.match(/(?:正解|答案|謎底)\s*(?:[：:=]|是|為)\s*[「“"]?([\p{L}\d]+)/u)?.[1];
  if (kind === 'count') {
    const given = quantities(questionIdea);
    const counts = given.length ? given : quantities(layout);
    if (!counts.length || new Set(counts.map(item => item.name)).size !== counts.length) return;
    if (/總共|合計|總數|加起來/.test(questionIdea)) return String(counts.reduce((sum, item) => sum + Number(item.count), 0));
    if (counts.length > 1 && !/順序|依序|排列|排成|左.*右|右.*左|依.*序|連成|拼成|密碼/.test(questionIdea)) return;
    const sequence = questionIdea.replace(/排成|排列|組成|連成|的順序/g, '。')
      .match(/(?:按|依|順序[為是：:]?)\s*([\p{L}]{1,3}(?:[、→,][\p{L}]{1,3})+)/u)?.[1].split(/[、→,]/);
    if (sequence && sequence.length === counts.length && sequence.every(name => counts.some(item => item.name === name))) {
      return sequence.map(name => counts.find(item => item.name === name)?.count).join('');
    }
    if (/右到左|右至左/.test(questionIdea) && !/右[^，、。]*\d+.*左[^，、。]*\d+/.test(questionIdea)) counts.reverse();
    return counts.map(item => item.count).join('');
  }
  if (kind === 'books' && labels.length >= 2 && /藏頭|首字|第一個字/.test(questionIdea)) {
    if (/重排|打亂|排序|由短|由長|由小|由大/.test(questionIdea)) return explicit;
    const titles = /右到左|右至左/.test(questionIdea) ? [...labels].reverse() : labels;
    return titles.map(title => Array.from(title)[0]).join('');
  }
  if (kind === 'order' && labels.length >= 2) {
    const ordered = orderedNames(questionIdea.replace(/[\s「」]/g, ''), labels)
      ?? orderedNames(`${questionContent}。${layout}`.replace(/[\s「」]/g, ''), labels);
    if (ordered && !/編號|代碼|數字|代號/.test(questionIdea)) {
      if (/首字|第一個字/.test(questionIdea)) return ordered.map(name => name[0]).join('');
      if (/尾字|最後一字|第二個字/.test(questionIdea)) return ordered.map(name => name.at(-1)).join('');
      return ordered.join('');
    }
  }
  if (questionContent.trim() && layout.trim()) return explicit;
}

export function leaksAnswer(text: string, answers: string[]) {
  const value = titleKey(numerals(text));
  return answers.some(answer => {
    const key = titleKey(numerals(answer));
    if (!key) return false;
    if (/^\d+$/.test(key)) {
      const digits = key.length === 1 ? titleKey(text) : value;
      return digits.match(/\d+/g)?.includes(key) ?? false;
    }
    return value.includes(key);
  });
}

export function matchesTheme(text: string, sources: string[]) {
  const clean = titleKey(text);
  return sources.some(source => {
    const words = titleKey(source);
    for (let index = 0; index < words.length - 1; index++) {
      const pair = words.slice(index, index + 2);
      if (!/^(?:線索|謎團|的謎|校園|故事|一起|冒險|秘密|祕密|尋找|找出|我們|一個|這個|你們)$/.test(pair) && clean.includes(pair)) return true;
    }
    return false;
  });
}

export function specIdeaProblem(spec: PuzzleSpec, idea: string) {
  const expected = mechanism(idea);
  if (expected.kind !== 'other' && expected.kind !== spec.kind) return `機制應為 ${expected.kind}`;
  const explicit = idea.match(/(?:正解|答案|謎底|密碼)\s*(?:[：:=]|是|為)\s*[「“"]?([\p{L}\d]+)/u)?.[1];
  if (explicit && explicit !== spec.answer) return `與指定答案「${explicit}」不符`;
  if (spec.kind === 'count') {
    const given = quantities(idea);
    for (const { name, count } of given) {
      if (!spec.entities.some(entity => entity.name.includes(name) && entity.quantity === Number(count))) return `${name}數量應為 ${count}`;
    }
    for (const entity of spec.entities) {
      if (countValues(idea, entity.name).some(count => count !== entity.quantity)) return `${entity.name}數量與想法不符`;
    }
    if (/總共|合計|總數|加起來|加總/.test(idea) && spec.operation !== 'sum') return '應加總數量';
    if (/排成|串接|連成|拼成/.test(idea) && spec.operation !== 'concat') return '應依序串接各區數量';
    const slots = numerals(idea).match(/(\d+)位(?:數|密碼)/)?.[1];
    if (slots && Number(slots) !== spec.format.slots) return `應為 ${slots} 位數`;
    if (given.length === spec.entities.length && spec.operation === 'concat') {
      const answer = deriveAnswer({ questionIdea: idea, questionContent: '', props: [], locationNote: '', acceptedAnswers: [] });
      if (answer && answer !== spec.answer) return `計數順序與想法不符，應為 ${answer}`;
    }
  } else {
    const missing = expected.labels.filter(label => !spec.entities.some(entity => entity.name === label));
    if (missing.length) return `規格缺少：${missing.join('、')}`;
    if (spec.kind === 'books' && expected.labels.length > 1) {
      const titles = /右到左|右至左/.test(idea) ? [...expected.labels].reverse() : expected.labels;
      if (titles.some((title, index) => title !== spec.entities[index]?.name)) return '書名順序與想法不符';
    }
    if (spec.kind === 'order') {
      const compact = idea.replace(/[\s「」]/g, '');
      for (const person of spec.entities) {
        const mapping = compact.split(/[，,、；。\n]/).find(part => ['→', '對應', '拿著', '持有', '攜帶'].some(link => part.startsWith(person.name + link)));
        if (mapping && !mapping.includes(person.item)) return `${person.name}的物品與想法不符：${mapping}`;
      }
      if (/依序(?:輸入|串接|填入)(?:物品的?)?(?:編號|代碼|代號)/.test(idea) && spec.readout !== 'codes') return '應按順序串接物品代碼';
      for (const [index, name] of spec.order.entries()) {
        for (const next of spec.order.slice(index + 1)) {
          if (orderedNames(compact, [name, next])?.[0] === next) return `順序應為${next}在${name}前`;
        }
      }
    }
  }
}

export interface StageTheme {
  title: string; locationNote: string; questionContent: string; storyFragment: string; puzzleSpec?: PuzzleSpec;
}

export function themeProblem(text: string, stages: StageTheme[]) {
  const active = stages.filter(stage => stage.puzzleSpec || [stage.title, stage.locationNote, stage.questionContent, stage.storyFragment].some(value => value.trim()));
  if (!active.length) return;
  const related = active.filter(stage => {
    if (!stage.puzzleSpec) return matchesTheme(text, [stage.title, stage.locationNote, stage.questionContent, stage.storyFragment]);
    if (specTerms(stage.puzzleSpec).some(term => text.includes(term))) return true;
    const others = active.filter(other => other !== stage).map(other => other.title);
    const titleWords = Array.from(stage.title.matchAll(/(?=(\p{L}{2}))/gu), match => match[1]);
    return titleWords.some(word => !others.some(title => title.includes(word)) && matchesTheme(text, [word]));
  });
  const required = Math.floor(active.length / 2) + 1;
  if (related.length < required) return `未呼應多數關卡意象（至少 ${required} 關），請取材自${active.filter(stage => !related.includes(stage)).map(stage => stage.title || stage.puzzleSpec?.requiredProps.join('、') || stage.locationNote).join('、')}`;
}

function compactText(text: string) {
  return text.normalize('NFKC').replace(/[「」『』《》“”"\s]/g, '');
}

function countValues(text: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const unit = '[隻頭尾匹顆朵棵個片本枚條支台張件面把]';
  const pattern = new RegExp(`(\\d+)${unit}?(?:[紅藍黃綠白黑]色?)?${escaped}|${escaped}(?:(?:有|共|為|×|:|x|數量為?)(\\d+)|(\\d+)${unit})`, 'gi');
  return Array.from(numerals(compactText(text)).matchAll(pattern), match => Number(match[1] ?? match[2] ?? match[3]));
}

function specContentProblems(field: string, text: string, spec: PuzzleSpec) {
  const problems: string[] = [];
  const prop = field === 'propPrompt';
  const explanation = field === 'explanation';
  const question = field === 'questionContent';
  const hint = field === 'hintContent' || field === 'puzzleHints';
  const full = prop || explanation;
  const compact = compactText(text);
  const terms = specTerms(spec);
  if ((field === 'stageTitle' || hint) && !terms.some(term => text.includes(term))) problems.push(`未呼應規格線索：${terms.join('、')}`);
  if (!full && !question && !hint) return problems;
  if (spec.kind === 'count') {
    let previous = -1;
    for (const entity of spec.entities) {
      const observed = countValues(text, entity.name);
      if ((full && !observed.length) || observed.some(count => count !== entity.quantity)) problems.push(`${entity.name}數量應為 ${entity.quantity}`);
      if ((question || hint) && observed.length) problems.push(`不可直接給出${entity.name}數量`);
      if (prop && !compact.includes(entity.clue)) problems.push(`道具缺少${entity.name}的特徵：${entity.clue}`);
      const anchor = question ? entity.clue : entity.name;
      const index = compact.indexOf(anchor);
      if (question && index < 0) problems.push(`謎面缺少可見特徵：${anchor}`);
      if ((full || question) && spec.operation === 'concat' && index >= 0 && index < previous) problems.push(`${anchor}順序與規格不符`);
      if (prop && entity.position && !compact.slice(previous + 1, index).includes(entity.position)) problems.push(`${entity.name}應位於${entity.position}`);
      previous = index;
    }
  } else if (spec.kind === 'books') {
    for (const [, name] of text.matchAll(/《([^》]+)》/g)) {
      if (!spec.entities.some(book => book.name === name)) problems.push(`未提供的書名：${name}`);
    }
    let previous = -1;
    for (const { name } of spec.entities) {
      const index = compact.indexOf(name);
      if (full && index < 0) problems.push(`缺少書名：《${name}》`);
      if (index >= 0 && index < previous) problems.push(`書名順序不符：《${name}》`);
      if (index >= 0) previous = index;
    }
    if (question && (!/書脊|書名|書本/.test(text) || !/開頭|首|起頭|最初|第一|起點/.test(text))) problems.push('謎面缺少書名與開頭的線索');
  } else {
    const mapped = compact.replace(/(?:對應|配對|拿著|持有|代表|=|:|配戴|攜帶|的代碼是)/g, '→');
    for (const person of spec.entities) {
      const pair = [person.name, person.item, person.code].filter(Boolean).join('→');
      if (full && !mapped.includes(pair)) problems.push(`缺少物品對應：${pair}`);
      if (spec.entities.some(other => other !== person && mapped.includes(`${person.name}→${other.item}`))) problems.push(`${person.name}物品應為${person.item}`);
      if (question && !compact.includes(person.name)) problems.push(`缺少必要文字：${person.name}`);
    }
    if (question || hint || explanation) {
      const order = orderedNames(compact, spec.order);
      if ((question && !order) || order?.some((name, index) => spec.order[index] !== name)) problems.push(`須用先後關係唯一決定順序：${spec.order.join('→')}`);
    }
  }
  return problems;
}

const scenery = /鐘樓|時鐘|大鐘|銅鐘|鐘聲|雕像|雕塑|石像|銅像|噴水池|水池|池塘|水塔|旗桿|旗杆|操場|籃球架|球場|校門|大門|拱門|門牌|門把|門口|門框|圍牆|紅磚|磚牆|白牆|石牆|壁畫|石碑|碑文|告示牌|布告欄|佈告欄|公告欄|指示牌|招牌|海報|招貼|路燈|燈柱|走廊|長廊|樓梯|階梯|台階|欄杆|扶手|榕樹|老樹|大樹|樹下|樹旁|花圃|花壇|花園|草坪|石獅|長椅|座椅|石椅|木椅|桌子|抽屜|書櫃|書架|窗台|窗戶|玻璃窗|窗框|黑板|白板|講台|圖書館|禮堂|教室|涼亭|石橋|木橋|水龍頭|紅色|黃色|藍色|綠色|左側|右側|東側|西側|南側|北側|[一二三四五六七八九\d]樓|(?:小|阿)[明華美玲安光藍紅強芳傑宇文豪偉林陳志雅]/g;

export function fieldProblems(field: string, text: string, facts: PuzzleFacts) {
  const { questionIdea, questionContent, props, locationNote, acceptedAnswers, puzzleSpec: spec } = facts;
  const layout = props.join('\n');
  const puzzle = spec ? { kind: spec.kind, labels: spec.entities.map(entity => entity.name) } : mechanism(questionIdea);
  const { kind, labels } = puzzle;
  const inferred = deriveAnswer(facts);
  const answers = unique([...acceptedAnswers, ...(inferred ? [inferred] : [])]);
  const problems = spec ? specContentProblems(field, text, spec) : [];
  const route = field === 'routeRiddle' || field === 'routeHint';
  const hint = field === 'puzzleHints' || field === 'hintContent';
  const question = field === 'questionContent';
  const prop = field === 'propPrompt';
  if (field === 'acceptedAnswers') {
    if (spec) return text === spec.answer ? [] : ['正解與規格驗算結果不符'];
    if (inferred && titleKey(text) !== titleKey(inferred)) problems.push('正解與線索推導結果不符');
    if (kind === 'count' && !/^\d+$/.test(text.normalize('NFKC'))) problems.push('計數題須填推導出的數字，不是物件名稱');
    if (kind !== 'order' && (/[、，,;；]/.test(text) || /^(?:鳥|魚|貓|狗|兔|海星|蝴蝶){2,}$/.test(text))) problems.push('請勿把名詞清單當成正解');
    return problems;
  }
  if (field === 'explanation') {
    const expected = spec ? [spec.answer] : acceptedAnswers;
    if (expected.length && !leaksAnswer(text, expected)) problems.push('解析未說明本關正解');
    const conclusion = text.match(/(?:正解|答案|謎底|密碼)\s*(?:[：:=]|是|為)\s*[「“"]?([\p{L}\d]+)/u)?.[1];
    if (conclusion && expected.length && !expected.some(answer => titleKey(answer) === titleKey(conclusion))) problems.push('解析結論與正解不符');
    return problems;
  }
  if (leaksAnswer(text, answers.filter(answer => !prop || titleKey(answer).length > 1))) problems.push('內容洩漏正解');
  if (field === 'stageTitle' && !spec && questionIdea && questionContent && !matchesTheme(text, [questionContent, questionIdea, locationNote, layout])) {
    problems.push('關名未呼應本關的具體線索');
  }
  if (question || prop) {
    if (prop && ['books', 'order', 'table'].includes(kind) && /(?:不要|禁止|不可|不得|不含|不出現|不准|沒有|無|不能有|勿|嚴禁)(?:任何|所有|出現|加入|含有|生成|印製|印出|顯示|標示|書寫|寫|\s)*(?:文字|字樣|書名|數字|人名|字母)|no (?:text|letters|numbers)/i.test(text)) problems.push('不能禁止必要文字');
    if (!spec && (prop || kind === 'order')) {
      const missing = labels.filter(label => !text.includes(label));
      if (missing.length) problems.push(`缺少必要文字：${missing.join('、')}`);
    }
    if (prop && puzzle.kind === 'table') {
      const compact = text.replace(/[「」『』“”"\s]/g, '');
      for (const [symbol, target] of puzzle.pairs) {
        if (!['=', '＝', '→', '對應', '代表', '：', ':'].some(link => compact.includes(symbol + link + target))) problems.push(`對照關係不符：${symbol}→${target}`);
      }
    }
    if (!spec && question && kind === 'books') {
      const unknown = Array.from(text.matchAll(/《([^》]+)》/g), match => match[1]).filter(title => !labels.includes(title) && !layout.includes(title));
      if (unknown.length) problems.push(`未提供的書名：${unknown.join('、')}`);
    }
    if (!spec && question && kind === 'order' && labels.length >= 2) {
      const expected = orderedNames(questionIdea.replace(/[\s「」]/g, ''), labels);
      const described = orderedNames(text.replace(/[\s「」]/g, ''), labels);
      if (expected && described && described.join() !== expected.join()) problems.push('人物順序與想法矛盾');
      if (expected && !/前|後|早|晚|先|快|慢|高|矮|左|右|緊跟|相鄰|第一|第二|最後|排行|名次/.test(text)) problems.push('缺少可推導人物順序的關係');
    }
    const given = spec ? [] : quantities(questionIdea);
    const actual = quantities(text);
    for (const { name, count } of given) {
      const observed = actual.filter(item => item.name === name);
      if ((prop && !observed.length) || observed.some(item => item.count !== count)) problems.push(`${name}數量應為 ${count}`);
    }
    if (!spec && prop && kind === 'books' && labels.length > 1 && labels.some((label, index) => index > 0 && text.indexOf(label) < text.indexOf(labels[index - 1]))) problems.push('書名順序與原文不符');
  }
  if (route || hint || question) {
    const source = (spec ? [locationNote, ...specTerms(spec)] : route ? [locationNote] : [locationNote, questionIdea, layout, hint ? questionContent : '']).join('\n');
    const named = Array.from(text.matchAll(/(?:走到|靠近|藏在|望向|留意|尋找|看向|就在|沿著)(?:那[座個棵扇面張根盞隻]|一[座個棵扇面張根盞隻])?([\p{Script=Han}]{2,6}?)(?=旁|下方|上方|背後|附近|左邊|右邊|後方|前方)/gu), match => match[1]);
    const references = spec ? [...Array.from(text.matchAll(/《([^》]+)》|[「『]([^」』]+)[」』]/g), match => match[1] ?? match[2]),
      ...Array.from(text.matchAll(/(?:^|[，。！？\n]|那[座個棵扇面張根盞隻]|一[座棵扇面張根盞隻])([\p{Script=Han}]{2,5}?)(?=旁邊|旁的|下方|上方|背後|附近|左邊|右邊|後方|前方)/gu), match => match[1].replace(/^(?:走到|靠近|藏在|望向|留意|尋找|看向|就在|沿著|在)/, '')).filter(Boolean),
      ...text.match(/(?:小|阿)[明華美玲安光藍紅強芳傑宇文豪偉林陳志雅樂凱晴杰婷琪涵]|帳本|信紙|信封|郵筒|鐘錶|圖騰柱|風向雞|風車|寶箱|鑰匙|鉛筆|橡皮擦|書包|雨傘|指南針|地圖|鉤子|燈籠|水壺|獎盃|鏡子|石柱|兔子|蝴蝶|海星|松鼠|老鷹|孔雀|烏龜/g) ?? []] : [];
    const unknown = unique([...(text.match(scenery) ?? []), ...named, ...references]).filter(item => !source.includes(item));
    if (unknown.length) problems.push(`未提供的場景或人物：${unknown.join('、')}`);
    if (question || hint) {
      for (const item of quantities(text)) {
        if (!source.includes(item.name)) problems.push(`缺乏道具依據：${item.name}`);
        else if (!spec && layout && quantities(layout).some(other => other.name === item.name && other.count !== item.count)) problems.push(`${item.name}數量與道具不符`);
      }
    }
  }
  return unique(problems);
}

export function derivationProblem(facts: PuzzleFacts) {
  if (!facts.questionContent.trim() || !facts.props.some(prop => prop.trim())) return '題目或道具尚未完成';
  const problem = fieldProblems('propPrompt', facts.props.join('\n'), facts)[0] ?? fieldProblems('questionContent', facts.questionContent, facts)[0];
  if (problem) return problem;
  if (facts.puzzleSpec) return;
  const { kind } = mechanism(facts.questionIdea);
  if (kind === 'count' && !quantities(facts.props.join('\n')).length) return '道具缺少可核對的數量';
  if (kind === 'order' && !deriveAnswer(facts) && !/編號|代碼|數字|代號/.test(facts.questionIdea)) return '人物先後關係無法唯一確定';
}
