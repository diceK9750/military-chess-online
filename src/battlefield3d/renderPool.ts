import * as THREE from 'three';
import { SPRITE_SHEETS, type SpriteSheetKey } from './spriteSheets';
import { frameUv } from './sprites';

/** Renderer-local scratch slots. Never keyed by a piece ID, a move number or a hidden type.
 * The scene owns the lifetime of the geometries and materials supplied to the pool. */
export class RenderPool {
  private meshes = new Map<string, THREE.Mesh[]>();
  private used = new Map<string, number>();

  reset() {
    for (const [key, count] of this.used) {
      const slots = this.meshes.get(key)!;
      for (let i = 0; i < count; i++) slots[i].removeFromParent();
    }
    this.used.clear();
  }

  take(shape: THREE.BufferGeometry, surface: THREE.Material) {
    const key = shape.id + '/' + surface.uuid;
    let slots = this.meshes.get(key);
    if (!slots) this.meshes.set(key, slots = []);
    const index = this.used.get(key) ?? 0;
    this.used.set(key, index + 1);
    if (!slots[index]) return slots[index] = new THREE.Mesh(shape, surface);
    const mesh = slots[index];
    mesh.material = surface;
    mesh.visible = true;
    mesh.renderOrder = 0;
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.setScalar(1);
    mesh.name = '';
    mesh.userData = {};
    return mesh;
  }
}

/** Each simultaneous actor owns four independent UVs, even for two identical pieces.
 * Change UVs in place so WebGPU can keep the same vertex buffers across every pose. */
export function setCell(plane: THREE.BufferGeometry, sheet: SpriteSheetKey, index: number) {
  const [left, bottom, right, top] = frameUv(sheet, index);
  const uv = plane.getAttribute('uv');
  uv.setXY(0, left, top);
  uv.setXY(1, right, top);
  uv.setXY(2, left, bottom);
  uv.setXY(3, right, bottom);
  uv.needsUpdate = true;
}

export class CharacterPlanes {
  private planes = new Map<SpriteSheetKey, THREE.PlaneGeometry[]>();
  private used = new Map<SpriteSheetKey, number>();

  constructor(private size: number, private owner: Set<THREE.BufferGeometry>) {}

  reset() { this.used.clear(); }

  take(sheet: SpriteSheetKey, index: number) {
    let planes = this.planes.get(sheet);
    if (!planes) this.planes.set(sheet, planes = []);
    const slot = this.used.get(sheet) ?? 0;
    this.used.set(sheet, slot + 1);
    if (!planes[slot]) {
      const plane = new THREE.PlaneGeometry(this.size, this.size);
      plane.translate(0, this.size * (SPRITE_SHEETS[sheet].foot - .5), 0);
      (plane.getAttribute('uv') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      this.owner.add(plane);
      planes.push(plane);
    }
    const plane = planes[slot];
    setCell(plane, sheet, index);
    return plane;
  }
}
