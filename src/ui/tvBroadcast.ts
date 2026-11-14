import type { ChronicleChapter } from '../intelligence/chronicleStory';

/** One act per recorded move index; several highlights on the same move share one chapter card. */
export interface TvAct { readonly number: number; readonly index: number; readonly title: string; readonly also: readonly string[] }
const PRIORITY = ['決定打', '本陣圧迫', '重要駒撃破', '初の突破', '初接触', '序盤', '開戦', '終局'];
const rank = (title: string) => { const i = PRIORITY.indexOf(title); return i < 0 ? PRIORITY.length : i; };

export function tvActs(chapters: readonly ChronicleChapter[]): readonly TvAct[] {
  const byIndex = new Map<number, string[]>();
  for (const c of chapters) { const list = byIndex.get(c.index) ?? []; if (!list.includes(c.title)) list.push(c.title); byIndex.set(c.index, list); }
  return [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([index, titles], i) => {
    const sorted = [...titles].sort((a, b) => rank(a) - rank(b));
    return { number: i + 1, index, title: sorted[0], also: sorted.slice(1) };
  });
}
/** The act that is on air at a move index (the latest act that started at or before it). */
export function tvActAt(acts: readonly TvAct[], index: number): TvAct | undefined {
  let found: TvAct | undefined;
  for (const act of acts) if (act.index <= index) found = act;
  return found;
}
/** Skip target: the next act strictly after the current move, or the final move. */
export function tvNextHighlight(acts: readonly TvAct[], index: number, last: number): number {
  return acts.find(a => a.index > index)?.index ?? last;
}
const DIGITS = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
/** 1 → 一, 10 → 十, 12 → 十二, 20 → 二十 (chapter cards stay well below 100). */
export function kanjiNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 99) return String(n);
  if (n < 10) return DIGITS[n];
  const tens = Math.floor(n / 10), ones = n % 10;
  return `${tens > 1 ? DIGITS[tens] : ''}十${ones ? DIGITS[ones] : ''}`;
}
/** A recorded ISO timestamp as a Japanese broadcast date caption, or null when absent/invalid. */
export function tvDateCaption(iso: string | undefined, timeZone = 'Asia/Tokyo'): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('ja-JP', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('year')}年${get('month')}月${get('day')}日`;
}
/** Progress ticks (0..100%) for every act start on the broadcast timeline. */
export function tvTicks(acts: readonly TvAct[], last: number): readonly { readonly number: number; readonly at: number }[] {
  return acts.filter(a => a.index > 0).map(a => ({ number: a.number, at: last > 0 ? Math.round(a.index / last * 1000) / 10 : 0 }));
}
