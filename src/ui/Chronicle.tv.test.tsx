// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { applyMove, startGame } from '../game/game';
import { defaultPlacement } from '../dev/fixtures';
import { chooseCpuMove } from '../cpu/strategy';
import { observeForCpu } from '../cpu/observation';
import { Chronicle } from './Chronicle';
import { chronicleFrames } from '../intelligence/chronicle';
import { chronicleStory } from '../intelligence/chronicleStory';
import { tvActs } from './tvBroadcast';
import type { BattlefieldViewState } from '../battlefield3d/state';
const seen = vi.hoisted(() => ({ states: [] as BattlefieldViewState[] }));
vi.mock('../battlefield3d/renderer', () => ({ createBattlefield: () => ({ backend: 'webgl2', update: () => {}, reset: () => {}, setCamera: () => {}, dispose: () => {} }) }));
vi.mock('../battlefield3d/cinematicRenderer', () => ({ createBattlefield: () => ({ backend: 'webgl2', update: (s: BattlefieldViewState) => { seen.states.push(s); }, reset: () => {}, setCamera: () => {}, dispose: () => {} }) }));
afterEach(() => { cleanup(); vi.useRealTimers(); seen.states = []; });
function fixture() { const initial = { p1: defaultPlacement(1), p2: defaultPlacement(2) }; let game = startGame(initial.p1, initial.p2, 1); for (let i = 0; i < 1000 && !game.result; i++) game = applyMove(game, chooseCpuMove(observeForCpu(game, game.turn!), 'normal', 9750 + i)!); return { game, initial }; }
const lastCinematic = () => seen.states.at(-1)!.cinematic!;

test('chapter numbers follow merged acts and never jump when several highlights share a move', async () => {
  const { game, initial } = fixture(), { chapters } = chronicleStory(chronicleFrames(game, initial)), acts = tvActs(chapters);
  render(<Chronicle game={game} initial={initial} onClose={vi.fn()} />); await act(async () => {});
  for (const a of acts) {
    fireEvent.change(screen.getByRole('slider', { name: '再現手数' }), { target: { value: String(a.index) } });
    expect(screen.getByLabelText('章タイトル')).toHaveTextContent(`第${'一二三四五六七八九'[a.number - 1]}章 · ${a.title}`);
  }
  expect(acts.map(a => a.number)).toEqual(acts.map((_, i) => i + 1));
});
test('the title card shows the recorded date and drives the opening crane until skipped', async () => {
  const { game, initial } = fixture();
  render(<Chronicle game={game} initial={initial} onClose={vi.fn()} recordedAt="2026-11-13T03:00:00.000Z" />); await act(async () => {});
  const intro = screen.getByLabelText('戦史の導入'); expect(intro).toHaveTextContent('2026年11月13日 記録'); expect(intro).toHaveTextContent('戦場：'); expect(intro).not.toHaveTextContent('勝利');
  expect(lastCinematic().intro).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '導入をスキップ' })); expect(lastCinematic().intro).toBe(false); expect(screen.queryByLabelText('戦史の導入')).toBeNull();
});
test('skip jumps to the next highlight and keyboard remote controls play, step and skip', async () => {
  const { game, initial } = fixture(), acts = tvActs(chronicleStory(chronicleFrames(game, initial)).chapters);
  render(<Chronicle game={game} initial={initial} onClose={vi.fn()} />); await act(async () => {});
  const slider = () => screen.getByRole('slider', { name: '再現手数' });
  fireEvent.click(screen.getByRole('button', { name: '次の見どころへ' })); expect(slider()).toHaveValue(String(acts[1].index));
  fireEvent.keyDown(window, { key: 'n' }); expect(slider()).toHaveValue(String(acts[2].index));
  fireEvent.keyDown(window, { key: 'ArrowRight' }); expect(slider()).toHaveValue(String(acts[2].index + 1));
  fireEvent.keyDown(window, { key: 'ArrowLeft' }); expect(slider()).toHaveValue(String(acts[2].index));
  fireEvent.keyDown(window, { key: ' ' }); expect(screen.getAllByRole('button', { name: '一時停止' }).length).toBeGreaterThan(0);
  fireEvent.keyDown(window, { key: 'k' }); expect(screen.queryByRole('button', { name: '一時停止' })).toBeNull();
  // Keys typed into form controls are not hijacked.
  fireEvent.keyDown(slider(), { key: 'n' }); expect(slider()).toHaveValue(String(acts[2].index));
  fireEvent.change(slider(), { target: { value: String(game.moveCount) } }); expect(screen.getByRole('button', { name: '次の見どころへ' })).toBeDisabled();
});
test('lower third names the acting side and the battle result; narration dwell reaches the renderer', async () => {
  const { game, initial } = fixture(), frames = chronicleFrames(game, initial);
  render(<Chronicle game={game} initial={initial} onClose={vi.fn()} />); await act(async () => {});
  const index = frames.findIndex((f, i) => i > 0 && [...f.events].reverse().find(e => e.kind === 'MOVE')?.kind === 'MOVE' && ([...f.events].reverse().find(e => e.kind === 'MOVE') as { battle?: string }).battle);
  fireEvent.change(screen.getByRole('slider', { name: '再現手数' }), { target: { value: String(index) } });
  const third = screen.getByRole('status', { name: '再現中の手' }); expect(third).toHaveTextContent(`第${index}手`); expect(third.querySelector('.tv-tab')!.textContent).toMatch(/^(自軍|CPU)$/); expect(third.querySelector('.tv-badge')).not.toBeNull();
  expect(lastCinematic().dwell).toBeGreaterThanOrEqual(0); expect(game.result).toBeTruthy();
});
