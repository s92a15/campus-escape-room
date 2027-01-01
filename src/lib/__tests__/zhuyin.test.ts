import { expect, it } from 'vitest';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { annotate, glyphRuns } from '../zhuyin';

it.each([
  ['音樂', 'ㄧㄣ ㄩㄝˋ'], ['快樂', 'ㄎㄨㄞˋ ㄌㄜˋ'], ['樂曲', 'ㄩㄝˋ ㄑㄩˇ'],
  ['銀行', 'ㄧㄣˊ ㄏㄤˊ'], ['行走', 'ㄒㄧㄥˊ ㄗㄡˇ'], ['排行', 'ㄆㄞˊ ㄏㄤˊ'],
  ['重要', 'ㄓㄨㄥˋ ㄧㄠˋ'], ['重複', 'ㄔㄨㄥˊ ㄈㄨˋ'], ['重新', 'ㄔㄨㄥˊ ㄒㄧㄣ'],
  ['長大', 'ㄓㄤˇ ㄉㄚˋ'], ['長短', 'ㄔㄤˊ ㄉㄨㄢˇ'], ['校長', 'ㄒㄧㄠˋ ㄓㄤˇ'],
  ['校對', 'ㄐㄧㄠˋ ㄉㄨㄟˋ'], ['長廊', 'ㄔㄤˊ ㄌㄤˊ'], ['隊長', 'ㄉㄨㄟˋ ㄓㄤˇ'],
  ['得意', 'ㄉㄜˊ ㄧˋ'], ['得到', 'ㄉㄜˊ ㄉㄠˋ'], ['記得', 'ㄐㄧˋ ˙ㄉㄜ'],
  ['跑得快', 'ㄆㄠˇ ˙ㄉㄜ ㄎㄨㄞˋ'], ['還得', 'ㄏㄞˊ ㄉㄟˇ'], ['得分', 'ㄉㄜˊ ㄈㄣ'],
  ['還是', 'ㄏㄞˊ ㄕˋ'], ['還有', 'ㄏㄞˊ ㄧㄡˇ'], ['還書', 'ㄏㄨㄢˊ ㄕㄨ'],
  ['覺得', 'ㄐㄩㄝˊ ˙ㄉㄜ'], ['睡覺', 'ㄕㄨㄟˋ ㄐㄧㄠˋ'], ['睡著', 'ㄕㄨㄟˋ ㄓㄠˊ'],
  ['看著', 'ㄎㄢˋ ˙ㄓㄜ'], ['著名', 'ㄓㄨˋ ㄇㄧㄥˊ'], ['著色', 'ㄓㄨㄛˊ ㄙㄜˋ'],
  ['分數', 'ㄈㄣ ㄕㄨˋ'], ['部分', 'ㄅㄨˋ ㄈㄣˋ'], ['倒數', 'ㄉㄠˋ ㄕㄨˇ'],
  ['角色', 'ㄐㄩㄝˊ ㄙㄜˋ'], ['角落', 'ㄐㄧㄠˇ ㄌㄨㄛˋ'], ['教室', 'ㄐㄧㄠˋ ㄕˋ'],
  ['教我', 'ㄐㄧㄠ ㄨㄛˇ'], ['調整', 'ㄊㄧㄠˊ ㄓㄥˇ'], ['調查', 'ㄉㄧㄠˋ ㄔㄚˊ'],
  ['地圖', 'ㄉㄧˋ ㄊㄨˊ'], ['輕輕地', 'ㄑㄧㄥ ㄑㄧㄥ ˙ㄉㄜ'], ['目的地', 'ㄇㄨˋ ㄉㄧˋ ㄉㄧˋ'],
  ['挑戰', 'ㄊㄧㄠˇ ㄓㄢˋ'], ['挑選', 'ㄊㄧㄠ ㄒㄩㄢˇ'], ['暫停', 'ㄓㄢˋ ㄊㄧㄥˊ'],
  ['了解', 'ㄌㄧㄠˇ ㄐㄧㄝˇ'], ['答對了', 'ㄉㄚˊ ㄉㄨㄟˋ ˙ㄌㄜ'], ['關卡', 'ㄍㄨㄢ ㄎㄚˇ'],
  ['題目的答案', 'ㄊㄧˊ ㄇㄨˋ ˙ㄉㄜ ㄉㄚˊ ㄢˋ'], ['傳記', 'ㄓㄨㄢˋ ㄐㄧˋ'], ['傳承', 'ㄔㄨㄢˊ ㄔㄥˊ'],
])('reads %s in context', (word, expected) => {
  const sounds = annotate(`🔍「${word}」`).filter(unit => unit.reading).map(unit => unit.reading);
  expect(sounds).toEqual(expected.split(' '));
});

it('resolves adjacent words independently, including overlapping syllable corrections', () => {
  const text = '校長帶隊長走過長廊，音樂課很快樂。';
  expect(annotate(text).filter(unit => unit.character === '長' || unit.character === '樂').map(unit => unit.reading))
    .toEqual(['ㄓㄤˇ', 'ㄓㄤˇ', 'ㄔㄤˊ', 'ㄩㄝˋ', 'ㄌㄜˋ']);
  expect(annotate('數一數').map(unit => unit.reading)).toEqual(['ㄕㄨˇ', 'ㄧ', 'ㄕㄨˇ']);
});

it.each([
  ['音樂快樂', '樂', ['ss01', 'base']], ['銀行行走', '行', ['ss01', 'base']],
  ['重要重複', '重', ['base', 'ss01']], ['長大長短', '長', ['base', 'ss01']],
  ['得分記得還得', '得', ['base', 'ss01', 'ss02']],
  ['看著睡著的著名畫家著色', '著', ['base', 'ss01', 'ss02', 'ss03']],
] as const)('selects native glyphs in %s without changing the copied text', (phrase, target, features) => {
  const text = `🔍「${phrase}」QR 123\n`;
  const runs = glyphRuns(text);
  expect(runs.map(run => run.text).join('')).toBe(text);
  expect(runs.flatMap(run => Array.from(run.text).filter(char => char === target).map(() => run.feature))).toEqual(features);
});

it('keeps digits, Latin letters, punctuation and unsupported glyphs intact without readings', () => {
  const text = 'QR Code 1928，Ａ１！？\n📝 𰻞';
  expect(annotate(text)).toEqual(Array.from(text, character => ({ character, reading: undefined })));
});

it('covers the Chinese characters in the sample adventure with well-formed Taiwan tone marks', () => {
  const characters = new Set(JSON.stringify(createSeedBlueprint()).match(/\p{Unified_Ideograph}/gu));
  for (const { character, reading } of annotate([...characters].join(''))) {
    expect(reading, character).toMatch(/^(?:˙[ㄅ-ㄩ]{1,3}|[ㄅ-ㄩ]{1,3}[ˊˇˋ]?)$/);
  }
});
