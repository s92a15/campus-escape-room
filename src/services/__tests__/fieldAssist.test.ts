import { describe, expect, it } from 'vitest';
import { blankBlueprint } from '../../lib/blueprint';
import { demoFieldDraft, fieldAssistPrompt, questionImagePrompts } from '../fieldAssist';
import { printableProp } from '../questionProps';

const animalIdea = '我想讓學生找出圖書館窗戶上的三種動物，從左到右數一數，把數量排成三位數密碼。';

function setup(questionContent = '') {
  const blueprint = blankBlueprint('author');
  const stage = blueprint.stages[0];
  stage.questionContent = questionContent;
  return { blueprint, stage };
}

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

  it('三窗謎面以借物和先後關係暗示規則，不把教師指令或答案給玩家', () => {
    const { blueprint, stage } = setup();
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: animalIdea });
    const question = result.suggestions[0];
    expect(question).toMatch(/圖書館窗戶.*每.*一.*左.*右/s);
    expect(question).not.toMatch(/我想|學生|數一數|計算|從左到右|依序|排成|輸入|\d{3}/);
    expect(result.imagePrompts?.prop).toMatch(/A4.*動物.*左.*中.*右/s);
    expect(result.imagePrompts?.stage).toContain('4:3');
    expect(result.imagePrompts?.stage).not.toMatch(/裁切線|黏貼翼|展開圖/);
  });

  it('單段提示與整組提示都要保留推理空間，只有過關解析能點破正解', () => {
    const { blueprint, stage } = setup('三扇窗各留一格。誰先抵達？');
    for (const prompt of [fieldAssistPrompt({ field: 'puzzleHints', blueprint, stage }),
      fieldAssistPrompt({ field: 'hintContent', blueprint, stage, hintIndex: 1 })]) {
      expect(prompt.systemPrompt).toMatch(/觀察.*關係.*最後/s);
      expect(prompt.systemPrompt).toContain('不要洩漏正解');
    }
    const explanation = fieldAssistPrompt({ field: 'explanation', blueprint, stage });
    expect(explanation.systemPrompt).toMatch(/線索.*推理.*正解/s);
    expect(explanation.systemPrompt).not.toContain('不要洩漏正解');
  });

  it('指定右窗先開時，依正解反向配置動物，只在道具圖上指定隻數', () => {
    const { blueprint, stage } = setup();
    stage.acceptedAnswers = ['356'];
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: animalIdea.replace('從左到右', '從右到左') });
    expect(result.suggestions[0]).toMatch(/右窗最早.*左窗最晚/);
    expect(result.imagePrompts?.prop).toMatch(/左窗 6 隻.*中窗 5 隻.*右窗 3 隻/);
    expect(result.suggestions[0] + result.imagePrompts?.stage).not.toMatch(/356|[356] 隻/);
  });

  it('數動物的排序想法不必照範例逐字輸入，教師指定的隻數不會寫入玩家題目', () => {
    const { blueprint, stage } = setup();
    const userPrompt = '請學生數一數每種動物的數量，再由左到右排列成三位數。';
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(result.suggestions[0]).toMatch(/左窗.*右窗/);
    expect(result.imagePrompts?.prop).toMatch(/左窗.*中窗.*右窗/);
    const explicit = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: '讓玩家數一數牆上的 6 隻藍色海星' });
    expect(explicit.suggestions[0]).not.toContain('6');
    expect(explicit.imagePrompts?.prop).toContain('6 隻藍色海星');
  });

  it.each(['請學生按順序數出三種動物的數量並依序排列', '請由左到右清點三種動物，再輸入密碼。'])('新題與改寫都不照抄操作：%s', instruction => {
    const { blueprint, stage } = setup(instruction);
    for (const userPrompt of [instruction, undefined]) {
      const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
      expect(result.suggestions[0]).not.toMatch(/學生|順序|數出|清點|由左到右|依序|排列|輸入/);
      expect(result.suggestions[0]).toMatch(/每隻.*左窗.*右窗/);
    }
  });

  it('沿用老師指定的三種動物，不套入預設物種或顯示整串密碼', () => {
    const { blueprint, stage } = setup();
    stage.acceptedAnswers = ['527'];
    const userPrompt = '讓玩家把牆上貓、狗、兔子的數量排成三位數密碼。';
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(result.suggestions[0]).toMatch(/貓、狗、兔子.*左窗.*右窗/);
    expect(result.imagePrompts?.prop).toMatch(/左窗 5 隻貓.*中窗 2 隻狗.*右窗 7 隻兔子/);
    expect(result.suggestions[0] + result.imagePrompts?.prop).not.toMatch(/527|小鳥|讓玩家|排成/);
  });

  it('逐區給定的動物數量只出現在道具圖，玩家仍需判斷每格代表什麼', () => {
    const { blueprint, stage } = setup();
    const userPrompt = '牆上左邊有2隻貓、中間3隻狗、右邊5隻小兔，請玩家數出數量依序輸入。';
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt });
    expect(result.suggestions[0]).toMatch(/每隻.*左窗.*右窗.*三位/);
    expect(result.suggestions[0]).not.toMatch(/[235]|依序|輸入/);
    expect(result.imagePrompts?.stage).not.toMatch(/[235]\s*隻|235/);
    expect(result.imagePrompts?.prop).toMatch(/左窗 2 隻貓.*中窗 3 隻狗.*右窗 5 隻小兔/);
  });

  it('改寫時不會把教師標註的答案當成線索帶回題目', () => {
    const { blueprint, stage } = setup('三扇窗前有三種動物，哪三格能開鎖？（答案：527）');
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage });
    expect(result.suggestions[0] + result.imagePrompts?.stage + result.imagePrompts?.prop).not.toContain('527');
    expect(result.suggestions[0]).toContain('三扇窗');
  });

  it('骰子題保留指定朝上點數，圖稿不抄謎面或標出解法', () => {
    const { blueprint, stage } = setup();
    const result = demoFieldDraft({ field: 'questionContent', blueprint, stage, userPrompt: '用骰子解謎，面朝上的是四點，找出底面點數。' });
    expect(result.suggestions[0]).toMatch(/四點.*幾點/);
    expect(result.suggestions[0]).not.toContain('三點');
    expect(result.imagePrompts?.prop).toContain('展開圖');
    expect(result.imagePrompts?.prop + ' ' + result.imagePrompts?.stage).not.toMatch(/桌面藏住了幾點|隔著中心相望|規矩/);
  });
});

describe('依關卡製作可直接使用的道具', () => {
  it('手動數量題保留指定物種和數量，手機場景不代替現場圖', () => {
    const { blueprint, stage } = setup('窗上有 2 隻貓和 5 隻兔子，今晚要準備幾份晚餐？');
    const prompts = questionImagePrompts(blueprint, stage);
    expect(prompts.prop).toMatch(/A4.*2 隻貓.*5 隻兔子/s);
    expect(prompts.prop).toMatch(/張貼|佈置/);
    expect(prompts.prop).toMatch(/不重疊|不遮擋/);
    expect(prompts.stage).not.toContain('5 隻兔子');
  });

  it('立體題交付可組裝的骰子，不是成品透視圖；修改題目後不沿用舊道具', () => {
    const { blueprint, stage } = setup('骰子貼桌的那一面藏著幾點？');
    const { prop, stage: scene } = questionImagePrompts(blueprint, stage);
    for (const detail of ['A4', '骰子', '展開圖', '正方形', '裁切線', '摺線', '黏貼翼']) expect(prop).toContain(detail);
    expect(scene).not.toMatch(/裁切線|黏貼翼|展開圖/);
    stage.questionContent = '哪兩張碎片卡的缺口能拼成完整圖案？';
    const cards = questionImagePrompts(blueprint, stage).prop;
    expect(cards).toMatch(/卡片|拼圖/);
    expect(cards).toContain('裁切');
    expect(cards).not.toContain('骰子');
  });

  it.each([
    ['石碑右側的紋路少了哪一筆？', '觀察圖', '張貼'],
    ['牆上的動物各自少了什麼？', '點數圖', '核對各組數量'],
    ['地圖上哪一條小路穿過溪谷？', '方位線索圖', '確認圖上方位'],
    ['兩張圖疊合時哪個紋章露出來了？', '遮罩', '挖空內孔'],
    ['紙模型的兩個面藏著什麼？', '立體紙模型', '黏貼翼'],
  ])('工坊規劃與佈置說明配合本關：%s', (question, kind, setupNote) => {
    const { blueprint, stage } = setup(question);
    const asset = printableProp(blueprint, stage);
    expect(asset.title).toContain(kind);
    expect(asset.printNote).toContain(setupNote);
    expect(asset.promptZh).not.toMatch(/。。|？。/);
  });
});
