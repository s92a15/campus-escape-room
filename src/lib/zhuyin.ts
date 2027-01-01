import syllables from './unihan-zhuyin.txt?raw';
import campus from './zhuyin-words.txt?raw';

interface Correction { word: string; offset: number; reading: string; feature: string }
const corrections = new Map<string, Correction[]>();
for (const row of campus.trim().split('\n')) {
  const [character, reading, feature, ...words] = row.trim().split(/\s+/);
  const matches = corrections.get(character) ?? [];
  for (const word of words) {
    for (let offset = word.indexOf(character); offset !== -1; offset = word.indexOf(character, offset + 1)) {
      matches.push({ word, offset, reading, feature });
    }
  }
  corrections.set(character, matches);
}
for (const matches of corrections.values()) {
  matches.sort((left, right) => right.word.length - left.word.length || right.offset - left.offset);
}

const phonetic = /[\u3100-\u312f\u31a0-\u31bfˇˉˊˋ˙˪˫]+/gu;
const syllable = /[ㄅ-ㄙ][ㄧ-ㄩ]?[ㄚ-ㄦ]?|[ㄧ-ㄩ][ㄚ-ㄦ]?|[ㄚ-ㄦ]|[\u312a-\u312f\u31a0-\u31bf]+/gu;
const space = /[\p{Zs}\t]/u;
const spelling = `${phonetic.source}(?:${space.source}+${phonetic.source})*`;
const handwritten = new RegExp(
  String.raw`[（(【［\[]${space.source}*${spelling}${space.source}*[）)】］\]]|${spelling}`, 'gu',
);

function* manualRanges(text: string) {
  for (const match of text.matchAll(handwritten)) {
    const groups = match[0].match(phonetic) ?? [];
    const sounds = groups.every(group => group.length === 1) ? groups.join('') : match[0];
    const count = sounds.match(syllable)?.length ?? 1;
    let wordEnd = match.index;
    while (wordEnd > 0 && space.test(text[wordEnd - 1])) wordEnd--;
    const preceding = text.slice(Math.max(0, wordEnd - count * 2), wordEnd);
    const word = Array.from(preceding).slice(-count).join('').match(/\p{Unified_Ideograph}+$/u)?.[0];
    yield { start: word ? wordEnd - word.length : match.index, end: match.index + match[0].length };
  }
}

function* select(text: string) {
  const manual = manualRanges(text);
  let range = manual.next().value;
  let index = 0;
  for (const character of text) {
    if (range && index >= range.end) range = manual.next().value;
    const plain = !!range && index >= range.start;
    const match = plain ? undefined : corrections.get(character)?.find(({ word, offset }) =>
      index >= offset && text.startsWith(word, index - offset));
    yield { character, match, plain, index };
    index += character.length;
  }
}

export function glyphRuns(text: string, breaks?: ReadonlySet<number>) {
  const runs: { text: string; feature: string; breakBefore?: boolean }[] = [];
  for (const { character, match, plain, index } of select(text)) {
    const feature = plain ? 'plain' : match?.feature ?? 'base';
    const previous = runs.at(-1);
    if (index && breaks?.has(index)) runs.push({ text: character, feature, breakBefore: true });
    else if (previous?.feature === feature) previous.text += character;
    else runs.push({ text: character, feature });
  }
  return runs;
}

let defaults: Map<string, string> | undefined;

export function annotate(text: string) {
  if (!defaults) {
    defaults = new Map();
    for (const line of syllables.trim().split('\n')) {
      const [reading, characters] = line.split(' ');
      for (const character of characters) defaults.set(character, reading);
    }
  }
  const dictionary = defaults;
  return Array.from(select(text), ({ character, match, plain }) => ({
    character, reading: plain ? undefined : match?.reading ?? dictionary.get(character),
  }));
}
