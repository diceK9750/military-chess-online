import { PerspectiveCamera, Vector3 } from 'three';
import type { CinemaPose, CinemaShot } from './cinemaDirector';

/**
 * Broadcast-style camera language for the finished-game chronicle.
 * Pure functions only: the renderer samples them inside its existing animation frames.
 * Every pose keeps the recorded origin/destination readable; nothing here reads rules or hidden state.
 */
export type Vec3 = readonly [number, number, number];
export interface TvPoint { readonly x: number; readonly z: number }
export interface TvMovePlan { readonly from: TvPoint; readonly to: TvPoint; readonly battle: boolean; readonly decisive: boolean; readonly aspect: number }

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const tvEase = (t: number) => { const p = clamp(t); return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };
const smooth = (t: number) => { const p = clamp(t); return p * p * (3 - 2 * p); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Narrow portrait stages need the camera further back to keep both ends of a move in frame. */
export function tvAspectFactor(aspect: number) { const a = Math.max(.3, aspect || 1); return a >= 1.25 ? 1 : Math.pow(1.25 / a, .85); }

/** Camera bearing: beside the route on the outer flank, biased toward the player's own (+z) side. */
export function tvBearing(plan: Pick<TvMovePlan, 'from' | 'to'>): TvPoint {
  const dx = plan.to.x - plan.from.x, dz = plan.to.z - plan.from.z, length = Math.hypot(dx, dz) || 1;
  let px = -dz / length, pz = dx / length;
  const midX = (plan.from.x + plan.to.x) / 2;
  if (Math.abs(px) > .2 ? Math.sign(px) !== (Math.sign(midX) || 1) : pz < 0) { px = -px; pz = -pz; }
  // Mostly from the player's side: the flanks are lined with hills and trees that would block a low lens.
  const bx = px * .5, bz = pz * .5 + .86, b = Math.hypot(bx, bz) || 1;
  return { x: bx / b, z: bz / b };
}

function orbit(target: Vec3, bearing: TvPoint, yaw: number, distance: number, elevation: number): Vec3 {
  const c = Math.cos(yaw), s = Math.sin(yaw), bx = bearing.x * c - bearing.z * s, bz = bearing.x * s + bearing.z * c;
  const flat = Math.cos(elevation) * distance;
  return [target[0] + bx * flat, target[1] + Math.sin(elevation) * distance, target[2] + bz * flat];
}

/**
 * Tracking dolly while the unit marches, then a low push-in with a slow orbit at contact.
 * `point` is the mover's current ground position; `march`/`clash` are 0..1 phase progress.
 */
export function tvMovePose(plan: TvMovePlan, point: TvPoint, march: number, clash: number, shot: CinemaShot, shake = 0): CinemaPose {
  const af = tvAspectFactor(plan.aspect), bearing = tvBearing(plan);
  const length = Math.hypot(plan.to.x - plan.from.x, plan.to.z - plan.from.z);
  const m = smooth(march), c = smooth(clash);
  // March: frame the remaining route (mover + destination), craning down from 40° to 30°.
  const follow: Vec3 = [mix(point.x, plan.to.x, .42), .5, mix(point.z, plan.to.z, .42)];
  const trackDistance = Math.min(11, Math.max(3.9, length * 1.0 + 3.3)) * af;
  const truck = (m - .5) * .16;
  let target = follow, distance = trackDistance * (1 - .08 * m), elevation = mix(.86, .74, m), yaw = truck;
  if (plan.battle || plan.decisive) {
    // Contact: push in on the destination, lower the lens and drift around the clash.
    const contact: Vec3 = [plan.to.x, .48, plan.to.z];
    const close = (plan.decisive ? 4.2 : 4.7) * af;
    target = [mix(follow[0], contact[0], c), mix(follow[1], contact[1], c), mix(follow[2], contact[2], c)];
    distance = mix(distance, close * (1 - .1 * c), c);
    elevation = mix(elevation, plan.decisive ? .6 : .68, c);
    yaw = truck + c * (plan.decisive ? .24 : .18);
  }
  // Keep the lens inside the tree line (|x| ≤ 3.4) so scenery never fills the frame, and back off
  // (deterministically, a few steps at most) until the mover and its destination are both on screen.
  const limitX = 3.4, lens = new PerspectiveCamera(42, Math.max(.3, plan.aspect || 1), .1, 150), probe = new Vector3();
  const subjects: Vec3[] = [[point.x, 0, point.z], [point.x, .9, point.z], [plan.to.x, 0, plan.to.z], [plan.to.x, .9, plan.to.z]];
  let position = orbit(target, bearing, yaw, distance, elevation);
  for (let step = 0; step < 14; step++) {
    position = orbit(target, bearing, yaw, distance, elevation);
    lens.position.set(Math.max(-limitX, Math.min(limitX, position[0])), position[1], position[2]); lens.lookAt(target[0], target[1], target[2]); lens.updateMatrixWorld();
    if (subjects.every(s => { probe.set(s[0], s[1], s[2]).project(lens); return Math.abs(probe.x) < .9 && Math.abs(probe.y) < .86 && probe.z < 1; })) break;
    distance *= 1.08;
  }
  const px0 = Math.max(-limitX, Math.min(limitX, position[0]));
  const jolt = shake > 0 ? shake * .045 : 0;
  return { position: [px0 + Math.sin(clash * 71) * jolt, position[1] + Math.sin(clash * 53 + 1) * jolt * .6, position[2]], target, shot, framing: 'action' };
}

/** Opening crane: a high, rotated fly-in that settles exactly on the overview master shot. */
export function tvFlyoverPose(overview: CinemaPose, progress: number): CinemaPose {
  const p = tvEase(progress), t = overview.target, o = overview.position;
  const dx = o[0] - t[0], dy = o[1] - t[1], dz = o[2] - t[2];
  const yaw = (1 - p) * -.62, scale = mix(1.45, 1, p), lift = mix(1.25, 1, p);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { ...overview, position: [t[0] + (dx * c - dz * s) * scale, t[1] + dy * scale * lift, t[2] + (dx * s + dz * c) * scale] };
}

/** Narration dwell: a slow documentary drift (gentle orbit and push-in) around the settled shot. */
export function tvLingerPose(base: CinemaPose, progress: number, decisive = false): CinemaPose {
  const p = smooth(progress), t = base.target, o = base.position;
  const yaw = (p - .5) * (decisive ? .32 : .16), scale = 1 - (decisive ? .16 : .06) * p;
  const dx = o[0] - t[0], dy = o[1] - t[1], dz = o[2] - t[2], c = Math.cos(yaw), s = Math.sin(yaw);
  return { ...base, position: [t[0] + (dx * c - dz * s) * scale, t[1] + dy * scale, t[2] + (dx * s + dz * c) * scale] };
}

export interface TvMood { readonly sky: string; readonly fog: string; readonly fogNear: number; readonly fogFar: number; readonly sun: string; readonly sunIntensity: number; readonly rim: string; readonly hemi: number }
/** Broadcast grading per shot: dawn opening, daylight advance, smoky contact, golden decisive dusk. */
export function tvMood(shot: CinemaShot, battle = false): TvMood {
  if (shot === 'opening') return { sky: '#3b3f52', fog: '#6b5a58', fogNear: 14, fogFar: 46, sun: '#ffc38a', sunIntensity: 2.6, rim: '#7fb0ff', hemi: 1.7 };
  if (shot === 'decisive' || shot === 'summary') return { sky: '#3a2a2c', fog: '#7a4c3a', fogNear: 12, fogFar: 44, sun: '#ffb26b', sunIntensity: 3.1, rim: '#8fb4ff', hemi: 1.55 };
  if (battle || shot === 'battle' || shot === 'pressure') return { sky: '#2c3437', fog: '#5d5a52', fogNear: 9, fogFar: 38, sun: '#ffe2b8', sunIntensity: 2.7, rim: '#a7c6ff', hemi: 1.6 };
  return { sky: '#2f4a52', fog: '#57706f', fogNear: 16, fogFar: 54, sun: '#fff0cf', sunIntensity: 2.9, rim: '#9cc2ff', hemi: 1.9 };
}
