import { STAGE_DESIGN, stageArt } from '../cinematic/stage';
import type { FieldTheme } from '../cinematic/events';
import { impactKit } from './impact';
import { approach, battleClock, clamp, duel, smooth } from './duel';
import { chartBackground, finish } from './terrain';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SITES } from '../game/board';
import { PIECES } from '../game/pieces';
import { BRIDGES, sitePoint } from './state';
import type { BattlefieldHandlers, BattlefieldPiece, BattlefieldViewState, CameraPreset } from './state';
import type { Site } from '../game/types';
import { TapGesture } from './gesture';
import { createBackend } from './backend';
import { identity } from './identity';
import { allowBattleCamera, motionProfile } from './presentation';
import { DEFAULT_PLAY_CAMERA, fullCameraDistance, isTopDownPitch, selectionCameraFrame, topDownFrame } from './camera';
import { qualityProfile } from './settings';
import { approachingEnemies, snapTarget } from './assistance';
import { addOfficerRegalia, officerLook } from './regalia';
import { SELECTED_PIECE_SCALE, selectionMarker } from './selectionPresentation';
import { CharacterPlanes, RenderPool, setCell } from './renderPool';
import { IDLE_TICK_MS, spriteFrame, spritePhase, spriteSheet, spriteUrl, travelPose, travelProfile } from './sprites';
import { SPRITE_SHEETS, type SpriteSheetKey } from './spriteSheets';

export interface BattlefieldRenderer {
  readonly backend: 'webgpu' | 'webgl2';
  update(state: BattlefieldViewState): void;
  reset(): void;
  skip?(): void;
  setCamera(preset: CameraPreset): void;
  capture?(): Promise<HTMLCanvasElement>;
  dispose(): void;
}

/** Render-only adapter: no GameState, IDs, legal moves, CPU, or persistence. */
export async function createBattlefield(host: HTMLElement, initial: BattlefieldViewState, onFailure: () => void, handlers: BattlefieldHandlers, forceWebGL = false,
  catalogue?: ReadonlyMap<SpriteSheetKey, HTMLImageElement>): Promise<BattlefieldRenderer> {
  const backend = await createBackend(onFailure, forceWebGL);
  const { canvas, engine: renderer } = backend;
  canvas.dataset.backend = backend.kind;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#24383d');
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false; // Presets alone move the camera; gestures belong to pieces or page scrolling.
  controls.enableRotate = false;
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.enableDamping = false; // Event-driven frames; idle sprites use a slow timer, not a frame loop.
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = Math.PI / 2.6;
  controls.minDistance = 3.8;
  controls.maxDistance = 120;
  controls.rotateSpeed = 0.7;
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const billboards: THREE.Object3D[] = [];
  const hqSigns: { owner: 1 | 2; sign: THREE.Mesh; curtain: THREE.Mesh }[] = [];
  const labelPosition=new THREE.Vector3();
  let busy = false;
  function animationStatus(active: boolean) {
    if (busy === active) return;
    busy = active;
    if (!active) skip = () => {};
    handlers.onAnimationChange?.(active);
  }
  const labelCache = new Map<string, THREE.MeshBasicMaterial>();
  const units = new THREE.Group();
  const overlays = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const raycaster = new THREE.Raycaster();
  const gesture = new TapGesture();
  let animateFrame: ((now: number) => boolean) | undefined;
  let effectsFrame: ((now:number)=>boolean)|undefined;
  let skip = () => {};
  let restoreFocus: (() => void) | undefined;
  let lastManual=-Infinity;
  let pieceDrag: { id: number; from: Site; x: number; y: number; active: boolean; moveCount: number } | null = null;
  const dragGhost = new THREE.Group(); scene.add(dragGhost);
  const hover = new THREE.Group(); scene.add(hover);
  const winningLight=new THREE.SpotLight('#ffe6a4',0,18,Math.PI/7,.65);scene.add(winningLight,winningLight.target);
  const hoverRing = geometry(new THREE.TorusGeometry(.45,.025,4,20));
  const hoverSurface = material('#b9f0e9');
  const dragLabel = new THREE.Group(); scene.add(dragLabel);
  const dragTagShape=geometry(new THREE.PlaneGeometry(.5,.2));
  let hovered:Site|null=null;
  const pointerIds = new Set<number>();
  let scrollTouch: { id: number; y: number } | null = null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let state = initial;
  let disposed = false;
  let frame = 0;
  let resizeFrame = 0;
  let lastSize = '';
  let lastPhoneLabels: boolean | undefined;
  let observer: ResizeObserver | undefined;
  // Top-down is the default and the reset target. Selecting pieces never moves the camera.
  let cameraPreset: CameraPreset = DEFAULT_PLAY_CAMERA;
  let cameraRevision = 0;
  let lastFocus: { site: Site; targets: readonly Site[]; pending: Site | null } | null = null;
  let hasUpdated = false;
  // Character sprites: one atlas per public type plus one shared neutral sheet for unrevealed enemies.
  const SPRITE_SIZE = 1.08, SPRITE_BASE = .265, SPRITE_LABEL_SCALE = .8;
  // Seen from straight above, upright cards would collapse into slivers: lay them flat, centred in the cell, with the name tag at the feet.
  // FLAT_Y clears the wooden badge (top ≈ .24) and the side ring so the figure is never buried.
  // On a phone-width stage the nameplate grows mainly in height (~1.5×) so the glyphs stay inside the cell; a slightly shorter drop keeps it off the next row.
  const FLAT_SCALE = .82, FLAT_LIFT = .05, FLAT_Y = .29, FLAT_PLAQUE_DROP = .35, FLAT_PLAQUE_DROP_PHONE = .28, FLAT_LABEL_SCALE = .74;
  const PHONE_LABEL_WIDTH = 600, PHONE_LABEL_SCALE_X = 1.2, PHONE_LABEL_SCALE_Y = 1.5, TAG_FLAT_OFFSET = .32;
  const PLAQUE_HEIGHT = .29, PLAQUE_WIDTH = .8, PLAQUE_WIDTH_MARK = .38, PLAQUE_WIDTH_ENEMY = .56, PLAQUE_FONT = 80, PLAQUE_BITMAP_H = 96;
  function isPhoneLabels() { return host.clientWidth <= PHONE_LABEL_WIDTH || host.clientHeight <= 410; }
  function plaqueWidthFor(text: string, unknown: boolean) { return !unknown ? PLAQUE_WIDTH : text === '?' ? PLAQUE_WIDTH_MARK : PLAQUE_WIDTH_ENEMY; }
  const plaqueFaces = new Map<number, THREE.PlaneGeometry>();
  function plaqueFace(width: number) {
    const cached = plaqueFaces.get(width); if (cached) return cached;
    const plane = geometry(new THREE.PlaneGeometry(width, PLAQUE_HEIGHT)); plaqueFaces.set(width, plane); return plane;
  }
  type Actor = { mesh: THREE.Mesh; sheet: SpriteSheetKey; phase: number; index: number; home: THREE.Vector3; plaque?: THREE.Object3D };
  const actors: Actor[] = [];
  const sheetMaterials = new Map<SpriteSheetKey, THREE.MeshBasicMaterial>();
  const loadedSheets = new Set<SpriteSheetKey>();
  const planes = new CharacterPlanes(SPRITE_SIZE, geometries);
  const fxGroup = new THREE.Group();
  const positionMeshes = new RenderPool();
  let populating = false;
  const textureLoader = new THREE.TextureLoader();
  const idleStart = performance.now();
  let idleTimer = 0;
  let spritesEnabled = true;
  let rebuild: (() => void) | undefined;
  const actorEuler = new THREE.Euler(0, 0, 0, 'YXZ'), actorUp = new THREE.Vector3(), viewOffset = new THREE.Vector3();
  function geometry<T extends THREE.BufferGeometry>(value: T): T { geometries.add(value); return value; }
  function material(color: string) {
    // A compact stylized PBR palette gives enamel, cloth and metal different light response
    // without introducing texture downloads or changing any piece silhouettes/rules.
    const value = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.08, flatShading: true }); materials.add(value); return value;
  }
  function mesh(shape: THREE.BufferGeometry, surface: THREE.Material, x: number, y: number, z: number, group: THREE.Object3D = scene) {
    const object = populating && group !== fxGroup ? positionMeshes.take(shape, surface) : new THREE.Mesh(shape, surface);
    object.position.set(x, y, z);
    group.add(object);
    return object;
  }
  function label(text: string, ink: string, background: string, wide = false, front = false, planeWidth = PLAQUE_WIDTH, rank = 0) {
    const key = `${text}/${ink}/${background}/${wide}/${front}/${planeWidth}/${rank}`;
    const cached = labelCache.get(key); if (cached) return cached;
    const bitmap = document.createElement('canvas');
    bitmap.height = wide ? PLAQUE_BITMAP_H : 256;
    // Narrow plates keep the same font size and a matching aspect, so the glyph is not squashed.
    bitmap.width = wide && front && planeWidth !== PLAQUE_WIDTH ? Math.max(96, Math.round(PLAQUE_BITMAP_H * (planeWidth / PLAQUE_HEIGHT))) : 256;
    const ctx = bitmap.getContext('2d'); if (!ctx) throw new Error('Canvas2D unavailable');
    const { width: bw, height: bh } = bitmap;
    const pad = front ? 6 : 4;
    ctx.fillStyle = background; ctx.fillRect(0, 0, bw, bh);
    ctx.strokeStyle = ink; ctx.lineWidth = front ? 7 : 4; ctx.strokeRect(pad, pad, bw - pad * 2, bh - pad * 2);
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (rank && front && text.length === 2) {
      const {family,tier} = officerLook(rank);
      ctx.fillStyle = ['','#278fba','#728196','#ac6913'][family];
      for(let i=0;i<tier;i++) {
        const y=bh/2-8+24*(i-(tier-1)/2);
        for (const x of [13,bw-35]) ctx.fillRect(x,y,22,16);
      }
      ctx.fillStyle=ink;
    }
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      ctx.font = `700 ${lines.length === 1 ? (wide ? (front ? PLAQUE_FONT : 72) : 68) : index === 0 ? 78 : 50}px "Yu Gothic", "Meiryo", sans-serif`;
      const y = wide ? bh / 2 : lines.length === 1 ? 132 : index === 0 ? 85 : 182;
      const maxW = bw - (rank && front ? 78 : pad * 2 + 8);
      if (front) { ctx.lineJoin = 'round'; ctx.miterLimit = 2; ctx.lineWidth = 2; ctx.strokeText(line, bw / 2, y, maxW); }
      ctx.fillText(line, bw / 2, y, maxW);
    });
    const texture = new THREE.CanvasTexture(bitmap); texture.colorSpace = THREE.SRGBColorSpace; textures.add(texture);
    if (front) { texture.minFilter = THREE.LinearFilter; texture.generateMipmaps = false; }
    const surface = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, depthTest: false, depthWrite: !front, transparent: front }); materials.add(surface); labelCache.set(key, surface); return surface;
  }
  function sheetMaterial(sheet: SpriteSheetKey) {
    const cached = sheetMaterials.get(sheet); if (cached) return cached;
    const image = catalogue?.get(sheet);
    const loaded = () => { loadedSheets.add(sheet); requestDraw(); scheduleIdle(); };
    const failed = () => {
      // Missing art falls back to the original 3D pieces rather than empty pedestals.
      if (disposed || !spritesEnabled) return; spritesEnabled = false; rebuild?.();
    };
    // If the catalogue is already decoded we can draw the actual characters on
    // the first frame, avoiding a complete pipeline rebuild on texture arrival.
    const texture = image ? new THREE.Texture() : textureLoader.load(spriteUrl(sheet), loaded, undefined, failed);
    if (image) {
      const ready = () => { if (!disposed) { texture.image = image; texture.needsUpdate = true; loaded(); } };
      if (image.complete) {
        if (image.naturalWidth) ready();
        else queueMicrotask(failed);
      } else {
        image.addEventListener('load', ready, { once: true });
        image.addEventListener('error', failed, { once: true });
      }
    }
    texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = true; texture.anisotropy = 4; textures.add(texture);
    const surface = new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: .08, side: THREE.DoubleSide });
    materials.add(surface); sheetMaterials.set(sheet, surface); return surface;
  }
  function idleAllowed() { return !disposed && !reducedMotion.matches && !document.hidden && actors.some(actor => loadedSheets.has(actor.sheet)); }
  function tickIdle() {
    const elapsed = performance.now() - idleStart; let changed = false;
    for (const actor of actors) {
      if (!loadedSheets.has(actor.sheet) || actor.mesh.userData.inFlight) continue;
      const index = spriteFrame(actor.sheet, elapsed + actor.phase);
      if (index !== actor.index) { actor.index = index; setCell(actor.mesh.geometry, actor.sheet, index); changed = true; }
    }
    if (changed) requestDraw();
  }
  function scheduleIdle() {
    if (idleTimer || !idleAllowed()) return;
    idleTimer = window.setTimeout(() => { idleTimer = 0; if (!idleAllowed()) return; tickIdle(); scheduleIdle(); }, state.quality === 'high' ? 60 : IDLE_TICK_MS);
  }
  function visibility() {
    clearTimeout(idleTimer); idleTimer = 0;
    if (reducedMotion.matches || document.hidden) skip();
    if (document.hidden) { cancelAnimationFrame(frame); frame=0; return; }
    if (reducedMotion.matches) {
      for (const actor of actors) {
        actor.index = 0;
        setCell(actor.mesh.geometry, actor.sheet, 0);
      }
    }
    if (!reducedMotion.matches) { tickIdle(); scheduleIdle(); }
    requestDraw();
  }
  function orientActors() {
    if (!actors.length) return;
    viewOffset.copy(camera.position).sub(controls.target);
    const yaw = Math.atan2(viewOffset.x, viewOffset.z), pitch = Math.atan2(viewOffset.y, Math.hypot(viewOffset.x, viewOffset.z));
    const flat = isTopDownPitch(pitch);
    canvas.dataset.spriteLayout = flat ? 'flat' : 'standing';
    // Lean the card back part of the way toward the camera: readable from above, still standing on its cell.
    const tilt = flat ? -Math.PI / 2 : -Math.max(0, pitch) * .55;
    const phone = isPhoneLabels();
    for (const actor of actors) {
      actorEuler.set(tilt, yaw, actor.mesh.userData.lean ?? 0); actor.mesh.quaternion.setFromEuler(actorEuler);
      const squash = actor.mesh.userData.squash ?? 0, size = flat ? FLAT_SCALE : 1;
      actor.mesh.scale.set(size * (1 + squash * .6), size * (1 - squash), size);
      const height = SPRITE_SIZE * (SPRITE_SHEETS[actor.sheet].foot - SPRITE_SHEETS[actor.sheet].top) * size;
      actorUp.set(0, 1, 0).applyQuaternion(actor.mesh.quaternion);
      actor.mesh.position.copy(actor.home);
      // Flat: the figure's middle sits just above the cell centre, so it never spills onto the cell behind.
      if (flat) actor.mesh.position.addScaledVector(actorUp, FLAT_LIFT - height / 2).setY(FLAT_Y);
      if (actor.plaque) {
        actor.plaque.userData.labelScale = flat ? (phone ? FLAT_LABEL_SCALE : .86) : SPRITE_LABEL_SCALE;
        // Taller own-side phone plates sit slightly closer in; enemy "?" keeps the public foot drop so it does not cover the cloak.
        const drop = phone && !actor.plaque.userData.privacyStable ? FLAT_PLAQUE_DROP_PHONE : FLAT_PLAQUE_DROP;
        if (flat) actor.plaque.position.copy(actor.home).addScaledVector(actorUp, -drop).setY(FLAT_Y + .05);
        else actor.plaque.position.copy(actor.mesh.position).addScaledVector(actorUp, height + .1);
      }
    }
    const toward = state.viewer === 1 ? 1 : -1;
    for (const tag of billboards) {
      if (!tag.userData.selectionTag) continue;
      const p = sitePoint(tag.userData.site as Site);
      if (flat) tag.position.set(p.x, FLAT_Y + .08, p.z - toward * TAG_FLAT_OFFSET);
      else tag.position.set(p.x, .34, p.z + toward * .35);
    }
  }
  const ghostShape=geometry(new THREE.ConeGeometry(.3,.65,5));
  const ghostSurface=new THREE.MeshBasicMaterial({color:'#a9f1ef',transparent:true,opacity:.55});materials.add(ghostSurface);
  function requestDraw() {
    if (disposed || frame || document.hidden) return;
    frame = requestAnimationFrame(now => {
      frame = 0;
      if (disposed) return;
      try {
        const moving = animateFrame?.(now) ?? false;
        const effects = effectsFrame?.(now) ?? false;
        const active = moving || effects;
        orientActors();
        const plaqueDistance = Math.min(1.35,Math.max(.85,camera.position.distanceTo(controls.target)/12));
        const phone=isPhoneLabels(), short=host.clientHeight<=410;
        billboards.forEach(label => {
          label.quaternion.copy(camera.quaternion);
          if (label.userData.plaque) {
            // One shared distance, so own, selected and enemy glyphs are the same size on a given viewport.
            const scale = plaqueDistance * (label.userData.labelScale ?? 1);
            let sx = scale, sy = scale;
            if (phone) {
              sx *= PHONE_LABEL_SCALE_X;
              sy *= short && cameraPreset === 'top' ? 1.68 : PHONE_LABEL_SCALE_Y;
            }
            const parentScale = label.parent && label.parent.scale.x !== 0 ? label.parent.scale.x : 1;
            label.scale.set(sx / parentScale, sy / parentScale, scale / parentScale);
          } else {
            label.getWorldPosition(labelPosition);
            const distance = Math.min(1.35,Math.max(.85,labelPosition.distanceTo(camera.position)/12));
            label.scale.setScalar((label.userData.privacyStable ? 1 : distance) * (label.userData.focusScale ?? 1) * (label.userData.labelScale ?? 1));
          }
        });
        canvas.dataset.cameraPose = camera.position.toArray().join('/') + '/' + controls.target.toArray().join('/');
        renderer.render(scene, camera);
        if (!moving) animateFrame=undefined;
        if (!active) animationStatus(false);
        if (!effects) effectsFrame=undefined;
        if (active) requestDraw();
      } catch { onFailure(); }
    });
  }
  function setCamera(preset: CameraPreset, manual=false) {
    if(manual)lastManual=performance.now();
    // Stop an older battle director from restoring a stale camera after a new selection/reset.
    restoreFocus?.();
    cameraRevision++;
    cameraPreset = preset;
    const distance = preset==='top' ? 0 : fullCameraDistance(camera.aspect);
    const side = state.viewer === 1 ? 1 : -1;
    if (preset === 'top') {
      const frame = topDownFrame(camera.aspect, state.viewer, overlayInset(), !!host.closest('.board-focus'));
      controls.target.set(...frame.target); camera.position.set(...frame.position);
    } else if (preset === 'selected' && (state.interaction.selectedSite || lastFocus)) {
      // The button frames the current selection; once cleared, a resize re-frames the same spot instead of jumping away.
      if (state.interaction.selectedSite) lastFocus = { site: state.interaction.selectedSite, targets: state.interaction.legalTargets, pending: state.interaction.pendingSite };
      const focus = selectionCameraFrame(camera.aspect, state.viewer, lastFocus!.site, lastFocus!.targets, lastFocus!.pending);
      controls.target.set(...focus.target); camera.position.set(...focus.position);
      canvas.dataset.focusSites=focus.sites.join('/');
    } else if (preset === 'front' || preset === 'enemy') {
      const point = { x: 0, z: (preset === 'enemy' ? -side : side) * 2 };
      const near = Math.min(24, Math.max(7, 7 / camera.aspect));
      controls.target.set(point.x, .3, point.z);
      camera.position.set(point.x, near * .78, point.z + (preset === 'enemy' ? -side : side) * near * .7);
    } else {
      const from = preset === 'last' && state.lastMove ? sitePoint(state.lastMove.from) : { x: 0, z: 0 };
      const to = preset === 'last' && state.lastMove ? sitePoint(state.lastMove.to) : from;
      const x = (from.x + to.x) * .25, z = (from.z + to.z) * .25;
      controls.target.set(x, .25, z);
      camera.position.set(x, distance * .86, z + side * distance * .6);
    }
    if(preset!=='selected')delete canvas.dataset.focusSites;
    // Reframing is deliberately immediate: the next tap has a stable target, also with reduced motion.
    canvas.dataset.focusMotion='static';
    controls.update(); canvas.dataset.cameraPreset = preset;
    canvas.dataset.cameraPose = camera.position.toArray().join('/') + '/' + controls.target.toArray().join('/');
    handlers.onCameraChange?.(preset);
    requestDraw();
  }
  function reset() { setCamera(DEFAULT_PLAY_CAMERA,true); }
  /** Share of the canvas height hidden under the stage's top overlays (HQ chips, last-move bar). Not selection-dependent. */
  function overlayInset() {
    const height = host.clientHeight; if (!height) return 0;
    const top = host.getBoundingClientRect().top;
    let bottom = 0;
    host.querySelectorAll<HTMLElement>('.battlefield-hq, .battlefield-last').forEach(element => { const box = element.getBoundingClientRect(); if (box.height) bottom = Math.max(bottom, box.bottom - top); });
    // Rounded so a one-line text change cannot nudge the camera.
    return Math.round(bottom / 8) * 8 / height;
  }
  function resize() {
    if (disposed) return;
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
    // A short phone screen benefits from a legible backing store even on the light preset.
    // Bound the extra pixels and leave large/desktop buffers unchanged.
    const profile = qualityProfile(state.quality??'standard');
    const cap = state.quality==='light' && isPhoneLabels() ? Math.max(1,Math.min(1.5,Math.sqrt(480000/(width*height)))) : profile.pixelRatio;
    const ratio = Math.min(window.devicePixelRatio || 1,cap);
    canvas.dataset.quality=state.quality??'standard';canvas.dataset.pixelRatio=String(ratio);
    const phone = isPhoneLabels();
    canvas.dataset.labelDensity = phone ? 'phone' : 'desktop';
    const size = [width,height,ratio,phone,!!host.closest('.board-focus')].join('/');
    if (size === lastSize) return;
    if (pointerIds.size) {
      for (const id of pointerIds) gesture.cancel(id);
      pointerIds.clear(); scrollTouch=null; cancelDrag();
    }
    const phoneChanged = lastPhoneLabels !== undefined && lastPhoneLabels !== phone;
    lastPhoneLabels = phone; lastSize = size;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); setCamera(cameraPreset);
    if (phoneChanged) rebuild?.();
  }
  function lost(event: Event) { event.preventDefault(); onFailure(); }
  function pick(event: PointerEvent, ground = false) {
    const bounds = canvas.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    raycaster.setFromCamera(new THREE.Vector2((event.clientX - bounds.left) / bounds.width * 2 - 1, -(event.clientY - bounds.top) / bounds.height * 2 + 1), camera);
    const floor=raycaster.intersectObjects(pickables,true)[0];
    if(ground)return floor;
    const hit=raycaster.intersectObjects([...units.children,...overlays.children,...pickables],true).find(value=>(value.object.userData.site||value.object.userData.lane)&&figureHit(value));
    if(hit?.object.userData.lane)return hit;
    if (floor && cameraPreset==='top') return floor;
    // Upright labels can project over a farther cell. A legal floor target wins over that label.
    if(floor&&state.interaction.selectedSite&&state.interaction.legalTargets.includes(floor.object.userData.site as Site))return floor;
    return hit;
  }
  /** A character card only counts where its figure is drawn, so taps reach the cell behind it. */
  function figureHit(value: THREE.Intersection) {
    const sheet = value.object.userData.actorSheet as SpriteSheetKey | undefined; if (!sheet) return true;
    const meta = SPRITE_SHEETS[sheet], local = value.object.worldToLocal(value.point.clone());
    return Math.abs(local.x) <= Math.min(.36, meta.half) * SPRITE_SIZE && local.y >= 0 && local.y <= (meta.foot - meta.top) * SPRITE_SIZE;
  }
  function cancelDrag() {
    pieceDrag = null; dragGhost.clear(); dragLabel.clear();
    canvas.style.cursor='default';
    delete canvas.dataset.dragging; delete canvas.dataset.dragTarget;
    requestDraw();
  }
  function dropTarget(event:PointerEvent) {
    const bounds=canvas.getBoundingClientRect();
    if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)return null;
    const hit=pick(event,true);
    if(hit)return {site:hit.object.userData.site as Site,point:hit.point};
    const point=raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-.07),new THREE.Vector3());
    if(!point)return null;
    const site=snapTarget(point,state.interaction.legalTargets.map(site=>({...sitePoint(site),site,halfWidth:site.startsWith('HQ')?.98:.48})));
    return site?{site,point:new THREE.Vector3(sitePoint(site).x,.07,sitePoint(site).z)}:null;
  }
  function down(event: PointerEvent) {
    if (event.button !== 0) return;
    pointerIds.add(event.pointerId);
    gesture.down(event.pointerId, event.clientX, event.clientY,event.pointerType==='touch'?10:6);
    if (pointerIds.size > 1) { cancelDrag(); scrollTouch=null; return; }
    if (!state.interaction.interactionEnabled || animateFrame || effectsFrame) {
      gesture.cancel(event.pointerId); return;
    }
    const site = pick(event)?.object.userData.site as Site | undefined;
    const own = state.pieces.find(p => p.position === site && p.owner === state.viewer && !p.unknown);
    if (own && state.interaction.interactionEnabled && !animateFrame && !effectsFrame && handlers.onPieceDrop) {
      pieceDrag = { id: event.pointerId, from: own.position, x: event.clientX, y: event.clientY, active: false, moveCount: state.moveCount };
      canvas.setPointerCapture(event.pointerId);
    } else if (event.pointerType === 'touch') {
      scrollTouch = { id: event.pointerId, y: event.clientY };
    }
  }
  function movePointer(event: PointerEvent) {
    gesture.move(event.pointerId, event.clientX, event.clientY);
    if (pieceDrag?.id === event.pointerId) {
      if (!pieceDrag.active && Math.hypot(event.clientX-pieceDrag.x,event.clientY-pieceDrag.y)>(event.pointerType==='touch'?10:6)) {
        pieceDrag.active = true; handlers.onDragStart?.(pieceDrag.from);
        // A lightweight ghost uses only a known own piece's visible material.
        dragGhost.add(new THREE.Mesh(ghostShape,ghostSurface));
        canvas.dataset.dragging = pieceDrag.from;
      }
      if (pieceDrag.active) {
        const hit = dropTarget(event);dragLabel.clear();
        if (hit) { const legal=state.interaction.legalTargets.includes(hit.site),p=legal?sitePoint(hit.site):hit.point;dragGhost.position.set(p.x,.8,p.z);canvas.style.cursor=legal?'copy':'not-allowed';canvas.dataset.dragTarget=legal?hit.site:'禁止';const tag=new THREE.Mesh(dragTagShape,label(legal?'移':'禁止',legal?'#182b2b':'#fff',legal?'#ffe2a1':'#87392b',true));tag.position.set(p.x,.95,p.z);tag.quaternion.copy(camera.quaternion);dragLabel.add(tag); }
        else { dragGhost.position.set(0,-20,0); canvas.style.cursor='not-allowed'; }
        requestDraw();
      }
      return;
    }
    if (scrollTouch?.id === event.pointerId) { if(!canvas.closest('.mobile-battlefield'))window.scrollBy(0, scrollTouch.y - event.clientY); scrollTouch.y=event.clientY; }
    if (!pointerIds.size) {
      const site=pick(event)?.object.userData.site as Site|undefined;
      const own=state.interaction.interactionEnabled && event.pointerType!=='touch' && state.pieces.some(p=>!p.unknown&&p.owner===state.viewer&&p.position===site);
      const next=own?site!:null;
      if(next!==hovered){hovered=next;hover.clear();if(next){const p=sitePoint(next),ring=new THREE.Mesh(hoverRing,hoverSurface);ring.rotation.x=-Math.PI/2;ring.position.set(p.x,.18,p.z);hover.add(ring);canvas.dataset.hoverSite=next;}else delete canvas.dataset.hoverSite;requestDraw();}
      canvas.style.cursor=own?'pointer':'default';
    }
  }
  function cancelPointer(event: PointerEvent) { gesture.cancel(event.pointerId); pointerIds.delete(event.pointerId); scrollTouch=null; cancelDrag(); }
  function lostPointer(event:PointerEvent) {
    if (pointerIds.has(event.pointerId)) cancelPointer(event);
  }
  function leavePointer(){if(pieceDrag?.active)return;hovered=null;hover.clear();delete canvas.dataset.hoverSite;canvas.style.cursor='default';requestDraw();}
  function up(event: PointerEvent) {
    pointerIds.delete(event.pointerId);
    scrollTouch=null;
    const drag = pieceDrag;
    if (drag?.id === event.pointerId) {
      const hit = dropTarget(event); cancelDrag();
      if (drag.active) {
        gesture.cancel(event.pointerId);
        if (state.interaction.interactionEnabled && !animateFrame && !effectsFrame && state.moveCount === drag.moveCount && hit) {
          const to = hit.site;
          const lane = drag.from.startsWith('HQ') && to.startsWith('HQ') && Math.abs(hit.point.x)>.16 ? hit.point.x < 0 ? 'C' : 'D' : undefined;
          handlers.onPieceDrop?.(drag.from, to, lane);
        }
        return;
      }
    }
    if (!gesture.up(event.pointerId, event.clientX, event.clientY) || !state.interaction.interactionEnabled || animateFrame || effectsFrame) return;
    const hit = pick(event);
    if (!hit) return;
    if (hit.object.userData.lane) handlers.onLaneSelect(hit.object.userData.lane as 'C' | 'D');
    else handlers.onSiteSelect(hit.object.userData.site as Site);
  }
  function dispose() {
    if (disposed) return; disposed = true;
    cancelAnimationFrame(frame); cancelAnimationFrame(resizeFrame); observer?.disconnect();
    clearTimeout(idleTimer); idleTimer = 0; document.removeEventListener('visibilitychange', visibility); reducedMotion.removeEventListener?.('change',visibility); actors.length = 0;
    positionMeshes.reset();
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('pointerdown', down, true); canvas.removeEventListener('pointermove', movePointer);
    canvas.removeEventListener('pointerup', up, true); canvas.removeEventListener('pointercancel', cancelPointer, true);
    canvas.removeEventListener('pointerleave',leavePointer);
    canvas.removeEventListener('lostpointercapture',lostPointer);
    controls.removeEventListener('change', requestDraw); controls.dispose();
    geometries.forEach(value => value.dispose()); materials.forEach(value => value.dispose()); textures.forEach(value => value.dispose());
    scene.clear(); labelCache.clear(); backend.dispose(); canvas.remove();
  }
  try {
    const originalSky=chartBackground(textures); scene.background=originalSky;
    const hemi=new THREE.HemisphereLight('#fff6e3', '#446666', 2.05);scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff0d4', 2.1); sun.position.set(-5, 10, 7); scene.add(sun);
    const soil = material('#38281f'), grass = finish(material('#b4c596'),'meadow',textures);
    const alternate = material('#94b19a'); alternate.map=grass.map;
    const path = finish(material('#c1c09b'),'path',textures);
    const wood = finish(material('#ca9559'),'walnut',textures);
    const river = finish(material('#469fae'),'stream',textures);
    const blue = material('#225674'), red = material('#923932');
    const tile = geometry(new THREE.BoxGeometry(0.96, 0.06, 0.96));
    const wideTile = geometry(new THREE.BoxGeometry(1.96, 0.06, 0.96));
    mesh(geometry(new THREE.BoxGeometry(7.3, 0.5, 9.3)), soil, 0, -0.34, 0);
    mesh(geometry(new THREE.BoxGeometry(7.2, 0.1, 9.2)), wood, 0, -0.05, 0);
    const lacquer = material('#35272a'), ink = material('#253e42');
    const inlay=material('#f6c873'); inlay.metalness=.38; inlay.roughness=.32;
    for (const x of [-3.48,3.48]) {
      mesh(geometry(new THREE.BoxGeometry(.04,.04,9.06)),inlay,x,.03,0);
      for (const z of [-4.5,4.5]) mesh(geometry(new THREE.BoxGeometry(.36,.12,.38)),inlay,x,.04,z);
    }
    for (const z of [-4.46,4.46]) mesh(geometry(new THREE.BoxGeometry(7,.04,.04)),inlay,0,.03,z);
    for (const x of [-3.6, 3.6]) mesh(geometry(new THREE.BoxGeometry(.2, .18, 9.4)), lacquer, x, -.04, 0);
    for (const z of [-4.6, 4.6]) mesh(geometry(new THREE.BoxGeometry(7.4, .18, .2)), lacquer, 0, -.04, z);
    for (let row = 0; row <= 8; row++) mesh(geometry(new THREE.BoxGeometry(6.05, .008, .012)), ink, 0, .078, row - 4);
    for (let col = 0; col <= 6; col++) mesh(geometry(new THREE.BoxGeometry(.012, .008, col===3 ? 6 : 8.05)), ink, col - 3, .078, 0);
    // A shallow boundary channel with exactly two crossing bridges.
    mesh(geometry(new THREE.BoxGeometry(7.05, 0.04, 0.36)), river, 0, 0.072, 0);
    for (const site of SITES) {
      const { x, z } = sitePoint(site);
      const ground = mesh(site.startsWith('HQ') ? wideTile : tile, Math.abs(x)===1.5 ? path : (Math.round(x + z) % 2 === 0) ? grass : alternate, x, 0.04, z);
      ground.userData = { site }; pickables.push(ground);
    }
    const bridge = geometry(new THREE.BoxGeometry(0.65, 0.09, 0.56));
    const rail = geometry(new THREE.BoxGeometry(0.045, 0.1, 0.56));
    const bridgeSign = geometry(new THREE.PlaneGeometry(.75,.23));
    for (const crossing of BRIDGES) {
      const { x } = sitePoint(crossing.from);
      mesh(bridge, wood, x, 0.12, 0);
      for (const offset of [-0.31, 0.31]) mesh(rail, inlay, x + offset, 0.2, 0);
      const tag=mesh(bridgeSign,label(crossing.from[0]+' 突破口','#32281d','#ffe3a2',true),x,.26,0);tag.rotation.x=-Math.PI/2;
    }
    // Decorative scenery lives outside the playable board and is never pickable.
    const scenicGroups = new Map<FieldTheme,THREE.Group>();
    const scenicMaps = new Map<FieldTheme,THREE.Texture>();
    const sceneryLoader = new THREE.TextureLoader();
    const stump=geometry(new THREE.CylinderGeometry(.045,.065,.34,7));
    const crown=geometry(new THREE.ConeGeometry(.24,.64,7));
    const stone=geometry(new THREE.BoxGeometry(.38,.35,.34));
    const cap=geometry(new THREE.BoxGeometry(.46,.09,.42));
    const lantern=geometry(new THREE.OctahedronGeometry(.13));
    for (const key of Object.keys(STAGE_DESIGN) as FieldTheme[]) {
      const design=STAGE_DESIGN[key],decor=new THREE.Group();decor.visible=false;scene.add(decor);scenicGroups.set(key,decor);
      const accent=material(design.accent),surface=material(design.decor),trunk=material(design.soil);
      for(const side of [-1,1]) for(const z of [-3.3,-1.7,1.7,3.3]){
        const x=side*3.9;
        if(key==='dawn'){mesh(stump,trunk,x,.04,z,decor);mesh(crown,surface,x,.28,z,decor);}
        else if(key==='storm'){mesh(stone,surface,x,.04,z,decor);mesh(cap,accent,x,.25,z,decor);}
        else {mesh(stump,trunk,x,.07,z,decor);mesh(lantern,accent,x,.28,z,decor);}
      }
      sceneryLoader.load(stageArt(key),texture=>{
        if(disposed){texture.dispose();return;}
        texture.colorSpace=THREE.SRGBColorSpace;texture.minFilter=THREE.LinearFilter;texture.magFilter=THREE.LinearFilter;
        textures.add(texture);scenicMaps.set(key,texture);
        if((state.theme??'dawn')===key){scene.background=texture;requestDraw();}
      },undefined,()=>{/* Palette-only fallback. */});
    }
    function applyStage(key:FieldTheme){
      const d=STAGE_DESIGN[key];grass.color.set(d.grass);alternate.color.set(d.alternate);path.color.set(d.path);river.color.set(d.river);soil.color.set(d.soil);lacquer.color.set(d.frame);
      sun.color.set(d.sun);hemi.color.set(d.hemi);scene.background=scenicMaps.get(key)??(key==='dawn'?originalSky:new THREE.Color(d.sky));
      for(const [name,group] of scenicGroups)group.visible=name===key;
      canvas.dataset.fieldTheme=key;
    }
    const face = geometry(new THREE.PlaneGeometry(0.8, 0.29));
    const orderTag = geometry(new THREE.PlaneGeometry(.33,.33));
    const geometryTag = geometry(new THREE.PlaneGeometry(.45,.19));
    const focusTag = geometry(new THREE.PlaneGeometry(.72,.25));
    const body = geometry(new THREE.CylinderGeometry(.13, .19, .27, 6));
    const headShape = geometry(new THREE.IcosahedronGeometry(.13, 0));
    const helmet = geometry(new THREE.CylinderGeometry(.17, .18, .1, 6));
    const limb = geometry(new THREE.BoxGeometry(.09, .19, .1));
    const insignia = geometry(new THREE.BoxGeometry(.09, .055, .045));
    const equipment = geometry(new THREE.BoxGeometry(.34, .08, .12));
    const skin = material('#d9c8a7'), dark = material('#273a40'), brass = material('#d8b85e');
    const shape = new THREE.Shape(); shape.moveTo(-.36, -.36); shape.lineTo(.36, -.36); shape.lineTo(.39, .16); shape.lineTo(0, .49); shape.lineTo(-.39, .16); shape.closePath();
    const badge = geometry(new THREE.ExtrudeGeometry(shape, { depth: .14, bevelEnabled: true, bevelThickness: .025, bevelSize: .025, bevelSegments: 2 })); badge.rotateX(-Math.PI / 2);
    const enamel = [material('#3b4750'), material('#32617a'),material('#73818e'),material('#ae7336')];
    const enemyBase = material('#432837');
    const pedestal=geometry(new THREE.CylinderGeometry(.39,.43,.085,8));
    const pedestalBlue=material('#647e93'),pedestalRed=material('#91636a');pedestalBlue.metalness=.42;pedestalRed.metalness=.42;
    const shadowShape=geometry(new THREE.PlaneGeometry(1,.95));
    const shadow=finish(material('#07172a'),'felt',textures);
    shadow.transparent=true; shadow.depthWrite=false; shadow.opacity=.85;
    const baseName = geometry(new THREE.PlaneGeometry(.54, .18));
    const armor = geometry(new THREE.BoxGeometry(.4, .33, .24));
    const tool = geometry(new THREE.BoxGeometry(.05, .38, .05));
    const horse = geometry(new THREE.BoxGeometry(.32, .22, .48));
    const cloak = geometry(new THREE.ConeGeometry(.23, .35, 5));
    const pole = geometry(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 5));
    const silver=material('#d4e0df'),pale=material('#9bcdd4'),olive=material('#647550'),amber=material('#e5b54a'),violet=material('#575177');
    const fuselage=geometry(new THREE.ConeGeometry(.12,.6,6));
    const propeller=geometry(new THREE.BoxGeometry(.08,.4,.035));
    const track=geometry(new THREE.BoxGeometry(.13,.2,.65));
    const shovel=geometry(new THREE.BoxGeometry(.15,.14,.05));
    const flagCloth=geometry(new THREE.BoxGeometry(.45,.28,.035));
    const mineDevice=geometry(new THREE.CylinderGeometry(.27,.32,.2,8));
    const rankBases = [geometry(new THREE.BoxGeometry(.65,.06,.65)), geometry(new THREE.CylinderGeometry(.36,.36,.06,16)), geometry(new THREE.CylinderGeometry(.39,.39,.08,6))];
    const rankPip = geometry(new THREE.IcosahedronGeometry(.075,0));
    const regaliaShapes={box:geometry(new THREE.BoxGeometry(1,1,1)),cylinder:geometry(new THREE.CylinderGeometry(.5,.5,1,6)),cone:geometry(new THREE.ConeGeometry(.5,1,6))};
    const curtain = geometry(new THREE.BoxGeometry(1.85, 0.5, 0.04));
    const ownerRing = geometry(new THREE.TorusGeometry(.4, .03, 4, 28));
    const ownTrim = material('#62caf8'), enemyTrim = material('#f18962');
    function addActor(piece: BattlefieldPiece, x: number, z: number, group: THREE.Object3D) {
      const sheet = spriteSheet(piece), phase = spritePhase(piece, state.viewer);
      const index = !reducedMotion.matches && loadedSheets.has(sheet) ? spriteFrame(sheet, performance.now() - idleStart + phase) : 0;
      const sprite = mesh(planes.take(sheet, index), sheetMaterial(sheet), x, SPRITE_BASE, z, group);
      sprite.userData = { site: piece.position, actorSheet: sheet }; sprite.renderOrder = 2;
      const actor: Actor = { mesh: sprite, sheet, phase, index, home: new THREE.Vector3(x, SPRITE_BASE, z) }; actors.push(actor); return actor;
    }
    for (const owner of [1, 2] as const) {
      const z = owner === 1 ? 4.1 : -4.1, surface = owner === state.viewer ? blue : red;
      const banner = mesh(curtain, surface, 0, 0.38, z);
      for (const x of [-0.94, 0.94]) mesh(pole, wood, x, 0.45, z);
      const sign = mesh(geometry(new THREE.PlaneGeometry(1.45, 0.3)), label(owner === state.viewer ? '自軍本陣' : '敵軍本陣', '#ece4cd', owner === state.viewer ? '#375f78' : '#86534b', true), 0, 0.64, z + (owner === 1 ? -0.03 : 0.03));
      sign.rotation.y = owner === 1 ? Math.PI : 0;
      hqSigns.push({ owner, sign, curtain: banner });
    }
    // Fixed scenery independent of every piece and its type.
    const trunk = geometry(new THREE.CylinderGeometry(0.035, 0.05, 0.4, 5));
    const foliage = geometry(new THREE.ConeGeometry(0.26, 0.75, 5));
    const leaves = material('#425d4b');
    for (const x of [-3.35, 3.35]) for (const z of [-3.6, -2.1, 2.1, 3.6]) {
      mesh(trunk, wood, x, 0.15, z); mesh(foliage, leaves, x, 0.6, z);
    }
    const marker = geometry(new THREE.PlaneGeometry(0.38, 0.38));
    for (let col = 0; col < 6; col++) {
      const tag = mesh(marker, label('ABCDEF'[col], '#eee5c9', '#786247'), col - 2.5, 0.012, 4.43); tag.rotation.x = -Math.PI / 2;
    }
    for (let row = 1; row <= 8; row++) {
      const tag = mesh(marker, label(String(row), '#eee5c9', '#786247'), -3.25, 0.012, 4.5 - row); tag.rotation.x = -Math.PI / 2;
    }
    const arrowMaterial = material('#e9c977');
    const arrowShaft = geometry(new THREE.CylinderGeometry(0.026, 0.026, 1, 6));
    const arrowHead = geometry(new THREE.ConeGeometry(0.12, 0.28, 6));
    const gold = material('#ffdc51'), selectedMaterial = material('#41f7fa'), pendingMaterial = material('#ff8d30');
    for(const m of [gold,selectedMaterial,pendingMaterial]) m.emissive.copy(m.color).multiplyScalar(.43);
    const pendingFill = new THREE.MeshBasicMaterial({color:'#ffae59',transparent:true,opacity:.3,depthWrite:false});materials.add(pendingFill);
    const selectionFill = new THREE.MeshBasicMaterial({color:'#65d6df',transparent:true,opacity:.18,depthWrite:false});materials.add(selectionFill);
    const selectionPad = geometry(new THREE.BoxGeometry(.94,.012,.94));
    const wideSelectionPad = geometry(new THREE.BoxGeometry(1.94,.012,.94));
    const pendingEdge = geometry(new THREE.BoxGeometry(1,.045,.065));
    const ring = geometry(new THREE.TorusGeometry(0.44, 0.035, 4, 24));
    const wideRing = geometry(new THREE.TorusGeometry(0.7, 0.035, 4, 24));
    const pathShape = geometry(new THREE.BoxGeometry(0.12, 0.04, 6));
    const scan = new THREE.MeshBasicMaterial({color:'#bce8ef',transparent:true,opacity:.6}); materials.add(scan);
    scene.add(fxGroup);
    let impact: ReturnType<typeof impactKit> | undefined;
    const light = new THREE.PointLight('#ffeeab', 0, 3.6, 2);
    scene.add(units, overlays, light);
    function update(next: BattlefieldViewState) {
      if (disposed) return;
      if (next.theme!==state.theme || !hasUpdated) applyStage(next.theme??'dawn');
      const previous = state;
      const previousCameraState = hasUpdated ? previous : null;
      hasUpdated = true;
      const transition = next.moveCount === previous.moveCount + 1 && next.lastMove ? next.lastMove : null;
      const movingPiece = transition ? previous.pieces.find(piece => piece.position === transition.from) : undefined;
      if (busy) skip();
      const defender = transition && next.battleOutcome ? previous.pieces.find(p => p.position === transition.to) : undefined;
      const animated = !reducedMotion.matches && !document.hidden && next.battlePace !== 0;
      const cue = transition && animated && movingPiece && defender && next.battleOutcome
        ? duel(movingPiece, defender, next.battleOutcome, next.finished || transition.to.startsWith('HQ')) : null;
      animateFrame = undefined;hover.clear();hovered=null;delete canvas.dataset.hoverSite;
      state = next; units.clear(); overlays.clear(); billboards.length = 0; actors.length = 0;
      positionMeshes.reset();
      planes.reset();
      populating = true;
      winningLight.intensity=next.freshVictory?16:0;
      if(next.freshVictory&&next.lastMove){const p=sitePoint(next.lastMove.to);winningLight.position.set(p.x,7,p.z+2);winningLight.target.position.set(p.x,.2,p.z);}else delete canvas.dataset.ceremony;
      const showSprites=spritesEnabled&&next.piecePresentation!=='sculpted';
      canvas.dataset.characters=showSprites?'anime-board-v1':'models';
      canvas.dataset.overlay=String(!!state.overlay);
      if(previous.quality!==next.quality){lastSize='';resize();}
      if (pieceDrag && (next.moveCount !== pieceDrag.moveCount || !next.interaction.interactionEnabled)) cancelDrag();
      // Selection, hover, pending confirmation and drags never move the camera. Only "follow the last move" tracks new moves.
      if(cameraPreset==='last'&&previousCameraState&&(next.moveCount!==previous.moveCount||next.lastMove?.to!==previous.lastMove?.to))setCamera('last');
      else if(previousCameraState&&previous.viewer!==next.viewer)setCamera(cameraPreset);
      for (const hq of hqSigns) {
        const own = hq.owner === state.viewer;
        hq.curtain.material = own ? blue : red;
        hq.sign.material = label(own ? '自軍本陣' : '敵軍本陣', '#ece4cd', own ? '#375f78' : '#86534b', true);
      }
      const moving = new THREE.Group();
      const guard = new THREE.Group();
      // Hold both visible participants until contact, even if neither survives.
      // Use the terminal view for a survivor: the last opposing piece must
      // not remain cloaked after disclosure. The cue still uses the prior view.
      const survivor = cue && next.finished && transition ? next.pieces.find(p => p.position === transition.to) : undefined;
      const guardPiece = survivor && survivor.owner === defender?.owner ? survivor : defender;
      const cast = cue && transition && movingPiece && guardPiece
        ? [...state.pieces.filter(p => p.position !== transition.to),
          survivor && survivor.owner === movingPiece.owner ? survivor : {...movingPiece, position:transition.to}, guardPiece]
        : state.pieces;
      for (const piece of cast) {
        const { x, z } = sitePoint(piece.position), own = piece.owner === state.viewer;
        const parent = cue && piece === guardPiece ? guard :
          transition && movingPiece && piece.position === transition.to && piece.owner === movingPiece.owner ? moving : units;
        const group = new THREE.Group(); parent.add(group);
        const selectedPiece = own && piece.position === state.interaction.selectedSite;
        if(selectedPiece){
          // Actual silhouette magnification, anchored to the selected cell, not just a larger outline.
          const scale=SELECTED_PIECE_SCALE;group.scale.setScalar(scale);group.position.set(x*(1-scale),0,z*(1-scale));
        }
        const style = identity(piece);
        const {height:stature,family} = officerLook(style.rank);
        const base = mesh(badge, own ? enamel[family] : enemyBase, x, .092, z, group);
        const plinth=mesh(pedestal,own?pedestalBlue:pedestalRed,x,.075,z,group);plinth.userData={site:piece.position};
        base.rotation.y = piece.owner === 1 ? 0 : Math.PI; base.userData = { site: piece.position };
        const uniform = own ? blue : red;
        const part = (shape: THREE.BufferGeometry, surface: THREE.Material, dx: number, y: number, dz = 0) => {
          const object = mesh(shape, surface, x + dx, .2 + (y-.2)*stature, z + dz, group);
          object.userData = { site: piece.position }; return object;
        };
        let actor: Actor | undefined;
        if (showSprites) {
          // Own blue / enemy red trim keeps sides readable; unrevealed enemies all share one sprite.
          const trim = mesh(ownerRing, own ? ownTrim : enemyTrim, x, .245, z, group); trim.rotation.x = -Math.PI / 2; trim.userData = { site: piece.position };
          actor = addActor(piece, x, z, group);
        } else {
          if (piece.unknown || !['mine','aircraft','tank','flag'].includes(piece.type)) {
            part(body, uniform, 0, .4);
            part(armor,uniform,0,.43,.02).scale.set(.72,.65,.65);
            part(insignia,brass,0,.49,.13);
            part(headShape, skin, 0, .63);
            part(helmet, uniform, 0, .74);
            for (const side of [-1, 1]) {
              part(limb, dark, side * .09, .23);
              const arm = part(limb, uniform, side * .21, .42); arm.rotation.z = side * .2;
            }
          }
          // Only the allowlisted visible type can affect geometry. Unknown enemies share every part.
          if (!piece.unknown) {
            if (style.rank) {
              const family = Math.ceil(style.rank / 3), tier = (style.rank - 1) % 3 + 1;
              const accent = family === 3 ? brass : family === 2 ? silver : pale;
              part(rankBases[family-1],accent,0,.24);
              // Large, non-text insignia repeat the 3/2/1 tier on the base and helmet.
              for(let i=0;i<tier;i++) part(rankPip,accent,(i-(tier-1)/2)*.18,.3,.3);
              const colors={gold:brass,silver,pale,uniform,dark};
              addOfficerRegalia(style.rank,(shape,color,dx,y,dz,sx,sy,sz,rz=0)=>{const o=part(regaliaShapes[shape],colors[color],dx,y,dz);o.scale.set(sx,sy*stature,sz);o.rotation.z=rz;});
            } else if (piece.type === 'aircraft') {
              part(fuselage, silver, 0, .56).rotation.x=Math.PI/2;
              part(headShape,pale,0,.68,-.06).scale.set(.65,.5,1.1);
              part(equipment,silver,0,.6).scale.set(2.65,1,2.3);
              part(headShape,uniform,0,.67).scale.set(.8,.65,1.2);
              part(equipment,brass,0,.78,-.23).scale.set(.8,2,1);
              part(propeller,dark,0,.61,.27);
              part(equipment,uniform,0,.56,-.28).scale.set(1.7,.6,1.3);
            } else if (piece.type === 'tank') {
              part(armor, olive, 0, .35).scale.set(1.5,1,2);
              for(const side of [-1,1]) {part(track,dark,side*.28,.27);for(const offset of [-.21,0,.21])part(headShape,silver,side*.35,.25,offset).scale.set(.44,.62,.62);}
              part(helmet,olive,0,.62).scale.set(1.3,1.5,1.3);
              const barrel=part(tool,brass,0,.61,.25);barrel.rotation.x=Math.PI/2;barrel.scale.y=1.3;
            } else if (piece.type === 'engineer') {
              part(helmet,amber,0,.77).scale.set(1.5,1.8,1.5);
              part(armor,wood,0,.39,-.16).scale.set(.9,.9,.65);
              part(tool,silver,.27,.46).rotation.z=-.35;part(equipment,silver,.33,.67).scale.set(.9,1.6,1);
              part(tool,wood,-.27,.45).rotation.z=.3;part(shovel,silver,-.33,.25);
            } else if (piece.type === 'cavalry') {
              part(horse,wood,0,.38).scale.set(1.2,1.2,1.3);
              for(const dx of [-.14,.14])for(const dz of [-.2,.2])part(limb,dark,dx,.2,dz).scale.y=1.5;
              part(cloak,wood,0,.59,.23).scale.set(.55,1.1,.75);part(headShape,wood,0,.79,.25).scale.set(.85,1,1.5);
              part(tool,brass,-.28,.66).scale.y=1.7;
            } else if (piece.type === 'spy') {
              part(cloak,violet,0,.4).scale.set(1.6,2,1.3);part(cloak,dark,0,.77).scale.set(1.1,1.2,1.1);
              part(insignia,silver,0,.64,.14).scale.x=2.1;
            } else if (piece.type === 'flag') {
              part(pole,wood,-.2,.67).scale.y=1.3;
              part(flagCloth,brass,.02,.94).scale.set(1.4,1.15,1);part(insignia,uniform,.02,.94,.03).scale.set(3,3,1);
            } else if (piece.type === 'mine') {
              // A device silhouette, rather than another standing infantryman.
              part(mineDevice,dark,0,.31);for(let i=0;i<6;i++){const angle=i/6*Math.PI*2;part(insignia,amber,Math.cos(angle)*.22,.36,Math.sin(angle)*.22).scale.y=2;}
            }
          }
        }
        const text = piece.unknown ? piece.position.startsWith('HQ') ? '敵駒' : '?' : PIECES[piece.type].label;
        if(showSprites) {
          const pool=mesh(shadowShape,shadow,x+.02,.098,z+.03,group);
          pool.rotation.x=-Math.PI/2;
        } else {
          const engraving = mesh(baseName, label(text, '#2b251d', '#c8a779', true), x, .223, z + .22, group); engraving.rotation.x = -Math.PI / 2; engraving.userData = { site: piece.position };
        }
        const phone = isPhoneLabels();
        const plateWidth = plaqueWidthFor(text, piece.unknown);
        const plaque = mesh(plaqueFace(plateWidth), label(text, own ? '#071d2b' : '#fffdf0', own ? (phone ? '#fffefa' : ['#fffbeb','#e0f6ff','#f5f5f6','#ffe591'][family]) : '#772628', true, true, plateWidth, style.rank), x, Math.max(1.14,1.2*stature), z, group);
        plaque.renderOrder=8;
        plaque.userData = { site: piece.position, plaque: true, plaqueWidth: plateWidth, ...(piece.unknown ? {privacyStable:true} : {}) }; billboards.push(plaque);
        if (actor) { actor.plaque = plaque; plaque.userData.labelScale = SPRITE_LABEL_SCALE; }
      }
      units.add(moving, guard);
      if (transition && movingPiece && animated) {
        const profile = travelProfile(motionProfile(movingPiece));
        const from = sitePoint(transition.from), to = sitePoint(transition.to);
        const travellers = actors.filter(actor => actor.mesh.parent?.parent === moving);
        const speed = next.battlePace || 1;
        const timing = battleClock(!!cue?.critical, speed);
        const travelMs = cue ? timing.contact : (next.freshVictory ? 1200 : profile.duration) / speed;
        const screenRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        const direction = new THREE.Vector3(to.x-from.x,0,to.z-from.z);
        const side = Math.sign(screenRight.dot(direction)) || 1;
        const distance = direction.length();
        direction.normalize();
        const start = performance.now();
        const placeUnit = (piece: THREE.Group, offset: number, height: number, scale: number, sway = 0) => {
          piece.scale.setScalar(scale);
          piece.position.set(to.x*(1-scale)+direction.x*offset+direction.z*sway, height,
            to.z*(1-scale)+direction.z*offset-direction.x*sway);
        };
        const laneOffset = (progress: number) => transition.lane ?
          (transition.lane==='C'?-.5:.5)*smooth(progress*6)*smooth((1-progress)*6) : 0;
        if (next.freshVictory) { canvas.dataset.ceremony='decisive-replay'; setCamera('last'); }
        if (cue) {
          const spot = new THREE.Vector3(to.x,.16,to.z);
          impact ??= impactKit(geometries, materials);
          const show = impact.begin(fxGroup, cue, state.quality ?? 'standard', spot, direction);
          light.color.set(cue.color);
          light.position.set(to.x,1.12,to.z);
          canvas.dataset.battleEffect = cue.outcome;
          canvas.dataset.motif = cue.motif;
          handlers.onDuelChange?.(cue);
          const origin = camera.position.clone(), aim = controls.target.clone(), revision = cameraRevision;
          const focus = allowBattleCamera(false, start-lastManual);
          const vertical = cameraPreset === 'top';
          const close = new THREE.Vector3(to.x,vertical ? 4.6 : 3.7,to.z+(state.viewer===1?1:-1)*(vertical?.001:3));
          const focusAt = new THREE.Vector3(to.x,.3,to.z);
          canvas.dataset.cameraDirector = focus ? 'focus' : 'manual';
          restoreFocus = () => {
            if (focus && revision === cameraRevision) {
              camera.position.copy(origin); controls.target.copy(aim); controls.update();
            }
            restoreFocus = undefined;
          };
          let resolved = false, reported = false;
          const clear = () => {
            if (resolved) return;
            resolved = true;
            restoreFocus?.();
            fxGroup.clear(); light.intensity = 0;
            delete canvas.dataset.battleEffect; delete canvas.dataset.battlePhase; delete canvas.dataset.motif;
            handlers.onDuelChange?.(null);
            const removed = cue.outcome === 'ATTACKER' ? [guard] : cue.outcome === 'DEFENDER' ? [moving] : [moving,guard];
            for (const group of removed) group.removeFromParent();
            for (let i = actors.length - 1; i >= 0; --i) {
              if (removed.some(group => actors[i].mesh.parent?.parent === group)) actors.splice(i, 1);
            }
            for (let i = billboards.length - 1; i >= 0; --i) {
              if (removed.some(group => billboards[i].parent?.parent === group)) billboards.splice(i, 1);
            }
            for (const group of [moving,guard]) {
              group.position.set(0,0,0); group.scale.setScalar(1);
              group.traverse(o => { if (o.userData.plaque) o.visible = true; });
            }
            overlays.visible = true;
          };
          overlays.visible = false;
          for (const group of [moving,guard]) group.traverse(o => { if (o.userData.plaque) o.visible = false; });
          effectsFrame = now => {
            const elapsed = Math.max(0,now-start);
            if (elapsed >= timing.end) { clear(); return false; }
            const march = clamp(elapsed/timing.contact);
            const clash = clamp((elapsed-timing.contact)/(timing.resolve-timing.contact));
            const exit = smooth((elapsed-timing.resolve)/(timing.end-timing.resolve));
            if (!reported && clash >= .2) { reported = true; handlers.onContact?.(); }
            canvas.dataset.battlePhase = march<1 ? 'approach' : clash<1 ? 'contact' : 'resolution';
            const {along,lift,sway} = approach(cue.attacker, march);
            const recoil = .105*Math.sin(clash*Math.PI);
            const offset = -distance*(1-along) - .31*along*(1-exit) - recoil;
            const fade = smooth((clash-.53)*1.67+exit);
            // Respect the selected public C/D flight path over the two HQs.
            placeUnit(moving,offset,lift,cue.outcome==='ATTACKER'?1:1-fade,sway);
            moving.position.x += laneOffset(along);
            placeUnit(guard,.28*along*(1-exit)+recoil,0,cue.outcome==='DEFENDER'?1:1-fade);
            show(offset,lift,march,clash,exit);
            light.intensity = (cue.critical ? 6 : 3)*Math.sin(Math.PI*clamp(clash*1.75));
            if (focus && revision === cameraRevision) {
              const zoom = (cue.critical ? .85 : .75)*smooth(march)*(1-exit);
              camera.position.copy(origin).lerp(close,zoom);
              controls.target.copy(aim).lerp(focusAt,zoom);
              controls.update();
            }
            return true;
          };
          effectsFrame(start);
        }
        animateFrame = now => {
          const progress = clamp((now-start)/travelMs);
          const pose = travelPose(profile, progress);
          if (!cue) moving.position.set((from.x-to.x)*(1-pose.travel)+laneOffset(pose.travel),pose.hop,(from.z-to.z)*(1-pose.travel));
          const lean = cue ? approach(cue.attacker,progress).lean : pose.lean;
          for (const actor of travellers) {
            actor.mesh.userData.inFlight = progress < 1;
            actor.mesh.userData.lean = -side*lean;
            actor.mesh.userData.squash = pose.squash;
          }
          canvas.dataset.moveProgress = progress.toFixed(2);
          if (progress === 1) delete canvas.dataset.moveProgress;
          return progress < 1;
        };
        animateFrame(start);
        skip = () => {
          if (!animateFrame && !effectsFrame) return;
          animateFrame?.(Infinity); effectsFrame?.(Infinity);
          animateFrame = undefined; effectsFrame = undefined;
          animationStatus(false); requestDraw();
        };
      }
      animationStatus(!!animateFrame || !!effectsFrame);
      const interaction = state.interaction;
      canvas.dataset.selectedSite=interaction.selectedSite??'';
      canvas.dataset.pendingSite=interaction.pendingSite??'';
      canvas.dataset.legalTargets=[...new Set(interaction.legalTargets)].join('/');
      canvas.dataset.selectedPieceScale=interaction.selectedSite?String(SELECTED_PIECE_SCALE):'1';
      if (!state.phase && !state.finished) for (const {site,symbol} of state.marks ?? []) {
        if (site === interaction.pendingSite || site === interaction.selectedSite) continue;
        const p=sitePoint(site);
        const hand=symbol==='★'||symbol==='筆';
        const paint=hand ? '#825100' : symbol==='危' ? '#a71f19' : symbol==='警' ? '#274370' : '#136452';
        const tag=mesh(orderTag,label(symbol,'#fff9e7',paint,true,true,PLAQUE_HEIGHT),p.x+(hand?-.25:.25),.37,p.z-.15,overlays);
        tag.userData={site, privacyStable:true, labelScale:isPhoneLabels()?1.08:1}; tag.renderOrder=9;
        billboards.push(tag);
      }
      if(state.overlay){
        for(const site of approachingEnemies(state)){
          const p=sitePoint(site),mark=mesh(wideRing,pendingMaterial,p.x,.19,p.z,overlays);mark.rotation.x=-Math.PI/2;
          const tag=mesh(geometryTag,label('接近','#fff','#87392b',true),p.x,.9,p.z,overlays);billboards.push(tag);
        }
        for(const crossing of BRIDGES){const p=sitePoint(crossing.from),tag=mesh(geometryTag,label('突破','#25241f','#ffe18a',true),p.x,.45,0,overlays);billboards.push(tag);}
      }
      if(interaction.selectedSite&&state.phase!=='setup')for(const site of new Set(interaction.legalTargets)){
        const a=sitePoint(interaction.selectedSite),b=sitePoint(site),direction=new THREE.Vector3(b.x-a.x,0,b.z-a.z);
        const line=mesh(arrowShaft,scan,(a.x+b.x)/2,.16,(a.z+b.z)/2,overlays);line.scale.set(.4,direction.length(),.4);line.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
      }
      canvas.dataset.analysisCount=String(state.analysis?.hypotheses.length??0);
      if(state.analysis) {
        for(const hypothesis of state.analysis.hypotheses) {
          const p=sitePoint(hypothesis.position), mark=mesh(ring,scan,p.x,.25,p.z,overlays);
          mark.rotation.x=-Math.PI/2; mark.scale.setScalar(hypothesis.count<=3?1.13:.9); mark.userData={site:hypothesis.position};
        }
        for(const route of state.analysis.routes) {
          const a=sitePoint(route.from),b=sitePoint(route.to),direction=new THREE.Vector3(b.x-a.x,0,b.z-a.z);
          const line=mesh(arrowShaft,scan,(a.x+b.x)/2,.3,(a.z+b.z)/2,overlays); line.scale.y=direction.length();line.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
        }
      }
      for (const site of new Set([...interaction.legalTargets, ...(interaction.selectedSite ? [interaction.selectedSite] : []), ...(interaction.pendingSite ? [interaction.pendingSite] : [])])) {
        const { x, z } = sitePoint(site);
        const presentation=selectionMarker(site,interaction,state.phase==='setup');
        const pending=presentation.kind==='pending',selected=presentation.kind==='selected';
        if(pending||selected){
          const pad=mesh(site.startsWith('HQ')?wideSelectionPad:selectionPad,pending?pendingFill:selectionFill,x,.085,z,overlays);pad.userData={site};
        }
        if(presentation.shape==='square'){
          // A filled square and four heavy edges stay distinct from every hollow legal circle.
          const width=site.startsWith('HQ')?1.86:.88;
          for(const side of [-1,1]){
            const horizontal=mesh(pendingEdge,pendingMaterial,x,.16,z+side*.44,overlays);horizontal.scale.x=width;horizontal.userData={site};
            const vertical=mesh(pendingEdge,pendingMaterial,x+side*width/2,.16,z,overlays);vertical.rotation.y=Math.PI/2;vertical.scale.x=.94;vertical.userData={site};
          }
        }else{
          const mark=mesh(site.startsWith('HQ')?wideRing:ring,selected?selectedMaterial:gold,x,.13,z,overlays);
          mark.rotation.x=-Math.PI/2;mark.userData={site};if(selected)mark.scale.setScalar(1.16);
        }
        const tag=mesh(pending||selected?focusTag:geometryTag,label(presentation.text,'#29261d',pending?'#ffd58d':selected?'#adf5f0':'#ffe18a',true,true),x,.34,z+(state.viewer===1?.35:-.35),overlays);
        tag.userData={site,selectionTag:true};tag.renderOrder=6;billboards.push(tag);
      }
      if(interaction.selectedSite&&interaction.pendingSite){const a=sitePoint(interaction.selectedSite),b=sitePoint(interaction.pendingSite),dir=new THREE.Vector3(b.x-a.x,0,b.z-a.z);const shaft=mesh(arrowShaft,pendingMaterial,(a.x+b.x)/2,.25,(a.z+b.z)/2,overlays);shaft.scale.y=dir.length();shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());const head=mesh(arrowHead,pendingMaterial,b.x,.25,b.z,overlays);head.quaternion.copy(shaft.quaternion);}
      for (const lane of interaction.laneCandidates) {
        const path = mesh(pathShape, lane === interaction.selectedLane ? pendingMaterial : gold, lane === 'C' ? -0.5 : 0.5, 0.72, 0, overlays);
        path.userData = { lane };
        const tag=mesh(geometryTag,label(lane+'列','#25241f','#ffe18a',true),lane==='C'?-.5:.5,.82,0,overlays);tag.userData={lane};billboards.push(tag);
      }
      if (state.battleSite) {
        const point = sitePoint(state.battleSite);
        const mark = mesh(wideRing, pendingMaterial, point.x, .16, point.z, overlays);
        mark.rotation.x = -Math.PI / 2;
        const sign = mesh(face, label('戦', '#fff3df', '#87392b', true), point.x + .3, .4, point.z, overlays);
        billboards.push(sign);
      }
      if (state.lastMove) {
        const from = sitePoint(state.lastMove.from), to = sitePoint(state.lastMove.to);
        const direction = new THREE.Vector3(to.x - from.x, 0, to.z - from.z), length = direction.length(); direction.normalize();
        const shaft = mesh(arrowShaft, arrowMaterial, (from.x + to.x) / 2, 0.65, (from.z + to.z) / 2, overlays);
        shaft.scale.y = length; shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        const head = mesh(arrowHead, arrowMaterial, to.x, 0.65, to.z, overlays); head.quaternion.copy(shaft.quaternion);
        for (const [point, text] of [[from, '発'], [to, '着']] as const) {
          const mark = mesh(ring, arrowMaterial, point.x, .15, point.z, overlays); mark.rotation.x = -Math.PI / 2;
          const tag = mesh(geometryTag, label(text, '#272b29', '#f7d57a', true), point.x, .38, point.z - .3, overlays);
          tag.renderOrder=4; billboards.push(tag);
        }
        canvas.dataset.lastMove = `${state.lastMove.from}/${state.lastMove.to}`;
      } else {
        delete canvas.dataset.lastMove;
      }
      canvas.dataset.sprites = spritesEnabled ? 'anime-board-v1' : 'off';
      populating = false;
      requestDraw(); scheduleIdle();
    }
    canvas.setAttribute('aria-label', '操作可能な三次元戦場'); canvas.setAttribute('role', 'img');
    host.append(canvas); canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('pointerdown', down, true); canvas.addEventListener('pointermove', movePointer);
    canvas.addEventListener('pointerup', up, true); canvas.addEventListener('pointercancel', cancelPointer, true);
    canvas.addEventListener('pointerleave',leavePointer);
    canvas.addEventListener('lostpointercapture',lostPointer);
    canvas.style.touchAction = 'none'; // Own-piece touch drag stays captured; blank-area touch scrolls the page.
    controls.addEventListener('change', requestDraw);
    document.addEventListener('visibilitychange', visibility); reducedMotion.addEventListener?.('change',visibility);
    // Do not mutate canvas dimensions inside a ResizeObserver delivery cycle.
    observer = new ResizeObserver(() => {
      if (!disposed && !resizeFrame) resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; resize(); });
    }); observer.observe(host);
    rebuild = () => update(state);
    update(initial); resize();
    return { backend: backend.kind, update: next => { if (next !== state) update(next); }, reset, skip:()=>skip(), setCamera:preset=>setCamera(preset,true), dispose,
      capture:async()=>{if(disposed)throw new Error('戦場は閉じられています');if(backend.kind==='webgpu'&&renderer.renderAsync)await renderer.renderAsync(scene,camera);else renderer.render(scene,camera);const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;const context=copy.getContext('2d');if(!context)throw new Error('画像を作成できません');context.drawImage(canvas,0,0);return copy;} };
  } catch (error) { dispose(); throw error; }
}

