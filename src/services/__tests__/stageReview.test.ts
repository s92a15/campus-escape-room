import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reviewSuggestions } from '../../../supabase/functions/ai-copilot/contract';
import { deriveAnswer, fieldProblems } from '../../../supabase/functions/ai-copilot/puzzle';
import { puzzleSpec } from '../../../supabase/functions/ai-copilot/spec';
import { PropSheets } from '../../features/printable-kit/PrintableKitPage';
import { blankBlueprint, blankHint, blankStage, publishIssues } from '../../lib/blueprint';
import { parseBlueprint } from '../../lib/contracts';
import { demoFieldDraft, fieldAssistPrompt } from '../fieldAssist';
import { designProps, puzzleFacts } from '../questionProps';
import { answerPatch, applyRepair, repairRequest, reviewStage } from '../stageReview';

const puzzles = [
  { title: '玻璃訪客', idea: '從左到右計數，左窗3隻鳥、中窗4尾魚、右窗2隻貓，排成密碼。',
    question: '玻璃上，羽翼、吐泡的泳者和捲尾的守衛各自留下印記。', prop: '左窗3隻鳥、中窗4尾魚、右窗2隻貓。', answer: '342' },
  { title: '書脊的信', idea: '藏頭書名《星光》《河岸》《夜行》，由左到右取首字。',
    question: '書脊的開頭，藏著一封未寄的信。', prop: '並排書脊，清楚印上「星光」「河岸」「夜行」，不要多餘文字。', answer: '星河夜' },
  { title: '散落名牌', idea: '人名排序：小安、小美、小明。小明在小安前，小美在小安後。',
    question: '小美緊跟小安，小明卻比小安早到。', prop: '三張名牌「小安」「小美」「小明」，打散位置。', answer: '小明小安小美' },
];

function fixture() {
  const blueprint = blankBlueprint('teacher');
  blueprint.title = '玻璃、書脊與名牌的奇遇';
  blueprint.description = '玻璃訪客留下的信封中，裝著散落名牌與古老書脊的拓印。';
  blueprint.stages = [];
  for (const puzzle of puzzles) {
    const stage = { ...blankStage(blueprint), title: puzzle.title, questionIdea: puzzle.idea, questionDraft: puzzle.question,
      questionContent: puzzle.question, routeRiddle: '循著記憶，誰能找到我？', puzzleHints: [{ ...blankHint(0), content: '注意彼此的關係。' }] };
    blueprint.stages.push(stage);
    blueprint.props = designProps(blueprint, stage, puzzle.prop);
  }
  return blueprint;
}

describe('題目、附件與答案同源', () => {
  it('無規格時一致性檢查的漏人名與無法驗算也必須阻擋發布', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[2];
    stage.questionIdea = '人名排序：小安、小美、小明。依序輸入物品代碼。';
    stage.questionContent = '小明早於小安。';
    stage.acceptedAnswers = ['312'];
    const errors = reviewStage(blueprint, stage).filter(issue => issue.severity === 'error');
    const blocked = publishIssues(blueprint).filter(issue => issue.stage === stage);
    expect(errors.map(issue => issue.problem).join()).toMatch(/小美.*無法獨立驗算/);
    for (const error of errors) expect(blocked.map(issue => issue.message).join()).toContain(error.problem);
  });

  it('規格正解之外的錯誤答案也擋發布，套用正解保留判分等價寫法', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[0];
    stage.puzzleSpec = puzzleSpec.parse({ kind: 'count', operation: 'concat', answer: '342', format: { type: 'digits', slots: 3 },
      entities: [{ name: '鳥', quantity: 3, clue: '羽翼' }, { name: '魚', quantity: 4, clue: '泳者' }, { name: '貓', quantity: 2, clue: '捲尾' }] });
    stage.acceptedAnswers = ['342', '３４２', '432'];
    const issue = reviewStage(blueprint, stage).find(item => item.field === 'acceptedAnswers');
    if (!issue) throw new Error('錯誤別名未被檢出');
    expect(publishIssues(blueprint).some(item => item.stage === stage && item.message.includes(issue.problem))).toBe(true);
    const repaired = applyRepair(blueprint, stage, issue);
    expect(repaired.stages[0].acceptedAnswers).toEqual(['342', '３４２']);
    expect(publishIssues(repaired).filter(item => item.stage?.id === stage.id && item.field === '答案')).toEqual([]);
  });

  it('沒有想法也無規格的白話排序，不能靠自行填入答案繞過驗算', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[2];
    stage.questionIdea = '';
    stage.questionContent = '三位同學各拿一件物品，依抵達時間由早到晚串接姓名。';
    stage.acceptedAnswers = ['小明小安小美'];
    blueprint.props[2].promptZh = '畫三張空白卡片。';
    expect(publishIssues(blueprint).filter(item => item.stage === stage).map(item => item.message).join()).toContain('無法獨立驗算');
  });

  it.each(puzzles)('$title 驗算唯一正解與格數，拒絕破梗', puzzle => {
    const blueprint = fixture();
    const stage = blueprint.stages[puzzles.indexOf(puzzle)];
    const facts = puzzleFacts(blueprint, stage);
    expect(deriveAnswer(facts)).toBe(puzzle.answer);
    const request = { blueprint, stage, field: 'acceptedAnswers' } as const;
    const { systemPrompt, userPrompt } = fieldAssistPrompt(request);
    expect(userPrompt).toContain(puzzle.prop);
    expect(systemPrompt).toContain('推導唯一正解');
    const result = reviewSuggestions(demoFieldDraft(request), request.field, systemPrompt, userPrompt).value;
    if (!result) throw new Error('正確推導被拒絕');
    const patch = answerPatch({ ...result, providerLabel: '測試', fallbackPrompt: '', isFallbackCopyOnly: false }, facts);
    expect(patch).toEqual({ acceptedAnswers: [puzzle.answer], answerSlotCountOverride: Array.from(puzzle.answer).length });
    Object.assign(stage, patch);
    expect(reviewStage(blueprint, stage)).toEqual([]);
    for (const field of ['questionContent', 'stageTitle', 'routeRiddle', 'hintContent']) {
      expect(fieldProblems(field, `門後寫著「${puzzle.answer}」。`, facts)).toContain('內容洩漏正解');
    }
  });

  it('計數拒絕名詞串、錯誤數量及不確定結論', () => {
    const blueprint = fixture();
    const [stage] = blueprint.stages;
    const { userPrompt, systemPrompt } = fieldAssistPrompt({ blueprint, stage, field: 'acceptedAnswers' });
    for (const answer of ['鳥魚貓', '鳥、魚、貓', '432']) {
      expect(reviewSuggestions({ suggestions: [answer], answersDraft: [answer] }, 'acceptedAnswers', systemPrompt, userPrompt).error).toBeTruthy();
    }
    expect(reviewSuggestions({ suggestions: ['342'], answersDraft: ['342'], derivation: { certain: false, reasoning: '猜測', evidence: ['左窗'] } },
      'acceptedAnswers', systemPrompt, userPrompt).error).toContain('無法確定');
    blueprint.props[0].promptZh = '左窗2隻鳥、中窗4尾魚、右窗2隻貓。';
    expect(reviewStage(blueprint, stage).map(issue => issue.problem)).toContain('鳥數量應為 3');
    expect(() => answerPatch({ suggestions: ['342'], answersDraft: ['342'], providerLabel: '', fallbackPrompt: '', isFallbackCopyOnly: false },
      puzzleFacts(blueprint, stage))).toThrow(/鳥數量/);
  });

  it('數字先後與中文數量依想法驗算，缺少唯一順序不猜', () => {
    const blueprint = fixture();
    const facts = puzzleFacts(blueprint, blueprint.stages[0]);
    expect(deriveAnswer({ ...facts, questionIdea: '由右到左計數，左窗三隻鳥、中窗四條魚、右窗兩隻貓。' })).toBe('243');
    expect(deriveAnswer({ ...facts, questionIdea: '3隻鳥4尾魚2隻貓，按魚、貓、鳥排成密碼。' })).toBe('423');
    expect(deriveAnswer({ ...facts, questionIdea: '人名排序：小安、小美、小明。小安在小美前。' })).toBeUndefined();
  });

  it('符號表要保持每一組對應；只有明確指定題卡時才切換版面', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[0];
    const userPrompt = '符號對照表：A=★、B=●、C=◆。';
    const request = { field: 'propPrompt', blueprint, stage, userPrompt, questionDraft: stage.questionContent } as const;
    const facts = { ...puzzleFacts(blueprint, stage), questionIdea: userPrompt };
    const [layout] = demoFieldDraft(request).suggestions;
    expect(layout).toContain('「B」對應「●」');
    expect(fieldProblems('propPrompt', layout, facts)).toEqual([]);
    expect(fieldProblems('propPrompt', 'A=●、B=★、C=◆', facts)).toContain('對照關係不符：A→★');
    expect(JSON.parse(fieldAssistPrompt(request).userPrompt).layoutMode).toBe('沉浸純道具模式');
    expect(JSON.parse(fieldAssistPrompt({ ...request, userPrompt: userPrompt + '闖關題卡，保留作答格。' }).userPrompt).layoutMode).toBe('闖關題卡模式');
  });

  it.each([true, false])('排序檢查實際題面、人物物品與代碼，不只信任答案（有規格：%s）', withSpec => {
    const blueprint = fixture();
    const stage = blueprint.stages[2];
    stage.questionIdea = '人名排序：小安、小美、小明。小安→水壺→1、小美→雨傘→2、小明→鉛筆→3。依序輸入物品代碼。';
    stage.questionContent = '名牌散落一地，小美站在小安的後方，小明比小安更早到。';
    stage.acceptedAnswers = ['312'];
    stage.puzzleHints[0].content = '留意名牌。';
    blueprint.props[2].promptZh = '小安：水壺（代碼 1）、小美拿著雨傘（代碼 2）、小明手持鉛筆（代碼 3）。';
    if (withSpec) stage.puzzleSpec = puzzleSpec.parse({ kind: 'order', order: ['小明', '小安', '小美'], readout: 'codes', answer: '312', format: { type: 'digits', slots: 3 }, entities: [
      { name: '小安', quantity: 1, item: '水壺', code: '1' }, { name: '小美', quantity: 1, item: '雨傘', code: '2' }, { name: '小明', quantity: 1, item: '鉛筆', code: '3' },
    ] });
    expect(reviewStage(blueprint, stage)).toEqual([]);
    stage.acceptedAnswers = ['132'];
    expect(reviewStage(blueprint, stage).some(issue => issue.field === 'acceptedAnswers')).toBe(true);
    stage.acceptedAnswers = ['312'];
    blueprint.props[2].promptZh = '小安→雨傘→2、小美→水壺→1、小明→鉛筆→3';
    expect(reviewStage(blueprint, stage).find(issue => issue.field === 'propPrompt')?.problem).toContain('小安');
    blueprint.props[2].promptZh = '小安→水壺→1、小美→雨傘→2、小明→鉛筆→4';
    expect(reviewStage(blueprint, stage).find(issue => issue.field === 'propPrompt')?.problem).toContain('小明');
    stage.questionContent = '小明比小美晚到。';
    expect(reviewStage(blueprint, stage).find(issue => issue.field === 'questionContent')?.problem).toContain('小安');
    stage.questionContent = '小美站在小安後方，小明也在小安後面。';
    expect(reviewStage(blueprint, stage).some(issue => issue.field === 'questionContent' && issue.problem.includes('順序'))).toBe(true);
  });

  it('規格全文包含的顏色、空間用語與同義詞不顯示警告，未知顏色才請教師確認', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[1];
    stage.puzzleSpec = puzzleSpec.parse({ kind: 'books', entities: [{ name: '紅色星光', quantity: 1 }, { name: '河岸', quantity: 1 }], answer: '紅河', format: { type: 'text', slots: 2 } });
    stage.locationNote = '書櫃和桌子';
    stage.routeRiddle = '門口牆上，紅色書架旁邊，書桌右側的角落藏著什麼？';
    expect(reviewStage(blueprint, stage).filter(issue => issue.field === 'routeRiddle')).toEqual([]);
    stage.routeRiddle = '左邊，藍色的影子留下了什麼？';
    expect(reviewStage(blueprint, stage).find(issue => issue.field === 'routeRiddle')).toMatchObject({ severity: 'warning', problem: expect.stringContaining('藍色') });
  });

  it('沒留下想法或規格的手打排序，用題面先後和道具實際配對驗算，缺代碼不猜', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[2];
    stage.questionIdea = '';
    stage.questionContent = '小安在小美前，小明在小安前。隊伍的物品代碼連成一線。';
    stage.acceptedAnswers = ['312'];
    blueprint.props[2].promptZh = '小明（鉛筆，代碼3）、小美（雨傘，代碼2）、小安（水壺，代碼1）';
    expect(deriveAnswer(puzzleFacts(blueprint, stage))).toBe('312');
    expect(reviewStage(blueprint, stage)).toEqual([]);
    blueprint.props[2].promptZh = '小明→鉛筆→3、小美→雨傘→2、小安→水壺';
    expect(reviewStage(blueprint, stage).some(issue => issue.field === 'propPrompt' && issue.problem.includes('小安'))).toBe(true);
    expect(deriveAnswer(puzzleFacts(blueprint, stage))).toBeUndefined();
  });

  it('名牌配對接受自然句和同義物品，保留真正的錯配', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[2];
    stage.puzzleSpec = puzzleSpec.parse({ kind: 'order', entities: [
      { name: '小安', quantity: 1, item: '書架' }, { name: '小美', quantity: 1, item: '書桌' }, { name: '小明', quantity: 1, item: '鉛筆' },
    ], order: ['小明', '小安', '小美'], readout: 'last', answer: '明安美', format: { type: 'text', slots: 3 } });
    const facts = puzzleFacts(blueprint, stage);
    expect(fieldProblems('propPrompt', '小明手持一支鉛筆、小安對應書櫃、小美對應桌子', facts)).toEqual([]);
    expect(fieldProblems('questionContent', '小明拿著鉛筆走在小安前面，小美排在小安後面。', facts)).toEqual([]);
    expect(fieldProblems('questionContent', '小明拿著書架走在小安前面，小美排在小安後面。', facts).join()).toContain('鉛筆');
    expect(fieldProblems('hintContent', '小安比小美早到。', facts)).toEqual([]);
    expect(fieldProblems('hintContent', '小安比小明早到。', facts).join()).toContain('小明在小安前');
  });

  it('容忍圍欄與單筆字串，拒收提示指令，未提供的物件只警告', () => {
    expect(reviewSuggestions('以下是結果：```JSON\n{"suggestions":"圖書館的信"}\n```', 'stageTitle').value?.suggestions).toEqual(['圖書館的信']);
    const blueprint = fixture();
    const stage = blueprint.stages[0];
    const { systemPrompt, userPrompt } = fieldAssistPrompt({ field: 'puzzleHints', blueprint, stage });
    const hintsDraft = ['留意共同點', '請根據想法產生謎語', '回想先後關係'].map(content => ({ title: '觀察', content, unlockDelaySec: 1, penaltyPoints: 0 }));
    expect(reviewSuggestions({ suggestions: ['漸進提示'], hintsDraft }, 'puzzleHints', systemPrompt, userPrompt).error).toContain('指令');
    hintsDraft[1].content = '留意圖騰柱旁的印記。';
    const review = reviewSuggestions({ suggestions: ['漸進提示'], hintsDraft }, 'puzzleHints', systemPrompt, userPrompt);
    expect(review.value?.hintsDraft).toEqual(hintsDraft);
    expect(review.value?.warnings?.join()).toContain('圖騰柱');
  });

  it.each([1, 2])('文字機制 %i 的提示詞保留每個精確標籤並拒絕禁字', index => {
    const blueprint = fixture();
    const stage = blueprint.stages[index];
    const request = { field: 'propPrompt', blueprint, stage, userPrompt: puzzles[index].idea, questionDraft: stage.questionContent } as const;
    const { userPrompt, systemPrompt } = fieldAssistPrompt(request);
    for (const label of index === 1 ? ['星光', '河岸', '夜行'] : ['小安', '小明', '小美']) {
      expect(demoFieldDraft(request).suggestions[0]).toContain(`「${label}」`);
    }
    expect(reviewSuggestions({ suggestions: ['不要文字、數字，也不要書名。'] }, 'propPrompt', systemPrompt, userPrompt).error).toMatch(/禁止必要文字.*缺少/);
    expect(reviewSuggestions({ suggestions: [puzzles[index].prop] }, 'propPrompt', systemPrompt, userPrompt).value).toBeDefined();
  });

  it('排序漏人名、捏造場景、解析矛盾分開列出；修復只動目標欄位', () => {
    const blueprint = fixture();
    const stage = blueprint.stages[2];
    stage.questionContent = '小明早於小安。';
    stage.routeRiddle = '噴水池旁的雕像在等你。';
    stage.puzzleHints[0].content = '注意紅色長椅。';
    stage.acceptedAnswers = [puzzles[2].answer];
    stage.explanation = '答案是小美小安小明。';
    const issues = reviewStage(blueprint, stage);
    expect(issues.map(issue => issue.field)).toEqual(expect.arrayContaining(['questionContent', 'routeRiddle', 'hintContent', 'explanation']));
    const issue = issues.find(item => item.field === 'questionContent');
    if (!issue) throw new Error('未檢出缺名');
    expect(issue.problem).toContain('小美');
    const { systemPrompt, userPrompt } = fieldAssistPrompt(repairRequest(blueprint, stage, issue));
    const validate = (value: string) => reviewSuggestions({ suggestions: [value] }, issue.field, systemPrompt, userPrompt);
    expect(validate(stage.questionContent).error).toContain('小美');
    expect(validate(puzzles[2].question).value).toBeDefined();
    const repaired = applyRepair(blueprint, stage, issue, { suggestions: [puzzles[2].question], providerLabel: '', fallbackPrompt: '', isFallbackCopyOnly: false });
    expect(repaired.stages[2]).toEqual({ ...stage, questionContent: puzzles[2].question });
    expect(repaired.props).toEqual(blueprint.props);
    stage.locationNote = '噴水池旁的雕像，紅色長椅後。';
    expect(reviewStage(blueprint, stage).some(item => item.field === 'routeRiddle' || item.field === 'hintContent')).toBe(false);
  });

  it('不接受重複關名、無關的劇名簡介或暴露答案的標題', () => {
    const blueprint = fixture();
    const [stage, second] = blueprint.stages;
    stage.acceptedAnswers = ['342'];
    second.title = ' 玻璃 訪客！';
    expect(publishIssues(blueprint).filter(issue => issue.field === '名稱')).toHaveLength(2);
    const { systemPrompt, userPrompt } = fieldAssistPrompt({ field: 'stageTitle', blueprint, stage });
    expect(reviewSuggestions({ suggestions: ['玻璃訪客'] }, 'stageTitle', systemPrompt, userPrompt).error).toMatch(/重複/);
    expect(reviewStage(blueprint)).toEqual([]);
    blueprint.description = '我們的太空冒險要出發了。';
    blueprint.title = '玻璃訪客 ３４２';
    expect(reviewStage(blueprint).map(item => item.field)).toEqual(['scriptTitle', 'scriptDescription']);
  });

  it('保存重載後 A4 含三關教師提示詞，張貼頁僅有成品圖與關名', () => {
    const blueprint = fixture();
    blueprint.props[1].fileUrl = '/fixture-books.png';
    blueprint.props[1].status = 'UPLOADED';
    const restored = parseBlueprint(JSON.parse(JSON.stringify(blueprint)));
    expect(restored).toEqual(blueprint);
    const html = renderToStaticMarkup(createElement(PropSheets, { blueprint: restored }));
    for (const puzzle of puzzles) expect(html).toContain(puzzle.prop);
    expect(html).toContain('第 2 關 · 書脊的信 · 現場列印道具');
    expect(html).toContain('src="/fixture-books.png"');
    expect(html.match(/教師佈置用/g)).toHaveLength(3);
    expect(html).not.toContain('342');
  });
});
