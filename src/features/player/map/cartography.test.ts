import { expect, it } from 'vitest';
import { pageStarts } from './cartography';
import { regionFor } from './regions';

it('keeps short adventures on one map and splits five stages without a lone last stop', () => {
  expect(pageStarts(0)).toEqual([]);
  for (const total of [1, 2, 3, 4]) expect(pageStarts(total)).toEqual([0]);
  expect(pageStarts(5)).toEqual([0, 3]);
});

it('shows every stage once in order, three or four per map', () => {
  for (let total = 6; total <= 100; total++) {
    const stages = Array.from({ length: total }, (_, index) => index + 1);
    const starts = pageStarts(total);
    const pages = starts.map((start, index) => stages.slice(start, starts[index + 1]));
    expect(pages.every(page => page.length === 3 || page.length === 4)).toBe(true);
    expect(pages.flat()).toEqual(stages);
  }
});

it('takes a different route when revisiting a landmark on a long adventure', () => {
  const first = regionFor('campus', 0);
  const later = regionFor('campus', 5);
  expect(later.layout.shore).not.toEqual(first.layout.shore);
  expect(later.layout.four).not.toEqual(first.layout.four);
  expect(later.layout.three).not.toEqual(first.layout.three);
});
