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

function orderEdges(idea: string, names: string[]) {
  idea = compactText(idea).replace(/(?:拿著|手持|手拿|攜帶|持有|佩戴|配戴)[^,。;!?、]{1,16}?(?=走在|排在|站在|比|早於|晚於|緊跟)/g, '')
    .replace(/(?:卻|則|還|剛好|恰好|就|反而|總是|明明|也|正好|一定|必須|要)(?=排在|站在|比|在|早於|晚於|先於|緊跟)/g, '')
    .replace(/(?:還要|來得|要|更|還|稍微|稍)(?=早|晚|快|慢|高|矮|先)/g, '')
    .replace(/(?:緊接在|緊跟在|緊接著|緊隨|跟隨)/g, '緊跟').replace(/(?:位於|走在|坐在|排於)/g, '在');
  const edges = new Map(names.map(name => [name, new Set<string>()]));
  for (const first of names) for (const second of names) {
    if (first === second) continue;
    if (['在', '排在', '站在', '比'].some(link => ['前', '之前', '的前', '左', '的左', '早', '先', '高', '快'].some(end => idea.includes(first + link + second + end)))
      || ['先於', '早於', '高於', '→', '>', '的後面是', '的後方是', '後面是', '之後是'].some(link => idea.includes(first + link + second))) edges.get(second)?.add(first);
    if (['在', '排在', '站在', '比'].some(link => ['後', '之後', '的後', '右', '的右', '晚', '矮', '慢'].some(end => idea.includes(first + link + second + end)))
      || ['緊跟', '晚於', '跟在', '後於', '的前面是', '的前方是', '前面是', '之前是'].some(link => idea.includes(first + link + second))) edges.get(first)?.add(second);
  }
  return edges;
}

const reverseReading = /矮到高|低到高|右到左|晚到早|後到前/;

export function orderedNames(idea: string, names: string[]) {
  const edges = orderEdges(idea, names);
  const ordered: string[] = [];
  while (edges.size) {
    const ready = [...edges].filter(([, before]) => !before.size);
    if (ready.length !== 1) return;
    const name = ready[0][0];
    ordered.push(name);
    edges.delete(name);
    for (const before of edges.values()) before.delete(name);
  }
  if (reverseReading.test(idea)) ordered.reverse();
  return ordered;
}

type Mapping = { name: string; item: string; code?: string };

function reversedPair(text: string, order: string[]) {
  const edges = orderEdges(text, order);
  for (const [index, name] of order.entries()) {
    for (const next of order.slice(index + 1)) {
      if (reverseReading.test(text) ? edges.get(next)?.has(name) : edges.get(name)?.has(next)) return { name, next };
    }
  }
}

function mappings(text: string, names: string[]): Mapping[] {
  const compact = compactText(text.replace(/\n/g, '。')).replace(/(?:[,(、:→-])?(?:物品)?(?:代碼|編號|代號)(?:為|是|:)?/g, '→')
    .replace(/(?:的物品(?:是|為|:)|對應(?:的物品)?(?:是|為|:)?|配對|拿著|帶著|持有|手持|手拿|代表|配戴|攜帶|佩戴|=>|=|:|[—–-]|\()(?:一[支把個本張件])?/g, '→');
  return names.flatMap(name => {
    const parts = compact.split(`${name}→`).slice(1);
    return parts.flatMap(part => {
      const [item, code] = part.split(/[),、。;!?]|走在|排在|站在|緊跟|早於|晚於|比|位於/)[0].split('→');
      return item && !names.includes(item) ? [{ name, item, code: code || undefined }] : [];
    });
  });
}

function mappingProblems(text: string, expected: Mapping[], requireAll: boolean) {
  const found = mappings(text, expected.map(entity => entity.name));
  const problems: string[] = [];
  for (const { name, item, code } of expected) {
    const pairs = found.filter(pair => pair.name === name);
    const label = [name, item, code].filter(Boolean).join('→');
    if (requireAll && !pairs.some(pair => sceneKey(pair.item) === sceneKey(item) && (!code || code === pair.code))) problems.push(`缺少物品對應：${label}`);
    else if (pairs.some(pair => sceneKey(pair.item) !== sceneKey(item) || (code && pair.code && pair.code !== code))) problems.push(`物品對應應為${label}`);
  }
  return problems;
}

export function mechanism(idea: string) {
  const source = idea.replace(/(?:正解|答案|謎底)\s*(?:[：:=]|是|為)\s*[^，。；\n]+/g, '');
  const books = Array.from(source.matchAll(/《([^》]+)》/g), match => match[1]);
  const quoted = Array.from(source.matchAll(/[「“"]([^」”"\n]+)[」”"]/g), match => match[1]);
  const list = source.match(/(?:書名|人名|名字|人物|學生|角色|名牌|排序)(?:(?:分別)?(?:為|是|有|如下)[：: ]*|[：: ]+)([\p{L}]{1,12}(?:[、,，][\p{L}]{1,12})+)/u)?.[1];
  const items = list?.split(/[、,，]/).filter(item => !/^(?:依|按|排|從|由|用|照)|在.+[前後]|比.+[早晚高矮]/.test(item)) ?? [];
  const names = unique(source.match(/(?:小(?!朋友|學生|孩|組|隊|時)|阿)[\u4e00-\u9fff]/g) ?? []);
  if (/藏頭|書名/.test(source) || books.length) return { kind: 'books', labels: books.length ? books : quoted.length ? quoted : items } as const;
  const counting = /計數|數一數|數量|清點|數出|幾隻|幾個|總數|加總|各有多少/.test(source) || quantities(source).length > 0;
  const people = /同學|學生|姓名|名牌|人物|角色|小朋友|選手|隊員|[三四五六七八九兩二\d]個?人/.test(source);
  const sequence = /排序|順序|次序|先後|排在|排成一[排列隊]|相對位置|誰先|誰最早|誰最後|早於|晚於|早到晚|晚到早|依快慢|(?:抵達|到達|到場|出場|進場|到校|入場)的?時間/.test(source);
  const personalItems = /物品|名牌|各拿|各帶|各持|分別拿|分別帶/.test(source);
  if (/人名|人物排序|排隊|高矮|站位|名次/.test(source) || (people && sequence && (!counting || personalItems))
    || (!counting && (/排序|排出|先後|排在/.test(source) || names.length >= 2))) {
    return { kind: 'order', labels: items.length >= 2 ? unique(items) : names.length >= 2 ? names : unique(quoted) } as const;
  }
  if (/對照表|符號表|對應表|符號對照|字母表/.test(source)) {
    const pairs = Array.from(source.matchAll(/([\p{L}\d★▲●◆■○△☆]{1,5})\s*(?:=|＝|→|對應)\s*([\p{L}\d★▲●◆■○△☆]{1,5})/gu), match => [match[1], match[2]]);
    return { kind: 'table', labels: unique([...quoted, ...pairs.flat()]), pairs } as const;
  }
  if (counting) return { kind: 'count', labels: [] } as const;
  return { kind: 'other', labels: [] } as const;
}

export function stageMechanism({ questionIdea, questionContent, props }: PuzzleFacts) {
  const puzzle = mechanism(questionIdea);
  if (puzzle.kind !== 'other' && (puzzle.kind !== 'order' || puzzle.labels.length >= 2)) return puzzle;
  const fromContent = mechanism(`${questionContent}。${props.join('。')}`);
  return fromContent.kind === 'order' && (puzzle.kind === 'order' || mechanism(questionContent).kind === 'order' || /名牌|早於|晚於|在.{1,6}[前後]|比.{1,6}[早晚]/.test(questionContent))
    ? { kind: 'order' as const, labels: unique([...puzzle.labels, ...fromContent.labels]) } : puzzle;
}

export function deriveAnswer(facts: PuzzleFacts) {
  const { questionIdea, questionContent, props, puzzleSpec } = facts;
  if (puzzleSpec) return puzzleSpec.answer;
  const { kind, labels } = stageMechanism(facts);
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
    const ordered = orderedNames(questionIdea, labels) ?? orderedNames(questionContent, labels);
    const instruction = questionIdea || questionContent;
    if (ordered) {
      const codes = /編號|代碼|數字|代號/.test(instruction);
      if (codes || /(?:輸入|串接|填入|讀出)物品/.test(instruction)) {
        const pairs = mappings(layout, labels);
        const values = ordered.map(name => {
          const matches = pairs.filter(pair => pair.name === name);
          const [first] = matches;
          if (!first || matches.some(pair => pair.item !== first.item || pair.code !== first.code)) return;
          return codes ? first.code : first.item;
        });
        if (values.every(Boolean) && new Set(values).size === labels.length) return values.join('');
        return;
      }
      if (/首字|第一個字/.test(instruction)) return ordered.map(name => name[0]).join('');
      if (/尾字|最後一字|第二個字/.test(instruction)) return ordered.map(name => name.at(-1)).join('');
      return ordered.join('');
    }
  }
  if (kind !== 'order' && questionContent.trim() && layout.trim()) return explicit;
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
    const amount = numerals(idea).match(spec.kind === 'books' ? /(?<![第每\d])(\d+)本書(?!架|櫃)/ : /(?<![第每\d])(\d+)(?:張名牌|[位個名](?:學生|角色|同學|小朋友|選手|隊員)|人(?!物))/)?.[1];
    if (amount && Number(amount) > 1 && Number(amount) !== spec.entities.length) return `請依想法列出 ${amount} ${spec.kind === 'books' ? '本書的完整書名' : '組人物與物品對應'}，目前為 ${spec.entities.length} 項`;
    const missing = expected.labels.filter(label => !spec.entities.some(entity => entity.name === label));
    if (missing.length) return `規格缺少：${missing.join('、')}`;
    if (spec.kind === 'books' && expected.labels.length > 1) {
      const titles = /右到左|右至左/.test(idea) ? [...expected.labels].reverse() : expected.labels;
      if (titles.some((title, index) => title !== spec.entities[index]?.name)) return '書名順序與想法不符';
    }
    if (spec.kind === 'order') {
      const compact = idea.replace(/[\s「」]/g, '');
      const [conflict] = mappingProblems(idea, spec.entities, false);
      if (conflict) return conflict;
      if (/(?:輸入|串接|填入|讀出|組合).{0,8}(?:編號|代碼|代號)|物品的?(?:編號|代碼|代號)/.test(idea) && spec.readout !== 'codes') return '應按順序串接物品代碼';
      const reversed = reversedPair(compact, spec.order);
      if (reversed) return `順序應為${reversed.next}在${reversed.name}前`;
    }
  }
}

export interface StageTheme {
  title: string; locationNote: string; questionContent: string; storyFragment: string; puzzleSpec?: PuzzleSpec;
}

export function themeProblem(text: string, stages: StageTheme[], allStages = false) {
  const active = stages.filter(stage => stage.puzzleSpec || [stage.title, stage.locationNote, stage.questionContent, stage.storyFragment].some(value => value.trim()));
  if (!active.length) return;
  const related = active.filter(stage => {
    if (!stage.puzzleSpec) return matchesTheme(text, [stage.title, stage.locationNote, stage.questionContent, stage.storyFragment]);
    if (specTerms(stage.puzzleSpec).some(term => sceneKey(text).includes(sceneKey(term)))) return true;
    const others = active.filter(other => other !== stage).map(other => other.title);
    const titleWords = Array.from(stage.title.matchAll(/(?=(\p{L}{2}))/gu), match => match[1]);
    return titleWords.some(word => !others.some(title => title.includes(word)) && matchesTheme(text, [word]));
  });
  const required = allStages ? active.length : Math.floor(active.length / 2) + 1;
  if (related.length >= required) return;
  const missing = active.filter(stage => !related.includes(stage)).map(stage => {
    const terms = stage.puzzleSpec ? specTerms(stage.puzzleSpec).join('、') : stage.title || stage.locationNote;
    return `第 ${stages.indexOf(stage) + 1} 關${terms ? `（${terms}）` : ''}`;
  });
  return `未呼應${missing.join('、')}，可選用各關的具體意象。`;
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

function hintTargets(text: string, spec: PuzzleSpec) {
  const terms = specTerms(spec).map(sceneKey);
  const targets = [
    ...quantities(text).map(item => item.name),
    ...Array.from(compactText(text).matchAll(/(?:數一數|數出|清點|加總)([\p{Script=Han}]{1,8}?)(?=的?(?:數量|總數|有幾)|[,。;!?]|$)/gu), match => match[1]),
    ...Array.from(compactText(text).matchAll(/(?:依照|按照|根據|找出|對照|讀出|取出|取|依|按|用|看)([\p{Script=Han}]{1,8}?)的(?:數量|總數|代碼|編號|首字|尾字)/gu), match => match[1]),
  ];
  const missing = unique(targets).filter(target => !/每|各|所有|幾|多少|這|那|線索|物品|圖案|數字|順序|位置|關係|不同|答案|密碼/.test(target)
    && !terms.some(term => term.includes(sceneKey(target)) || sceneKey(target).includes(term)));
  return missing.length ? [`提示使用規格外的解題實體：${missing.join('、')}`] : [];
}

function orderClues(text: string, spec: Extract<PuzzleSpec, { kind: 'order' }>, problems: string[]) {
  let clues = compactText(text.replace(/\n/g, '。')).replace(/(?:拿著?|帶著?|手持|持有|攜帶|佩戴)([^,。;!?、]{1,10}?)的(?:人|同學|學生|(?=排在|在|比|前面|後面))/g, (phrase, item: string) => {
    const owner = spec.entities.find(entity => sceneKey(entity.item) === sceneKey(item));
    if (!owner) problems.push(`規格沒有這件物品：${item}`);
    return owner?.name ?? phrase;
  });
  for (const { name, item, code } of spec.entities) {
    for (const label of [name, item]) {
      for (const suffix of clues.split(label).slice(1)) {
        const stated = suffix.match(/^的?(?:物品)?(?:代碼|編號|代號)(?:為|是|:)?([a-z\d]+)/i)?.[1];
        if (stated && stated !== code) problems.push(`${name}→${item}的代碼${code ? `應為${code}` : '未提供'}`);
      }
    }
    clues = clues.replaceAll(`${name}的${item}`, name);
  }
  for (const clause of clues.split(/[,。;!?]/)) {
    const pair = clause.match(/^(?:留意|注意|想想|記得)?(\p{Script=Han}{2,4}?)(?:早於|晚於|先於|後於|緊跟)(\p{Script=Han}{2,4})$/u);
    const actors: string[] = clause.match(/(?:小(?!朋友|學生|孩|組|隊|時)|阿)\p{Script=Han}(?=早於|晚於|先於|後於|緊跟|排在|站在|在.+[前後]|比|是?最[早晚後]|第|拿著|帶著|手持|持有|攜帶|佩戴|對應|的物品|的?代碼|→)|(?<=比|早於|晚於|先於|後於|緊跟|在)(?:小|阿)\p{Script=Han}/gu) ?? [];
    if (pair && pair.slice(1).some(name => spec.order.includes(name))) actors.push(...pair.slice(1));
    for (const name of actors) {
      if (!spec.order.some(person => name.includes(person) || person.includes(name)) && !/^(?:自己|他人|對方|他們|其他人|任何人)$/.test(name)) problems.push(`規格沒有這位排序人物：${name}`);
    }
    for (const [index, name] of spec.order.entries()) {
      if (!clause.includes(name)) continue;
      const suffix = clause.split(name)[1];
      const rank = suffix.match(/^(不)?(?:是|排在|排|站在|位於)?(?:第([一二三四五六七八九十\d]+)|最(早|先|前|晚|後|慢))/);
      if (rank) {
        const position = rank[2] ? Number(numerals(rank[2])) : /早|先|前/.test(rank[3]) ? 1 : spec.order.length;
        if ((position === index + 1) === Boolean(rank[1])) problems.push(`順序應為${name}在第 ${index + 1} 位`);
      }
      for (const next of spec.order) {
        if (clause.includes(`${name}緊跟${next}`) && spec.order[index - 1] !== next) problems.push(`順序不符：${name}並非緊跟${next}`);
      }
    }
  }
  return clues;
}

function specContentProblems(field: string, text: string, spec: PuzzleSpec) {
  const problems: string[] = [];
  const prop = field === 'propPrompt';
  const explanation = field === 'explanation';
  const question = field === 'questionContent';
  const hint = field === 'hintContent' || field === 'puzzleHints';
  const full = prop || explanation;
  const compact = compactText(text);
  if (!full && !question && !hint) return problems;
  if (hint) problems.push(...hintTargets(text, spec));
  if (spec.kind === 'count') {
    const visual = sceneKey(text);
    let previous = -1;
    for (const entity of spec.entities) {
      const observed = countValues(text, entity.name);
      if ((full && !observed.length) || observed.some(count => count !== entity.quantity)) problems.push(`${entity.name}數量應為 ${entity.quantity}`);
      if ((question || hint) && observed.length) problems.push(`不可直接給出${entity.name}數量`);
      if (prop && !visual.includes(sceneKey(entity.clue))) problems.push(`道具缺少${entity.name}的特徵：${entity.clue}`);
      const anchor = question ? entity.clue : entity.name;
      const index = visual.indexOf(sceneKey(anchor));
      if (question && index < 0) problems.push(`謎面缺少可見特徵：${anchor}`);
      if ((full || question) && spec.operation === 'concat' && index >= 0 && index < previous) problems.push(`${anchor}順序與規格不符`);
      if (prop && entity.position && !visual.slice(previous + 1, index).includes(sceneKey(entity.position))) problems.push(`${entity.name}應位於${entity.position}`);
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
    if (question && (!/書脊|書名|書本|書背|書封|書架|書櫃|每本書/.test(text) || !/開頭|首|起頭|最初|第一|起點|開端|最前|領頭/.test(text))) problems.push('謎面缺少書名與開頭的線索，請以書脊和第一個字暗示藏頭，不直接列出答案');
  } else {
    problems.push(...mappingProblems(text, spec.entities, full));
    for (const person of spec.entities) if ((question || prop) && !compact.includes(person.name)) problems.push(`缺少必要文字：${person.name}`);
    const clues = orderClues(text, spec, problems);
    if (question) {
      const order = orderedNames(clues, spec.order);
      if (!order || order.some((name, index) => spec.order[index] !== name)) problems.push(`須用先後關係唯一決定順序：${spec.order.join('→')}`);
    } else {
      const reversed = reversedPair(clues, spec.order);
      if (reversed) problems.push(`順序應為${reversed.name}在${reversed.next}前`);
    }
  }
  return problems;
}

const scenery = /鐘樓|時鐘|大鐘|銅鐘|鐘聲|雕像|雕塑|石像|銅像|噴水池|水池|池塘|水塔|旗桿|旗杆|操場|籃球架|球場|校門|大門|拱門|門牌|門把|門口|門框|圍牆|紅磚|磚牆|白牆|石牆|壁畫|石碑|碑文|告示牌|布告欄|佈告欄|公告欄|指示牌|招牌|海報|招貼|路燈|燈柱|走廊|長廊|樓梯|階梯|台階|欄杆|扶手|榕樹|老樹|大樹|樹下|樹旁|花圃|花壇|花園|草坪|石獅|長椅|座椅|石椅|木椅|桌子|抽屜|書櫃|書架|窗台|窗戶|玻璃窗|窗框|黑板|白板|講台|圖書館|禮堂|教室|涼亭|石橋|木橋|水龍頭|紅色|黃色|藍色|綠色|左側|右側|東側|西側|南側|北側|[一二三四五六七八九\d]樓|(?:小|阿)[明華美玲安光藍紅強芳傑宇文豪偉林陳志雅]/g;

export function fieldProblems(field: string, text: string, facts: PuzzleFacts) {
  const { questionIdea, props, acceptedAnswers, puzzleSpec: spec } = facts;
  const layout = props.join('\n');
  const puzzle = spec ? { kind: spec.kind, labels: spec.entities.map(entity => entity.name) } : stageMechanism(facts);
  const { kind, labels } = puzzle;
  const inferred = deriveAnswer(facts);
  const answers = unique([...acceptedAnswers, ...(inferred ? [inferred] : [])]);
  const problems = spec ? specContentProblems(field, text, spec) : [];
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
    if (!spec && kind === 'order' && labels.length < 2) problems.push('排序缺少可核對的人名、物品對應與先後關係，請重新產生排序規格');
    if (!spec && kind === 'order' && labels.length >= 2) {
      problems.push(...mappingProblems(text, mappings(questionIdea, labels), prop));
      const instruction = questionIdea || facts.questionContent;
      const codes = /編號|代碼|代號/.test(instruction);
      if (prop && (codes || /物品|各拿|各持|各帶/.test(instruction))) {
        const pairs = mappings(text, labels);
        for (const name of labels) {
          if (!pairs.some(pair => pair.name === name && (!codes || pair.code))) problems.push(`請補上${name}的物品${codes ? '與代碼' : ''}對應`);
        }
      }
      if (question) {
        const expected = orderedNames(questionIdea, labels);
        const described = orderedNames(text, labels);
        if (expected && described && described.join() !== expected.join()) problems.push('人物順序與想法矛盾');
        if (!described) problems.push(`缺少可唯一推導人物順序的關係，請用「甲早於乙」連起${labels.join('、')}`);
      }
    }
    const given = spec ? [] : quantities(questionIdea);
    const actual = quantities(text);
    for (const { name, count } of given) {
      const observed = actual.filter(item => item.name === name);
      if ((prop && !observed.length) || observed.some(item => item.count !== count)) problems.push(`${name}數量應為 ${count}`);
    }
    if (!spec && prop && kind === 'books' && labels.length > 1 && labels.some((label, index) => index > 0 && text.indexOf(label) < text.indexOf(labels[index - 1]))) problems.push('書名順序與原文不符');
  }
  if (!spec && layout && (question || hint)) {
    const counts = quantities(layout);
    for (const item of quantities(text)) {
      if (counts.some(other => other.name === item.name && other.count !== item.count)) problems.push(`${item.name}數量與道具不符`);
    }
  }
  return unique(problems);
}

function sceneKey(text: string) {
  return compactText(text).replace(/書櫃|書橱|書櫥/g, '書架').replace(/書桌|課桌/g, '桌子')
    .replace(/佈告欄|公告欄/g, '布告欄').replace(/窗臺/g, '窗台').replace(/書背/g, '書脊')
    .replace(/([左右])(?:側|邊|方)/g, '$1側')
    .replace(/([紅黃藍綠黑白紫橙灰粉金銀])色/g, '$1');
}

const spatial = /^(?:上|下|左|右|前|後|內|外|東|西|南|北)(?:面|方|側|邊|端|頭)?$|^(?:上下|左右|前後|旁邊?|角落|門口|牆上|牆邊|附近|背後|中間|中央|對面|盡頭|地上|地面|這裡|那裡)$/;

export function fieldWarnings(field: string, text: string, facts: PuzzleFacts) {
  const { questionIdea, questionContent, props, locationNote, puzzleSpec: spec } = facts;
  const warnings: string[] = [];
  const route = field === 'routeRiddle' || field === 'routeHint';
  const hint = field === 'puzzleHints' || field === 'hintContent';
  const question = field === 'questionContent';
  const terms = spec ? specTerms(spec) : [];
  if (spec && (field === 'stageTitle' || hint) && !terms.some(term => sceneKey(text).includes(sceneKey(term)))) {
    warnings.push(`未呼應規格線索，可取材自${terms.join('、')}`);
  }
  if (field === 'stageTitle' && !spec && questionIdea && questionContent && !matchesTheme(sceneKey(text), [questionContent, questionIdea, locationNote, ...props].map(sceneKey))) {
    warnings.push('關名未呼應本關的具體線索');
  }
  if (route || hint || question) {
    const source = [locationNote, questionIdea, ...props, spec ? JSON.stringify(spec) : '', ...terms].map(sceneKey).join('\n');
    const named = Array.from(text.matchAll(/(?:走到|靠近|藏在|望向|留意|尋找|看向|就在|沿著)(?:那[座個棵扇面張根盞隻]|一[座個棵扇面張根盞隻])?([\p{Script=Han}]{2,6}?)(?=旁|下方|上方|背後|附近|左邊|右邊|後方|前方)/gu), match => match[1]);
    const references = spec ? [...Array.from(text.matchAll(/《([^》]+)》|[「『]([^」』]+)[」』]/g), match => match[1] ?? match[2]),
      ...Array.from(text.matchAll(/(?:^|[，。！？\n]|那[座個棵扇面張根盞隻]|一[座棵扇面張根盞隻])([\p{Script=Han}]{2,5}?)(?=旁邊|旁的|下方|上方|背後|附近|左邊|右邊|後方|前方)/gu), match => match[1].replace(/^.*(?:走到|靠近|望向|留意|尋找|看向|沿著|在|位於)/, '')).filter(Boolean),
      ...text.match(/(?:小|阿)[明華美玲安光藍紅強芳傑宇文豪偉林陳志雅樂凱晴杰婷琪涵]|帳本|信紙|信封|郵筒|鐘錶|圖騰柱|風向雞|風車|寶箱|鑰匙|鉛筆|橡皮擦|書包|雨傘|指南針|地圖|鉤子|燈籠|水壺|獎盃|鏡子|石柱|兔子|蝴蝶|海星|松鼠|老鷹|孔雀|烏龜/g) ?? []] : [];
    const attributes = text.match(/書桌|課桌|[黑白紫橙灰粉金銀]色/g) ?? [];
    const objects = question || hint ? quantities(text).map(item => item.name) : [];
    const nouns = [...named, ...references].map(item => item.replace(/^[紅黃藍綠黑白紫橙灰粉金銀]色的?/, ''));
    const unknown = unique([...(text.match(scenery) ?? []), ...attributes, ...nouns, ...objects])
      .filter(item => !spatial.test(item) && !source.includes(sceneKey(item)));
    if (unknown.length) {
      const alternative = (route && locationNote.trim()) || terms.slice(0, 4).join('、') || locationNote.trim();
      warnings.push(`未提供的場景或人物：${unknown.join('、')}。請確認現場是否有這些特徵，${alternative ? `或改用「${alternative}」` : '或移除未確認的描述'}。`);
    }
  }
  return warnings;
}

export function derivationProblem(facts: PuzzleFacts) {
  if (!facts.questionContent.trim() || !facts.props.some(prop => prop.trim())) return '題目或道具尚未完成';
  const problem = fieldProblems('propPrompt', facts.props.join('\n'), facts)[0] ?? fieldProblems('questionContent', facts.questionContent, facts)[0];
  if (problem) return problem;
  if (facts.puzzleSpec) return;
  const { kind } = stageMechanism(facts);
  if (kind === 'count' && !quantities(facts.props.join('\n')).length) return '道具缺少可核對的數量';
  if (kind === 'order' && !deriveAnswer(facts) && !/編號|代碼|數字|代號/.test(facts.questionIdea)) return '人物先後關係無法唯一確定';
}
