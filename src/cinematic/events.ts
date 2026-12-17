import type { PieceType, Result, Player } from '../game/types';
import type { TacticalView } from '../intelligence/public';
import { inferEnemies, type PublicProof } from '../intelligence/inference';
import { anchors } from '../game/board';
import { PIECES } from '../game/pieces';

export type EpicId = 'E01'|'E02'|'E03'|'E04'|'E05'|'E06'|'E07'|'E08'|'E09'|'E10'|'E11'|'E12'|'E13'|'E14'|'E15';
export interface EpicEvent { id:EpicId; title:string; line:string; move:number; roles:readonly PieceType[] }
const officers:PieceType[]=['general','lieutenantGeneral','majorGeneral','colonel','lieutenantColonel','major'];
export function cinematicEvent(view:TacticalView,result:Result|null):EpicEvent|null {
  const moves=view.history.filter(e=>e.kind==='MOVE'), e=moves.at(-1);
  if(!e) return null;
  // No omniscient state or actual enemy identity enters the presentation layer.
  let proof:PublicProof={};
  if(view.ownInitial.length===23) inferEnemies(view,p=>{proof=p;});
  const a=proof.attacker,d=proof.defender;
  const roles=[a,d].filter((t):t is PieceType=>!!t);
  const known=(t:PieceType)=>roles.includes(t);
  const make=(id:EpicId,title:string,line:string,show=true):EpicEvent=>({id,title,line,move:e.moveNumber,roles:show?roles:[]});
  const winner=e.battle==='ATTACKER'?a:e.battle==='DEFENDER'?d:undefined;
  const loser=e.battle==='ATTACKER'?d:e.battle==='DEFENDER'?a:undefined;
  if(winner==='spy'&&loser==='general')return make('E01','影の一撃','大将を討つ、スパイの逆転劇。');
  if(result?.reason==='HQ_CAPTURE')return make('E13','本陣占領','決着の時。',false);
  if(result){
    let lead=0, deficit=0;
    const w:Player|null=result.winner;
    if(w) for(const m of moves){if(m.battle==='ATTACKER')lead+=m.actor===w?1:-1;if(m.battle==='DEFENDER')lead+=m.actor===w?-1:1;deficit=Math.min(deficit,lead);}
    return w&&deficit<=-3?make('E14','逆転勝利','劣勢からの勝利。',false):make('E15',result.winner===null?'決着・引き分け':'決着','戦いの記録を確認しよう。',false);
  }
  if(winner==='engineer'&&loser==='mine')return make('E06','地雷処理','工兵が突破口を開いた。');
  if(e.battle&&known('mine'))return make('E07','地雷接触','戦場に衝撃が走る。');
  if(e.battle&&known('flag'))return make('E08','軍旗の攻防','旗をめぐる攻防。');
  if(e.battle&&a&&d&&officers.includes(a)&&officers.includes(d))return make('E09','将官対決','指揮官同士の交戦。');
  if(e.battle==='MUTUAL')return make('E10','相打ち','両駒が戦場を去る。',false);
  if(e.battle&&known('tank'))return make('E04','鋼鉄の交戦','装甲部隊の戦い。');
  if(a==='cavalry')return make('E05','騎兵進撃','騎兵が前線を駆ける。');
  const from=anchors(e.move.from)[0].y,to=anchors(e.move.to)[0].y,cross=(from<=4)!==(to<=4);
  if(a==='aircraft')return cross?make('E03','空からの突破','飛行機が境界を越えた。'):make('E02','航空機動','飛行機が戦場を移動。');
  if(cross)return make('E11','前線突破','境界線を越える着手。',false);
  if((e.actor===1&&to>=7)||(e.actor===2&&to<=2))return make('E12','敵陣深部','敵陣の奥へ進軍。',false);
  return null;
}
const CAST:PieceType[]=['general','lieutenantGeneral','majorGeneral','colonel','lieutenantColonel','major','captain','lieutenant','secondLieutenant','aircraft','tank','engineer','mine','cavalry','spy','flag'];
export function portraitStyle(type:PieceType){const i=CAST.indexOf(type);return {backgroundImage:`url("${import.meta.env.BASE_URL}cinematic/cast.webp")`,backgroundSize:'400% 400%',backgroundPosition:`${i%4*100/3}% ${Math.floor(i/4)*100/3}%`};}
export const pieceLabel=(type:PieceType)=>PIECES[type].label;
export type FieldTheme='dawn'|'storm'|'night';
export const THEMES:Record<FieldTheme,{name:string;sky:string;light:string}>={dawn:{name:'暁の平原',sky:'#37434b',light:'#fff0d4'},storm:{name:'霧の要塞',sky:'#304b51',light:'#d1e6ec'},night:{name:'月下の戦線',sky:'#141f38',light:'#a9c7ff'}};
export function readTheme():FieldTheme {try{const v=localStorage.getItem('military-chess:cinematic-theme');return v==='storm'||v==='night'?v:'dawn';}catch{return 'dawn';}}
