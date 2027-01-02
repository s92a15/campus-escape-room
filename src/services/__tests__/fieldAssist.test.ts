import { describe, expect, it } from 'vitest';
import { blankBlueprint } from '../../lib/blueprint';
import type { AiFieldAssistRequest } from '../../types/domain';
import { demoFieldDraft, fieldAssistPrompt } from '../fieldAssist';
import { defaultAiPrompts, resolveAiPrompts } from '../aiPrompts';
import { printableProp, questionPropPrompt } from '../questionProps';

const animalIdea = '我想讓學生找出圖書館窗戶上的三種動物，從左到右數一數，把數量排成三位數密碼。';

function setup(questionContent = '') {
  const blueprint = blankBlueprint('author');
  const stage = blueprint.stages[0];
  stage.questionContent = questionContent;
  return { blueprint, stage };
}

function demoPair({ blueprint, stage }: ReturnType<typeof setup>, idea: string, rewrite = false) {
  const { suggestions } = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: rewrite ? undefined : idea });
  const [questionDraft] = suggestions;
  const prop = demoFieldDraft({ field: 'propPrompt', blueprint, stage: { ...stage, questionContent: questionDraft }, userPrompt: idea, questionDraft });
  return { suggestions, propPrompt: prop.suggestions[0] };
}

describe('各欄位共用創作規則，依揭露時機交稿', () => {
  it('沒有規格的本機抵達謎語也會重寫元指令，保留導航片段並回報警告', () => {
    const { blueprint, stage } = setup();
    stage.locationNote = '圖書館';
    stage.routeRiddle = '題目應以周圍的景物暗示地點。';
    const rewritten = demoFieldDraft({ field: 'routeRiddle', blueprint, stage });
    expect(rewritten.suggestions[0]).not.toContain(stage.routeRiddle);
    stage.routeRiddle = '書頁在等誰？去圖書館。';
    const mixed = demoFieldDraft({ field: 'routeRiddle', blueprint, stage });
    expect(mixed.suggestions[0]).toContain(stage.routeRiddle);
    expect(mixed).toMatchObject({ warnings: [expect.stringContaining('導航指令片段')] });
  });

  const fields = {
    scriptTitle: '劇名', scriptDescription: '邀請玩家', stageTitle: '關名', routeRiddle: '不說地名',
    routeHint: '縮小範圍', locationCode: '4 至 6', questionContent: '謎題撰寫師', acceptedAnswers: 'answersDraft',
    propPrompt: '不分層', puzzleSpec: '唯一解',
    puzzleHints: 'hintsDraft', hintContent: 'hintNumber', introOutro: '開場', explanation: '過關後的解答解析', storyFragment: '過關後才發生',
  } satisfies Record<AiFieldAssistRequest['field'], string>;

  it.each(Object.entries(fields))('%s 共用情境、辨識與交稿規則', (field, task) => {
    const { blueprint, stage } = setup('月光的形狀');
    if (!isField(field)) throw new Error('缺少欄位');
    const { systemPrompt, userPrompt } = fieldAssistPrompt(field === 'hintContent'
      ? { field, blueprint, stage, hintIndex: 0 }
      : field === 'propPrompt' ? { field, blueprint, stage, userPrompt: '觀察月亮', questionDraft: stage.questionContent }
      : { field, blueprint, stage });
    expect(JSON.parse(userPrompt).field).toBe(field);
    for (const rule of ['繁體中文', '現場', '干擾項', 'JSON', 'suggestions', task]) expect(systemPrompt).toContain(rule);
    expect(systemPrompt.includes('不要洩漏正解')).toBe(!['acceptedAnswers', 'explanation', 'propPrompt', 'puzzleSpec'].includes(field));
    expect(systemPrompt).not.toContain('propPrompt');
  });

  function isField(name: string): name is keyof typeof fields {
    return Object.hasOwn(fields, name);
  }

  it.each([
    ['PASSWORD', '位數與格式由介面呈現'], ['SINGLE_CHOICE', '僅一項'], ['MULTI_CHOICE', '不透露應選幾項'],
  ] as const)('依 %s 保留作答語意，不把作答步驟寫進謎面', (questionType, rule) => {
    const { blueprint, stage } = setup();
    stage.questionType = questionType;
    const { systemPrompt } = fieldAssistPrompt({ field: 'questionContent', blueprint, stage });
    expect(systemPrompt).toContain(rule);
    expect(systemPrompt).toMatch(/行為、姿態、習性.*隱喻/);
    expect(systemPrompt).toMatch(/嚴禁出現任何操作步驟.*數一數.*排成三位數.*依序填入.*輸入密碼/);
    expect(systemPrompt).not.toContain(defaultAiPrompts.propDesignPrompt);
    expect(systemPrompt).not.toMatch(/imagePrompts|base、prop、distractors|素材庫/);
    expect(systemPrompt).not.toContain('以一個明確問題收尾');
  });
});

describe('謎面、提示與解析', () => {
  it.each([animalIdea, undefined])('出新題和改寫都只交付玩家可見的題目草稿：%s', userPrompt => {
    const { blueprint, stage } = setup('窗邊的借書客留下什麼密碼？');
    const prompt = fieldAssistPrompt({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(prompt.systemPrompt).toContain('推理');
    expect(prompt.systemPrompt).toMatch(/嚴禁出現任何操作步驟/);
    expect(prompt.systemPrompt).not.toContain('將觀察對象、解謎動作和作答方式寫給玩家');
    expect(prompt.systemPrompt).not.toMatch(/propPrompt|骰子.*展開圖/s);
    expect(demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt })).not.toHaveProperty('propPrompt');
    expect(JSON.parse(prompt.userPrompt).style).toBe(blueprint.styleAnchor);
  });

  it('三窗意象只能對照現場辨認，不說出位數或計數規則', () => {
    const { blueprint, stage } = setup();
    const { suggestions, propPrompt } = demoPair({ blueprint, stage }, animalIdea);
    expect(suggestions[0]).toMatch(/暮色.*圖書館.*玻璃.*三道光影.*羽翼.*旅人.*尾巴.*靜默帳本/);
    expect(suggestions[0]).not.toMatch(/學生|數一數|從左到右|依序|排成|輸入|三位|密碼|一筆|兔|鳥|貓|動物|\d/);
    expect(propPrompt).toMatch(/圖書館.*小鳥.*長耳兔.*貓.*狐狸.*貓頭鷹/);
    expect(propPrompt).not.toMatch(/帳本|243/);
  });

  it('單段與整組提示都留推理空間，過關解析可點破正解', () => {
    const { blueprint, stage } = setup();
    for (const prompt of [fieldAssistPrompt({ field: 'puzzleHints', blueprint, stage }),
      fieldAssistPrompt({ field: 'hintContent', blueprint, stage, hintIndex: 1 })]) {
      expect(prompt.systemPrompt).toMatch(/觀察.*關係.*最後/s);
      expect(prompt.systemPrompt).toContain('不要洩漏正解');
    }
    const explanation = fieldAssistPrompt({ field: 'explanation', blueprint, stage });
    expect(explanation.systemPrompt).toMatch(/線索.*推理.*正解/s);
    expect(explanation.systemPrompt).not.toContain('不要洩漏正解');
  });

  it('換正解不印出解答，畫面仍保留指定的觀察線索', () => {
    const { blueprint, stage } = setup();
    const userPrompt = '由左到右數一數牆上貓、狗、兔子的數量，排成三位數密碼。';
    stage.acceptedAnswers = ['527'];
    const first = demoPair({ blueprint, stage }, userPrompt);
    stage.acceptedAnswers = ['036'];
    const next = demoPair({ blueprint, stage }, userPrompt.replace('左到右', '右到左'));
    expect(first.suggestions[0]).toMatch(/左窗.*弓.*中窗.*舌.*右窗.*耳/);
    expect(next.suggestions[0]).toMatch(/右窗.*耳.*中窗.*舌.*左窗.*弓/);
    expect(first.suggestions[0]).not.toMatch(/貓|狗|兔|527/);
    expect(next.propPrompt).toEqual(first.propPrompt);
    expect(first.propPrompt).toMatch(/貓.*狗.*兔.*狐狸/);
    expect(first.propPrompt).not.toMatch(/527|036/);
    expect(demoPair({ blueprint, stage }, '左2兔中4鳥右3貓').propPrompt).toContain('左2兔、中4鳥、右3貓');
  });

  it.each(['左2兔中4鳥右3貓', '左窗2隻兔、中窗4隻鳥、右窗3隻貓', '牆上有2隻兔4隻鳥3隻貓',
    '請學生按順序數出三種動物的數量並依序排列', '請由左到右清點三種動物，再輸入密碼。',
    '三扇窗前有三種動物，哪三格能開鎖？（答案：527）'])('生成與改寫都只交付意象和混合素材：%s', instruction => {
    const { blueprint, stage } = setup(instruction);
    for (const rewrite of [false, true]) {
      const result = demoPair({ blueprint, stage }, instruction, rewrite);
      expect(result.suggestions[0]).not.toMatch(/學生|順序|數出|清點|由左到右|依序|排列|輸入|兔|鳥|貓|\d/);
      expect(result.suggestions[0]).toMatch(/左窗.*右窗.*靜默帳本/);
      expect(result.propPrompt).toContain('狐狸');
      expect(result.propPrompt).not.toMatch(/527|243|答案：/);
    }
  });

  it.each([
    ['讓玩家數一數牆上的 6 隻藍色海星', /牆.*藍色.*五.*伸/, /海星.*貝殼.*螃蟹/, '6 隻藍色海星'],
    ['公園裡有12朵紅色花，請數一數。', /公園.*紅色.*舒展/, /花朵.*蕨類.*花苞/, '12朵紅色花'],
  ] as const)('成品包含精確的視覺線索，但不在謎面破梗：%s', (userPrompt, clue, materials, detail) => {
    const { blueprint, stage } = setup();
    const result = demoPair({ blueprint, stage }, userPrompt);
    expect(result.suggestions[0]).toMatch(clue);
    expect(result.suggestions[0]).not.toMatch(/\d|數一數|紅色花|海星/);
    expect(result.propPrompt).toMatch(materials);
    expect(result.propPrompt).toContain(detail);
  });

  it.each([
    ['找出能吻合的拼圖，依序填入。', '缺口', '缺口', '配對'], ['疊合兩張透明片，輸入密碼。', '星辰', '碎紋', '開孔'],
    ['在地圖上找出正確方位。', '日出', '岔路', '指北'], ['用立方體找出銜接的線。', '墨河', '接縫', '摺線'],
    ['骰子面朝上的是四點，找出底面點數。', '四點', '六面', '黏貼翼'],
  ])('非計數玩法：%s', (userPrompt, image, feature, step) => {
    const { blueprint, stage } = setup();
    const result = demoPair({ blueprint, stage }, userPrompt);
    expect(result.suggestions[0]).toContain(image);
    expect(result.suggestions[0]).not.toMatch(/填入|找出|輸入|密碼|拼圖|透明片|地圖|立方體|骰子|三點/);
    expect(result.propPrompt).toContain(feature);
    expect(result.propPrompt).toContain(step);
    expect(result.propPrompt).not.toMatch(/小鳥|長耳兔|答案：/);
  });
});

describe('完整闖關道具附件', () => {
  it('本機道具根據原文保留數量，並從題目草稿取得場景', () => {
    const { blueprint, stage } = setup('公園裡的五臂旅人。');
    stage.locationNote = '舊圖書館';
    const source = { userPrompt: '數一數 6 隻藍色海星（答案：123）', questionDraft: stage.questionContent };
    const prompt = questionPropPrompt(blueprint, stage, source);
    expect(prompt).toMatch(/公園.*6 隻藍色海星/);
    expect(prompt).not.toContain('123');
    expect(() => demoFieldDraft({ field: 'propPrompt', blueprint, stage, ...source, questionDraft: '  ' })).toThrow(/說想法.*草稿/);
  });

  it('道具設計指令同時對照原文與草稿，僅交付一段可列印的成品指令', () => {
    const { blueprint, stage } = setup('暮色染上玻璃');
    const { systemPrompt } = fieldAssistPrompt({ field: 'propPrompt', blueprint, stage, userPrompt: animalIdea, questionDraft: stage.questionContent });
    expect(systemPrompt).toMatch(/instruction.*說想法.*questionDraft.*題目草稿/);
    expect(systemPrompt).toMatch(/計數／觀察題.*精確數量.*排列順序/s);
    expect(systemPrompt).toMatch(/骰子／紙模型.*展開結構/s);
    expect(systemPrompt).toMatch(/輪廓獨立不重疊/);
    expect(systemPrompt).toMatch(/A4 列印規格/);
    expect(systemPrompt).toMatch(/不得印出正解/);
  });

  it.each([
    ['石碑右側的紋路少了哪一筆？', '觀察圖', '張貼'], ['牆上的動物各自少了什麼？', '觀察圖', '張貼'],
    ['窗上有 2 隻貓和 5 隻兔子，今晚要準備幾份晚餐？', '點數圖', '核對數量'],
    ['地圖上哪一條小路穿過溪谷？', '方位線索圖', '確認圖上方位'], ['兩張圖疊合時哪個紋章露出來了？', '遮罩', '挖空內孔'],
    ['紙模型的兩個面藏著什麼？', '立體紙模型', '黏貼翼'], ['骰子朝上的面有四點。', '骰子展開圖', '裁切線'],
  ])('同一段指令完成一張附件，現場指引另存：%s', (question, kind, setupNote) => {
    const { blueprint, stage } = setup(question);
    const result = demoFieldDraft({ field: 'propPrompt', blueprint, stage, userPrompt: '依題意製作可列印道具', questionDraft: question });
    expect(result.suggestions).toHaveLength(1);
    const [prompt] = result.suggestions;
    expect(prompt).toMatch(/一張.*A4.*3:4.*300 dpi.*安全邊界.*同一張成品/);
    expect(prompt).not.toMatch(/分層|後製|素材庫|提示詞：/);
    const asset = printableProp(blueprint, stage, prompt);
    expect(asset.title).toContain(kind);
    expect(asset.printNote).toContain(setupNote);
    expect(asset.promptZh).toBe(prompt);
    expect(asset.clueSpec).toEqual([]);
  });

  it('不把檔名、關名或舊畫風裡的答案帶進附件', () => {
    const { blueprint, stage } = setup('左2兔中4鳥右3貓');
    stage.title = '答案：243';
    blueprint.styleAnchor = 'Place two rabbits in the left window.';
    const prompt = questionPropPrompt(blueprint, stage, { userPrompt: animalIdea, questionDraft: stage.questionContent });
    const asset = printableProp(blueprint, stage, prompt, '243.png');
    expect(asset.promptZh).toContain('左2兔');
    expect(asset.promptZh).not.toMatch(/243|two rabbits|left window/);
    expect(printableProp(blueprint, stage, undefined, '手動上傳.png').promptZh).toBe('');
  });
});

describe('主持人自訂提示詞', () => {
  it('題目和道具分別使用各自的自訂指令，其他欄位不受影響', () => {
    const { blueprint, stage } = setup('月光的形狀');
    const prompts = { questionDraftPrompt: '扮演探險隊長。', propDesignPrompt: '畫復古版畫。' };
    for (const userPrompt of ['看月亮', undefined]) {
      const { systemPrompt } = fieldAssistPrompt({ field: 'questionContent', blueprint, stage, userPrompt }, prompts);
      expect(systemPrompt).toMatch(/探險隊長.*JSON/s);
      expect(systemPrompt).not.toMatch(/復古版畫|propPrompt/);
      expect(systemPrompt).not.toContain(defaultAiPrompts.questionDraftPrompt);
      expect(systemPrompt).not.toContain(defaultAiPrompts.propDesignPrompt);
    }
    const prop = fieldAssistPrompt({ field: 'propPrompt', blueprint, stage, userPrompt: '看月亮', questionDraft: stage.questionContent }, prompts);
    expect(prop.systemPrompt).toContain('復古版畫');
    expect(prop.systemPrompt).not.toContain('探險隊長');
    expect(JSON.parse(prop.userPrompt).input).toBe('月光的形狀');
    const title = fieldAssistPrompt({ field: 'stageTitle', blueprint, stage }, prompts);
    expect(title.systemPrompt).not.toMatch(/探險隊長|復古版畫/);
  });

  it('預設提示詞保留 Chang 逐字完整版的關鍵段落，不被縮寫', () => {
    expect(defaultAiPrompts.questionDraftPrompt).toContain('你是實境密室逃脫的謎題撰寫師');
    expect(defaultAiPrompts.questionDraftPrompt).toContain('嚴格錨定（防腦補與幽靈道具）');
    expect(defaultAiPrompts.questionDraftPrompt).toContain('【轉譯對照參考（僅學習轉化邏輯，禁止沿用句型與氛圍）】');
    expect(defaultAiPrompts.propDesignPrompt).toContain('你是實境解謎的平面道具設計師');
    expect(defaultAiPrompts.propDesignPrompt).toContain('沉浸純道具模式（預設）');
    expect(defaultAiPrompts.propDesignPrompt).toContain('雙區強制複用');
    expect(defaultAiPrompts.questionDraftPrompt.length).toBeGreaterThan(600);
    expect(defaultAiPrompts.propDesignPrompt.length).toBeGreaterThan(1000);
  });

  it('舊設定、空白或格式錯誤的欄位各自回到預設', () => {
    expect(resolveAiPrompts({})).toEqual(defaultAiPrompts);
    expect(resolveAiPrompts({ questionDraftPrompt: '  ', propDesignPrompt: 42 })).toEqual(defaultAiPrompts);
    expect(resolveAiPrompts({ propDesignPrompt: '  紙雕風  ' })).toEqual({ ...defaultAiPrompts, propDesignPrompt: '紙雕風' });
  });
});
