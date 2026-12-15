import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CharacterPlanes, RenderPool, setCell } from './renderPool';
import { frameUv } from './sprites';

test('recurring positions reuse only detached, cleared meshes with the right surface', () => {
  const pool = new RenderPool(), cast = new THREE.Group();
  const geometry = new THREE.BoxGeometry(), own = new THREE.MeshBasicMaterial();
  const enemy = new THREE.MeshBasicMaterial();
  const first = pool.take(geometry, own);
  cast.add(first);
  first.visible = false;
  first.userData = { site: 'HQ-P1', inFlight: true };
  first.scale.setScalar(.3);
  first.rotation.z = .7;
  first.renderOrder = 10;
  expect(pool.take(geometry, own)).not.toBe(first);
  pool.reset();
  expect(cast.children).toHaveLength(0);
  expect(pool.take(geometry, enemy)).not.toBe(first);
  const reused = pool.take(geometry, own);
  expect(reused).toBe(first);
  expect(reused.userData).toEqual({});
  expect(reused.visible).toBe(true);
  expect(reused.scale.toArray()).toEqual([1, 1, 1]);
  expect(reused.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  expect(reused.renderOrder).toBe(0);
});

test('individual poses update all four UVs without moving the foot or reallocating planes', () => {
  const resources = new Set<THREE.BufferGeometry>(), planes = new CharacterPlanes(1.2, resources);
  const lead = planes.take('engineer', 0), other = planes.take('engineer', 1);
  const positions = Array.from(lead.getAttribute('position').array);
  const uvs = (plane: THREE.PlaneGeometry) => Array.from(plane.getAttribute('uv').array);
  const neighbour = uvs(other);
  for (const frame of [4, 10, 14, 0]) {
    const [l, b, r, t] = frameUv('engineer', frame);
    setCell(lead, 'engineer', frame);
    expect(uvs(lead)).toEqual([l,t,r,t,l,b,r,b].map(Math.fround));
    expect(uvs(other)).toEqual(neighbour);
    expect(Array.from(lead.getAttribute('position').array)).toEqual(positions);
  }
  for (let turn = 0; turn < 250; turn++) {
    planes.reset();
    expect(planes.take('engineer', 0)).toBe(lead);
    expect(planes.take('engineer', 1)).toBe(other);
  }
  expect(resources.size).toBe(2);
});
