import { useEffect, useState } from 'react';
import { PIECES } from '../game/pieces';
import { record, totals, type study, type Summary } from './analysis';

export function useRecord(result:ReturnType<typeof study>) {
  const [list,setList]=useState<Summary[]|null>([]);
  useEffect(()=>{
    if(!result)return;
    try{setList(record(result.summary));}catch{setList(null);}
  },[result]);
  return list;
}

export function Report({result,list,jump}:{result:NonNullable<ReturnType<typeof study>>; list:Summary[]|null;jump:(ply:number)=>void}){
  const r=result.summary;
  const i=list?.findIndex(v=>v.id===r.id)??-1;
  const prior=list?.slice(0,Math.max(0,i)).reverse().find(v=>v.mission===r.mission&&v.rival===r.rival);
  const accuracy=(v:Summary)=>v.guesses?Math.round(v.hits/v.guesses*100)+'%':'記録なし';
  return <section className="study">
    <b>戦術研究　{r.mission>=0?(r.badge?'★ 作戦達成':'目標未達') : ''}</b>
    <p>{r.plies}手{r.mission>=0?'（出題後）':''} · 的中率 {accuracy(r)}
      {prior&&<small>前回の同条件　{prior.plies}手 · 的中率 {accuracy(prior)}</small>}</p>
    <small>{list?'通算　'+totals(list):'通算記録を保存できませんでした'}</small>
    <p>全棋譜　{result.turns}戦闘 / 占領戦力の損失 {result.seniorLost}枚<br/>
      <strong>参謀の見立て</strong>　{result.advice}</p>
    <div className="study-picks">{result.picks.map(p=><button key={p.ply} onClick={()=>jump(p.ply)}>▶ {p.ply}手　{p.title}</button>)}</div>
    <details><summary>自軍の駒別戦績 · 撃破 / 相打ち / 敗退</summary>
      <div className="study-grid">{result.stats.map(s=><span key={s.type}>{PIECES[s.type].label}　{s.win} / {s.tie} / {s.loss}</span>)}</div></details>
  </section>;
}
