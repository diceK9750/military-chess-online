import { anchors, isHQ, territory } from '../game/board';
import { PIECE_TYPES } from '../game/pieces';
import type { PieceType, Site } from '../game/types';
import { inferEnemies, type EnemyHypothesis } from '../intelligence/inference';
import type { TacticalView } from '../intelligence/public';

export type Track = { origin: Site; at: Site | null; last: Site; actions: number[] };

/** An origin is a public square, never a piece ID. A replacement at the same site is a different track. */
export function follow(view: Pick<TacticalView,'side'|'history'>) {
  const all: Track[] = territory(view.side === 1 ? 2 : 1).map(origin => ({origin,at:origin,last:origin,actions:[]}));
  const live = new Map(all.map(t => [t.origin,t]));
  for (const e of view.history) {
    if (e.kind !== 'MOVE') continue;
    const moving = e.actor !== view.side;
    const site = moving ? e.move.from : e.move.to;
    const track = live.get(site);
    if (!track || (!moving && !e.battle)) continue;
    track.actions.push(e.moveNumber);
    live.delete(site);
    track.last = e.move.to;
    track.at = e.battle === 'MUTUAL' || e.battle === (moving ? 'DEFENDER' : 'ATTACKER') ? null : e.move.to;
    if (track.at) live.set(track.at,track);
  }
  return { all, live };
}

export function placementReason(site:Site) {
  if (['B4','E4','B5','E5'].includes(site)) return '突破口の入口に地雷・軍旗は置けない';
  if (isHQ(site) || [1,8].includes(anchors(site)[0].y)) return '最後列に軍旗は置けない';
  return '初期配置の制限なし';
}

/** Rewind visible occupancies only. Reuse the original public inference engine at that earlier instant. */
export function beforeAction(view:TacticalView, number:number): TacticalView {
  const pieces = new Map(view.pieces.map(p=>[p.position,p]));
  const index = view.history.findIndex(e=>e.kind==='MOVE' && e.moveNumber===number);
  if (index < 0) throw new Error('公開履歴にない手です');
  for (let i=view.history.length-1; i>=index; i--) {
    const e=view.history[i];
    if (e.kind!=='MOVE') continue;
    pieces.delete(e.move.to);
    pieces.set(e.move.from, {known:false,owner:e.actor,position:e.move.from});
    if (e.battle) pieces.set(e.move.to,{known:false,owner:e.actor===1?2:1,position:e.move.to});
  }
  const own = new Map(view.ownInitial.map(p=>[p.position,p.type]));
  const history=view.history.slice(0,index);
  for (const e of history) {
    if (e.kind!=='MOVE') continue;
    const type=own.get(e.move.from);
    own.delete(e.move.from);
    if(e.battle!=='DEFENDER') own.delete(e.move.to);
    if(type && e.battle!=='DEFENDER' && e.battle!=='MUTUAL') own.set(e.move.to,type);
  }
  return {side:view.side, history, ownInitial:view.ownInitial, moveCount:number-1, noncombatCount:0,
    turn:null, legalMoves:[], pieces:[...pieces.values()].map(p=>{
      const type=own.get(p.position);
      return type ? {position:p.position,known:true,owner:view.side,type} : p;
    })};
}

export function changeFor(view:TacticalView, track:Track, current:EnemyHypothesis) {
  const number=track.actions.at(-1);
  let before: readonly PieceType[]=PIECE_TYPES;
  if (number) {
    const past=beforeAction(view,number);
    const site=follow(past).all.find(t=>t.origin===track.origin)?.at;
    before=inferEnemies(past).find(h=>h.position===site)?.candidates ?? before;
  }
  const removed=before.filter(t=>!current.candidates.includes(t));
  return {number, before:before.length, now:current.candidates.length, removed};
}
