import './notebook.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SITES, anchors, isHQ } from '../game/board';
import { PIECES, PIECE_TYPES } from '../game/pieces';
import type { PieceType, Site } from '../game/types';
import { inferEnemies } from '../intelligence/inference';
import type { TacticalView } from '../intelligence/public';
import { briefing } from '../strategic/analysis';
import { confidence, blank, ORDERS, hasNote, type Book, type Note, type Order } from './notebook';
import { changeFor, placementReason, type Track } from './tracks';

interface Props {
  review?:React.ReactNode;
  dispatch?:string;
  view:TacticalView;
  tracks:{all:Track[];live:Map<Site,Track>};
  book:Book;
  status:string;
  warning:string;
  save(book:Book):void;
  close():void;
  initial:Site;
  answers?:ReadonlyMap<Site,PieceType>;
}
const layout=[...SITES].sort((a,b)=>anchors(b)[0].y-anchors(a)[0].y);
const label = (site:Site) => site==='HQ-P1'?'自陣HQ':site==='HQ-P2'?'敵陣HQ':site;
const names = (types:readonly PieceType[])=>types.map(t=>PIECES[t].label).join('・');

function Debrief({book,tracks,answers,review}:Pick<Props,'book'|'tracks'|'review'> & {answers:ReadonlyMap<Site,PieceType>}) {
  const records = tracks.all.map(t=>({...t,actual:answers.get(t.origin),note:book.notes[t.origin]}))
    .sort((a,b)=>Number(!!b.note)-Number(!!a.note));
  const guesses = records.filter(r=>r.note?.guess && r.actual);
  const correct = guesses.filter(r=>r.note?.guess===r.actual);
  return <div className="debrief">
    <p className="fact"><b>終局後の公開記録</b>　{guesses.length ? '予想 '+guesses.length+' 件中 '+correct.length+' 件が一致' : '駒種の予想はありません'}</p>
    {review}
    <p>初期位置から追跡した敵駒です。退場した駒も照合できます。</p>
    <div className="debrief-row headings"><span>初期 → 最終</span><span>自分の予想</span><span>実際の駒</span><span>照合</span></div>
    {records.map(({origin,at,last,actual,note},i)=><div key={origin} style={{animationDelay:i*32+'ms'}} className="debrief-row" data-origin={origin}>
      <span>{label(origin)} → {label(last)}{!at&&<small>退場</small>}</span>
      <b>{note?.star?'★ ':''}{note?.guess ? PIECES[note.guess].label : '―'}</b>
      <strong>{actual?PIECES[actual].label:'記録なし'}</strong>
      <span data-hit={!!note?.guess&&note.guess===actual}>{!note?.guess || !actual ? '―' : note.guess===actual ? '一致':'相違'}</span>
      {note?.trail?.length?<small>予想の推移　{note.trail.map(v=>v.ply+'手 '+PIECES[v.type].label+(v.level?'（'+v.level+'）':'')).join(' → ')}</small>:null}
      {note?.text && <small>手記　{note.text}</small>}
    </div>)}
  </div>;
}

/** Mounted only on request. An inert background prevents board gestures and double commits. */
export default function Notebook({view,tracks,book,status,warning,save,close,initial,answers,review,dispatch}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [site, setSite]=useState(initial);
  const scroll=useRef<HTMLDivElement>(null);
  const grid=useRef<HTMLDivElement>(null);
  const hypotheses=useMemo(()=>answers ? [] : inferEnemies(view),[view,answers]);
  const track=tracks.live.get(site);
  const note=track && book.notes[track.origin] || blank;
  const current=hypotheses.find(h=>h.position===site);
  const delta=useMemo(()=>track && current && changeFor(view,track,current),[view,track,current]);
  const order=book.orders[site];
  const report=briefing(view);
  const path=track?[track.origin,...view.history.filter(e=>e.kind==='MOVE').filter(e=>e.actor!==view.side&&track.actions.includes(e.moveNumber)).map(e=>e.move.to)]:[];
  const recorded=tracks.all.filter(t=>book.notes[t.origin]);
  const own = new Map(view.pieces.filter(p=>p.known).map(p=>[p.position,p.type]));
  useEffect(()=>{
    const d=dialog.current!;
    if (d.showModal) d.showModal(); else d.open=true;
    return ()=>d.close?.();
  },[]);
  function change(patch:Partial<Note>) {
    if (!track || answers) return;
    const notes={...book.notes}, next={...note,...patch};
    if(patch.guess!==undefined && patch.guess!==note.guess) delete next.confidence;
    if(!next.guess) {delete next.trail;delete next.confidence;}
    else if(patch.guess!==undefined||'confidence' in patch) {
      const trail=[...(note.trail??[])];
      if(trail.at(-1)?.type===next.guess && trail.at(-1)?.ply===view.moveCount)trail.pop();
      next.trail=[...trail,{ply:view.moveCount,type:next.guess,level:next.confidence}].slice(-16);
    }
    if (hasNote(next)) notes[track.origin]=next;
    else delete notes[track.origin];
    save({...book,notes});
  }
  function orderHere(value:Order) {
    const orders={...book.orders};
    if (order===value) delete orders[site]; else orders[site]=value;
    save({...book,orders});
  }
  function pick(position:Site) {
    setSite(position);
    if(scroll.current) scroll.current.scrollTop=0;
    if (window.matchMedia?.('(max-width:525px)').matches)
      requestAnimationFrame(()=>scroll.current?.scrollIntoView?.({block:'start'}));
  }
  const title=answers?'推理の答え合わせ':'作戦帳';
  return <dialog ref={dialog} className="notebook" aria-label={title} onCancel={event=>{event.preventDefault();close();}}>
    <div className="notebook-head">
      <div><small>第 {view.moveCount} 手　／　{answers?'全駒公開':'諜報・作戦'}</small><h3>{title}</h3></div>
      {!answers&&<button aria-pressed={book.visible} onClick={()=>save({...book,visible:!book.visible})}>盤上の印 {book.visible?'ON':'OFF'}</button>}
      <button onClick={close} aria-label="作戦帳を閉じる">閉じる</button>
    </div>
    {warning && <p role="alert" className="book-warning">{warning}</p>}
    {answers ? <Debrief review={review} book={book} answers={answers} tracks={tracks}/> :
    <div className="notebook-body">
      <div className="map-column" ref={grid}>
        <div className="field-map" role="group" aria-label="記録する地点">
          {layout.map(pos=>{
            const enemy=tracks.live.get(pos), unit=own.get(pos), saved=enemy && book.notes[enemy.origin], plan=book.orders[pos];
            return <button key={pos} data-trail={path.length>1&&path.includes(pos)?path.lastIndexOf(pos)+1:undefined} data-side={enemy?'enemy':unit?'own':'empty'} data-hq={isHQ(pos)} data-site={pos}
              aria-label={pos+' '+(enemy?'敵駒':unit?PIECES[unit].label:'空き')+(saved?' メモあり':'')+(plan?' '+ORDERS[plan]:'')}
              aria-pressed={site===pos} onClick={()=>pick(pos)}>
              <span>{label(pos)}</span><small>{saved?.star?'★':saved?'筆':enemy?'？':unit?'◆':'·'}{plan&&ORDERS[plan][0]}</small>
            </button>;
          })}
        </div>
        <small>{path.length>1?'足跡　'+path.join(' → '):'赤は敵駒。地点を選んで記録'}</small>
        {recorded.length>0 && <details className="book-index"><summary>推理メモ {recorded.length} 件</summary>
          {recorded.map(t=><button key={t.origin} onClick={()=>t.at&&pick(t.at)} disabled={!t.at}>
            {t.at?label(t.at):label(t.origin)+'発・退場'} {book.notes[t.origin]?.star?'★':''}
            {book.notes[t.origin]?.guess?PIECES[book.notes[t.origin]!.guess as PieceType].label+'？':''} {book.notes[t.origin]?.text}
          </button>)}
        </details>}
      </div>
      <div className="case-file" ref={scroll} key={site}>
        <div className="file-title"><h4>{label(site)}　{track?'敵駒':own.has(site)?'自軍':'空き'}</h4>
          <button className="map-back" onClick={()=>grid.current?.scrollIntoView?.({block:'start'})}>地図へ</button>
          <small role="status">{status}</small></div>
        {dispatch&&<strong className="dispatch-note">{dispatch}</strong>}
        {track && current && delta ? <>
          <div className="fact"><b>公開記録</b>　{label(track.origin)} 発 · {track.actions.length} 件
            <div>{current.evidence.length?current.evidence.join(' ／ '):placementReason(track.origin)}</div>
            {track.actions.length>0 && <details><summary>移動・交戦の履歴</summary>
              {view.history.filter(e=>e.kind==='MOVE' && track.actions.includes(e.moveNumber)).map(e=>e.kind==='MOVE'&&
                <div key={e.moveNumber}>第{e.moveNumber}手　{e.move.from} → {e.move.to}　{e.battle?e.battle==='MUTUAL'?'相打ち':(e.actor===view.side)===(e.battle==='ATTACKER')?'自軍勝利':'敵軍勝利':'移動'}</div>)}
            </details>}
          </div>
          <div className="deduction">
            <strong>推理候補　{delta.before} → {delta.now} 種</strong>
            <small>{delta.number?'第'+delta.number+'手の前後':'配置条件を反映'} · 未確定</small>
            {delta.removed.length>0 && <details><summary>除外された {delta.removed.length} 種</summary>{names(delta.removed)}</details>}
          </div>
          <div className="manual">
            <label>自分の予想
              <select aria-label="駒種の予想" value={note.guess} onChange={e=>change({guess:e.target.value as Note['guess']})}>
                <option value="">未記入</option>
                {PIECE_TYPES.map(t=><option key={t} value={t}>{PIECES[t].label}{current.candidates.includes(t)?'':'（候補外）'}</option>)}
              </select>
            </label>
            <button aria-label="重要駒の疑い" aria-pressed={note.star} onClick={()=>change({star:!note.star})}>{note.star?'★':'☆'} 重要</button>
          </div>
          {note.guess&&<div className="certainty">自信度（任意）{confidence.map(level=>
            <button key={level} aria-pressed={note.confidence===level} onClick={()=>change({confidence:note.confidence===level?undefined:level})}>{level}</button>)}</div>}
          {note.guess && !current.candidates.includes(note.guess) && <p className="book-warning">予想した駒は現在の候補から外れています。</p>}
          <div className="possibilities" role="group" aria-label="公開情報からの候補">
            {current.candidates.map(t=><button key={t} aria-label={PIECES[t].label+'と予想'} aria-pressed={note.guess===t}
              onClick={()=>change({guess:note.guess===t?'':t})}>{PIECES[t].label}</button>)}
          </div>
          <div className="memo-line"><input aria-label="推理メモ" placeholder="推理メモ（80字まで）" maxLength={80} value={note.text} onChange={e=>change({text:e.target.value})} autoComplete="off"/>
            <button onClick={()=>change(blank)} disabled={!hasNote(note)}>推理を解除</button></div>
        </> : <p>敵駒を選ぶと候補の変化と推理メモを確認できます。</p>}
        <div className="field-order">
          <strong>地点の印</strong> <small>駒が動いても残ります</small>
          <div>{(Object.keys(ORDERS) as Order[]).map(o=><button key={o} data-order={o} aria-pressed={order===o} onClick={()=>orderHere(o)}>{ORDERS[o]}</button>)}</div>
        </div>
        <div className="intel-brief">{report.facts}<br/><b>参謀の見立て</b>　{report.comment}</div>
        <p className="book-end">予想と★は敵駒を追跡します。同じボタンで解除。メモはこのブラウザ専用で、対局ファイルには含まれません。</p>
      </div>
    </div>}
  </dialog>;
}
