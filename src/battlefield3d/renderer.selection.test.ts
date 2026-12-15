// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Box3, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, type Camera, type Object3D } from 'three';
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn(), strokeText: vi.fn() } as unknown as CanvasRenderingContext2D);
  backend.render.mockImplementation((scene: Object3D, camera: Camera) => { scene.updateMatrixWorld(); camera.updateMatrixWorld(); });
});
afterEach(() => { renderer?.dispose(); renderer = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function view(selected = false): BattlefieldViewState {
  return { viewer: 1, playerTurn: 1, moveCount: 0, finished: false, battleSite: null, lastMove: null,
    pieces: [{ owner: 1, position: 'B4', unknown: false, type: 'general' }, { owner: 1, position: 'C4', unknown: false, type: 'aircraft' }, { owner: 1, position: 'E4', unknown: false, type: 'engineer' }],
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


function sceneOf() { return backend.render.mock.calls.at(-1)![0] as Object3D; }
function findMesh(pred: (mesh: Mesh) => boolean) {
  let found: Mesh | undefined;
  sceneOf().traverse(object => { if (!found && object instanceof Mesh && pred(object)) found = object; });
  expect(found).toBeDefined();
  return found!;
}
function sizedHost(width: number, height: number) {
  const element = document.createElement('div'); document.body.append(element);
  Object.defineProperties(element, { clientWidth: { value: width }, clientHeight: { value: height } });
  return element;
}
function plateSize(mesh: Mesh) {
  const scale = new Vector3(); mesh.getWorldScale(scale);
  const parameters = (mesh.geometry as unknown as { parameters: { width: number; height: number } }).parameters;
  return { width: parameters.width * scale.x, height: parameters.height * scale.y, scale };
}
function glyphHeight(mesh: Mesh) {
  // Front nameplates share one font-to-bitmap ratio (80/96) and the same plane height, so world glyph height is this product.
  return (80 / 96) * plateSize(mesh).height;
}
function plaqueDistance(canvas: HTMLCanvasElement) {
  const pose = canvas.dataset.cameraPose!.split('/').map(Number);
  return Math.min(1.35, Math.max(.85, new Vector3(pose[0], pose[1], pose[2]).distanceTo(new Vector3(pose[3], pose[4], pose[5])) / 12));
}

test('nameplates paint in front of the sprite and stay on the feet, with tags on the top side', async () => {
  const element = host();
  renderer = await createBattlefield(element, view(true), vi.fn(), { onSiteSelect: vi.fn(), onLaneSelect: vi.fn() });
  draw();
  const canvas = element.querySelector('canvas')!;
  expect(canvas.dataset.spriteLayout).toBe('flat');
  expect(canvas.dataset.labelDensity).toBe('phone');
  const plaque = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'B4');
  const sprite = findMesh(mesh => mesh.userData.actorSheet && mesh.userData.site === 'B4');
  const selectedTag = findMesh(mesh => mesh.userData.selectionTag && mesh.userData.site === 'B4');
  const moveTag = findMesh(mesh => mesh.userData.selectionTag && mesh.userData.site === 'B5');
  const material = plaque.material as MeshBasicMaterial;
  expect(material.depthTest).toBe(false);
  expect(material.depthWrite).toBe(false);
  expect(material.transparent).toBe(true);
  expect(plaque.renderOrder).toBeGreaterThan(sprite.renderOrder);
  const origin = sitePoint('B4'), plaqueWorld = new Vector3(), tagWorld = new Vector3(), spriteWorld = new Vector3();
  plaque.getWorldPosition(plaqueWorld); selectedTag.getWorldPosition(tagWorld); sprite.getWorldPosition(spriteWorld);
  expect(plaqueWorld.z).toBeGreaterThan(origin.z);
  expect(tagWorld.z).toBeLessThan(origin.z);
  expect(moveTag.position.z).toBeLessThan(sitePoint('B5').z);
  // The taller phone nameplate still ends before the selection tag, so "選択" cannot cover the name.
  const plaqueScale = new Vector3(); plaque.getWorldScale(plaqueScale);
  const nameHalf = 0.29 * plaqueScale.y / 2, tagHalf = 0.25 * selectedTag.scale.y / 2;
  expect(tagWorld.z + tagHalf).toBeLessThan(plaqueWorld.z - nameHalf);
  // Unselected own names stay about 1.5× tall and 1.2× wide, inside the cell. The selected name matches that world size.
  const own = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'E4');
  const ownWorld = new Vector3(), ownScale = new Vector3(); own.getWorldPosition(ownWorld); own.getWorldScale(ownScale);
  const base = plaqueDistance(canvas) * (own.userData.labelScale ?? 1);
  expect(own.scale.y / base).toBeCloseTo(1.5, 5);
  expect(own.scale.x / base).toBeCloseTo(1.2, 5);
  expect(0.8 * ownScale.x).toBeLessThan(1);
  const expectedX = plaqueDistance(canvas) * (plaque.userData.labelScale ?? 1) * 1.2;
  const expectedY = plaqueDistance(canvas) * (plaque.userData.labelScale ?? 1) * 1.5;
  expect(plaqueScale.x).toBeCloseTo(expectedX, 5);
  expect(plaqueScale.y).toBeCloseTo(expectedY, 5);
  const neighbour = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'C4');
  const neighbourScale = new Vector3(); neighbour.getWorldScale(neighbourScale);
  expect(0.8 * plaqueScale.x / 2 + 0.8 * neighbourScale.x / 2).toBeLessThan(1);
});

test('phone enemy and selected nameplates use the same glyph height as unselected own names, with a narrower "?" plate', async () => {
  const initial = { ...view(true), pieces: [...view(true).pieces, { owner: 2 as const, position: 'A6' as const, unknown: true as const }, { owner: 2 as const, position: 'HQ-P2' as const, unknown: true as const }] };
  renderer = await createBattlefield(host(), initial, vi.fn(), { onSiteSelect: vi.fn(), onLaneSelect: vi.fn() });
  draw();
  const own = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'E4');
  const selected = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'B4');
  const enemy = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'A6');
  const hq = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'HQ-P2');
  const enemyWorld = new Vector3(); enemy.getWorldPosition(enemyWorld);
  expect(enemy.userData.privacyStable).toBe(true);
  expect((enemy.material as MeshBasicMaterial).transparent).toBe(true);
  expect(enemy.renderOrder).toBeGreaterThan(findMesh(mesh => mesh.userData.actorSheet && mesh.userData.site === 'A6').renderOrder);
  expect(glyphHeight(selected)).toBeCloseTo(glyphHeight(own), 5);
  expect(glyphHeight(enemy)).toBeCloseTo(glyphHeight(own), 5);
  expect(glyphHeight(hq)).toBeCloseTo(glyphHeight(own), 5);
  expect(plateSize(enemy).width).toBeLessThan(plateSize(own).width * .6);
  expect(plateSize(hq).width).toBeLessThan(plateSize(own).width);
  expect(plateSize(hq).width).toBeGreaterThan(plateSize(enemy).width);
  expect(enemy.userData.plaqueWidth).toBe(0.38);
  expect(hq.userData.plaqueWidth).toBe(0.56);
  // Sits at the public foot drop, so the narrow box stays over the pedestal rather than covering the cloak.
  expect(enemyWorld.z).toBeGreaterThan(sitePoint('A6').z);
});

test('desktop nameplates stay uniformly scaled, and a tilted view keeps tags in front of the piece', async () => {
  const element = sizedHost(1392, 643);
  const initial = { ...view(true), pieces: [...view(true).pieces, { owner: 2 as const, position: 'A6' as const, unknown: true as const }] };
  renderer = await createBattlefield(element, initial, vi.fn(), { onSiteSelect: vi.fn(), onLaneSelect: vi.fn() });
  draw();
  const canvas = element.querySelector('canvas')!;
  expect(canvas.dataset.labelDensity).toBe('desktop');
  expect(canvas.dataset.spriteLayout).toBe('flat');
  const plaque = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'B4');
  const own = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'E4');
  const selectedTag = findMesh(mesh => mesh.userData.selectionTag && mesh.userData.site === 'B4');
  const plaqueScale = new Vector3(), ownScale = new Vector3();
  plaque.getWorldScale(plaqueScale); own.getWorldScale(ownScale);
  expect(plaque.scale.x).toBeCloseTo(plaque.scale.y, 5);
  expect(plaque.scale.y).toBeCloseTo(plaque.scale.z, 5);
  const expected = plaqueDistance(canvas) * (plaque.userData.labelScale ?? 1);
  expect(plaqueScale.x).toBeCloseTo(expected, 5);
  expect(plaqueScale.y).toBeCloseTo(expected, 5);
  expect(ownScale.x).toBeCloseTo(expected, 5);
  const enemy = findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'A6');
  expect(glyphHeight(plaque)).toBeCloseTo(glyphHeight(own), 5);
  expect(glyphHeight(enemy)).toBeCloseTo(glyphHeight(own), 5);
  expect(plateSize(enemy).width).toBeLessThan(plateSize(own).width * .6);
  expect(selectedTag.position.z).toBeLessThan(sitePoint('B4').z);
  renderer.setCamera('full'); draw();
  expect(canvas.dataset.spriteLayout).toBe('standing');
  const standingTag = findMesh(mesh => mesh.userData.selectionTag && mesh.userData.site === 'B4');
  expect(standingTag.position.z).toBeGreaterThan(sitePoint('B4').z);
});

test('viewer 2 also keeps the name at the feet and the selection tag at the top of the cell', async () => {
  const element = host();
  renderer = await createBattlefield(element, { ...view(true), viewer: 2 }, vi.fn(), { onSiteSelect: vi.fn(), onLaneSelect: vi.fn() });
  draw();
  const origin = sitePoint('B4'), plaqueWorld = new Vector3(), tagWorld = new Vector3();
  findMesh(mesh => mesh.userData.plaque && mesh.userData.site === 'B4').getWorldPosition(plaqueWorld);
  findMesh(mesh => mesh.userData.selectionTag && mesh.userData.site === 'B4').getWorldPosition(tagWorld);
  expect(plaqueWorld.z).toBeLessThan(origin.z);
  expect(tagWorld.z).toBeGreaterThan(origin.z);
});

test.each(['ATTACKER','DEFENDER','MUTUAL'] as const)('live %s settles to the recorded board on skip without replaying contact', async outcome=>{
  let now=0;
  vi.spyOn(performance,'now').mockImplementation(()=>now);
  const element=host(), busy=vi.fn(), onContact=vi.fn(), failed=vi.fn();
  const attacker={position:'B4' as const,owner:1 as const,unknown:false as const,type:'engineer' as const};
  const defender={position:'B5' as const,owner:2 as const,unknown:true as const};
  const initial={...view(),pieces:[attacker,defender]};
  renderer=await createBattlefield(element,initial,failed,{onSiteSelect:vi.fn(),onLaneSelect:vi.fn(),onAnimationChange:busy,onContact});
  draw();
  const canvas=element.querySelector('canvas')!, start=canvas.dataset.cameraPose;
  const pieces=outcome==='MUTUAL'?[]:outcome==='ATTACKER'?[{...attacker,position:'B5' as const}]:[defender];
  renderer.update({...initial,moveCount:1,lastMove:{from:'B4',to:'B5',actor:1},battleSite:'B5',battleOutcome:outcome,pieces});
  now=600;draw();
  expect(canvas.dataset.battlePhase).toBe('contact');
  expect(canvas.dataset.motif).toBe('probe');
  expect(canvas.dataset.cameraPose).not.toBe(start);
  expect(onContact).toHaveBeenCalledTimes(1);
  renderer.skip!();renderer.skip!();now=1200;draw();
  expect(failed).not.toHaveBeenCalled();
  expect(canvas.dataset.battlePhase).toBeUndefined();
  expect(canvas.dataset.cameraPose).toBe(start);
  expect(busy.mock.calls).toEqual([[true],[false]]);
  const present:string[]=[];
  (backend.render.mock.calls.at(-1)![0] as Object3D).traverse(o=>{if(o.userData.actorSheet)present.push(o.userData.actorSheet);});
  expect(present).toEqual(outcome==='MUTUAL'?[]:outcome==='ATTACKER'?['engineer']:['unknown']);
});

test.each([1,2] as const)('a surviving opponent is revealed on finishing contact (attacker P%s)', async actor=>{
  const initial:BattlefieldViewState={...view(),pieces:[view().pieces[0],{position:'B5',owner:2,unknown:true}]};
  const failed=vi.fn();
  renderer=await createBattlefield(host(),initial,failed,{onSiteSelect:vi.fn(),onLaneSelect:vi.fn()});
  draw();
  const to=actor===1?'B5':'B4';
  renderer.update({...initial,moveCount:1,finished:true,playerTurn:null,lastMove:{from:actor===1?'B4':'B5',to,actor},
    battleSite:to,battleOutcome:actor===1?'DEFENDER':'ATTACKER',pieces:[{owner:2,position:to,unknown:false,type:'spy'}]});
  renderer.skip!();draw();
  expect(failed).not.toHaveBeenCalled();
  const present:string[]=[];
  (backend.render.mock.calls.at(-1)![0] as Object3D).traverse(o=>{if(o.userData.actorSheet)present.push(o.userData.actorSheet);});
  expect(present).toEqual(['spy']);
});
