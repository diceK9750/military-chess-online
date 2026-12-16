import { anchors } from '../game/board';
import { PIECES, PIECE_TYPES } from '../game/pieces';
import type { GameState, Piece, PieceType, Site } from '../game/types';
import type { TacticalView } from '../intelligence/public';
import type { Book } from '../tactical/notebook';
import { medal, type Mission } from './operations';

export function briefing(view:TacticalView) {
  const moves=view.history.filter(e=>e.kind==='MOVE').filter(e=>e.actor!==view.side).slice(-6);
  const advances=moves.filter(e=>(anchors(e.move.to)[0].y-anchors(e.move.from)[0].y)*(view.side===1?-1:1)>0).length;
  const left=moves.filter(e=>anchors(e.move.to)[0].x<3).length;
  const pressure=view.pieces.some(p=>!p.known && (view.side===1?anchors(p.position)[0].y<=2:anchors(p.position)[0].y>=7));
  const comment=pressure?'敵が本陣近くに到達。守りの空白を確認しよう。':
    moves.length<2?'橋を渡る駒の歩幅に注目しよう。':
    advances>moves.length/2?'進軍が多い。橋の出口に迎撃の駒を残そう。':
    Math.abs(left*2-moves.length)>=2?'動きは片翼に集中。逆側の橋に攻め筋は？':'動きが散っている。往復した敵に印を付けよう。';
  return {comment, facts:moves.length?'敵の直近'+moves.length+'手 · 前進'+advances+' / 左翼着地'+left+' / 交戦'+moves.filter(e=>e.battle).length:'敵の着手なし'};
}

export interface Summary {
  id:string; side:number; plies:number; hits:number; guesses:number; badge:boolean; mission:number; rival:string;
}
export const ledgerKey='military-chess:record:v1';
export function ledger():Summary[] {
  const list=JSON.parse(localStorage.getItem(ledgerKey)??'[]');
  if(!Array.isArray(list)||list.some(r=>typeof r?.id!=='string'||![1,2,0].includes(r.side)||
    typeof r.badge!=='boolean'||typeof r.rival!=='string'||![r.plies,r.guesses,r.hits,r.mission].every(Number.isSafeInteger)))
    throw Error('戦績を保護しています');
  return list;
}
export function record(entry:Summary) {
  const list=ledger();
  if(!list.some(r=>r.id===entry.id)) {
    list.push(entry);
    localStorage.setItem(ledgerKey,JSON.stringify(list));
  }
  return list;
}
export function totals(list:Summary[]) {
  let wins=0,losses=0,best=0,run=0;
  for(const r of list) {
    if(r.side===1){wins++;run++;best=Math.max(best,run);}
    else {run=0;if(r.side===2)losses++;}
  }
  return wins+'勝 '+losses+'敗 '+(list.length-wins-losses)+'分 · '+run+'連勝中 / 最長'+best;
}

type Stat={type:PieceType; win:number; tie:number; loss:number};
export function study(game:GameState, initial:{p1:readonly Piece[];p2:readonly Piece[]}, book:Book, id:string, mission?:Mission) {
  if(!game.result) return null;
  const board=new Map<Site,Piece>(), stats=new Map<PieceType,Stat>();
  for(const p of [...initial.p1,...initial.p2]) if(p.position)board.set(p.position,p);
  for(const type of PIECE_TYPES)stats.set(type,{type,win:0,tie:0,loss:0});
  let lead=0, low=0, turns=0, hits=0, guesses=0, seniorLost=0;
  const markers:{ply:number;title:string;weight:number}[]=[];
  for(const enemy of initial.p2){
    const guess=enemy.position&&book.notes[enemy.position]?.guess;
    if(guess){guesses++;if(guess===enemy.type)hits++;}
  }
  for(const e of game.events) {
    if(e.kind!=='MOVE')continue;
    const {from,to}=e.move, a=board.get(from),d=board.get(to);
    if(!a || (e.battle&&!d))return null;
    board.delete(from);
    if(e.battle==='MUTUAL')board.delete(to);
    else if(e.battle!=='DEFENDER')board.set(to,a);
    const last=e.moveNumber===game.moveCount;
    let weight=0, title=PIECES[a.type].label+' '+from+' → '+to;
    if(d && e.battle) {
      const own=e.actor===1?a:d, enemy=e.actor===1?d:a;
      const stat=stats.get(own.type)!;
      const score=e.battle==='MUTUAL'?0:(e.actor===1)===(e.battle==='ATTACKER')?1:-1;
      stat[score===0?'tie':score>0?'win':'loss']++;
      lead+=score;
      low=Math.min(low,lead);
      const keyLoss=score<=0&&PIECES[own.type].captures;
      if(keyLoss)seniorLost++;
      const keyGain=score>=0&&PIECES[enemy.type].captures;
      weight=keyLoss||keyGain?5:turns===0?3:0;
      if(score===1&&lead===0&&low<0)weight=7;
      title+=' · '+(score===0?'相打ち':score>0?'撃破':'損失');
      turns++;
    }
    if(last||weight)markers.push({ply:e.moveNumber,title:(last?'終局 · ':'')+title,weight:last?10:weight});
  }
  const index=mission?.index??-1, plies=game.moveCount-(mission?.offset??0);
  const summary:Summary={id,side:game.result.winner??0,plies,hits,guesses,badge:medal(index,game.result.winner===1,plies,hits),mission:index,rival:mission?.officer??'standard'};
  const crest=game.result.winner===1?(low<=-2?'逆転勝利 · 最大'+(-low)+'枚差':game.result.reason==='HQ_CAPTURE'?'本陣制圧':'占領戦力を一掃'):'';
  const advice=low<=-2&&game.result.winner===1?'枚数差を覆した。終局直前の進路を次の一局でも探そう。':
    seniorLost>=3?'占領戦力の損失が大きい。次は進軍の前に偵察を。':
    game.result.winner===2?'敵の侵入経路を再生し、橋を守れた手を探そう。':'橋を越える前後の手を比べ、交戦の順を検討しよう。';
  return {summary,crest,advice,turns,seniorLost,stats:[...stats.values()],
    picks:markers.sort((a,b)=>b.weight-a.weight||b.ply-a.ply).slice(0,4).sort((a,b)=>a.ply-b.ply)};
}
