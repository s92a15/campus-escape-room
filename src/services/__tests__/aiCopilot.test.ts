import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AnswerPreview } from '../../features/studio/AnswerPreview';
import { blankBlueprint, blankHint, blankStage, publishIssues } from '../../lib/blueprint';
import { parseBlueprint } from '../../lib/contracts';
import { puzzleSpec } from '../../../supabase/functions/ai-copilot/spec';
import { reviewSuggestions } from '../../../supabase/functions/ai-copilot/contract';
import { fieldAssistPrompt } from '../fieldAssist';
import { designPuzzle, usesPuzzleSpec, type DesignProgress } from '../puzzleDesign';
import { designProps } from '../questionProps';
import { applyRepair, repairRequest, reviewStage } from '../stageReview';
import { createSupabaseAdapter } from '../supabaseAdapter';

const { serve, from, privileged, getUser } = vi.hoisted(() => ({
  serve: vi.fn<(handler: (request: Request) => Promise<Response>) => void>(),
  from: vi.fn(),
  privileged: vi.fn(),
  getUser: vi.fn<() => Promise<{ data: { user: { id: string } | null } }>>(async () => ({ data: { user: { id: 'host' } } })),
}));

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from, functions: { invoke } }) }));

vi.mock('https://deno.land/std@0.224.0/http/server.ts', () => ({ serve }));
vi.mock('https://esm.sh/@supabase/supabase-js@2.49.1', () => ({
  createClient: (_url: string, _key: string, options?: object) => ({
    from: options ? from : privileged, auth: { getUser },
  }),
}));

let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  const [load] = Object.values(import.meta.glob('../../../supabase/functions/ai-copilot/index.ts'));
  await load();
  handle = serve.mock.calls[0][0];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function simulateModel(replies: unknown[]) {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: table === 'host_profiles' ? { is_approved: true } : null }), gte: () => ({ count: 0 }),
  }));
  privileged.mockReturnValue({ insert: () => ({ error: null }) });
  invoke.mockImplementation(async (_name, { body }) => {
    const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify(body) }));
    return response.ok ? { data: await response.json() } : { error: { context: response } };
  });
  const turns: { system: string; input: { field: string; instruction: string; stage: { puzzleSpec: unknown }; stages: unknown[] } }[] = [];
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    const reply = replies[turns.length];
    turns.push({ system: body.systemInstruction.parts[0].text, input: JSON.parse(body.contents[0].parts[0].text) });
    const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  });
  return { turns, assist: createSupabaseAdapter('', '').runFieldAssist };
}

const scenarios = [
  {
    idea: '從左到右計數，三種動物的數量排成三位數密碼。',
    spec: { kind: 'count', operation: 'concat', answer: '342', format: { type: 'digits', slots: 3 }, entities: [
      { name: '鳥', quantity: 3, clue: '羽翼', position: '左窗' }, { name: '魚', quantity: 4, clue: '鱗片', position: '中窗' }, { name: '貓', quantity: 2, clue: '捲尾', position: '右窗' },
    ] },
    question: '羽翼、鱗片與捲尾，從左到右各自成群。', title: '羽翼的低語',
    layout: '左窗鳥×3（羽翼）、中窗魚×4（鱗片）、右窗貓×2（捲尾）', missing: '左窗鳥×3、中窗魚×4、右窗貓', reason: '貓數量應為 2',
    hints: ['哪些羽翼聚在一起？', '鱗片居中，誰接在後面？', '捲尾與羽翼各自成群，留意每群的多寡。'],
    reasoning: '依序串接三群的數量',
  },
  {
    idea: '讓學生讀三本書的書名藏頭，由左到右。',
    spec: { kind: 'books', answer: '星河夜', format: { type: 'text', slots: 3 }, entities: [
      { name: '星光', quantity: 1 }, { name: '河岸', quantity: 1 }, { name: '夜行', quantity: 1 },
    ] },
    question: '並肩的書脊，開頭的微光從左至右相連。', title: '書脊微光',
    layout: '從左到右《星光》《河岸》《夜行》', missing: '書脊《星光》《夜行》', reason: '缺少書名：《河岸》',
    hints: ['書脊藏著什麼？', '書名的同一個位置有些不同。', '書脊開頭的字彼此相連。'], reasoning: '依序取書名首字',
  },
  {
    idea: '人名排序：小安、小美、小明。小明在小安前，小美在小安後，物品與人一一對應。',
    spec: { kind: 'order', order: ['小明', '小安', '小美'], readout: 'names', answer: '小明小安小美', format: { type: 'text', slots: 6 }, entities: [
      { name: '小安', quantity: 1, item: '水壺' }, { name: '小美', quantity: 1, item: '雨傘' }, { name: '小明', quantity: 1, item: '鉛筆' },
    ] },
    question: '小美在小安後，小明卻比小安早到。名牌上的物品還記得他們。', title: '名牌的約定',
    layout: '小安→水壺、小美→雨傘、小明→鉛筆', missing: '小安→雨傘、小美→水壺、小明→鉛筆', reason: '缺少物品對應：小安→水壺',
    hints: ['名牌上的圖案各不相同。', '小安不是最早的。', '小美和小明都與小安的時間有關。'], reasoning: '從兩段先後關係確定人物順序',
  },
];

const suggestion = (text: string) => ({ suggestions: [text] });

it('只填劇名和三個想法：352、中文藏頭與白話排序均能自動修好並通過發布檢查', async () => {
  const blueprint = blankBlueprint('teacher');
  blueprint.title = '羽翼、書脊與名牌';
  blueprint.stages = [];
  const [count, books, order] = scenarios;
  const counting = { ...count.spec, answer: '352', entities: count.spec.entities.map(entity => entity.name === '魚' ? { ...entity, quantity: 5 } : entity) };
  const fourBooks = (answer: string, titles: string[]) => ({ kind: 'books', answer, format: { type: 'text', slots: 4 },
    entities: titles.map(name => ({ name, quantity: 1 })) });
  const titles = ['春日來信', '夏夜星光', '秋葉物語', '冬日戀歌'];
  const riddle = '沉睡的影子在等誰？';
  const hint = (content: string) => ({ ...suggestion('三段提示'), hintsDraft: [content, content, content].map((text, index) => ({
    title: `提示 ${index + 1}`, content: text, unlockDelaySec: 0, penaltyPoints: 0,
  })) });
  const { assist, turns } = simulateModel([
    { puzzleSpec: counting }, suggestion(count.question), suggestion(count.layout.replace('魚×4', '魚×5')),
    suggestion(count.title), suggestion(riddle), hint(count.hints[0]),
    { puzzleSpec: fourBooks('ABCD', ['A書', 'B書', 'C書', 'D書']) }, { puzzleSpec: fourBooks('春夏秋冬', titles) },
    suggestion(books.question), suggestion(titles.map(title => `《${title}》`).join('')), suggestion(books.title),
    suggestion('光影交會處，請依據場景撰寫一句謎語，誰在等你？'), suggestion(riddle), hint(books.hints[0]),
    { puzzleSpec: order.spec }, suggestion('小明早於小安。'), suggestion(order.question),
    suggestion('名牌上分別印小安、小美、小明，配上水壺、雨傘與鉛筆。'), suggestion(order.layout),
    suggestion(order.title), suggestion(riddle), hint('小凱比小安早到。'), hint('小安比小美早到。'),
    suggestion('失蹤的名牌藏進書脊，羽翼留下了線索。'),
  ]);
  for (const questionIdea of ['從左到右計數，三隻鳥、五尾魚、兩隻貓排成密碼。', '四本書的書名藏頭。', '三位同學各拿一件物品，依抵達時間由早到晚串接姓名。']) {
    const stage = { ...blankStage(blueprint), questionIdea };
    blueprint.stages.push(stage);
    expect(usesPuzzleSpec(stage)).toBe(true);
    const { patch, prompt } = await designPuzzle(blueprint, stage, assist, {});
    Object.assign(stage, patch);
    blueprint.props = designProps(blueprint, stage, prompt);
    stage.title = (await assist({ field: 'stageTitle', blueprint, stage })).suggestions[0];
    stage.routeRiddle = (await assist({ field: 'routeRiddle', blueprint, stage })).suggestions[0];
    const hints = await assist({ field: 'puzzleHints', blueprint, stage });
    stage.puzzleHints = (hints.hintsDraft ?? []).map((item, index) => ({ ...blankHint(index), ...item }));
  }
  blueprint.description = (await assist({ field: 'scriptDescription', blueprint })).suggestions[0];
  expect(blueprint.stages.map(stage => stage.acceptedAnswers[0])).toEqual(['352', '春夏秋冬', '小明小安小美']);
  expect(turns[7].system).toMatch(/中文.*首字/s);
  expect(turns[12].system).toContain('指令');
  expect(turns[16].system).toMatch(/缺少必要文字：小美.*小明早於小安.*小安早於小美/s);
  for (const pair of order.layout.split('、')) expect(turns[18].system).toContain(`缺少物品對應：${pair}`);
  expect(turns[22].system).toMatch(/小凱.*小明.*小安.*小美/s);
  expect(blueprint.stages[1].routeRiddle).toBe(riddle);
  expect(blueprint.stages[2].puzzleHints[0].content).toBe('小安比小美早到。');
  expect(publishIssues(parseBlueprint(JSON.parse(JSON.stringify(blueprint))))).toEqual([]);
});

it.each(['三位同學各有物品，依抵達時間由早到晚串接姓名。', '三個學生，照到達順序讀出各自物品的編號。', '用三張名牌和隨身物品判斷誰先到。',
  '三個學生的物品對應與順序推理。', '三個小朋友分別拿一支鉛筆、一本書和一把雨傘，排成一排。'])('白話人物順序不可繞過規格：%s', questionIdea => {
  expect(usesPuzzleSpec({ ...blankBlueprint('teacher').stages[0], questionIdea })).toBe(true);
  expect(reviewSuggestions({ puzzleSpec: scenarios[0].spec }, 'puzzleSpec', '', JSON.stringify({ instruction: questionIdea })).error).toContain('order');
});

it.each(['小凱先於小明。', '志明早於小安。', '小明在小凱前。', '小安手持指南針。', '拿雨傘的人比拿鉛筆的人早到。', '小美是第一位。',
  '小明緊跟小安。', '先數出鑰匙的數量，再決定順序。', '依照鑰匙的編號排序。', '小安的水壺比小明的鉛筆早到。', '小明早於小安，小安早於小明。'])('解題必要的捏造或逆序提示須拒絕：%s', text => {
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], puzzleSpec: puzzleSpec.parse(scenarios[2].spec) };
  const prompt = fieldAssistPrompt({ field: 'hintContent', blueprint, stage, hintIndex: 0 });
  expect(reviewSuggestions(suggestion(text), 'hintContent', prompt.systemPrompt, prompt.userPrompt).error).toBeDefined();
});

it('氛圍只警告、已提供場景與正確順序不誤殺，手改提示仍會擋發布', () => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  stage.puzzleSpec = puzzleSpec.parse(scenarios[2].spec);
  stage.locationNote = '書櫃、藍色布幕';
  const prompt = fieldAssistPrompt({ field: 'hintContent', blueprint, stage, hintIndex: 0 });
  const review = (text: string) => reviewSuggestions(suggestion(text), 'hintContent', prompt.systemPrompt, prompt.userPrompt);
  expect(review('鐘樓的影子裡，小明比小安早到。').value?.warnings?.join()).toContain('鐘樓');
  expect(review('藍色書架旁，小明比小安早到。').value?.suggestions).toHaveLength(1);
  expect(review('拿鉛筆的人比拿雨傘的人早到。').value?.suggestions).toHaveLength(1);
  expect(review('先找出共同點。').value?.suggestions).toHaveLength(1);
  expect(review('小鳥的歌聲陪著小明走在小安前面。').value?.suggestions).toHaveLength(1);
  stage.puzzleHints = [{ ...blankHint(0), content: '阿哲早於小安。' }];
  expect(publishIssues(blueprint).some(issue => issue.field === '提示' && issue.message.includes('阿哲'))).toBe(true);
});

it('物品代碼不能移花接木，保留正確的局部提示', () => {
  const blueprint = blankBlueprint('teacher');
  const order = scenarios[2].spec;
  const spec = puzzleSpec.parse({ ...order, readout: 'codes', answer: '312', format: { type: 'digits', slots: 3 },
    entities: order.entities.map((entity, index) => ({ ...entity, code: String(index + 1) })) });
  const prompt = fieldAssistPrompt({ field: 'hintContent', blueprint, stage: { ...blueprint.stages[0], puzzleSpec: spec }, hintIndex: 0 });
  const review = (text: string) => reviewSuggestions(suggestion(text), 'hintContent', prompt.systemPrompt, prompt.userPrompt);
  expect(review('小美的代碼是3。').error).toContain('小美');
  expect(review('雨傘的代碼為3。').error).toContain('雨傘');
  expect(review('小美的代碼是2。').value?.suggestions).toHaveLength(1);
});

it('排序規格本身缺物品時逐名要求修正，不等到衍生步驟', async () => {
  const blueprint = blankBlueprint('teacher');
  const order = scenarios[2];
  const bad = { ...order.spec, entities: order.spec.entities.map(({ name, quantity }) => ({ name, quantity })) };
  const { assist, turns } = simulateModel([{ puzzleSpec: bad }, { puzzleSpec: order.spec }]);
  const result = await assist({ field: 'puzzleSpec', blueprint, stage: blueprint.stages[0], userPrompt: order.idea });
  for (const entity of order.spec.entities) expect(turns[1].system).toContain(`${entity.name}→專屬物品`);
  expect(result.puzzleSpec?.requiredProps).toEqual(order.layout.split('、'));
});

it('舊版 ABCD 草稿能讀取、保留原文並指出須重新產生規格', () => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  stage.puzzleSpec = puzzleSpec.parse({ kind: 'books', answer: 'ABCD', format: { type: 'text', slots: 4 },
    entities: Array.from('ABCD', letter => ({ name: `${letter}書`, quantity: 1 })) });
  stage.acceptedAnswers = ['ABCD'];
  const restored = parseBlueprint(JSON.parse(JSON.stringify(blueprint)));
  expect(restored.stages[0].acceptedAnswers).toEqual(['ABCD']);
  expect(publishIssues(restored).some(issue => issue.message.includes('中文詞語'))).toBe(true);
});

it.each([['甲乙丙丁', ['甲書', '乙書', '丙書', '丁書']], ['天空', ['天', '空']], ['星星星', ['星光', '星月', '星空']]] as const)('藏頭不接受占位或退化書名：%s', (answer, titles) => {
  const puzzleSpec = { kind: 'books', answer, format: { type: 'text', slots: titles.length }, entities: titles.map(name => ({ name, quantity: 1 })) };
  expect(reviewSuggestions({ puzzleSpec }, 'puzzleSpec').error).toContain('中文');
});

it.each(['誰在書頁間低語？請勿直接說出地名。', '窗邊光影交疊，根據地點備註生成謎語，誰在守候？', '紙頁低語；請只輸出一句話。', '紙頁低語，輸出格式：一行繁體中文。'])('抵達謎語混入寫作指令片段：%s', text => {
  expect(reviewSuggestions(suggestion(text), 'routeRiddle').error).toContain('指令');
});

it('抵達謎語夾雜導航時軟警告，不擋有意象的成稿', () => {
  const result = reviewSuggestions(suggestion('誰在晨光中守候？請前往走廊。'), 'routeRiddle');
  expect(result.value?.warnings?.join()).toContain('導航指令片段');
});

it.each([
  '這道謎語應該暗示圖書館的位置，不要明說。', '題目須以沿途可見的景物為線索。',
  '用謎語的方式引導玩家抵達目的地。', '這是一道引導玩家前往操場的抵達謎語。',
  '這個謎語是為了引導玩家前往正確的位置。', '請把目的地寫成一道題目。',
  '風翻動了書頁。這個題目要讓玩家猜出地點。', '紙頁低語，請撰寫一則不透露地名的謎語。',
])('抵達謎語拒絕給作者的要求，既有草稿也標錯：%s', text => {
  expect(reviewSuggestions(suggestion(text), 'routeRiddle').error).toContain('指令');
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], routeRiddle: text };
  expect(reviewStage(blueprint, stage)).toContainEqual(expect.objectContaining({ field: 'routeRiddle', severity: 'error', problem: expect.stringContaining('指令') }));
});

it.each([
  '誰把陽光編成網？到操場旁的涼亭找我。', '書頁間藏著誰的足跡？去圖書館。',
  '影子指向北方，請到三樓教室。', '風把故事吹走了。請打開窗邊的盒子。',
  '我在等你：請掃描牆上的 QR Code。', '請前往鐘樓，誰在高處低語？',
  '腳印在此失蹤。接著請仔細觀察告示牌。', '紙頁低語，去圖書館找找下一張卡片。',
  '誰的影子最長？請沿著走廊走到樓梯口。',
])('有謎面但夾帶具體導航或操作，只警告一次：%s', text => {
  const result = reviewSuggestions(suggestion(text), 'routeRiddle');
  expect(result.value?.suggestions).toEqual([text]);
  expect(result.value?.warnings).toEqual([expect.stringContaining('導航指令片段')]);
  expect(reviewSuggestions(suggestion(text), 'routeHint').value?.warnings).toBeUndefined();
});

it.each([
  '請到書香沉睡的地方，聽聽哪一頁在唱歌。', '前往光與影交會之處，誰在等你？',
  '請留意門口，無聲的守衛在牆上睜眼。', '請觀察那只在雨中開花的影子。',
  '請聽，風在葉間寫下一道謎語。', '風把題目寫在水面，誰能讀懂？',
  '請尋找那個從不開口卻能說故事的朋友。', '到了鐘樓，影子就不再向前走。',
  '去年的雨還在窗邊，到黃昏時，誰會來收走它？', '到處都有腳印，卻沒人走過。',
  '去找那個沒有嘴卻會唱歌的朋友。', '請到牆上找找，誰把歲月摺進了影子？',
])('線索、擬人和同字非指令不拒絕也不警告：%s', text => {
  expect(reviewSuggestions(suggestion(text), 'routeRiddle')).toEqual({ value: suggestion(text) });
});

it.each(['誰在書頁間低語，替春天寫下一首詩？', '請聽，誰在光影交會處守候？', '從晨光到黃昏，誰替你保管故事？'])('正常尋路意象不誤殺：%s', text => {
  expect(reviewSuggestions(suggestion(text), 'routeRiddle').value?.suggestions).toEqual([text]);
});

it('模擬正式介面從三個想法到規格、題目、道具、提示、解析、試答與劇本，只有壞欄位重試', async () => {
  const blueprint = blankBlueprint('teacher');
  blueprint.stages = [];
  for (const scenario of scenarios) {
    const stage = { ...blankStage(blueprint), questionIdea: scenario.idea, routeRiddle: '你還記得這裡嗎？' };
    expect(usesPuzzleSpec(stage)).toBe(true);
    blueprint.stages.push(stage);
    const { assist, turns } = simulateModel([
      { puzzleSpec: scenario.spec }, suggestion(scenario.question), suggestion(`A4：${scenario.missing}`), suggestion(`直式 A4：${scenario.layout}。`),
      suggestion('依照以上關卡內容生成一個精短的關名。'), suggestion(scenario.title),
      { ...suggestion('三段提示'), hintsDraft: scenario.hints.map((content, index) => ({ title: `提示 ${index + 1}`, content, unlockDelaySec: 0, penaltyPoints: 5 })) },
      suggestion(`${scenario.layout}。${scenario.reasoning}，正解是「${scenario.spec.answer}」。`),
    ]);
    const { patch, prompt } = await designPuzzle(blueprint, stage, assist, {});
    Object.assign(stage, patch);
    blueprint.props = designProps(blueprint, stage, prompt);
    stage.title = (await assist({ field: 'stageTitle', blueprint, stage })).suggestions[0];
    const hints = await assist({ field: 'puzzleHints', blueprint, stage });
    stage.puzzleHints = (hints.hintsDraft ?? []).map((hint, index) => ({ ...blankHint(index), ...hint }));
    stage.explanation = (await assist({ field: 'explanation', blueprint, stage })).suggestions[0];
    expect(turns.map(turn => turn.input.field)).toEqual(['puzzleSpec', 'questionContent', 'propPrompt', 'propPrompt', 'stageTitle', 'stageTitle', 'puzzleHints', 'explanation']);
    expect(turns[0].input.instruction).toBe(scenario.idea);
    for (const turn of turns.slice(1)) expect(turn.input.stage.puzzleSpec).toEqual(stage.puzzleSpec);
    expect(turns[3].system).toContain(scenario.reason);
    expect(turns[5].system).toContain('指令');
    expect(stage.title).toBe(scenario.title);
    expect(stage.acceptedAnswers).toEqual([scenario.spec.answer]);
    expect(stage.answerSlotCountOverride).toBe(scenario.spec.format.slots);
    expect(prompt).toContain(scenario.layout);
    expect(stage.puzzleHints.map(hint => hint.content)).toEqual(scenario.hints);
    expect(reviewStage(blueprint, stage)).toEqual([]);
    const html = renderToStaticMarkup(createElement(AnswerPreview, { stage }));
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(scenario.spec.format.slots);
    expect(html).toContain(scenario.spec.format.type === 'digits' ? '位數字' : '格文字');
    expect(html).not.toContain(scenario.spec.answer);
  }
  const { turns, assist } = simulateModel([suggestion('羽翼與書脊的暗語'), suggestion('羽翼、書脊與名牌的暗語'), suggestion('請撰寫讓玩家入局的簡介。'), suggestion('書脊微光下，遺失的名牌牽動了羽翼的命運。')]);
  blueprint.title = (await assist({ field: 'scriptTitle', blueprint })).suggestions[0];
  expect(blueprint.title).toBe('羽翼與書脊的暗語');
  expect(turns).toHaveLength(1);
  expect(turns[0].system).toContain('每一關');
  const [issue] = reviewStage(blueprint);
  expect(issue).toMatchObject({ field: 'scriptTitle', severity: 'warning', problem: expect.stringContaining('第 3 關') });
  const request = repairRequest(blueprint, undefined, issue);
  blueprint.title = applyRepair(blueprint, undefined, issue, await assist(request)).title;
  blueprint.description = (await assist({ field: 'scriptDescription', blueprint })).suggestions[0];
  expect(blueprint.description).toContain('遺失的名牌');
  for (const turn of turns) expect(turn.input.stages).toMatchObject(blueprint.stages.map(({ title, puzzleSpec }) => ({ title, puzzleSpec })));
  expect(reviewStage(blueprint)).toEqual([]);
  expect(publishIssues(parseBlueprint(JSON.parse(JSON.stringify(blueprint))))).toEqual([]);
  blueprint.props[0].promptZh = scenarios[0].missing;
  expect(publishIssues(blueprint).map(issue => issue.message).join()).toContain(scenarios[0].reason);
});

it.each(scenarios)('規格錯解不能進入衍生步驟：$idea', async scenario => {
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], questionIdea: scenario.idea };
  const invalid = { puzzleSpec: { ...scenario.spec, answer: '錯解' } };
  const { turns, assist } = simulateModel([invalid, invalid]);
  await expect(designPuzzle(blueprint, stage, assist, {})).rejects.toThrow(/已重試一次.*驗算不符/);
  expect(turns.map(turn => turn.input.field)).toEqual(['puzzleSpec', 'puzzleSpec']);
  expect(stage.acceptedAnswers).toEqual([]);
});

it.each([
  [1, '書櫃左側的書脊並肩，開頭的微光從左至右相連。', '書架右邊，角落的影子在等誰？'],
  [2, '小美排在小安的後面，小明比小安更早抵達。名牌在桌子旁邊。', '請到牆上找找，誰把歲月摺進了影子？'],
] as const)('模擬真模型：第 %i 組可用的謎面與抵達謎語一次填入，不為空間詞、別名或已知顏色重試', async (index, question, riddle) => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  const scenario = scenarios[index];
  stage.locationNote = '門口、書架及書桌，綠色';
  stage.questionIdea = `${scenario.idea}藍色背景。`;
  const { assist, turns } = simulateModel([
    { puzzleSpec: scenario.spec }, suggestion(question), suggestion(`黃色紙張。${scenario.layout}`),
    suggestion(riddle), suggestion('門口牆上，綠色、黃色和藍色的影子在角落相遇。'),
  ]);
  const { patch, prompt } = await designPuzzle(blueprint, stage, assist, {});
  Object.assign(stage, patch);
  blueprint.props = designProps(blueprint, stage, prompt);
  stage.routeRiddle = (await assist({ field: 'routeRiddle', blueprint, stage })).suggestions[0];
  const hint = await assist({ field: 'routeHint', blueprint, stage });
  expect(hint.warnings ?? []).toEqual([]);
  expect(stage.questionContent).toBe(question);
  expect(stage.routeRiddle).toBe(riddle);
  expect(reviewStage(blueprint, stage)).toEqual([]);
  expect(turns).toHaveLength(5);
  expect(privileged).toHaveBeenCalledTimes(5);
});

it.each([['書架', '書櫃'], ['書櫃', '書架']])('模擬模型：%s／%s 與只在規格出現的顏色不重試，未知顏色才軟警告', async (location, alias) => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  stage.locationNote = location;
  const count = scenarios[0].spec;
  stage.puzzleSpec = puzzleSpec.parse({ ...count, entities: count.entities.map(entity => entity.name === '鳥' ? { ...entity, clue: '紫色羽翼' } : entity) });
  const known = `${alias}旁，紫色的影子在等誰？`;
  const extra = `${alias}旁，紫色和橙色的影子在等誰？`;
  const { assist, turns } = simulateModel([suggestion(known), suggestion(extra)]);
  for (const text of [known, extra]) {
    const result = await assist({ field: 'routeRiddle', blueprint, stage });
    expect(result.suggestions).toEqual([text]);
    stage.routeRiddle = result.suggestions[0];
    const issues = reviewStage(blueprint, stage).filter(issue => issue.field === 'routeRiddle');
    expect(issues.map(issue => issue.problem)).toEqual(result.warnings ?? []);
    expect(issues.map(issue => issue.severity)).toEqual(text === known ? [] : ['warning']);
    if (text === extra) expect(issues[0].problem).toContain('未提供的場景或人物：橙色。');
  }
  expect(turns).toHaveLength(2);
});

it('模擬模型：元指令重試，導航片段可儲存發布，一鍵重生只換抵達謎語', async () => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  const books = scenarios[1];
  stage.questionIdea = books.idea;
  stage.locationNote = '圖書館';
  stage.title = books.title;
  stage.puzzleHints = [{ ...blankHint(0), content: books.hints[0] }];
  blueprint.title = '書脊的微光';
  blueprint.description = '書脊的微光留下了信。';
  const meta = '謎語要引導玩家猜出目的地。';
  const mixed = '誰在書頁間低語？去圖書館。';
  const clue = '誰在書頁間低語？';
  const { assist, turns } = simulateModel([
    { puzzleSpec: books.spec }, suggestion(books.question), suggestion(books.layout), suggestion(meta), suggestion(mixed), suggestion(clue),
  ]);
  const { patch, prompt } = await designPuzzle(blueprint, stage, assist, {});
  Object.assign(stage, patch);
  blueprint.props = designProps(blueprint, stage, prompt);
  const result = await assist({ blueprint, field: 'routeRiddle', stage });
  expect(turns[4]?.system).toContain('上次驗證未通過');
  expect(result.suggestions).toEqual([mixed]);
  expect(result.warnings).toEqual([expect.stringContaining('導航指令片段')]);
  stage.routeRiddle = meta;
  expect(publishIssues(blueprint).some(issue => /抵達謎語.*指令/.test(issue.message))).toBe(true);
  stage.routeRiddle = result.suggestions[0];
  const saved = parseBlueprint(JSON.parse(JSON.stringify(blueprint)));
  const current = saved.stages[0];
  const issues = reviewStage(saved, current);
  expect(issues).toEqual([expect.objectContaining({ field: 'routeRiddle', severity: 'warning', problem: result.warnings?.[0] })]);
  expect(publishIssues(saved)).toEqual([]);
  const repair = await assist(repairRequest(saved, current, issues[0]));
  const fixed = applyRepair(saved, current, issues[0], repair);
  expect(fixed.stages[0]).toEqual({ ...current, routeRiddle: clue });
  expect(reviewStage(fixed, fixed.stages[0])).toEqual([]);
  expect(turns.map(turn => turn.input.field)).toEqual(['puzzleSpec', 'questionContent', 'propPrompt', 'routeRiddle', 'routeRiddle', 'routeRiddle']);
});

it('缺書名時明列要補的書與全部書名，修好後即使有連續軟警告也可保存、發布及一鍵重生', async () => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  const books = scenarios[1];
  stage.questionIdea = books.idea;
  stage.locationNote = '書架';
  stage.title = books.title;
  stage.puzzleHints = [{ ...blankHint(0), content: '書脊的祕密。' }];
  blueprint.title = '書脊的微光';
  blueprint.description = '書脊的微光留下了信。';
  const { assist, turns } = simulateModel([
    { puzzleSpec: books.spec }, suggestion(`噴水池旁，${books.question}`), suggestion(books.missing), suggestion(books.layout),
    suggestion('雕像旁的影子在等誰？'), suggestion('風車旁的影子在等誰？'), suggestion('書櫃旁的影子在等誰？'),
  ]);
  const { patch, prompt } = await designPuzzle(blueprint, stage, assist, {});
  Object.assign(stage, patch);
  blueprint.props = designProps(blueprint, stage, prompt);
  expect(turns[3].system).toMatch(/缺少書名：《河岸》.*原樣.*《星光》.*《河岸》.*《夜行》/s);
  stage.routeRiddle = (await assist({ blueprint, field: 'routeRiddle', stage })).suggestions[0];
  const [first] = reviewStage(blueprint, stage).filter(item => item.field === 'routeRiddle');
  expect(first).toMatchObject({ severity: 'warning', problem: expect.stringMatching(/雕像.*書架/) });
  const second = await assist(repairRequest(blueprint, stage, first));
  expect(second.warnings?.join()).toContain('風車');
  const updated = parseBlueprint(JSON.parse(JSON.stringify(applyRepair(blueprint, stage, first, second))));
  const saved = updated.stages[0];
  expect(saved.routeRiddle).toContain('風車');
  expect(reviewStage(updated, saved).map(issue => issue.severity)).toEqual(['warning', 'warning']);
  expect(publishIssues(updated)).toEqual([]);
  const [next] = reviewStage(updated, saved);
  const fixed = applyRepair(updated, saved, next, await assist(repairRequest(updated, saved, next)));
  expect(reviewStage(fixed, fixed.stages[0]).map(issue => issue.field)).toEqual(['questionContent']);
  expect(turns).toHaveLength(7);
  expect(privileged).toHaveBeenCalledTimes(7);
});

it.each(['stageTitle', 'routeRiddle'] as const)('%s 的整段導航指令兩次均拒絕且不回填', async field => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  const { assist, turns } = simulateModel([suggestion('前往圖書館，找出三本書。'), suggestion('請到書架旁完成任務。')]);
  await expect(assist({ field, stage, blueprint })).rejects.toThrow(/已重試一次.*指令/);
  expect(turns[1].system).toContain('前往');
  expect(turns).toHaveLength(2);
});

it.each(['循著光走，誰把無聲的話排成一列？', '請到書香沉睡的地方，聽聽哪一頁在唱歌。', '前往光與影交會之處，誰在等你？', '請留意門口，無聲的守衛在牆上睜眼。', '請觀察那只在雨中開花的影子。'])('保留有線索的引導語氣：%s', text => {
  expect(reviewSuggestions(suggestion(text), 'routeRiddle').value?.suggestions).toEqual([text]);
});

it('道具成稿本身是繪圖指令，不等於要求模型撰寫提示詞的回聲', () => {
  const blueprint = blankBlueprint('teacher');
  const books = scenarios[1];
  const stage = { ...blueprint.stages[0], puzzleSpec: puzzleSpec.parse(books.spec), questionContent: books.question };
  const { systemPrompt, userPrompt } = fieldAssistPrompt({ field: 'propPrompt', blueprint, stage, userPrompt: books.idea, questionDraft: books.question });
  const validate = (text: string) => reviewSuggestions(suggestion(text), 'propPrompt', systemPrompt, userPrompt);
  expect(validate(`請生成一張直式 A4 插畫，${books.layout}。`).value).toBeDefined();
  expect(validate(`請生成一段道具提示詞，${books.layout}。`).error).toContain('指令');
});

it.each(['前往圖書館。', '「請到圖書館。」', '請到書櫃旁，依序輸入密碼。', '請到操場，按照提示完成任務。'])('純任務沒有謎語線索：%s', text => {
  expect(reviewSuggestions(suggestion(text), 'routeRiddle').error).toContain('指令');
});

it.each([[1, '用四本書的書名做藏頭。'], [2, '四張名牌的人物排序。']] as const)('原文指定實體數量，不接受自洽但少一項的規格：%s', (index, instruction) => {
  const review = reviewSuggestions({ puzzleSpec: scenarios[index].spec }, 'puzzleSpec', '', JSON.stringify({ instruction }));
  expect(review.error).toContain('4');
});

it('每一本書、第二本書不是要求更改藏頭書本總數', () => {
  const instruction = '藏頭：每一本書的書名取第一字，第二本書放在中間。';
  const review = reviewSuggestions({ puzzleSpec: scenarios[1].spec }, 'puzzleSpec', '', JSON.stringify({ instruction }));
  expect(review.value?.puzzleSpec?.answer).toBe('星河夜');
});

it('同一則回覆同時有未知地標和錯誤數量時，仍硬拒絕錯誤數量', () => {
  const blueprint = blankBlueprint('teacher');
  const count = scenarios[0];
  const stage = { ...blueprint.stages[0], puzzleSpec: puzzleSpec.parse(count.spec) };
  const { systemPrompt, userPrompt } = fieldAssistPrompt({ field: 'questionContent', stage, blueprint });
  const result = reviewSuggestions(suggestion('噴水池旁有5隻鳥，羽翼、鱗片與捲尾在窗上相遇。'), 'questionContent', systemPrompt, userPrompt);
  expect(result.error).toContain('鳥數量應為 3');
  expect(result.value).toBeUndefined();
});

it.each(['stageTitle', 'routeRiddle', 'questionContent', 'hintContent', 'storyFragment', 'scriptTitle', 'scriptDescription', 'introOutro'] as const)('%s 不得以軟警告掩蓋洩答', field => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  stage.puzzleSpec = puzzleSpec.parse(scenarios[1].spec);
  const request = fieldAssistPrompt({ field, blueprint, stage, hintIndex: 0 });
  expect(reviewSuggestions(suggestion('噴水池旁的書脊開頭寫著星河夜。'), field, request.systemPrompt, request.userPrompt).error).toContain('洩漏');
});

it.each(scenarios)('道具連續缺漏指出具體缺項，不提交部分成果：$title', async scenario => {
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], questionIdea: scenario.idea, questionContent: '舊稿' };
  const { turns, assist } = simulateModel([{ puzzleSpec: scenario.spec }, suggestion(scenario.question), suggestion(scenario.missing), suggestion(scenario.missing)]);
  await expect(designPuzzle(blueprint, stage, assist, {})).rejects.toThrow(scenario.reason);
  expect(turns).toHaveLength(4);
  expect(stage.questionContent).toBe('舊稿');
  expect(blueprint.props).toEqual([]);
});

it.each([
  [0, '羽翼和鱗片各自成群。', '捲尾'],
  [1, '書脊並肩沉睡。', '開頭'],
  [2, '小明在小美前，小安也在等候。', '唯一決定順序'],
  [2, '小美在小安前，小明比小安晚。', '唯一決定順序'],
] as const)('謎面少了必要特徵或未忠實表達關係：%s %s', (index, text, problem) => {
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], questionIdea: scenarios[index].idea, puzzleSpec: puzzleSpec.parse(scenarios[index].spec) };
  const { systemPrompt, userPrompt } = fieldAssistPrompt({ field: 'questionContent', blueprint, stage });
  expect(reviewSuggestions(suggestion(text), 'questionContent', systemPrompt, userPrompt).error).toContain(problem);
});

it.each([
  ['scriptTitle', '請撰寫一個充滿懸疑的短標題'], ['scriptDescription', '劇本簡介：依照以上內容生成一段故事。'],
  ['stageTitle', '「請用本關素材取一個精短關名」'], ['routeHint', '依據題意請為我編寫一段提示'], ['explanation', '請先依照設定，生成解答解析。'],
])('拒絕 %s 包裝過的祈使句', (field, text) => {
  expect(reviewSuggestions(suggestion(text), field).error).toContain('指令');
});

it('規格即使內部自洽也不能偷換老師指定的數量、書名、人名順序和物品', () => {
  const cases = ['計數：左窗5隻鳥，中窗4尾魚，右窗2隻貓。', '藏頭書名《星光》《河口》《夜行》', '人名排序：小安、小美、小明。小安早於小明。', '人名排序：小安、小美、小明。小明拿著雨傘。'];
  for (const [index, instruction] of cases.entries()) {
    const spec = scenarios[Math.min(index, 2)].spec;
    expect(reviewSuggestions({ puzzleSpec: spec }, 'puzzleSpec', '', JSON.stringify({ instruction })).error, instruction).toBeTruthy();
  }
});

it('驗算加總、前導零、格數、書序、重複人名及物品代碼', () => {
  const [count, books, order] = scenarios.map(scenario => scenario.spec);
  expect(puzzleSpec.parse({ ...count, operation: 'sum', answer: '9', format: { type: 'digits', slots: 1 } }).answer).toBe('9');
  expect(puzzleSpec.parse({ ...count, entities: [{ ...count.entities[0], quantity: 0 }, ...count.entities.slice(1)], answer: '042' }).answer).toBe('042');
  expect(puzzleSpec.safeParse({ ...count, format: { type: 'digits', slots: 0 } }).success).toBe(false);
  expect(puzzleSpec.safeParse({ ...books, entities: [...books.entities].reverse() }).success).toBe(false);
  expect(puzzleSpec.safeParse({ ...order, order: ['小安', '小美', '小安'] }).success).toBe(false);
  expect(puzzleSpec.parse({ ...order, readout: 'codes', answer: '312', format: { type: 'digits', slots: 3 },
    entities: order.entities.map((entity, index) => ({ ...entity, code: String(index + 1) })) }).answer).toBe('312');
});

it('「小鳥、小魚」計數不誤判成人名排序，解析必須遵守規格而非教師誤改的答案', () => {
  const idea = '讓學生把3隻鳥、4尾魚、2隻貓依順序排成密碼。';
  expect(reviewSuggestions({ puzzleSpec: scenarios[0].spec }, 'puzzleSpec', '', JSON.stringify({ instruction: idea })).value).toBeDefined();
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], questionIdea: '小鳥、小魚、小貓各有多少？數量從左到右排序。', acceptedAnswers: ['234'] };
  const plan = fieldAssistPrompt({ field: 'puzzleSpec', blueprint, stage });
  expect(JSON.parse(plan.userPrompt).kind).toBe('count');
  const request = fieldAssistPrompt({ field: 'explanation', blueprint, stage: { ...stage, puzzleSpec: puzzleSpec.parse(scenarios[0].spec) } });
  expect(JSON.parse(request.userPrompt).stage.acceptedAnswers).toEqual(['342']);
  expect(reviewSuggestions(suggestion(`${scenarios[0].layout}。正解是234。`), 'explanation', request.systemPrompt, request.userPrompt).error).toContain('正解');
});

it('連續壞格式會帶回具體原因，手動重試沿用已驗算規格與謎面，不覆寫原稿', async () => {
  const blueprint = blankBlueprint('teacher');
  const scenario = scenarios[0];
  const stage = { ...blueprint.stages[0], questionIdea: scenario.idea, questionContent: '原本的題目', acceptedAnswers: ['123'] };
  const { turns, assist } = simulateModel([{ puzzleSpec: scenario.spec }, suggestion(scenario.question), '{', { suggestions: [42] }, suggestion(scenario.layout)]);
  const progress: DesignProgress = {};
  await expect(designPuzzle(blueprint, stage, assist, progress)).rejects.toThrow(/已保留原欄位.*已重試一次.*suggestions.0/);
  expect(stage.questionContent).toBe('原本的題目');
  expect(stage.acceptedAnswers).toEqual(['123']);
  expect(turns[3].system).toContain('{"suggestions":[');
  expect((await designPuzzle(blueprint, stage, assist, progress)).patch.acceptedAnswers).toEqual(['342']);
  expect(turns.map(turn => turn.input.field)).toEqual(['puzzleSpec', 'questionContent', 'propPrompt', 'propPrompt', 'propPrompt']);
});

it('指令句二次失敗不覆蓋關名，壞格式後可直接接受合格的成稿', async () => {
  const blueprint = blankBlueprint('teacher');
  const stage = { ...blueprint.stages[0], title: '原關名' };
  const request = { field: 'stageTitle', blueprint, stage } as const;
  const { turns, assist } = simulateModel([suggestion('請撰寫一個關名。'), suggestion('依照場景生成吸引人的標題。'), 'bad json', { suggestions: '夜行的羽翼' }]);
  await expect(assist(request)).rejects.toThrow(/已重試一次.*指令/);
  expect(stage.title).toBe('原關名');
  expect((await assist(request)).suggestions).toEqual(['夜行的羽翼']);
  expect(turns).toHaveLength(4);
});

it('規格、想法、道具和地點都是錨定依據，未提供的物件只警告，修復只動單段', async () => {
  const blueprint = blankBlueprint('teacher');
  const stage = blueprint.stages[0];
  stage.puzzleSpec = puzzleSpec.parse(scenarios[0].spec);
  stage.questionIdea = '在噴水池旁計數';
  stage.locationNote = '紅磚牆';
  stage.questionContent = '圖騰柱旁的羽翼、鱗片與捲尾。';
  stage.routeRiddle = '噴水池旁有什麼？';
  stage.puzzleHints = [{ ...blankHint(0), content: '留意圖騰柱旁的羽翼。' }, { ...blankHint(1), content: '鱗片有什麼不同？' }];
  blueprint.props = designProps(blueprint, stage, '雨傘');
  const issues = reviewStage(blueprint, stage);
  expect(issues.find(issue => issue.field === 'routeRiddle')).toBeUndefined();
  const issue = issues.find(issue => issue.field === 'hintContent');
  if (!issue) throw new Error('應列出幽靈提示');
  expect(issue.problem).toContain('圖騰柱');
  const request = repairRequest(blueprint, stage, issue);
  const { systemPrompt, userPrompt } = fieldAssistPrompt(request);
  expect(issue.severity).toBe('warning');
  expect(reviewSuggestions(suggestion('羽翼旁的噴水池。'), 'hintContent', systemPrompt, userPrompt).value).toBeDefined();
  const { assist } = simulateModel([suggestion('紅磚牆旁的羽翼有什麼不同？')]);
  const updated = applyRepair(blueprint, stage, issue, await assist(request));
  expect(updated.stages[0].puzzleHints[0].content).toContain('紅磚牆');
  expect(updated.stages[0].puzzleHints[1]).toEqual(stage.puzzleHints[1]);
  expect(updated.stages[0].routeRiddle).toBe(stage.routeRiddle);
});

it.each([
  ['not JSON', 'JSON'],
  ['{"suggestions":["請根據老師的想法產生一段過關故事"]}', '指令'],
  ['{"suggestions":["風停了，日記有了新的一頁。"]}', '指令'],
])('回饋原因後只修復一次，每次都記錄實際用量：%s', async (bad, reason) => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  const instructions: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    instructions.push(JSON.parse(String(options.body)).systemInstruction.parts[0].text);
    const text = instructions.length === 1 ? bad : '```json\n{"suggestions":["舊信終於回到失主手中。"]}\n```';
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  });
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: table === 'host_profiles' ? { is_approved: true } : null }), gte: () => ({ count: 0 }),
  }));
  const insert = vi.fn(() => ({ error: null }));
  privileged.mockReturnValue({ insert });
  const body = { field: 'storyFragment', systemPrompt: '請寫過關故事。', userPrompt: JSON.stringify({ instruction: '風停了，日記有了新的一頁。' }) };
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify(body) }));
  expect(await response.json()).toMatchObject({ suggestions: ['舊信終於回到失主手中。'] });
  expect(instructions).toHaveLength(2);
  expect(instructions[1]).toContain(reason);
  expect(insert).toHaveBeenCalledTimes(2);
});

it('rejects expired sessions before reading a profile or using service permissions', async () => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  getUser.mockResolvedValueOnce({ data: { user: null } });
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
  expect(response.status).toBe(401);
  expect(from).not.toHaveBeenCalled();
  expect(privileged).not.toHaveBeenCalled();
});

it('排序題缺人名時回饋缺項，修復稿仍須通過相同欄位檢查', async () => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: table === 'host_profiles' ? { is_approved: true } : null }), gte: () => ({ count: 0 }),
  }));
  privileged.mockReturnValue({ insert: () => ({ error: null }) });
  const replies = ['小明排在小安前。', '小美在小安後，小明在小安前。'];
  const instructions: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    const text = JSON.stringify({ suggestions: [replies[instructions.length]] });
    instructions.push(JSON.parse(String(options.body)).systemInstruction.parts[0].text);
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  });
  const blueprint = blankBlueprint('teacher');
  const field = 'questionContent';
  const prompt = fieldAssistPrompt({ blueprint, stage: blueprint.stages[0], field, userPrompt: '人名排序：小安、小美、小明。小明在小安前，小美在小安後。' });
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify({ ...prompt, field }) }));
  expect(instructions[1]).toContain('缺少必要文字：小美');
  expect((await response.json()).suggestions).toEqual([replies[1]]);
});

it('平台只剩一次配額時，不為修復超支或填入回聲', async () => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  const generate = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"suggestions":["任務說明：請寫關名"]}' }] } }] }));
  vi.stubGlobal('fetch', generate);
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: table === 'host_profiles' ? { is_approved: true, daily_ai_quota: 1 } : null }), gte: () => ({ count: 0 }),
  }));
  privileged.mockReturnValue({ insert: () => ({ error: null }) });
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify({ field: 'stageTitle' }) }));
  expect(response.status).toBe(502);
  expect((await response.json()).message).toMatch(/額度不足.*指令/);
  expect(generate).toHaveBeenCalledOnce();
});

it.each(['not JSON', '{}', '{"input":"題目","instruction":"原文"}', '{"input":"題目","instruction":"  ","questionDraft":"草稿"}'])(
  '道具請求缺少原文或草稿時，呼叫模型與計費前即拒絕：%s', async userPrompt => {
    vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
    const generate = vi.fn();
    vi.stubGlobal('fetch', generate);
    const response = await handle(new Request('https://fixture.invalid', {
      method: 'POST', body: JSON.stringify({ field: 'propPrompt', userPrompt }),
    }));
    expect(response.status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
    expect(privileged).not.toHaveBeenCalled();
  });

it.each(['profile', 'missing', 'unapproved', 'settings', 'quota', 'log', 'success'])('reports the real AI database outcome: %s', async outcome => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  const generate = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"suggestions":["A"]}' }] } }] }));
  vi.stubGlobal('fetch', generate);
  const result = (step: string, data: unknown = null) => step === outcome
    ? { error: { message: 'database unavailable' }, data: null, count: null }
    : { error: null, data, count: 0 };
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => table === 'host_profiles'
      ? result('profile', outcome === 'missing' ? null : { is_approved: outcome !== 'unapproved' })
      : result('settings'),
    gte: () => result('quota'),
  }));
  privileged.mockReturnValue({ insert: () => result('log') });
  const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
  expect(from).toHaveBeenCalledWith('host_profiles');
  expect(privileged.mock.calls).toEqual(['success', 'log'].includes(outcome) ? [['ai_usage_logs']] : []);
  expect(response.status, (await response.clone().json()).message).toBe(outcome === 'success' ? 200 : ['missing', 'unapproved'].includes(outcome) ? 403 : 500);
  expect(generate).toHaveBeenCalledTimes(['success', 'log'].includes(outcome) ? 1 : 0);
  if (outcome === 'success') expect(await response.json()).toMatchObject({ suggestions: ['A'], providerLabel: expect.any(String) });
  else expect(await response.json()).toMatchObject({ error: expect.any(String), message: expect.any(String) });
});

it.each(['not JSON', '{}', '{"suggestions":[]}', '{"suggestions":["  "]}', '{"suggestions":[42]}', null])(
  'reports invalid provider content as a 502, not a suggestion: %s', async text => {
    vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
    const generate = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text }] } }] }));
    vi.stubGlobal('fetch', generate);
    from.mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      maybeSingle: () => ({ data: table === 'host_profiles' ? { is_approved: true } : null }),
      gte: () => ({ count: 0 }),
    }));
    privileged.mockReturnValue({ insert: () => ({ error: null }) });
    const response = await handle(new Request('https://fixture.invalid', { method: 'POST', body: '{}' }));
    expect(response.status, (await response.clone().json()).message).toBe(502);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(await response.json()).toMatchObject({ error: 'INVALID_AI_RESPONSE', message: expect.stringContaining('格式') });
  }
);
