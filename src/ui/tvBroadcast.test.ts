import { expect, test } from 'vitest';
import { kanjiNumber, tvActAt, tvActs, tvDateCaption, tvNextHighlight, tvTicks } from './tvBroadcast';

const chapters = [{ index: 0, title: '開戦' }, { index: 1, title: '序盤' }, { index: 1, title: '初接触' }, { index: 1, title: '初の突破' }, { index: 1, title: '重要駒撃破' }, { index: 5, title: '本陣圧迫' }, { index: 127, title: '決定打' }, { index: 127, title: '終局' }];
test('highlights on the same move merge into one act with consecutive numbers', () => {
  const acts = tvActs(chapters);
  expect(acts.map(a => [a.number, a.index, a.title])).toEqual([[1, 0, '開戦'], [2, 1, '重要駒撃破'], [3, 5, '本陣圧迫'], [4, 127, '決定打']]);
  expect(acts[1].also).toEqual(['初の突破', '初接触', '序盤']);
  expect(acts[3].also).toEqual(['終局']);
  expect(tvActs([{ index: 3, title: '初接触' }, { index: 3, title: '初接触' }])[0].also).toEqual([]);
});
test('the act on air and the skip target follow the recorded move index', () => {
  const acts = tvActs(chapters);
  expect(tvActAt(acts, 0)?.number).toBe(1); expect(tvActAt(acts, 1)?.number).toBe(2); expect(tvActAt(acts, 4)?.number).toBe(2); expect(tvActAt(acts, 126)?.number).toBe(3); expect(tvActAt(acts, 127)?.number).toBe(4);
  expect(tvActAt([], 3)).toBeUndefined();
  expect(tvNextHighlight(acts, 0, 127)).toBe(1); expect(tvNextHighlight(acts, 1, 127)).toBe(5); expect(tvNextHighlight(acts, 5, 127)).toBe(127); expect(tvNextHighlight(acts, 127, 127)).toBe(127);
});
test('kanji chapter numerals', () => {
  expect([1, 4, 9, 10, 11, 20, 23, 99].map(kanjiNumber)).toEqual(['一', '四', '九', '十', '十一', '二十', '二十三', '九十九']);
  expect(kanjiNumber(100)).toBe('100'); expect(kanjiNumber(1.5)).toBe('1.5');
});
test('date caption uses the recorded time in the player time zone and tolerates bad input', () => {
  expect(tvDateCaption('2026-11-13T16:30:00.000Z')).toBe('2026年11月14日');
  expect(tvDateCaption('2026-11-13T01:00:00.000Z')).toBe('2026年11月13日');
  expect(tvDateCaption(undefined)).toBeNull(); expect(tvDateCaption('not a date')).toBeNull();
});
test('timeline ticks mark each act after the opening', () => {
  expect(tvTicks(tvActs(chapters), 127)).toEqual([{ number: 2, at: .8 }, { number: 3, at: 3.9 }, { number: 4, at: 100 }]);
  expect(tvTicks(tvActs([{ index: 0, title: '開戦' }]), 0)).toEqual([]);
});
