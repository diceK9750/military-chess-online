import { PIECES } from '../game/pieces';
import type { Outcome, PieceType } from '../game/types';
import type { BattlefieldPiece } from './state';

type Motif = 'sun'|'line'|'arc'|'dive'|'shell'|'charge'|'probe'|'ambush'|'blast'|'standard'|'neutral';
interface Signature { motif: Motif; title: string; color: string; rings: number; pitch: number }
const signatures: Record<PieceType|'unknown', Signature> = {
  general:           { motif:'sun', title:'総攻勢', color:'#ffb532', rings:3, pitch:196 },
  lieutenantGeneral: { motif:'sun', title:'陣頭指揮', color:'#ffcf69', rings:2, pitch:220 },
  majorGeneral:      { motif:'sun', title:'先陣', color:'#ffe6a4', rings:1, pitch:247 },
  colonel:           { motif:'line', title:'三段突破', color:'#8fcaff', rings:3, pitch:262 },
  lieutenantColonel: { motif:'line', title:'二段突破', color:'#b9e1ff', rings:2, pitch:294 },
  major:             { motif:'line', title:'突破', color:'#dbecff', rings:1, pitch:330 },
  captain:           { motif:'arc', title:'連撃', color:'#4ae9ce', rings:3, pitch:349 },
  lieutenant:        { motif:'arc', title:'追撃', color:'#89f6dc', rings:2, pitch:392 },
  secondLieutenant:  { motif:'arc', title:'一閃', color:'#befbe7', rings:1, pitch:440 },
  cavalry:  { motif:'charge', title:'突撃', color:'#ff9955', rings:2, pitch:120 },
  aircraft: { motif:'dive', title:'急降下', color:'#75deff', rings:2, pitch:720 },
  tank:     { motif:'shell', title:'砲撃', color:'#ff9138', rings:2, pitch:82 },
  engineer: { motif:'probe', title:'前進', color:'#6af8c6', rings:2, pitch:520 },
  spy:      { motif:'ambush', title:'奇襲', color:'#e4a4ff', rings:1, pitch:684 },
  mine:     { motif:'blast', title:'地雷', color:'#ff6138', rings:3, pitch:68 },
  flag:     { motif:'standard', title:'旗の守り', color:'#ff6775', rings:2, pitch:294 },
  unknown:  { motif:'neutral', title:'交戦', color:'#f6e6c4', rings:1, pitch:154 },
};
const disclosed = (piece?: BattlefieldPiece) => piece && !piece.unknown ? piece.type : undefined;

/** Pre-contact public pieces only. A surviving opponent must never select a live signature. */
export function duel(attacker: BattlefieldPiece, defender: BattlefieldPiece | undefined, outcome: Outcome, decisive: boolean) {
  const a = disclosed(attacker), d = disclosed(defender);
  const defused = a === 'engineer' && d === 'mine' && outcome === 'ATTACKER';
  const detonated = d === 'mine' && outcome === 'MUTUAL';
  const lead = detonated ? d : a ?? d ?? 'unknown';
  const style = signatures[lead];
  const critical = decisive || !!(a && PIECES[a].captures && outcome !== 'ATTACKER') ||
    !!(d && PIECES[d].captures && outcome !== 'DEFENDER');
  const action = defused ? '地雷処理' : detonated ? '相打ち' : !a ? '迎撃' : style.title;
  return { ...style, lead, outcome, critical, defused, attacker: a, defender: d,
    caption: lead === 'unknown' ? style.title : PIECES[lead].label + '・' + action };
}
export type Duel = ReturnType<typeof duel>;
export type Pace = 0 | 1 | 2;
export const PACE_KEY = 'military-chess:battle-pace:v1';
export function readPace(): Pace {
  try {
    const value = localStorage.getItem(PACE_KEY);
    return value === '0' ? 0 : value === '2' ? 2 : 1;
  } catch { return 1; }
}
export function battleClock(critical: boolean, speed: 1 | 2) {
  const contact = (critical ? 560 : 430) / speed;
  const resolve = contact + (critical ? 535 : 390) / speed;
  return { contact, resolve, end: resolve + (critical ? 405 : 300) / speed };
}
export const clamp = (t: number) => Math.min(1, Math.max(0, t));
export function smooth(t:number) { const x = clamp(t); return x * x * (3 - 2 * x); }

/** Board and film share an approach, a distinct contact beat and a continuous landing. */
export function approach(type: PieceType | undefined, fraction: number) {
  const t = clamp(fraction), bell = Math.sin(t * Math.PI);
  switch (type) {
    case 'aircraft': return { along: smooth(t), lift: bell * (1.05 + t * .42), sway: 0, lean: -.27 * Math.sin(t * Math.PI * 2) };
    case 'tank': return { along: .7 * smooth(t) + .3 * smooth((t - .78) / .22) - .045 * Math.sin(clamp((t-.61)/.25)*Math.PI), lift:0, sway:0, lean:.04 * bell };
    case 'cavalry': return { along: t * t * (2 - t), lift: (.1 + .09 * Math.sin(t * Math.PI * 6)) * bell, sway:0, lean:.25 * bell };
    case 'spy': return { along: smooth((t-.26)/.74), lift:0, sway:.27 * bell, lean:.32 * bell };
    case 'engineer': return { along: smooth(t * 1.19), lift:.04 * bell, sway:0, lean:.16 * bell };
    default: return { along: smooth(t), lift:.09 * bell, sway:0, lean:.1 * bell };
  }
}
