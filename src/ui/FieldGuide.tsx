import { useEffect, useState } from 'react';
import { PIECES, PIECE_TYPES } from '../game/pieces';
import { SITES, anchors, isHQ } from '../game/board';
import { legalMoves } from '../game/movement';
import { combat, COMBAT_TYPES } from '../game/combat';
import type { PieceType } from '../game/types';
import { spriteFrame, spriteUrl, spriteSheet, SPRITE_COLUMNS, IDLE_TICK_MS } from '../battlefield3d/sprites';
import { SPRITE_SHEETS } from '../battlefield3d/spriteSheets';

const position = 'B3';
const notes: Partial<Record<PieceType,string>> = {
  aircraft: '前後は敵味方を飛び越え、左右は1マス。本陣間の直行はC列かD列を選びます。',
  cavalry: '前方2マスは途中が空いているときだけ。スパイと工兵に勝ちます。',
  tank: '前方2マスは途中が空いているときだけ。工兵には注意しましょう。',
  engineer: '縦横の直線を進み、駒は飛び越えません。地雷を取り除けます。',
  spy: '大将に勝てる駒。相手の正体をよく見極めましょう。',
  mine: '動けません。飛行機と工兵に負け、ほかの攻撃には相打ちです。',
  flag: '動けません。戦う直前に、すぐ後ろの味方と同じ強さになります。支えがなければ敗北します。'
};
export function Portrait({type, animate = false}: { type: PieceType; animate?: boolean }) {
  const sheet = spriteSheet({type, owner:1, unknown:false, position});
  const rows = SPRITE_SHEETS[sheet].rows;
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate) return;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    const start = performance.now();
    function sync() {
      window.clearInterval(timer);
      setFrame(0);
      if (motion?.matches || document.hidden) return;
      timer = window.setInterval(() => setFrame(spriteFrame(sheet,performance.now()-start)), IDLE_TICK_MS);
    }
    sync();
    motion?.addEventListener?.('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(timer);
      motion?.removeEventListener?.('change', sync);
      document.removeEventListener('visibilitychange',sync);
    };
  }, [sheet,animate]);
  const col = frame%SPRITE_COLUMNS, row = Math.floor(frame/SPRITE_COLUMNS);
  return <span aria-hidden="true" className="field-portrait" style={{backgroundImage:`url("${spriteUrl(sheet)}")`,
    backgroundSize:`${100*SPRITE_COLUMNS}% ${rows*100}%`,backgroundPosition:`${100*col/(SPRITE_COLUMNS-1)}% ${100*row/(rows-1)}%`}}/>;
}

/** A single public example, projected through the same move and combat tables as play. */
export function FieldGuide({back}:{back:()=>void}) {
  const [type, select] = useState<PieceType>('general');
  const [moving, setMoving] = useState(true);
  const [reduced, setReduced] = useState(false);
  useEffect(()=>{
    const pref = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(!!pref?.matches);
    update();
    pref?.addEventListener?.('change',update);
    return ()=>pref?.removeEventListener?.('change',update);
  },[]);
  const moves = legalMoves([{id:'example',type,owner:1,position}],1);
  const piece=PIECES[type];
  return <section className="field-guide">
    <div className="guide-heading"><h1>駒図鑑</h1><button className="secondary" onClick={back}>タイトルへ戻る</button></div>
    <nav aria-label="駒を選ぶ">{PIECE_TYPES.map(t=><button key={t} aria-pressed={type===t} onClick={()=>select(t)}>{PIECES[t].label}</button>)}</nav>
    <article aria-live="polite">
      <div className="museum"><Portrait type={type} key={type} animate={moving&&!reduced}/>{reduced?<small>動きを減らす設定で静止中</small>:<button className="secondary" onClick={()=>setMoving(v=>!v)}>{moving?'動きを止める':'動きを再生'}</button>}</div>
      <div className="guide-copy">
        <h2>{piece.label}<small>{piece.count}枚{piece.captures?'　司令部を占領可能':''}</small></h2>
        <p>{notes[type]??'前後左右に1マス。上の階級が勝ち、同じ階級なら相打ちです。'}</p>
        <div className="movement-map" role="img" aria-label={moves.length?'B3からの移動先 '+moves.map(m=>m.to).join('、'):'移動不可'}>
          {SITES.map(site=>{
            const {x,y}=anchors(site)[0];
            const target=moves.some(m=>m.to===site);
            return <span key={site} style={{gridRow:9-y,gridColumn:`${x+1} / span ${isHQ(site)?2:1}`}} className={site===position?'origin':target?'reachable':''}>{site===position?'自':target?'●':isHQ(site)?'陣':''}</span>;
          })}
        </div>
        <small>上が前方。自駒を B3 に置いた空の盤面で、● が移動先です。</small>
      </div>
    </article>
    {type!=='flag'&&<div className="guide-matchups"><h3>{type==='mine'?'守るとき':'攻めるとき'}の相性</h3>
      {(['ATTACKER','MUTUAL','DEFENDER'] as const).map((result,i)=>{
        const list=COMBAT_TYPES.filter(other=>type==='mine'?combat(other,type)===(['DEFENDER','MUTUAL','ATTACKER'] as const)[i]&&other!=='mine':combat(type,other)===result);
        return list.length?<p key={result}><b>{['勝ち','相打ち','負け'][i]}</b>{list.map(t=>PIECES[t].label).join('・')}</p>:null;
      })}
      <small>相手が軍旗の場合は、直後の味方で強さが決まります。</small>
    </div>}
  </section>;
}
