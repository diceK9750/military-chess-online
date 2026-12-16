import { useRef, useState } from 'react';
import { LocalGame } from '../ui/LocalGame';
import { advanceSavedMatch } from '../save/match';
import type { Difficulty } from '../cpu/strategy';
import { officers, type Officer } from './command';
import { ledger, totals, type Summary } from './analysis';
import { launch, missions, restore, sortieKey, type Sortie } from './operations';

function load(){
  try{
    const raw=localStorage.getItem(sortieKey);
    return {saved:raw?restore(raw):null,raw};
  }catch{return {saved:null,raw:null,blocked:true};}
}
function history(){
  try{return ledger();}catch{return null;}
}

export default function Operations({exit,active}:{exit:()=>void;active:(v:boolean)=>void}) {
  const [start]=useState(load), expected=useRef(start.raw);
  const [saved,setSaved]=useState(start.saved), [playing,play]=useState(false);
  const [warning,warn]=useState(start.blocked?'保存データを保護中。今回は一時プレイです。':'');
  const [level,choose]=useState<Difficulty>('normal');
  const [tab,switchTab]=useState(0);
  const records=history();
  function store(value:Sortie) {
    setSaved(value);
    if(start.blocked)return;
    try{
      if(localStorage.getItem(sortieKey)!==expected.current) throw Error();
      const next=JSON.stringify(value);
      localStorage.setItem(sortieKey,next);
      expected.current=next;
    } catch {warn('作戦を保存できません。空き容量・別タブの変更をご確認ください。');}
  }
  function enter(value:boolean) {play(value);active(value);}
  function begin(index:number, rival:Officer) {
    if(saved&&!saved.match.game.result&&!window.confirm('進行中の作戦を置き換えます。通常対局は残ります。'))return;
    store(launch(index,rival,level,crypto.getRandomValues(new Uint32Array(1))[0]));
    enter(true);
  }
  if(playing&&saved){
    const {match,mission}=saved;
    return <>{warning&&<p role="alert">{warning}</p>}
      <LocalGame key={match.localGameId} initial={match.game} notebookId={match.localGameId} mission={mission}
        mode="cpu" difficulty={match.difficulty} cpuSeed={match.cpuSeed} initialPlacements={match.initialPlacements}
        recordedAt={match.createdAt} onTitle={()=>enter(false)}
        onNewGame={()=>{store(launch(mission.index,mission.officer,match.difficulty,match.cpuSeed));}}
        onChange={game=>store({mission,match:advanceSavedMatch(match,game)})}/></>;
  }
  const completed=(r:Summary)=>r.badge&&r.mission>=0;
  return <section className="war-room">
    <div className="war-banner"><div><small>STRATEGIC DOMINION　/　{import.meta.env.APP_VERSION}</small><h1>作戦本部</h1></div>
      <button onClick={exit}>タイトルへ</button></div>
    <p>通常対局と別に、最後の作戦をこの端末に自動保存。評価は勝敗に影響しません。</p>
    {warning&&<p role="alert">{warning}</p>}
    {saved&&<button className="resume-order" onClick={()=>enter(true)}>
      {saved.match.game.result?'結果を確認':'作戦を再開'}　{missions[saved.mission.index]?.[0]??officers[saved.mission.officer].name} · 第{saved.match.game.moveCount}手 →</button>}
    <nav aria-label="作戦選択">{['戦役　'+new Set(records?.filter(completed).map(r=>r.mission)).size+'/7','敵将と対戦'].map((label,i)=>
      <button key={i} aria-pressed={tab===i} onClick={()=>switchTab(i)}>{label}</button>)}</nav>
    {tab===0?<div className="operation-grid">{missions.map(([name,hint,rival],index)=>{
      const past=records?.filter(r=>r.mission===index);
      return <button key={index} onClick={()=>begin(index,rival)}><small>第 {index+1} 戦　/　{officers[rival].name}</small>
        <strong>{name}</strong><span>{hint}</span>
        <b>{past?.some(completed)?'★ 達成 · ':''}{past?.length?past.length+'局 · 再挑戦':'出撃 →'}</b></button>;
    })}</div>:<>
      <div className="challenge-level">難度　{(['easy','normal'] as const).map(l=>
        <button key={l} aria-pressed={level===l} onClick={()=>choose(l)}>{l==='easy'?'稽古':'本気'}</button>)}</div>
      <div className="operation-grid">{(Object.keys(officers) as Officer[]).map(key=>{
        const rival=officers[key],past=records?.filter(r=>r.rival===key&&r.mission<0);
        return <button key={key} onClick={()=>begin(-1,key)}><small>{rival.style}</small><strong>{rival.name}</strong>
          <span>「{rival.lines[0]}」</span><small>{past&&totals(past)}</small><b>{past?.length?'再戦':'挑戦'} →</b></button>;
      })}</div></>}
    <footer>{records?'通算　'+totals(records):'戦績を読み込めません'}<br/>この端末で記録した終局のみ。同じ対局の再読込は除外します。</footer>
  </section>;
}
