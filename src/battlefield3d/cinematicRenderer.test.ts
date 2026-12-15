// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { createBattlefield } from './cinematicRenderer';
import type { BattlefieldRenderer } from './renderer';
import type { BattlefieldPiece, BattlefieldViewState } from './state';
import { defaultPlacement } from '../dev/fixtures';
import { cinemaTiming } from './cinemaPresentation';
import { cinemaRoute, cinemaRoutePoint } from './cinemaDirector';

const rendered = vi.hoisted(() => ({ scene: null as THREE.Scene | null, camera: null as THREE.PerspectiveCamera | null, render: vi.fn(), dispose: vi.fn() }));
vi.mock('./backend', () => ({ createBackend: async () => {
  const canvas = document.createElement('canvas');
  return { canvas, kind: 'webgl2', dispose: rendered.dispose, engine: { setPixelRatio: vi.fn(), setSize: vi.fn(), render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => { scene.updateMatrixWorld(true); rendered.scene = scene; rendered.camera = camera; rendered.render(); } } };
} }));
let now = 0, token = 0, width = 390, height = 540, reduced = false, resize: () => void, motion: () => void;
let queue = new Map<number, FrameRequestCallback>();
let renderer: BattlefieldRenderer | undefined;
const failures = vi.fn(), cameraChanges = vi.fn();
beforeEach(() => {
  now = 0; token = 0; width = 390; height = 540; reduced = false; queue = new Map(); rendered.scene = null; rendered.camera = null; vi.clearAllMocks();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { queue.set(++token, fn); return token; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id));
  vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { resize = fn; } observe() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ get matches() { return reduced; }, addEventListener: (_: string, listener: () => void) => { motion = listener; }, removeEventListener: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D);
});
afterEach(() => { renderer?.dispose(); renderer = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function frame(time: number) { now = time; const work = [...queue.values()]; queue.clear(); work.forEach(fn => fn(time)); expect(failures).not.toHaveBeenCalled(); }
const piece = (owner: 1 | 2, position: BattlefieldPiece['position'], type: 'major' | 'captain' | 'general' = 'major'): BattlefieldPiece => ({ owner, position, unknown: false, type });
function state(pieces: readonly BattlefieldPiece[], count = 0): BattlefieldViewState {
  return { phase: 'replay', viewer: 1, finished: true, result: { winner: 1, reason: 'HQ_CAPTURE' }, moveCount: count, pieces, battleSite: null, lastMove: null, quality: 'light',
    cinematic: { shot: 'opening', speed: 1, playing: true, ending: false, title: '開戦' }, interaction: { selectedSite: null, legalTargets: [], pendingSite: null, laneCandidates: [], selectedLane: undefined, interactionEnabled: false } };
}
function conflict(outcome: 'ATTACKER' | 'DEFENDER' | 'MUTUAL') {
  const attacker = piece(1, 'B4', outcome === 'DEFENDER' ? 'captain' : 'major'), defender = piece(2, 'B5', outcome === 'ATTACKER' ? 'captain' : 'major'), other = piece(1, 'A2', 'general');
  const before = state([attacker, defender, other]), next = { ...before, moveCount: 1, pieces: [...(outcome === 'MUTUAL' ? [] : [{ ...(outcome === 'ATTACKER' ? attacker : defender), position: 'B5' as const }]), other], lastMove: { from: 'B4' as const, to: 'B5' as const, actor: 1 as const }, battleSite: 'B5' as const, battleOutcome: outcome, cinematic: { ...before.cinematic!, shot: 'battle' as const } };
  return { before, next };
}
async function mount(initial: BattlefieldViewState) {
  const host = document.createElement('div'); document.body.append(host); Object.defineProperties(host, { clientWidth: { get: () => width }, clientHeight: { get: () => height } });
  renderer = await createBattlefield(host, initial, failures, { onSiteSelect: vi.fn(), onLaneSelect: vi.fn(), onCameraChange: cameraChanges }); frame(now);
  return host.querySelector('canvas')!;
}
function squads() { const found: THREE.Object3D[] = []; rendered.scene!.traverse(o => { if (o.name === 'historical-squad') found.push(o); }); return found; }
function pieces() { return squads().map(o => o.userData.piece as BattlefieldPiece).sort((a, b) => a.position.localeCompare(b.position)); }
function expectSnapshot(expected: readonly BattlefieldPiece[]) { expect(pieces()).toEqual([...expected].sort((a, b) => a.position.localeCompare(b.position))); for (const squad of squads()) expect(squad.scale.toArray()).toEqual([1, 1, 1]); }

test('the first rendered frame contains the exact complete historical deployment and then idles', async () => {
  const deployment = [...defaultPlacement(1), ...defaultPlacement(2)].map(p => ({ owner: p.owner, position: p.position!, unknown: false as const, type: p.type }));
  const initial = state(deployment), canvas = await mount(initial); expectSnapshot(deployment); expect(canvas.dataset.unitCount).toBe('46'); expect(canvas.dataset.renderedSquads).toBe('46'); expect(canvas.dataset.shot).toBe('opening'); expect(queue.size).toBe(0);
  const pbrBatches: THREE.InstancedMesh[] = []; rendered.scene!.traverse(o => { if (o instanceof THREE.InstancedMesh && o.material instanceof THREE.MeshStandardMaterial) pbrBatches.push(o); }); expect(pbrBatches.length).toBeGreaterThan(0);
  const calls = rendered.render.mock.calls.length; frame(8000); expect(rendered.render).toHaveBeenCalledTimes(calls); expect(initial.pieces).toEqual(deployment);
});
test('the moving route marker follows the recorded HQ lane and settles without changing the piece count', async () => {
  const mover = piece(1, 'HQ-P1'), before = state([mover]);
  const next = { ...before, moveCount: 1, pieces: [{ ...mover, position: 'HQ-P2' as const }], lastMove: { from: 'HQ-P1' as const, to: 'HQ-P2' as const, actor: 1 as const, lane: 'D' as const }, cinematic: { ...before.cinematic!, shot: 'march' as const } };
  const canvas = await mount(before); renderer!.update(next); frame(600);
  const tracer = rendered.scene!.getObjectByName('historical-route-tracer') as THREE.Mesh;
  const expected = cinemaRoutePoint(cinemaRoute(next.lastMove!), .5);
  expect(tracer.position.x).toBeCloseTo(expected.x, 5); expect(tracer.position.z).toBeCloseTo(expected.z, 5);
  expect(tracer.position.x).toBeCloseTo(.5, 5); expect(canvas.dataset.routeProgress).toBe('0.500');
  frame(1451); expect(tracer.visible).toBe(false); expect(canvas.dataset.routeProgress).toBeUndefined();expect(canvas.dataset.marching).toBeUndefined(); expect(canvas.dataset.unitCount).toBe('1'); expectSnapshot(next.pieces);
});
test.each(['ATTACKER', 'DEFENDER', 'MUTUAL'] as const)('%s battle retains both real actors through contact and settles to the exact survivor count', async outcome => {
  const { before, next } = conflict(outcome), canvas = await mount(before); renderer!.update(next); frame(1500);
  expect(canvas.dataset.battlePhase).toBe('contact'); expect(squads()).toHaveLength(3); expect(canvas.dataset.renderedSquads).toBe('3');
  frame(2750); expectSnapshot(next.pieces); expect(canvas.dataset.renderedSquads).toBe(String(next.pieces.length)); expect(canvas.dataset.battleEffect).toBeUndefined(); expect(canvas.dataset.framing).toBe('overview'); expect(queue.size).toBe(0);
});
test('pause and a speed change preserve contact progress, then resume and stop drawing', async () => {
  const { before, next } = conflict('ATTACKER'), canvas = await mount(before); renderer!.update(next); frame(1600);
  const paused = { ...next, cinematic: { ...next.cinematic, playing: false } }; renderer!.update(paused); frame(1700); const pose = canvas.dataset.cameraPose, current = squads().map(o => o.position.toArray());
  const fast = { ...paused, cinematic: { ...paused.cinematic, speed: 2 } }; renderer!.update(fast); frame(10000); expect(canvas.dataset.battlePhase).toBe('contact'); expect(squads().map(o => o.position.toArray())).toEqual(current); expect(canvas.dataset.cameraPose).toBe(pose); expect(queue.size).toBe(0);
  renderer!.update({ ...fast, cinematic: { ...fast.cinematic, playing: true } }); frame(10001); expect(canvas.dataset.battlePhase).toBe('contact'); frame(10451); expect(canvas.dataset.battlePhase).toBe('resolution'); frame(10901); expectSnapshot(next.pieces); expect(queue.size).toBe(0);
});
test('seeking clears a partial battle and restarting the recorded move reconstructs its real actors', async () => {
  const { before, next } = conflict('MUTUAL'), canvas = await mount(before); renderer!.update(next); frame(1500); renderer!.update({ ...before, cinematic: { ...before.cinematic!, playing: false } }); frame(1501);
  expectSnapshot(before.pieces); expect(canvas.dataset.battleEffect).toBeUndefined(); expect(queue.size).toBe(0);
  renderer!.update({ ...next, cinematic: { ...next.cinematic, playing: false } }); frame(3001); expect(canvas.dataset.battlePhase).toBe('contact'); frame(4500); expectSnapshot(next.pieces);
});
test('opening directly at a late frame never invents a predecessor or replays its old battle', async () => {
  const { next } = conflict('DEFENDER'); const canvas = await mount({ ...next, moveCount: 42 }); expectSnapshot(next.pieces); expect(canvas.dataset.battleEffect).toBeUndefined(); expect(queue.size).toBe(0);
});
test('manual top view survives resize and quality changes even after its grace period', async () => {
  const { before, next } = conflict('ATTACKER'), canvas = await mount(before); renderer!.setCamera!('top'); frame(1); now = 6000; width = 320; resize(); frame(6001);
  expect(canvas.dataset.cameraDirector).toBe('manual'); expect(canvas.dataset.cameraPreset).toBe('top'); expect(Math.abs(rendered.camera!.position.z)).toBeLessThan(.01);
  renderer!.update({ ...before, quality: 'high' }); frame(6002); expect(Math.abs(rendered.camera!.position.z)).toBeLessThan(.01); expect(canvas.dataset.cameraDirector).toBe('manual');
  renderer!.update({ ...next, quality: 'high' }); frame(7502); expect(canvas.dataset.cameraDirector).toBe('focus'); expect(canvas.dataset.battlePhase).toBe('contact');
});
test('reduced motion gives the exact static frame, including when preference changes mid-contact', async () => {
  const { before, next } = conflict('ATTACKER'); reduced = true; const canvas = await mount(before); renderer!.update(next); frame(100); expectSnapshot(next.pieces); expect(canvas.dataset.battleEffect).toBeUndefined(); expect(queue.size).toBe(0);
  reduced = false; renderer!.update(before); frame(200); renderer!.update(next); frame(1700); expect(canvas.dataset.battlePhase).toBe('contact'); reduced = true; motion(); frame(1701); expectSnapshot(next.pieces); expect(queue.size).toBe(0); expect(canvas.dataset.battleEffect).toBeUndefined(); expect(canvas.dataset.routeProgress).toBeUndefined(); expect(rendered.scene!.getObjectByName('historical-route-tracer')?.visible).toBe(false); expect(rendered.scene!.getObjectByName('historical-route-pulse')?.visible).toBe(false);
});
test('decisive animation reaches the final global summary before autoplay pauses', async () => {
  const { before, next } = conflict('ATTACKER'), final = { ...next, cinematic: { ...next.cinematic, shot: 'decisive' as const, ending: true, speed: 2 } }, canvas = await mount(before); renderer!.update(final); frame(1600); expect(canvas.dataset.battlePhase).toBe('contact');
  const t = cinemaTiming(2, true, true); frame(t.march + t.clash + t.exit + 1); renderer!.update({ ...final, cinematic: { ...final.cinematic, playing: false } }); frame(3000); expectSnapshot(final.pieces); expect(canvas.dataset.shot).toBe('summary'); expect(queue.size).toBe(0);
});
test('hidden tabs freeze the cinematic clock and resume from the same route position', async () => {
  const mover = piece(1, 'HQ-P1'), before = state([mover]);
  const next = { ...before, moveCount: 1, pieces: [{ ...mover, position: 'HQ-P2' as const }], lastMove: { from: 'HQ-P1' as const, to: 'HQ-P2' as const, actor: 1 as const, lane: 'D' as const }, cinematic: { ...before.cinematic!, shot: 'march' as const } };
  const original = Object.getOwnPropertyDescriptor(document, 'visibilityState');
  try {
    const canvas = await mount(before); renderer!.update(next); frame(600);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange'));
    frame(5000); expect(canvas.dataset.routeProgress).toBe('0.500');
    now = 10000; Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange'));
    frame(10001); expect(canvas.dataset.routeProgress).toBe('0.501');
    frame(10851); expect(canvas.dataset.routeProgress).toBeUndefined(); expectSnapshot(next.pieces);
  } finally { if (original) Object.defineProperty(document, 'visibilityState', original); else Reflect.deleteProperty(document, 'visibilityState'); }
});
test('unknown or unfinished sources never reach the rendering backend', async () => {
  const bad = state([{ owner: 2, position: 'B5', unknown: true }]); await expect(mount(bad)).rejects.toThrow(); expect(rendered.render).not.toHaveBeenCalled();
});

test('disposing an active cinematic cancels its frame and releases renderer resources', async () => {
  const geometryDispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose'), materialDispose = vi.spyOn(THREE.Material.prototype, 'dispose'), textureDispose = vi.spyOn(THREE.Texture.prototype, 'dispose');
  const canvas = await mount(state([piece(1, 'B4')])); renderer!.update({ ...state([piece(1, 'B5')], 1), lastMove: { from: 'B4' as const, to: 'B5' as const, actor: 1 as const }, cinematic: { ...state([piece(1, 'B4')]).cinematic!, shot: 'march' as const } });
  expect(queue.size).toBeGreaterThan(0); renderer!.dispose();
  expect(queue.size).toBe(0); expect(canvas.isConnected).toBe(false); expect(rendered.dispose).toHaveBeenCalledOnce(); expect(geometryDispose).toHaveBeenCalled(); expect(materialDispose).toHaveBeenCalled(); expect(textureDispose).toHaveBeenCalled();
});
test('the toolbar follows manual, directed action and final whole-board views', async () => {
  const { before, next } = conflict('ATTACKER'); await mount(before); renderer!.setCamera!('enemy'); frame(1); expect(cameraChanges).toHaveBeenLastCalledWith('enemy');
  now = 4000; renderer!.update(next); frame(5500); expect(cameraChanges).toHaveBeenLastCalledWith('last'); frame(6800); expect(cameraChanges).toHaveBeenLastCalledWith('full');
});
test('repeated seek/play cycles reuse route resources and release replaced instance batches', async () => {
  const { before, next } = conflict('ATTACKER'); await mount(before);
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  const collect = () => rendered.scene!.traverse(o => { if (o instanceof THREE.Mesh) { geometries.add(o.geometry); for (const material of Array.isArray(o.material) ? o.material : [o.material]) materials.add(material); } });
  renderer!.update(next); frame(1500); collect(); renderer!.update(before); frame(1501); collect(); const counts = [geometries.size, materials.size];
  const batches = new Set<THREE.InstancedMesh>();
  const recordBatches = () => rendered.scene!.traverse(object => {
    if (object instanceof THREE.InstancedMesh) batches.add(object);
  });
  recordBatches();
  const originalCount = batches.size;
  expect(originalCount).toBeGreaterThan(0);
  const dispose = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
  for (let i = 0; i < 16; i++) { renderer!.update(next); frame(now + 1500); collect(); frame(now + 1250); collect(); renderer!.update(before); frame(now + 1); collect(); recordBatches(); }
  expect([geometries.size, materials.size]).toEqual(counts);
  expect(queue.size).toBe(0);
  expectSnapshot(before.pieces);
  expect(batches.size).toBe(originalCount);
  expect(dispose).not.toHaveBeenCalled();
  // Stable batches survive seeks. Each GPU allocation is released at teardown.
  renderer!.dispose();
  expect(dispose).toHaveBeenCalled();
  for (const batch of batches) expect(dispose.mock.instances.filter(x => x === batch)).toHaveLength(1);
});
test.each([320, 390, 1280])('initial unit nameplates stay inside the actual %s-pixel camera viewport', async viewportWidth => {
  width = viewportWidth;
  const deployment = [...defaultPlacement(1), ...defaultPlacement(2)].map(p => ({ owner: p.owner, position: p.position!, unknown: false as const, type: p.type }));
  await mount(state(deployment)); const camera = rendered.camera!; camera.updateMatrixWorld();
  for (const squad of squads()) squad.traverse(o => { if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial) || !o.material.map) return;
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) { const point = o.localToWorld(new THREE.Vector3(x, y, 0)).project(camera); expect(Math.abs(point.x)).toBeLessThan(1); expect(Math.abs(point.y)).toBeLessThan(1); }
    const top = o.localToWorld(new THREE.Vector3(0, .5, 0)).project(camera), bottom = o.localToWorld(new THREE.Vector3(0, -.5, 0)).project(camera); expect(Math.abs(top.y - bottom.y) * height / 2).toBeGreaterThan(10);
  });
});






function characters() { const found: THREE.Mesh[] = []; rendered.scene!.traverse(o => { if (o.name === 'historical-character' && o instanceof THREE.Mesh) found.push(o); }); return found; }
function plaques() { let count = 0; for (const squad of squads()) squad.traverse(o => { if (o instanceof THREE.Mesh && o.name !== 'historical-character' && o.material instanceof THREE.MeshBasicMaterial && o.material.map instanceof THREE.CanvasTexture) count++; }); return count; }
test('every historical unit is one anime-board-v1 character billboard with no invented followers', async () => {
  const deployment = [...defaultPlacement(1), ...defaultPlacement(2)].map(p => ({ owner: p.owner, position: p.position!, unknown: false as const, type: p.type }));
  const canvas = await mount({ ...state(deployment), quality: 'high' });
  expect(canvas.dataset.characters).toBe('anime-board-v1'); expect(canvas.dataset.followers).toBe('0');
  expect(characters()).toHaveLength(46);
  const sheets = new Set(characters().map(c => ((c.material as THREE.MeshBasicMaterial).map as THREE.Texture & { image?: { src?: string } })));
  expect(sheets.size).toBeLessThanOrEqual(16);
  // Billboards face the camera regardless of the squad's facing.
  const camera = rendered.camera!, toCamera = new THREE.Vector3();
  for (const c of characters()) { const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion())); toCamera.copy(camera.position).sub(c.getWorldPosition(new THREE.Vector3())).normalize(); expect(normal.dot(toCamera)).toBeGreaterThan(.8); }
  expect(plaques()).toBe(0);
});
test('during a battle only the two actors carry nameplates, and the settled frame keeps one on the mover', async () => {
  const { before, next } = conflict('ATTACKER'); await mount(before); renderer!.update(next); frame(1500);
  expect(plaques()).toBe(2); frame(2750); expect(plaques()).toBe(1); expect(queue.size).toBe(0);
});
test('the opening crane runs only while the title card is on air, then idles on the master shot', async () => {
  const deployment = [piece(1, 'B2'), piece(2, 'B7')], opening = { ...state(deployment), cinematic: { ...state(deployment).cinematic!, intro: true } };
  const canvas = await mount(opening); expect(canvas.dataset.tvCamera).toBe('flyover'); const first = canvas.dataset.cameraPose;
  frame(1200); expect(canvas.dataset.cameraPose).not.toBe(first); frame(2401); expect(canvas.dataset.tvCamera).toBeUndefined(); expect(queue.size).toBe(0);
});
test('skipping the title card lands the crane on the overview at once', async () => {
  const deployment = [piece(1, 'B2')], plain = state(deployment), opening = { ...plain, cinematic: { ...plain.cinematic!, intro: true } };
  const reference = await mount(plain); const overview = reference.dataset.cameraPose; renderer!.dispose(); renderer = undefined; document.body.replaceChildren();
  const canvas = await mount(opening); frame(500); expect(canvas.dataset.cameraPose).not.toBe(overview);
  renderer!.update({ ...opening, cinematic: { ...opening.cinematic, intro: false } }); frame(501); expect(canvas.dataset.cameraPose).toBe(overview); expect(queue.size).toBe(0);
});
test('reduced motion never runs the opening crane', async () => {
  reduced = true; const deployment = [piece(1, 'B2')], plain = state(deployment);
  const canvas = await mount({ ...plain, cinematic: { ...plain.cinematic!, intro: true } }); expect(canvas.dataset.tvCamera).toBeUndefined(); expect(queue.size).toBe(0);
});
test('a narration dwell keeps a slow drift on air, and the final move reports completion only after it', async () => {
  const { before, next } = conflict('ATTACKER'), final = { ...next, cinematic: { ...next.cinematic, shot: 'decisive' as const, ending: true, dwell: 2000 } };
  const complete = vi.fn(); const host = document.createElement('div'); document.body.append(host); Object.defineProperties(host, { clientWidth: { get: () => width }, clientHeight: { get: () => height } });
  renderer = await createBattlefield(host, before, failures, { onSiteSelect: vi.fn(), onLaneSelect: vi.fn(), onReplayComplete: complete }); frame(0);
  const canvas = host.querySelector('canvas')!; renderer.update(final); const t = cinemaTiming(1, true, true), done = t.march + t.clash + t.exit;
  frame(t.march + 100); expect(canvas.dataset.tvCamera).toBe('push-in');
  frame(done + 500); expect(canvas.dataset.tvCamera).toBe('linger'); expectSnapshot(final.pieces); expect(complete).not.toHaveBeenCalled(); const drift = canvas.dataset.cameraPose;
  frame(done + 1200); expect(canvas.dataset.cameraPose).not.toBe(drift);
  frame(done + 2001); expect(canvas.dataset.tvCamera).toBeUndefined(); expect(canvas.dataset.shot).toBe('summary'); expect(canvas.dataset.framing).toBe('overview'); expect(queue.size).toBe(0); frame(done + 2100); expect(complete).toHaveBeenCalledWith(1);
});
test('shot grading follows the recorded action and HQ banners show only in wide shots', async () => {
  const { before, next } = conflict('MUTUAL'), canvas = await mount(before); expect(canvas.dataset.mood).toBe('opening');
  const banners = () => { const found: THREE.Object3D[] = []; rendered.scene!.traverse(o => { if (o instanceof THREE.Mesh && o.renderOrder === 10 && !squads().some(s => { let p: THREE.Object3D | null = o; while (p) { if (p === s) return true; p = p.parent; } return false; }) && o.parent?.parent === rendered.scene && o.scale.x > 1.5) found.push(o); }); return found; };
  expect(banners()).toHaveLength(2); expect(banners().every(b => b.visible)).toBe(true);
  renderer!.update(next); frame(1500); expect(rendered.scene!.getObjectByName('historical-impact-light')).toBeInstanceOf(THREE.PointLight);
  const camera = rendered.camera!; for (const b of banners()) expect(b.visible).toBe(camera.position.distanceTo(b.getWorldPosition(new THREE.Vector3())) > 9);
  frame(2750); expect(canvas.dataset.mood).toBe('battle'); expect(banners().every(b => b.visible)).toBe(true);
});
