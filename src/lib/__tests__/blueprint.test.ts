import { expect, it } from 'vitest';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { blankBlueprint, blankStage, checkPublishable, draftKey, publishIssues } from '../blueprint';
import { parseBlueprint } from '../contracts';

it('creates editable, restorable drafts with no instructional copy or sample answers', () => {
  const draft = blankBlueprint('owner');
  const next = blankStage(draft);
  expect(parseBlueprint(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
  expect(draftKey(draft)).not.toBe(draftKey({ ...draft, ownerId: 'another' }));
  expect(draft).toMatchObject({ title: '', description: '' });
  for (const stage of [...draft.stages, next]) {
    expect(stage).toMatchObject({ title: '', routeRiddle: '', arrivalCode: '', acceptedAnswers: [], questionContent: '' });
  }
  expect(next.arrivalToken).not.toBe(draft.stages[0].arrivalToken);
  expect(() => checkPublishable(draft)).toThrow(/標題.*簡介.*關卡名稱.*題目.*答案/);
});

it('defaults only the third new stage to final without replacing a chosen final stage', () => {
  const draft = blankBlueprint('owner');
  const second = blankStage(draft);
  expect(second.isFinalStage).toBe(false);
  draft.stages.push(second);
  const third = blankStage(draft);
  expect(third.isFinalStage).toBe(true);
  second.isFinalStage = true;
  expect(blankStage(draft).isFinalStage).toBe(false);
  second.isFinalStage = false;
  draft.stages.push({ ...third, isFinalStage: false });
  expect(blankStage(draft).isFinalStage).toBe(false);
});

it('blocks zero or empty props, missing answers, questions and hints on the correct stages', () => {
  const blueprint = createSeedBlueprint();
  blueprint.props = blueprint.props.filter(prop => prop.stageId !== blueprint.stages[0].id);
  blueprint.stages[1].puzzleHints = [];
  blueprint.stages[2].acceptedAnswers = [];
  blueprint.stages[3].questionContent = ' ';
  expect(publishIssues(blueprint).map(issue => [issue.stage?.orderIndex, issue.field])).toEqual([
    [0, '道具'], [1, '提示'], [2, '答案'], [3, '題目'],
  ]);
  expect(() => checkPublishable(blueprint)).toThrow(/第 1 關.*道具.*第 2 關.*提示.*第 3 關.*答案.*第 4 關.*題目/);
  blueprint.props.push({ ...blueprint.props[0], stageId: blueprint.stages[0].id, promptZh: ' ', promptEn: '', overlayText: '', fileUrl: '' });
  expect(publishIssues(blueprint)[0].field).toBe('道具');
});

it('catches spoilers introduced by changing the answer after writing player-facing fields', () => {
  const blueprint = createSeedBlueprint();
  const stage = blueprint.stages[1];
  stage.questionContent = '眼前的「３４２」是什麼意思？';
  stage.puzzleHints[0].title = '留下 342';
  blueprint.title = '預告三四二';
  expect(publishIssues(blueprint)).toEqual([]);
  stage.acceptedAnswers = ['342'];
  expect(publishIssues(blueprint).map(issue => issue.field)).toEqual(['標題', '題目', '提示']);
});

it('rejects remaining placeholders in old scripts without requiring an unused arrival code', () => {
  const seed = createSeedBlueprint();
  expect(publishIssues(seed)).toEqual([]);
  const stage = seed.stages[1];
  const legacy = {
    ...seed, title: '全新校園密室劇本', description: '請填寫劇本簡介與背景故事。',
    stages: [{ ...stage, questionContent: '請輸入解謎題目內容。', acceptedAnswers: ['1234'], arrivalCode: 'CODE' }],
  };
  expect(() => checkPublishable(legacy)).toThrow(/標題.*簡介.*題目.*暗號.*1234/);
  expect(publishIssues({ ...seed, stages: [{ ...stage, arrivalMode: 'SELF_CONFIRM', arrivalCode: '' }] })).toEqual([]);
});
