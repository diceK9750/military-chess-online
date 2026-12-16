import { seededRandom } from '../cpu/random';
import { evaluateMove, type Difficulty } from '../cpu/strategy';
import { anchors, hq } from '../game/board';
import { combat } from '../game/combat';
import { PIECES } from '../game/pieces';
import type { Move } from '../game/types';
import { inferEnemies } from '../intelligence/inference';
import type { TacticalView } from '../intelligence/public';

export const officers = {
  rush: {name:'猛将', formation:2, style:'突破と速攻', lines:['先に橋を渡る。','歩みを止めるな。次の一手で崩す。']},
  sage: {name:'智将', formation:0, style:'移動と交戦を読む', lines:['初動に癖は出るものだ。','その一手、覚えておこう。']},
  guard: {name:'堅将', formation:4, style:'本陣防衛と戦力温存', lines:['深追いはせぬ。','守りを固めて、次を待つ。']},
  ruse: {name:'奇将', formation:6, style:'転進と陽動', lines:['さて、どちらの橋だろうな。','目を引くのは片翼だけでいい。']},
} as const;
export type Officer = keyof typeof officers;

/** The scoring boundary accepts the same anonymous projection as the field adviser. */
export function command(view:TacticalView, officer:Officer, difficulty:Difficulty, seed:number):Move {
  if(view.turn!==2 || view.side!==2 || !view.legalMoves.length) throw Error('敵将の手番外');
  const random=seededRandom(seed);
  const intel=officer==='sage'?inferEnemies(view):[];
  const pressure=view.pieces.some(p=>!p.known && anchors(p.position)[0].y>=6);
  const last=[...view.history].reverse().find(e=>e.kind==='MOVE' && e.actor===2);
  const wing=last?.kind==='MOVE'?anchors(last.move.to)[0].x<3:random()<.5;
  const orders=view.legalMoves.map(move=>{
    const unit=view.pieces.find(p=>p.position===move.from);
    if(!unit?.known || unit.type==='flag' || unit.owner!==2) throw Error('出発地点が不正です');
    const type=unit.type, senior=PIECES[type].captures;
    const a=anchors(move.from)[0], b=anchors(move.to)[0], gain=a.y-b.y;
    const attack=view.pieces.some(p=>!p.known && p.position===move.to);
    let score=evaluateMove(view,move).total;
    if(officer==='rush') score+=gain*4+(attack?14:0)+(senior?3:0);
    if(officer==='guard') score+=(attack?(senior?-10:6)+(b.y>=5?13:0):0)-(pressure?gain*6:Math.max(0,gain-1)*3);
    if(officer==='ruse') score+=((b.x<3)!==wing?8:0)+(a.x!==b.x?6:0)+(senior?0:3)+random()*8;
    if(officer==='sage' && attack){
      const targets=intel.find(h=>h.position===move.to)?.candidates??[];
      // Score support from possible outcomes. No distribution or hidden truth.
      const margin=targets.reduce((n,t)=>{
        if(t==='flag') return n;
        const outcome=combat(type,t);
        return n+(outcome==='ATTACKER'?1:outcome==='MUTUAL'?(senior?-.8:0):-1);
      },0);
      score+=margin*22/Math.max(1,targets.length)+(targets.length===1?Math.sign(margin)*12:0);
    }
    if(senior && move.to===hq(1) && !attack) score=5000;
    return {move,score:score+random()*(difficulty==='easy'?29:1.8)};
  });
  return {...orders.sort((a,b)=>b.score-a.score)[0].move};
}
