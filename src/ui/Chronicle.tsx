import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, Piece } from '../game/types';
import { chronicleFrames, chronicleView } from '../intelligence/chronicle';
import { chronicleStory } from '../intelligence/chronicleStory';
import { BattlefieldView } from '../battlefield3d/BattlefieldView';
import {cinemaPlaybackRetime,cinemaPlaybackSchedule,cinemaShot} from '../battlefield3d/cinemaPresentation';
import type {CinemaPlaybackSchedule} from '../battlefield3d/cinemaPresentation';
import {useMobileScreen} from '../battlefield3d/viewport';
import { Board } from './Board';
import { CommandDeck } from './CommandDeck';
import {playCue} from './sound';
import {kanjiNumber,tvActAt,tvActs,tvDateCaption,tvNextHighlight,tvTicks} from './tvBroadcast';
const chapterIcons:Record<string,string>={開戦:'⚑',序盤:'➜',初接触:'⚔',初の突破:'↗',本陣圧迫:'⌂',重要駒撃破:'◆',決定打:'★',終局:'◎'};
const outcomeText={ATTACKER:'攻撃側勝利',DEFENDER:'防御側勝利',MUTUAL:'相打ち'};
const reasons={HQ_CAPTURE:'司令部占領',CAPTURERS_ELIMINATED:'片側の占領可能駒全滅',BOTH_CAPTURERS_ELIMINATED:'双方の占領可能駒全滅',NO_LEGAL_MOVES_BOTH:'双方合法手なし',FIFTY_NONCOMBAT_MOVES:'非戦闘50手'};

export function Chronicle({ startAt=0, game, initial, onClose, onSave, onTitle, recordedAt }: { startAt?:number; game: GameState; initial: { readonly p1: readonly Piece[]; readonly p2: readonly Piece[] }; onClose(): void; onSave?(): void; onTitle?(): void; /** ISO time the match was recorded, for the broadcast date caption. */ recordedAt?: string }) {
 const recording=useMemo(()=>{try{const frames=chronicleFrames(game,initial);return {frames,...chronicleStory(frames)};}catch{return null;}},[game,initial]);
 const mobile=useMobileScreen();
 const renderCompletion=useRef({index:-1,ready:false,due:false});
 const [index,setIndex]=useState(startAt),[playing,setPlaying]=useState(startAt>0),[speed,setSpeed]=useState(1),[fallback,setFallback]=useState(false),[intro,setIntro]=useState(startAt===0),[chapterOverride,setChapterOverride]=useState<string|null>(null);
 if(renderCompletion.current.index!==index)renderCompletion.current={index,ready:false,due:false};
 useEffect(()=>{if(!intro)return;const timer=setTimeout(()=>setIntro(false),2500);return()=>clearTimeout(timer);},[intro]);
  const playbackClock=useRef<{index:number;speed:number;elapsed:number;startedAt:number|null;schedule:CinemaPlaybackSchedule}>({index:-1,speed:1,elapsed:0,startedAt:null,schedule:{march:0,clash:0,exit:0,duration:0,tail:0}});
  const [pageVisible,setPageVisible]=useState(()=>typeof document==='undefined'||document.visibilityState!=='hidden');
  useEffect(()=>{const updateVisibility=()=>setPageVisible(document.visibilityState!=='hidden');document.addEventListener('visibilitychange',updateVisibility);return()=>document.removeEventListener('visibilitychange',updateVisibility);},[]);
  useEffect(() => {
    if (!recording) return;
    const scene = recording.scenes[index];
    const event = [...recording.frames[index].events].reverse().find(e => e.kind === 'MOVE');
    const schedule=cinemaPlaybackSchedule(scene,speed,index>0,!!event?.battle),clock=playbackClock.current;
    if(clock.index!==index){clock.index=index;clock.speed=speed;clock.elapsed=0;clock.startedAt=null;clock.schedule=schedule;}
    else{
      if(clock.startedAt!==null){clock.elapsed=Math.min(clock.schedule.duration,clock.elapsed+Math.max(0,performance.now()-clock.startedAt));clock.startedAt=null;}
      if(clock.speed!==speed){clock.elapsed=cinemaPlaybackRetime(clock.elapsed,clock.schedule,schedule);clock.speed=speed;clock.schedule=schedule;}
    }
    if(!playing||!pageVisible||intro)return;
    const startedAt=performance.now();clock.startedAt=startedAt;
    const timer=setTimeout(()=>{if(index>=recording.frames.length-1){renderCompletion.current.due=true;if(renderCompletion.current.ready||fallback)setPlaying(false);}else {setChapterOverride(null);setIndex(i=>i+1);}},Math.max(0,schedule.duration-clock.elapsed));
    return()=>{clearTimeout(timer);if(clock.startedAt===startedAt){clock.elapsed=Math.min(clock.schedule.duration,clock.elapsed+Math.max(0,performance.now()-startedAt));clock.startedAt=null;}};
  }, [playing, index, speed, recording, pageVisible,intro,fallback]);
 useEffect(()=>{if(!playing||!index||!recording)return;const event=[...recording.frames[index].events].reverse().find(e=>e.kind==='MOVE');if (!event?.battle) playCue(recording.chapters.some(c=>c.index===index)?'analysis':'move');
   else if (fallback || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) playCue('battle');
 },[index,playing,recording,fallback]);
 const baseView=useMemo(()=>recording?chronicleView(recording.frames[index],game,[...initial.p1,...initial.p2]):null,[recording,index,game,initial]);
 // Several highlights recorded on one move share a single act, so chapter numbers never jump (第1章 → 第5章).
 const acts=useMemo(()=>recording?tvActs(recording.chapters):[],[recording]),act=tvActAt(acts,index);
 const scene=recording?.scenes[index],actTitle=chapterOverride&&act?.index===index?chapterOverride:act?.title;
 const chapterTitle=act?`第${kanjiNumber(act.number)}章 · ${actTitle}`:'戦史再現';
 const event=recording?[...recording.frames[index].events].reverse().find(e=>e.kind==='MOVE'):undefined;
 const subtitle=scene?`${scene.move}${event?.battle?' · 戦闘 / '+outcomeText[event.battle]:index?' · 移動':''}`:'';
 const summary=game.result?`${reasons[game.result.reason]} · 全${game.moveCount}手 · 戦闘${game.events.filter(e=>e.kind==='MOVE'&&e.battle).length}回`:'';
 // The narration hold after a move becomes a slow camera drift in the renderer.
 const dwell=scene?Math.max(0,cinemaPlaybackSchedule(scene,speed,index>0,!!event?.battle).tail-150):0;
 const movieView=useMemo(()=>baseView&&scene?({...baseView,cinematic:{shot:cinemaShot(scene,index,!!event?.battle),title:scene.title,chapter:chapterTitle,subtitle,summary,ending:index===recording!.frames.length-1,speed,playing,dwell,intro:intro&&index===0}}):null,[baseView,scene,index,chapterTitle,subtitle,summary,recording,speed,playing,dwell,intro]);
 const keys=useRef<(e:KeyboardEvent)=>void>(()=>{});
 useEffect(()=>{const listener=(e:KeyboardEvent)=>keys.current(e);window.addEventListener('keydown',listener);return()=>window.removeEventListener('keydown',listener);},[]);
 if(!recording||!movieView||!scene)return <section><p role="alert">棋譜を再現できません。元の保存対局は変更していません。</p><button onClick={onClose}>結果画面へ戻る</button></section>;
 const {frames,chapters}=recording,frame=frames[index];
 const seek=(value:number,title:string|null=null)=>{playbackClock.current.index=-1;setIntro(false);setPlaying(false);setChapterOverride(title);setIndex(value);};
 const restart=()=>{playbackClock.current.index=-1;setChapterOverride(null);setIndex(0);setIntro(true);setPlaying(true);};
 const play=()=>{if(!playing&&index===frames.length-1){restart();return;}setPlaying(p=>!p);};
 const last=frames.length-1,nextHighlight=tvNextHighlight(acts,index,last);
 const skip=()=>{playbackClock.current.index=-1;setIntro(false);setChapterOverride(null);setIndex(nextHighlight);if(nextHighlight>=last)setPlaying(false);};
 // Broadcast remote: Space/K play-pause, ←/→ step, N next highlight, Esc skips the title card.
 keys.current=e=>{const el=e.target as HTMLElement|null;if(e.altKey||e.ctrlKey||e.metaKey||el&&(/^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY)$/.test(el.tagName)||el.isContentEditable))return;
  if(e.key===' '||e.key==='k'||e.key==='K'){e.preventDefault();if(intro)setIntro(false);play();}else if(e.key==='ArrowRight'&&index<last){e.preventDefault();seek(index+1);}else if(e.key==='ArrowLeft'&&index>0){e.preventDefault();seek(index-1);}else if((e.key==='n'||e.key==='N')&&index<last){e.preventDefault();skip();}else if(e.key==='Escape'&&intro){setIntro(false);}};
 const transport=<><div className="chronicle-controls">{(!mobile||fallback)&&<><button className="secondary" disabled={!index} onClick={()=>seek(index-1)}>前の手</button><button className="primary" onClick={play}>{playing?'一時停止':index===frames.length-1?'最初から再生':'再生'}</button><button className="secondary" disabled={index===frames.length-1} onClick={()=>seek(index+1)}>次の手</button></>}<button className="secondary tv-skip" aria-label="次の見どころへ" title="次の見どころへ（N）" disabled={index===last} onClick={skip}>{mobile?'⏭':'次の見どころ ⏭'}</button><label>速度 <select aria-label="再現速度" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{[.5,1,2].map(v=><option key={v} value={v}>{v}倍</option>)}</select></label><span>{playing?'再生中':'一時停止'} · {index} / {game.moveCount}手</span></div><label className="chronicle-slider">手数 <input aria-label="再現手数" type="range" min="0" max={frames.length-1} value={index} onChange={e=>seek(Number(e.target.value))}/></label></>;
 const commands=<CommandDeck><p className="next-action">見どころ → 再生。速度と手数で見たい場面へ。</p><div className="actions"><button className="secondary" onClick={onClose}>結果画面へ戻る</button>{index!==frames.length-1&&<button onClick={restart}>最初から再生</button>}{onSave&&<button onClick={onSave}>対局を保存</button>}{onTitle&&<button onClick={onTitle}>タイトルへ</button>}</div><nav className="chronicle-chapters" aria-label="戦史の見どころ"><strong>見どころ</strong>{chapters.map(c=><button className="secondary" key={c.index+c.title} aria-label={`${c.title} 第${c.index}手`} aria-pressed={index===c.index&&actTitle===c.title} onClick={()=>seek(c.index,c.title)}><span aria-hidden="true">{chapterIcons[c.title]??'◆'} </span>{c.title}<small>第{c.index}手</small></button>)}</nav></CommandDeck>;
 // Select at most three existing sentences; the full verified commentary remains available.
 const sentences=scene.text.split('。').map(s=>s.trim()).filter(Boolean),short=[...sentences.slice(0,scene.kinds.includes('summary')?2:3),...(scene.kinds.includes('summary')&&sentences.length>2?[sentences.at(-1)!]:[])].join('。')+'。';
 const narration=<div className="chronicle-commentary" role="status" aria-label="戦史解説" data-kinds={scene.kinds.join(' ')}><small>戦史官 / CHRONICLE NARRATOR · {index===0?'序章':index===game.moveCount?'終章':`第${index}手の記録`}</small><h4>{scene.title}</h4><p>{short}</p><details><summary>詳しい記録</summary><p>{scene.text}</p></details><small>正式棋譜から生成した事実解説</small></div>;
 const chapterOverlay=<div className="theater-chapter tv-bug" key={chapterTitle} aria-label="章タイトル"><small><b>戦史再現 特別編</b>{chapterTitle}</small><strong>{scene.title}</strong></div>;
 const side=event?event.actor===1?'own':'cpu':'none',battleText=event?.battle?outcomeText[event.battle]:null,ticks=tvTicks(acts,last);
 const card=act&&act.index===index&&!intro&&(playing||chapterOverride!==null||index>0)?<div className="tv-chapter-card" key={'act'+act.number+'-'+index} aria-hidden="true"><small>CHAPTER {act.number}</small><strong><span>第{kanjiNumber(act.number)}章</span>{actTitle}</strong>{act.also.length>0&&<em>{act.also.join(' · ')}</em>}<i>第{index}手</i></div>:null;
 const date=tvDateCaption(recordedAt);
 const titleOverlay=<><div className="tv-frame" aria-hidden="true"><i className="tv-dof tv-dof-top"/><i className="tv-dof tv-dof-bottom"/><i className="tv-vignette"/><i className="tv-grain"/><i className="tv-bar tv-bar-top"/><i className="tv-bar tv-bar-bottom"/></div>
  {!mobile&&chapterOverlay}
  <div className="tv-timecode" aria-hidden="true"><span className={playing?'tv-live is-on':'tv-live'}>{playing?'● 再生中':'Ⅱ 停止中'}</span><strong>第{index}手</strong><small>/ {game.moveCount}手</small></div>
  {card}
  <div className={'theater-lower-third chronicle-event tv-lower-third tv-side-'+side} key={'lt'+index} role="status" aria-label="再現中の手"><span className="tv-tab">{side==='own'?'自軍':side==='cpu'?'CPU':'布陣'}</span><span className="tv-lines"><strong>第{index}手 · {subtitle}</strong>{scene.kinds.some(k=>k!=='opening')&&<small>{scene.title}</small>}</span>{battleText&&<span className="tv-badge">{battleText}</span>}</div>
  <div className="tv-progress" aria-hidden="true"><i style={{width:`${last?index/last*100:0}%`}}/>{ticks.map(t=><b key={t.number} style={{left:`${t.at}%`}}/>)}</div>
  {intro&&<div className="theater-intro tv-title" aria-label="戦史の導入"><small>CHRONICLE THEATER · 特別編</small><h3>戦史再現 — 二つの本陣</h3><p className="tv-caption">{date&&<span>{date} 記録</span>}<span>戦場：両軍本陣を結ぶ盤上戦域</span></p><p>全{game.moveCount}手 · 先手 {game.firstPlayer===1?'自軍':'CPU'} · 全{acts.length}章</p><p className="tv-tease">結末は終章で</p><button onClick={()=>setIntro(false)}>導入をスキップ</button></div>}</>;
 return <section className={'chronicle television tv-special'+(fallback?' has-fallback':'')+(playing?' is-playing':'')} aria-label="戦史再現"><div className="chronicle-heading"><div><small>CHRONICLE THEATER · 終局後の正式記録</small><h3>戦史再現 — 二つの本陣</h3></div></div><p className="chronicle-provenance">棋譜に基づく再現。地形・兵員数・動作は演出です。</p><BattlefieldView stageHeading={mobile?chapterOverlay:undefined} stageOverlay={titleOverlay} playback={transport} primaryCommands={()=><>{mobile&&<><button aria-label="前の手" disabled={!index} onClick={()=>seek(index-1)}>前</button><button className="primary" onClick={play}>{playing?'一時停止':index===frames.length-1?'最初から再生':'再生'}</button><button aria-label="次の手" disabled={index===frames.length-1} onClick={()=>seek(index+1)}>次</button></>}</>} caption={narration} commands={commands} state={movieView} onSiteSelect={()=>{}} onLaneSelect={()=>{}} onReplayComplete={moveCount=>{if(moveCount===renderCompletion.current.index){renderCompletion.current.ready=true;if(renderCompletion.current.due)setPlaying(false);}}} onUnavailable={()=>setFallback(true)}/>{fallback&&<Board pieces={frame.pieces} perspective={1} selected={null} disabled onSelect={()=>{}}/>}</section>;
}
