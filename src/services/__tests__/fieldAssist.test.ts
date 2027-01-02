import { describe, expect, it } from 'vitest';
import { blankBlueprint } from '../../lib/blueprint';
import { buildPropImagePrompt } from '../../lib/gameLogic';
import type { AiFieldAssistRequest } from '../../types/domain';
import { demoFieldDraft, fieldAssistPrompt, questionImagePrompts } from '../fieldAssist';
import { printableProp } from '../questionProps';

const animalIdea = '我想讓學生找出圖書館窗戶上的三種動物，從左到右數一數，把數量排成三位數密碼。';

function setup(questionContent = '') {
  const blueprint = blankBlueprint('author');
  const stage = blueprint.stages[0];
  stage.questionContent = questionContent;
  return { blueprint, stage };
}

describe('各欄位共用創作規則，依揭露時機交稿', () => {
  const fields = {
    scriptTitle: '劇名', scriptDescription: '邀請玩家', stageTitle: '關名', routeRiddle: '不說地名',
    routeHint: '縮小範圍', locationCode: '4 至 6', questionContent: '謎語意象', acceptedAnswers: 'answersDraft',
    puzzleHints: 'hintsDraft', hintContent: 'hintNumber', introOutro: '開場', explanation: '過關後的解答解析', storyFragment: '過關後才發生',
  } satisfies Record<AiFieldAssistRequest['field'], string>;

  it.each(Object.entries(fields))('%s 共用情境、辨識與交稿規則', (field, task) => {
    const { blueprint, stage } = setup();
    if (!isField(field)) throw new Error('缺少欄位');
    const { systemPrompt, userPrompt } = fieldAssistPrompt(field === 'hintContent'
      ? { field, blueprint, stage, hintIndex: 0 } : { field, blueprint, stage });
    expect(JSON.parse(userPrompt).field).toBe(field);
    for (const rule of ['繁體中文', '現場', '干擾項', 'JSON', 'suggestions', task]) expect(systemPrompt).toContain(rule);
    expect(systemPrompt.includes('不要洩漏正解')).toBe(!['acceptedAnswers', 'explanation'].includes(field));
    expect(systemPrompt.includes('imagePrompts')).toBe(field === 'questionContent');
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
    expect(systemPrompt).toMatch(/不可.*數一數.*排成三位數.*輸入密碼.*依序填入/);
    expect(systemPrompt).toMatch(/高密度混合.*可數/);
    expect(systemPrompt).toMatch(/嚴禁最終答案、正確數量、指定分組.*後製合成/);
    expect(systemPrompt).toMatch(/base、prop、distractors.*英文提示詞/);
    expect(systemPrompt).toMatch(/breakdown.*assembly.*reuse/);
    expect(systemPrompt).not.toContain('以一個明確問題收尾');
  });
});

describe('謎面、提示與解析', () => {
  it.each([animalIdea, undefined])('出新題和改寫都要求玩家推理，並分開交付兩種圖稿：%s', userPrompt => {
    const { blueprint, stage } = setup('窗邊的借書客留下什麼密碼？');
    const prompt = fieldAssistPrompt({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(prompt.systemPrompt).toContain('推理');
    expect(prompt.systemPrompt).toMatch(/不可.*步驟/);
    expect(prompt.systemPrompt).not.toContain('將觀察對象、解謎動作和作答方式寫給玩家');
    expect(prompt.systemPrompt).toMatch(/imagePrompts.*prop.*stage/s);
    expect(prompt.systemPrompt).toMatch(/動物.*數量.*順序/s);
    expect(prompt.systemPrompt).toMatch(/骰子.*展開圖/s);
    expect(JSON.parse(prompt.userPrompt).style).toBe(blueprint.styleAnchor);
  });

  it('三窗意象只能對照現場辨認，不說出位數或計數規則', () => {
    const { blueprint, stage } = setup();
    const { suggestions, imagePrompts } = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: animalIdea });
    expect(suggestions[0]).toMatch(/暮色.*圖書館.*玻璃.*三道光影.*羽翼.*旅人.*尾巴.*靜默帳本/);
    expect(suggestions[0]).not.toMatch(/學生|數一數|從左到右|依序|排成|輸入|三位|密碼|一筆|兔|鳥|貓|動物|\d/);
    expect(imagePrompts?.prop).toMatch(/birds.*foxes.*hedgehogs.*rabbits.*owls.*cats/);
    expect(imagePrompts?.stage).toMatch(/4:3.*圖書館/);
    expect(imagePrompts?.stage).not.toMatch(/兔|鳥|貓|羽翼|帳本|243/);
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

  it('換正解、數量或方向仍能使用相同素材，只改謎面意象先後', () => {
    const { blueprint, stage } = setup();
    const userPrompt = '由左到右數一數牆上貓、狗、兔子的數量，排成三位數密碼。';
    stage.acceptedAnswers = ['527'];
    const first = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
    stage.acceptedAnswers = ['036'];
    const next = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: userPrompt.replace('左到右', '右到左') });
    expect(first.suggestions[0]).toMatch(/左窗.*弓.*中窗.*舌.*右窗.*耳/);
    expect(next.suggestions[0]).toMatch(/右窗.*耳.*中窗.*舌.*左窗.*弓/);
    expect(first.suggestions[0]).not.toMatch(/貓|狗|兔|527/);
    expect(next.imagePrompts).toEqual(first.imagePrompts);
    expect(first.imagePrompts?.prop).toMatch(/dogs.*foxes.*rabbits.*cats/);
    expect(JSON.stringify(first.imagePrompts)).not.toMatch(/527|036|左窗|右窗|\d+ 隻/);
    expect(questionImagePrompts(blueprint, stage, '左2兔中4鳥右3貓')).toEqual(questionImagePrompts(blueprint, stage, '左5兔中1鳥右6貓'));
  });

  it.each(['左2兔中4鳥右3貓', '左窗2隻兔、中窗4隻鳥、右窗3隻貓', '牆上有2隻兔4隻鳥3隻貓',
    '請學生按順序數出三種動物的數量並依序排列', '請由左到右清點三種動物，再輸入密碼。',
    '三扇窗前有三種動物，哪三格能開鎖？（答案：527）'])('生成與改寫都只交付意象和混合素材：%s', instruction => {
    const { blueprint, stage } = setup(instruction);
    for (const userPrompt of [instruction, undefined]) {
      const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
      expect(result.suggestions[0]).not.toMatch(/學生|順序|數出|清點|由左到右|依序|排列|輸入|兔|鳥|貓|\d/);
      expect(result.suggestions[0]).toMatch(/左窗.*右窗.*靜默帳本/);
      expect(result.imagePrompts?.prop).toMatch(/birds.*rabbits.*cats/);
      expect(JSON.stringify(result.imagePrompts)).not.toMatch(/527|243|隻|左窗|中窗|右窗|\b(?:left|middle|right|two|three|four)\b/i);
    }
  });

  it.each([
    ['讓玩家數一數牆上的 6 隻藍色海星', /牆.*藍色.*五.*伸/, /crabs.*shells.*starfish/],
    ['公園裡有12朵紅色花，請數一數。', /公園.*紅色.*舒展/, /ferns.*flowers.*petals/],
  ] as const)('指定特徵僅用於辨認，不把精準數量交給生圖：%s', (userPrompt, clue, materials) => {
    const { blueprint, stage } = setup();
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(result.suggestions[0]).toMatch(clue);
    expect(result.suggestions[0]).not.toMatch(/\d|數一數|紅色花|海星/);
    expect(result.imagePrompts?.prop).toMatch(materials);
    expect(result.imagePrompts?.prop).not.toMatch(/\b(?:6|12|six|twelve)\b/);
    stage.questionContent = result.suggestions[0];
    expect(questionImagePrompts(blueprint, stage).prop).toMatch(materials);
  });

  it.each([
    ['找出能吻合的拼圖，依序填入。', '缺口', 'notches', '配對'], ['疊合兩張透明片，輸入密碼。', '星辰', 'fragments', '開孔'],
    ['在地圖上找出正確方位。', '日出', 'forks', '指北'], ['用立方體找出銜接的線。', '墨河', 'seams', '摺線'],
    ['骰子面朝上的是四點，找出底面點數。', '四點', 'dots', '黏貼翼'],
  ])('非計數玩法：%s', (userPrompt, image, feature, step) => {
    const { blueprint, stage } = setup();
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(result.suggestions[0]).toContain(image);
    expect(result.suggestions[0]).not.toMatch(/填入|找出|輸入|密碼|拼圖|透明片|地圖|立方體|骰子|三點/);
    expect(result.imagePrompts?.distractors).toContain(feature);
    expect(result.imagePrompts?.assembly).toContain(step);
    expect(result.imagePrompts?.prop).not.toMatch(/rabbits|birds|four pips|bottom face/);
  });
});

describe('可重用的分層道具', () => {
  it.each([
    ['石碑右側的紋路少了哪一筆？', '觀察圖', '張貼'], ['牆上的動物各自少了什麼？', '觀察圖', '張貼'],
    ['窗上有 2 隻貓和 5 隻兔子，今晚要準備幾份晚餐？', '點數圖', '核對數量'],
    ['地圖上哪一條小路穿過溪谷？', '方位線索圖', '確認圖上方位'], ['兩張圖疊合時哪個紋章露出來了？', '遮罩', '挖空內孔'],
    ['紙模型的兩個面藏著什麼？', '立體紙模型', '黏貼翼'], ['骰子朝上的面有四點。', '骰子展開圖', '裁切線'],
  ])('每層可獨立生圖，製作細節留給後製：%s', (question, kind, setupNote) => {
    const { blueprint, stage } = setup(question);
    const prompts = questionImagePrompts(blueprint, stage);
    expect(prompts.base).toMatch(/blank background.*no objects/);
    expect(prompts.prop).toMatch(/cutout.*distractors.*countable.*non-overlapping/);
    expect(prompts.distractors).toMatch(/Dense mixed.*No groups/);
    for (const layer of [prompts.base, prompts.prop, prompts.distractors]) {
      expect(layer).toMatch(/A4.*3:4.*300 dpi.*bleed.*front-facing.*solid background.*removal/);
      expect(layer).toMatch(/No text.*watermark.*hands.*tabletop.*3D/);
      expect(layer).not.toMatch(/[\u4e00-\u9fff]|\b(?:2|5|two|five|left|right)\b/);
    }
    const asset = printableProp(blueprint, stage);
    expect(asset.title).toContain(kind);
    expect(asset.printNote).toContain(setupNote);
    expect(asset.printNote).toMatch(/後製合成.*座標.*A4/);
    expect(asset.promptZh).toMatch(/道具拆解.*底圖.*素材庫.*干擾層.*複用防呆/s);
    expect(asset.clueSpec).toEqual([prompts.prop, prompts.base, prompts.distractors]);
    expect(asset.promptEn).toContain(prompts.prop);
    expect(asset.promptEn).not.toContain(prompts.base);
    expect(asset.promptEn).not.toContain(prompts.distractors);
  });

  it.each(['natural', 'tagged'] as const)('工坊 %s 不把舊稿、檔名、關名或答案排版回填到生圖提示詞', format => {
    const { blueprint, stage } = setup('左2兔中4鳥右3貓');
    stage.title = '答案：243';
    blueprint.styleAnchor = 'Place two rabbits in the left window.';
    const asset = printableProp(blueprint, stage, undefined, '243.png');
    for (const prop of [asset, { ...asset, clueSpec: ['左2兔中4鳥右3貓'] }]) {
      const { promptEn } = buildPropImagePrompt(prop, blueprint, format);
      expect(promptEn).toContain('cutout');
      expect(promptEn).not.toMatch(/243|兔|鳥|貓|two rabbits|left window/);
    }
  });
});
