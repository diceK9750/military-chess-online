import * as THREE from 'three';
import { clamp, smooth, type Duel } from './duel';
import { qualityProfile, type Quality } from './settings';
import { playContact } from '../ui/sound';

/**
 * One kit per renderer, reused on every move. Coordinates are local to the
 * contact point, +Z along the charge. No random numbers, timers or downloads.
 */
export function impactKit(geometries: Set<THREE.BufferGeometry>, materials: Set<THREE.Material>) {
  const root = new THREE.Group();
  root.name = 'contact';
  const ring = new THREE.RingGeometry(.94, 1, 48);
  const crescent = new THREE.RingGeometry(.88, 1, 36, -.93, 1.86);
  const dart = new THREE.OctahedronGeometry(1);
  const square = new THREE.RingGeometry(.89, 1, 4, Math.PI / 4);
  for (const item of [ring, crescent, dart, square]) geometries.add(item);
  function ink(color: string, additive = false) {
    const m = new THREE.MeshBasicMaterial({ color, side:THREE.DoubleSide, transparent:true,
      depthWrite:false, blending:additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    m.forceSinglePass = true;
    materials.add(m);
    return m;
  }
  const enamel = ink('#ffd66b'), edge = ink('#fff6cd', true), dust = ink('#543323');
  const crest = ink('#fff5b4'), trails = ink('#fff5b4');
  function part(geometry: THREE.BufferGeometry, material: THREE.MeshBasicMaterial) {
    const o = new THREE.Mesh(geometry, material);
    o.renderOrder = 4;
    root.add(o);
    return o;
  }
  const waves = Array.from({length:3}, () => part(ring, enamel));
  const sparks = Array.from({length:qualityProfile('high').particles}, (_, i) => part(dart, i % 3 === 1 ? dust : edge));
  const lines = [part(dart, trails), part(dart, trails), part(dart, edge)];
  const stamp = [part(crescent, crest), part(crescent, crest)];
  // A second, staggered silhouette drawn from the same pooled geometry.
  const pennants = Array.from({length:6},()=>part(dart, trails));
  const core = part(dart, edge);
  function begin(parent: THREE.Group, cue: Duel, quality: Quality, point: THREE.Vector3, direction: THREE.Vector3) {
    const {motif, outcome, critical, rings, defused} = cue;
    let sounded = false;
    parent.add(root);
    root.visible = true;
    root.position.copy(point);
    root.rotation.y = Math.atan2(direction.x, direction.z);
    const strength = critical ? 1.3 : 1;
    const count = qualityProfile(quality).particles;
    enamel.color.set(cue.color);
    trails.color.set(cue.color);
    crest.color.set(outcome === 'ATTACKER' ? '#ffcf63' : outcome === 'DEFENDER' ? '#7affed' : '#ff866a');
    for (const wave of waves) {
      wave.geometry = motif === 'line' || motif === 'probe' ? square : motif === 'arc' || motif === 'ambush' ? crescent : ring;
    }
    for (const o of stamp) o.geometry = outcome === 'MUTUAL' ? dart : outcome === 'ATTACKER' ? crescent : square;
    // attack is measured in world units relative to the contact centre.
    return (attack: number, height: number, march: number, contact: number, exit: number) => {
      if (exit >= 1) { root.visible = false; return; }
      if (contact > 0 && !sounded) { sounded = true; playContact(cue); }
      const flash = Math.sin(Math.PI * clamp(contact * 1.7));
      const reach = 1 - Math.pow(1 - contact, 3);
      const shell = motif === 'shell' && cue.attacker === 'tank';
      const flight = motif === 'dive' && cue.attacker === 'aircraft';
      const rush = motif === 'charge' || flight;
      const blast = motif === 'blast' || shell;
      const scan = motif === 'probe';
      // Twin contrails, a shot ahead of the vehicle, a low gallop or a crossing feint.
      trails.opacity = clamp(march * 3) * (1 - smooth(contact * 2)) * .92;
      lines.forEach((o, i) => {
        const sign = i === 0 ? -1 : 1;
        o.visible = i < (rush || scan || motif === 'ambush' ? 2 : 1) && contact < .5;
        if (!o.visible) return;
        const shot = smooth((march-.58)/.42);
        const length = shell ? Math.max(.04, -attack * shot * .5) : rush ? .48 : .32;
        o.position.set(shell ? 0 : sign * (flight ? .28 : .19), .32 + height, attack + (shell ? length : -.21));
        o.rotation.set(flight ? (march-.5)*1.55 : 0, motif === 'ambush' ? sign * march : scan ? sign * .42 : 0, 0);
        o.scale.set(.036,.042,length);
      });
      enamel.opacity = (scan ? .9 * smooth(march) : .98 * smooth(contact * 10)) * (1-exit);
      waves.forEach((o, i) => {
        const t = clamp((contact - i*.1)*1.25);
        o.visible = i < rings && (scan || t > 0);
        if (!o.visible) return;
        const r = scan ? .23 + (1-march)*.6 + i*.16 + (defused ? -t*.21 : t*.13) :
          (.19 + (1 - (1-t)**3) * (.69 + i*.19)) * strength;
        o.scale.set(r, motif === 'line' ? r*.77 : r, 1);
        o.position.set(0, .14 + i*.025 + (motif === 'standard' ? t*.95 : 0), 0);
        o.rotation.set(-Math.PI/2, 0, (i%2 ? -1 : 1)*(scan ? march * Math.PI : t*2.2) + i*2);
      });
      // Gold fan, officer chevrons, edged arcs and equipment-specific wakes.
      const beat=Math.sin(Math.PI*clamp(contact*1.25));
      trails.opacity=Math.max(trails.opacity,beat*.91);
      pennants.forEach((o,i)=>{
        o.visible=beat>.02 && i<(motif==='sun'||motif==='line'||motif==='arc'?2*rings:6);
        if(!o.visible)return;
        const side=i%2?1:-1, tier=Math.floor(i/2), arc=side*(.24+tier*.37);
        let x=side*(.18+tier*.13), y=.36+beat*.25,z=reach*.63,roll=0,tilt=0;
        switch(motif){
          case 'sun': roll=arc; x=Math.sin(arc)*reach; y=.34+Math.cos(arc)*reach;z=0;break;
          case 'line': x=side*.28;y=.24+beat*.64;z=(tier-1)*.36;roll=side*.78;break;
          case 'arc': roll=arc+contact*4;x=Math.sin(roll)*.7;z=Math.cos(roll)*.7;tilt=1.4;break;
          case 'dive': x*=2;z=-tier*.31+reach;tilt=-1.24;break;
          case 'shell': x*=reach*1.8;z=tier*.2;roll=arc*1.3;break;
          case 'blast': y+=tier*.27*beat;roll=arc*.63;z=0;break;
          case 'probe': y=.21;z=tier*.33-.48;tilt=Math.PI/2;break;
          case 'charge': z=reach-tier*.33;tilt=1.32;x=side*.22;break;
          case 'ambush': x=side*(reach-.5);roll=side*.85;z=tier*.09;break;
          case 'standard': y+=tier*.26;roll=side*1.2;z=0;break;
          default:o.visible=false;return;
        }
        o.position.set(x,y,z);o.rotation.set(tilt,0,-roll);
        o.scale.set(.062*beat,(.32+tier*.035)*beat*strength,.06*beat);
      });
      core.visible = flash > .01;
      edge.opacity = (1-contact*.84) * (1-exit);
      core.position.set(0,.35,0);
      const size = flash * strength * (defused ? .12 : blast ? .48 : .29);
      core.scale.set(size, size*1.7, size);
      dust.opacity = .82 * (1-contact);
      sparks.forEach((o,i) => {
        o.visible = i < count && contact > 0 && contact < 1;
        if (!o.visible) return;
        const angle = Math.PI * 2 * i/count;
        const fan = motif === 'sun' ? 1 : (.57 + (i*7%11)*.057);
        const r = strength * fan * (blast ? 1.45 : defused ? .65 : 1.12) * reach;
        const h = (.23 + (i%4)*.12) * Math.sin(Math.PI * contact) * (blast ? 1.9 : 1);
        o.position.set(Math.sin(angle)*r,.28+h,Math.cos(angle)*r);
        o.rotation.set(0,angle,0,'YXZ');
        o.rotateX((contact-.5)*1.4);
        const w = (i%3 === 1 ? .065 : .038) * (1-contact);
        o.scale.set(w,w,w * (motif === 'sun' || motif === 'ambush' ? 10 : 4));
      });
      // A forward pair of arcs, a held double square, or crossed strokes.
      crest.opacity = smooth((contact-.25)*2) * (1-exit);
      stamp.forEach((o,i) => {
        o.visible = crest.opacity > .01;
        if (!o.visible) return;
        o.position.set(0,.38+i*.02,outcome === 'ATTACKER' ? reach*.3-i*.2 : 0);
        o.rotation.set(-Math.PI/2,0,outcome === 'ATTACKER' ? -Math.PI/2 : 0);
        if (outcome === 'MUTUAL') {
          o.rotation.set(0,i ? Math.PI/4 : -Math.PI/4,0);
          o.scale.set(.09,.08,.84*reach);
        } else o.scale.setScalar(.88*reach-i*.14);
      });
    };
  }
  return { begin };
}
