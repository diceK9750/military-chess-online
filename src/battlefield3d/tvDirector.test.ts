import { expect, test } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { sitePoint, BRIDGES } from './state';
import { cinemaPose } from './cinemaDirector';
import { tvAspectFactor, tvBearing, tvFlyoverPose, tvLingerPose, tvMood, tvMovePose, type TvMovePlan } from './tvDirector';
import type { Site } from '../game/types';

const project = (pose: ReturnType<typeof tvMovePose>, aspect: number, x: number, y: number, z: number) => {
  const camera = new PerspectiveCamera(42, aspect, .1, 150); camera.position.set(...pose.position); camera.lookAt(new Vector3(...pose.target)); camera.updateMatrixWorld();
  return new Vector3(x, y, z).project(camera);
};
const sites: Site[] = ['A1', 'C3', 'F4', 'B5', 'E7', 'A8', 'D2', 'HQ-P1', 'HQ-P2'] as Site[];
const pairs = sites.flatMap(from => sites.filter(to => to !== from).map(to => [from, to] as const));

test.each([.75, 1.0, 1.6, 2.1])('every tracking and contact pose keeps the mover and the destination in frame at aspect %s', aspect => {
  for (const [from, to] of pairs) for (const battle of [false, true]) {
    const plan: TvMovePlan = { from: sitePoint(from), to: sitePoint(to), battle, decisive: false, aspect };
    for (const march of [0, .5, 1]) for (const clash of battle && march === 1 ? [0, .5, 1] : [0]) {
      const point = { x: plan.from.x + (plan.to.x - plan.from.x) * march, z: plan.from.z + (plan.to.z - plan.from.z) * march };
      const pose = tvMovePose(plan, point, march, clash, battle ? 'battle' : 'breach');
      for (const [x, z] of [[point.x, point.z], [plan.to.x, plan.to.z]]) for (const y of [0, .9]) {
        const p = project(pose, aspect, x, y, z);
        expect(Math.abs(p.x), `${from}->${to} m${march} c${clash}`).toBeLessThan(1);
        expect(Math.abs(p.y), `${from}->${to} m${march} c${clash}`).toBeLessThan(1);
        expect(p.z).toBeLessThan(1);
      }
      expect(Math.abs(pose.position[0])).toBeLessThanOrEqual(3.4 + 1e-9); // inside the tree line
      expect(pose.position[1]).toBeGreaterThan(1.2); // never at ground level
      expect(pose.framing).toBe('action');
    }
  }
});
test('the lens favours the player side and narrow screens pull back', () => {
  for (const [from, to] of pairs) expect(tvBearing({ from: sitePoint(from), to: sitePoint(to) }).z).toBeGreaterThan(.5);
  expect(tvAspectFactor(2)).toBe(1); expect(tvAspectFactor(.75)).toBeGreaterThan(1.4);
});
test('contact pushes in closer than the march and shake is bounded and zero without shake', () => {
  const plan: TvMovePlan = { from: sitePoint('C3' as Site), to: sitePoint('C5' as Site), battle: true, decisive: false, aspect: 1.6 };
  const dist = (p: ReturnType<typeof tvMovePose>) => Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2]);
  const march = tvMovePose(plan, plan.from, 0, 0, 'battle'), contact = tvMovePose(plan, plan.to, 1, 1, 'battle');
  expect(dist(contact)).toBeLessThan(dist(march));
  const still = tvMovePose(plan, plan.to, 1, .4, 'battle', 0), shaken = tvMovePose(plan, plan.to, 1, .4, 'battle', 1);
  expect(Math.hypot(shaken.position[0] - still.position[0], shaken.position[1] - still.position[1])).toBeLessThan(.06);
  expect(BRIDGES.length).toBeGreaterThan(0);
});
test('the opening crane starts elsewhere and lands exactly on the overview master shot', () => {
  const overview = cinemaPose({ cinematic: { shot: 'opening', speed: 1, playing: false, title: '', ending: false }, lastMove: null }, 1.6, true);
  const start = tvFlyoverPose(overview, 0), end = tvFlyoverPose(overview, 1);
  expect(end.position.map(v => +v.toFixed(9))).toEqual(overview.position.map(v => +v.toFixed(9)));
  expect(Math.hypot(start.position[0] - overview.position[0], start.position[2] - overview.position[2])).toBeGreaterThan(3);
  expect(start.target).toEqual(overview.target);
});
test('the documentary drift is gentle and the decisive drift pushes further in', () => {
  const overview = cinemaPose({ cinematic: { shot: 'march', speed: 1, playing: true, title: '', ending: false }, lastMove: null }, 1.6, true);
  const r = (p: ReturnType<typeof tvLingerPose>) => Math.hypot(...p.position.map((v, i) => v - p.target[i]) as [number, number, number]);
  expect(r(tvLingerPose(overview, 0))).toBeCloseTo(r(overview), 6);
  expect(r(tvLingerPose(overview, 1)) / r(overview)).toBeCloseTo(.94, 2);
  expect(r(tvLingerPose(overview, 1, true)) / r(overview)).toBeCloseTo(.84, 2);
});
test('shots are graded differently: dawn opening, smoky contact, golden decisive', () => {
  const names = ['opening', 'march', 'battle', 'decisive'] as const;
  expect(new Set(names.map(n => tvMood(n).sky)).size).toBe(4);
  expect(tvMood('march', true)).toEqual(tvMood('battle'));
  expect(tvMood('battle').fogNear).toBeLessThan(tvMood('march').fogNear);
});
