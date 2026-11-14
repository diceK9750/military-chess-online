// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Box3, Mesh, PerspectiveCamera, Vector3, type Camera, type Object3D } from 'three';
import { createBattlefield, type BattlefieldRenderer } from './renderer';
import { sitePoint, type BattlefieldViewState } from './state';
import type { Site } from '../game/types';

const backend = vi.hoisted(() => ({ render: vi.fn(), dispose: vi.fn() }));
vi.mock('./backend', () => ({
  createBackend: async () => {
    const canvas = document.createElement('canvas');
    canvas.setPointerCapture = vi.fn();
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 390, 430);
    return { kind: 'webgl2', canvas, dispose: backend.dispose, engine: { setPixelRatio: vi.fn(), setSize: vi.fn(), render: backend.render, dispose: vi.fn() } };
  },
}));

let reduced = false;
let renderer: BattlefieldRenderer | undefined;
let nextFrame = 0;
let frames = new Map<number, FrameRequestCallback>();
beforeEach(() => {
  frames = new Map(); nextFrame = 0; reduced = false;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn(); });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reduced })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D);
  backend.render.mockImplementation((scene: Object3D, camera: Camera) => { scene.updateMatrixWorld(); camera.updateMatrixWorld(); });
});
afterEach(() => { renderer?.dispose(); renderer = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function view(selected = false): BattlefieldViewState {
  return { viewer: 1, playerTurn: 1, moveCount: 0, finished: false, battleSite: null, lastMove: null,
    pieces: [{ owner: 1, position: 'B4', unknown: false, type: 'general' }, { owner: 1, position: 'E4', unknown: false, type: 'engineer' }],
    interaction: { selectedSite: selected ? 'B4' : null, legalTargets: selected ? ['B5', 'A4', 'C4'] : [], pendingSite: null, laneCandidates: [], selectedLane: undefined, interactionEnabled: true },
  };
}
function host() {
  const element = document.createElement('div'); document.body.append(element);
  Object.defineProperties(element, { clientWidth: { value: 390 }, clientHeight: { value: 430 } }); return element;
}
/** Screen point of a cell centre for the current pose (flat cards cover their own cell from above). */
function screen(canvas: HTMLCanvasElement, site: Site): [number, number] {
  const pose = canvas.dataset.cameraPose!.split('/').map(Number), camera = new PerspectiveCamera(42, 390 / 430, .1, 200);
  camera.position.set(pose[0], pose[1], pose[2]); camera.lookAt(pose[3], pose[4], pose[5]); camera.updateMatrixWorld();
  const p = sitePoint(site), projected = new Vector3(p.x, .25, p.z).project(camera);
  return [(projected.x + 1) * 195, (1 - projected.y) * 215];
}
function draw() {
  const pending = [...frames]; frames.clear(); pending.forEach(([, callback]) => callback(performance.now()));
}

function pose(canvas: HTMLCanvasElement) {
  const value = canvas.dataset.cameraPose!.split('/').map(Number);
  return { value, pitch: Math.atan2(value[1] - value[4], Math.hypot(value[0] - value[3], value[2] - value[5])) };
}

test.each([1, 2] as const)('the board opens straight from above with the viewer side at the bottom (viewer %s)', async viewer => {
  const element = host(), onCameraChange = vi.fn();
  renderer = await createBattlefield(element, { ...view(), viewer }, vi.fn(), { onSiteSelect: vi.fn(), onLaneSelect: vi.fn(), onCameraChange });
  draw(); const canvas = element.querySelector('canvas')!, { value, pitch } = pose(canvas);
  expect(canvas.dataset.cameraPreset).toBe('top'); expect(onCameraChange).toHaveBeenLastCalledWith('top');
  expect(pitch).toBeGreaterThan(Math.PI / 2 - .01);
  const camera = new PerspectiveCamera(42, 390 / 430, .1, 200); camera.position.set(value[0], value[1], value[2]); camera.lookAt(value[3], value[4], value[5]); camera.updateMatrixWorld();
  const own = new Vector3(0, 0, viewer === 1 ? 4.5 : -4.5).project(camera), enemy = new Vector3(0, 0, viewer === 1 ? -4.5 : 4.5).project(camera);
  expect(own.y).toBeLessThan(enemy.y);
  // The whole board, both HQ rows and both side files, is on screen.
  for (const x of [-3.65, 3.65]) for (const z of [-4.7, 4.7]) { const corner = new Vector3(x, 0, z).project(camera); expect(Math.abs(corner.x)).toBeLessThanOrEqual(1); expect(Math.abs(corner.y)).toBeLessThanOrEqual(1); }
  expect(canvas.dataset.spriteLayout).toBe('flat');
});

test.each([false, true])('selecting, switching, pending and clearing never move the camera (reduced motion: %s)', async preference => {
  reduced = preference;
  const element = host(), fail = vi.fn(), onCameraChange = vi.fn(), onAnimationChange = vi.fn();
  renderer = await createBattlefield(element, view(), fail, { onSiteSelect: vi.fn(), onLaneSelect: vi.fn(), onCameraChange, onAnimationChange });
  draw(); const canvas = element.querySelector('canvas')!, initial = canvas.dataset.cameraPose, calls = onCameraChange.mock.calls.length;
  const selected = view(true), other = { ...view(), interaction: { ...selected.interaction, selectedSite: 'E4' as const, legalTargets: ['E5' as const, 'D4' as const, 'F4' as const] } };
  for (const next of [selected, { ...selected, interaction: { ...selected.interaction, pendingSite: 'B5' as const } }, other, view(), selected, { ...selected, playerTurn: 2 as const, interaction: { ...selected.interaction, interactionEnabled: false } }]) {
    renderer.update(next); draw();
    expect(canvas.dataset.cameraPose).toBe(initial); expect(canvas.dataset.cameraPreset).toBe('top'); expect(canvas.dataset.focusSites).toBeUndefined();
  }
  expect(onCameraChange.mock.calls.length).toBe(calls);
  renderer.update(selected); expect(canvas.dataset.selectedPieceScale).toBe('1.24');
  expect(onAnimationChange).not.toHaveBeenCalledWith(true);
  draw(); expect(frames.size).toBe(0); expect(fail).not.toHaveBeenCalled();
});

test('a manual preset stays put through selection changes and reset returns to top-down', async () => {
  const element = host();
  renderer = await createBattlefield(element, view(), vi.fn(), { onSiteSelect: vi.fn(), onLaneSelect: vi.fn() });
  const canvas = element.querySelector('canvas')!, top = canvas.dataset.cameraPose;
  renderer.setCamera('full'); const tilted = canvas.dataset.cameraPose; expect(tilted).not.toBe(top);
  renderer.update(view(true)); renderer.update(view()); expect(canvas.dataset.cameraPreset).toBe('full'); expect(canvas.dataset.cameraPose).toBe(tilted);
  renderer.update(view(true)); renderer.setCamera('selected'); const focused = canvas.dataset.cameraPose; expect(canvas.dataset.focusSites).toBe('B4/B5/A4/C4');
  renderer.update(view()); expect(canvas.dataset.cameraPreset).toBe('selected'); expect(canvas.dataset.cameraPose).toBe(focused);
  renderer.reset(); expect(canvas.dataset.cameraPreset).toBe('top'); expect(canvas.dataset.cameraPose).toBe(top);
});

test('unrevealed enemy pieces have identical visible geometry, dimensions, materials, and no shadows', async () => {
  const initial={...view(),pieces:[{owner:2 as const,position:'A3' as const,unknown:true as const},{owner:2 as const,position:'F6' as const,unknown:true as const}]};
  renderer=await createBattlefield(host(),initial,vi.fn(),{onSiteSelect:vi.fn(),onLaneSelect:vi.fn()});draw();
  const scene=backend.render.mock.calls.at(-1)![0] as Object3D;scene.updateMatrixWorld(true);
  const model=(site:string)=>{let found:Mesh|undefined;scene.traverse(o=>{if(!found&&o instanceof Mesh&&o.geometry.type==='ExtrudeGeometry'&&o.userData.site===site)found=o;});expect(found).toBeDefined();return found!.parent!;};
  const signature=(root:Object3D,site:Site)=>{const bounds=new Box3().setFromObject(root),size=new Vector3();bounds.getSize(size);const origin=sitePoint(site),parts:unknown[]=[];root.traverse(o=>{if(!(o instanceof Mesh))return;const surfaces=Array.isArray(o.material)?o.material:[o.material];expect(o.castShadow).toBe(false);expect(o.receiveShadow).toBe(false);parts.push([o.geometry.type,[o.position.x-origin.x,o.position.y,o.position.z-origin.z].map(v=>+v.toFixed(9)),o.rotation.toArray(),o.scale.toArray(),surfaces.map(m=>{const color=(m as {color?:{getHex?:()=>number}}).color;return color?.getHex?.()??null;})]);});return {size:size.toArray().map(v=>+v.toFixed(9)),parts};};
  expect(signature(model('A3'),'A3')).toEqual(signature(model('F6'),'F6'));
  // Character sprites: both hidden pieces draw the same shared neutral sheet and the same frame.
  const sprite=(site:string)=>{let found:Mesh|undefined;model(site).traverse(o=>{if(o instanceof Mesh&&o.geometry.type==='PlaneGeometry'&&(o.material as {map?:unknown}).map)found=o;});expect(found).toBeDefined();return found!;};
  expect(sprite('A3').material).toBe(sprite('F6').material);expect(sprite('A3').geometry).toBe(sprite('F6').geometry);
  expect(((sprite('A3').material as unknown as {map:{image?:unknown}}).map as {userData?:unknown})).toBeDefined();
});

test('touch drag and an invalid release keep the camera stationary', async () => {
  const element = host(), onPieceDrop = vi.fn();
  renderer = await createBattlefield(element, view(), vi.fn(), {
    onSiteSelect: vi.fn(), onLaneSelect: vi.fn(), onPieceDrop,
    onDragStart: () => renderer!.update(view(true)),
  });
  draw(); const canvas = element.querySelector('canvas')!, overview = canvas.dataset.cameraPose!;
  const [x, y] = screen(canvas, 'B4');
  const pointer = (type: string, clientX: number, clientY: number) => canvas.dispatchEvent(Object.assign(new MouseEvent(type, { button: 0, clientX, clientY, bubbles: true }), { pointerId: 1, pointerType: 'touch' }));
  pointer('pointerdown', x, y); pointer('pointermove', x + 12, y + 12);
  expect(canvas.dataset.dragging).toBe('B4'); expect(canvas.dataset.selectedSite).toBe('B4');
  expect(canvas.dataset.cameraPose).toBe(overview); expect(canvas.dataset.cameraPreset).toBe('top');
  pointer('pointerup', -50, -50); draw();
  expect(canvas.dataset.dragging).toBeUndefined(); expect(onPieceDrop).not.toHaveBeenCalled();
  expect(canvas.dataset.cameraPreset).toBe('top'); expect(canvas.dataset.cameraPose).toBe(overview);
});

test('pointercancel clears the captured drag and cannot commit on a later pointerup', async () => {
  const element = host(), onPieceDrop = vi.fn(), onSiteSelect = vi.fn();
  renderer = await createBattlefield(element, view(), vi.fn(), {
    onSiteSelect, onLaneSelect: vi.fn(), onPieceDrop,
    onDragStart: () => renderer!.update(view(true)),
  });
  draw(); const canvas = element.querySelector('canvas')!;
  canvas.releasePointerCapture = vi.fn();
  const [x, y] = screen(canvas, 'B4');
  const pointer = (type: string, clientX: number, clientY: number) => canvas.dispatchEvent(Object.assign(new MouseEvent(type, { button: 0, clientX, clientY, bubbles: true }), { pointerId: 7, pointerType: 'touch' }));
  pointer('pointerdown', x, y); pointer('pointermove', x + 12, y + 12);
  expect(canvas.dataset.dragging).toBe('B4');
  pointer('pointercancel', x + 12, y + 12); pointer('pointerup', x + 20, y + 20);
  expect(canvas.dataset.dragging).toBeUndefined(); expect(onPieceDrop).not.toHaveBeenCalled(); expect(onSiteSelect).not.toHaveBeenCalled();
});

test('legal destination and its confirmation retap keep identical framing and site callbacks', async () => {
  const element = host(), chosen: string[] = [];
  let current = view();
  renderer = await createBattlefield(element, current, vi.fn(), {
    onLaneSelect: vi.fn(),
    onSiteSelect: site => {
      chosen.push(site);
      if (site === 'B4') current = view(true);
      else if (site === 'B5') current = current.interaction.pendingSite
        ? { ...view(), moveCount: 1, playerTurn: 2 }
        : { ...current, interaction: { ...current.interaction, pendingSite: site } };
      renderer!.update(current);
    },
  });
  draw(); const canvas = element.querySelector('canvas')!;
  function tap(site: 'B4' | 'B5') {
    const pose = canvas.dataset.cameraPose!.split('/').map(Number), camera = new PerspectiveCamera(42, 390 / 430, .1, 200);
    camera.position.set(pose[0], pose[1], pose[2]); camera.lookAt(pose[3], pose[4], pose[5]); camera.updateMatrixWorld();
    const p = sitePoint(site), projected = new Vector3(p.x, .1, p.z).project(camera);
    for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(Object.assign(new MouseEvent(type, { button: 0, clientX: (projected.x + 1) * 195, clientY: (1 - projected.y) * 215, bubbles: true }), { pointerId: 1, pointerType: 'touch' }));
    draw();
  }
  const overview = canvas.dataset.cameraPose;
  tap('B4'); expect(canvas.dataset.selectedSite).toBe('B4'); expect(canvas.dataset.cameraPose).toBe(overview);
  tap('B5'); expect(canvas.dataset.pendingSite).toBe('B5'); expect(canvas.dataset.cameraPose).toBe(overview);
  tap('B5'); expect(chosen).toEqual(['B4', 'B5', 'B5']); expect(canvas.dataset.cameraPreset).toBe('top'); expect(canvas.dataset.cameraPose).toBe(overview);
});
