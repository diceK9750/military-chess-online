import { scoreUrl, scoreTrack } from '../cinematic/score';
import { useEffect, useRef, useState } from 'react';
import { AUDIO_DUCK_EVENT } from './sound';
import { march, phaseEvent } from '../strategic/march';
export const AUDIO_SETTINGS_KEY = 'military-chess-audio-v1';
type Settings = { enabled: boolean; volume: number };
function readSettings(): Settings {
  try {
    const value = JSON.parse(localStorage.getItem(AUDIO_SETTINGS_KEY) ?? 'null');
    if (value && typeof value.enabled === 'boolean' && typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 1) return { enabled: value.enabled, volume: value.volume };
  } catch { /* Audio preferences must never prevent play. */ }
  return { enabled: false, volume: .25 };
}
export function BgmControls({initialTrack="standard",screen="home",finished=false}:{initialTrack?:string;screen?:string;finished?:boolean}={}) {
  const [settings, setSettings] = useState(readSettings);
  const [pending, setPending] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const audio = useRef<HTMLAudioElement>(null);
  const [track,select]=useState(initialTrack);
  const military=track==="march";
  const [phase,setPhase]=useState(0);
  const mood=useRef(0), stop=useRef<(()=>void)|null>(null);
  useEffect(()=>{
    const update=(e:Event)=>{const v=(e as CustomEvent).detail;if([0,1,2].includes(v)){mood.current=v;setPhase(v);}};
    window.addEventListener(phaseEvent,update);
    return ()=>window.removeEventListener(phaseEvent,update);
  },[]);
  const request = useRef(0);
  const volume=useRef(settings.volume),ducked=useRef(false);
  volume.current=settings.volume;
  useEffect(() => {
    try { localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings)); } catch { /* Optional preference storage. */ }
    if (audio.current) audio.current.volume = settings.volume*(ducked.current?.25:1);
  }, [settings]);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const duck=()=>{ducked.current=true;if(audio.current)audio.current.volume=volume.current*.25;clearTimeout(timer);timer=setTimeout(()=>{ducked.current=false;if(audio.current)audio.current.volume=volume.current;},2600);};
    window.addEventListener(AUDIO_DUCK_EVENT,duck);
    return()=>{window.removeEventListener(AUDIO_DUCK_EVENT,duck);clearTimeout(timer);ducked.current=false;};
  },[]);
  useEffect(() => {
    const element = audio.current;
    return () => { request.current++; element?.pause();stop.current?.();stop.current=null; };
  }, []);
  const desired=scoreUrl(track,screen,phase,finished);
  useEffect(()=>{
    const element=audio.current;
    if(!playing||track!=='adaptive'||!element||element.getAttribute('src')===desired)return;
    const id=++request.current; element.src=desired; element.volume=volume.current*(ducked.current?.25:1);
    void element.play().catch(()=>{if(id===request.current){setPlaying(false);setError('BGMを再開できません。再生ボタンで再開できます。');}});
  },[desired,playing,track]);
  async function toggle() {
    const element = audio.current!;
    const id = ++request.current;
    setError('');
    if (playing || pending) { setPending(false); stop.current?.();stop.current=null;element.pause(); setPlaying(false); setSettings(value => ({ ...value, enabled: false })); return; }
    if(military){
      setPending(true);
      try{
        const ctx=new AudioContext();
        let release:(()=>void)|undefined;
        stop.current=()=>{release?.();void ctx.close().catch(()=>{});};
        await ctx.resume();
        if(id!==request.current)return;
        release=march(ctx,()=>volume.current*(ducked.current?.25:1),()=>mood.current);
        setPlaying(true);setPending(false);setSettings(value=>({...value,enabled:true}));
      } catch {
        if(id!==request.current)return;
        stop.current?.();stop.current=null;setPending(false);setError('軍楽を再生できません。');
      }
      return;
    }
    // Even a saved ON preference requires an explicit gesture after each page load.
    element.src = desired;
    element.volume = settings.volume;
    setPending(true);
    try {
      await element.play();
      if (id !== request.current) return;
      setPending(false); setPlaying(true); setSettings(value => ({ ...value, enabled: true }));
    } catch { if (id === request.current) { setPending(false); setPlaying(false); setError('BGMを再生できません。もう一度お試しください。'); } }
  }
  return <div className="bgm-controls" aria-label="BGM設定">
    <audio ref={audio} loop preload="none" onError={() => { request.current++; setPending(false); setPlaying(false); setError('BGMを読み込めません。対局は続けられます。'); }} />
    <button className="secondary" aria-pressed={playing} onClick={() => void toggle()}>{pending ? 'BGM 読込中・停止' : playing ? 'BGM OFFにする' : settings.enabled ? 'BGM 再生' : 'BGM ONにする'}</button>
    <select className="march-option" aria-label="曲を選択（停止中のみ）" disabled={playing||pending} value={track}
      onChange={e=>select(e.target.value)}>
      <option value="adaptive">映画音楽・自動切替（v5.1）</option>
      <option value="standard">標準曲（従来）</option>
      {([['overture','序曲'],['deployment','軍議'],['march','進軍'],['tension','緊迫'],['clash','交戦'],['decisive','決戦'],['aftermath','戦いの余韻']] as const).map(([key,label])=><option key={'v51-'+key} value={'v51-'+key}>{label}・新編曲</option>)}
      {([['overture','序曲'],['deployment','軍議'],['advance','進軍'],['tension','緊迫'],['clash','交戦'],['decisive','決戦'],['aftermath','戦いの余韻']] as const).map(([key,label])=><option key={key} value={key==='advance'?'march-score':key}>{label}・映画音楽</option>)}
      <option value="march">{military?'軍楽 · '+['行軍','交戦','決戦'][phase]:'軍楽'}</option>
    </select>
    <label>BGM音量 <input aria-label="BGM音量" type="range" min="0" max="100" step="5" value={Math.round(settings.volume * 100)} onChange={event => setSettings(value => ({ ...value, volume: Number(event.target.value) / 100 }))} /></label>
    {track==='adaptive'&&playing&&<small>{({overture:'序曲',deployment:'軍議',march:'進軍',tension:'緊迫',decisive:'決戦',aftermath:'戦いの余韻',clash:'交戦'})[scoreTrack(screen,phase,finished)]}</small>}
    {error && <span role="status">{error}</span>}
  </div>;
}
