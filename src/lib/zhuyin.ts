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

function* select(text: string) {
  let index = 0;
  for (const character of text) {
    const match = corrections.get(character)?.find(({ word, offset }) =>
      index >= offset && text.startsWith(word, index - offset));
    yield { character, match };
    index += character.length;
  }
}

export function glyphRuns(text: string) {
  const runs: { text: string; feature: string }[] = [];
  for (const { character, match } of select(text)) {
    const feature = match?.feature ?? 'base';
    const previous = runs.at(-1);
    if (previous?.feature === feature) previous.text += character;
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
  return Array.from(select(text), ({ character, match }) => ({
    character, reading: match?.reading ?? dictionary.get(character),
  }));
}
