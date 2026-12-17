import { playEffect, loadEffects, clearEffects } from '../cinematic/effects';
import type { Duel } from '../battlefield3d/duel';

export type SoundCue='select'|'move'|'analysis'|'battle'|'end';
let context:AudioContext|null=null,enabled=false;
const voices:Readonly<Record<SoundCue,{frequency:number;duration:number;wave:OscillatorType}>>={select:{frequency:320,duration:.065,wave:'triangle'},move:{frequency:190,duration:.12,wave:'triangle'},analysis:{frequency:620,duration:.09,wave:'sine'},battle:{frequency:148,duration:.29,wave:'triangle'},end:{frequency:390,duration:.4,wave:'sine'}};
/** Audio is created/resumed only by the explicit settings gesture; failures are optional and silent. */
export async function enableSound(value:boolean):Promise<boolean> {
  enabled=false;
  if(!value){
    const previous=context;context=null;clearEffects();
    try{await previous?.suspend();}catch{/* Already stopped. */}
    try{await previous?.close();}catch{/* Never reuse a suspended cue. */}
    return false;
  }
  try { const request=context??=new AudioContext();await request.resume();if(context!==request)return false;enabled=true;void loadEffects(context);return true; }catch{return false;}
}
export function playCue(cue:SoundCue) {
  if(!enabled||!context||context.state!=='running')return;
  if(playEffect(context,cue,.30))return;
  try {const voice=voices[cue],osc=context.createOscillator(),gain=context.createGain(),now=context.currentTime;
    osc.type=voice.wave;osc.frequency.setValueAtTime(voice.frequency,now);osc.frequency.exponentialRampToValueAtTime(cue==='battle'?44:Math.max(40,voice.frequency*.6),now+voice.duration);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(cue==='battle'?.045:.022,now+.008);gain.gain.exponentialRampToValueAtTime(.0001,now+voice.duration);
    osc.connect(gain);gain.connect(context.destination);osc.start(now);osc.stop(now+voice.duration);osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }catch{/* Never affect game transitions. */}
}
/** A short, bounded three-voice accent at the visual contact frame. */
export function playContact(cue: Duel) {
  const audio = context;
  if (!enabled || !audio || audio.state !== 'running') return;
  if(playEffect(audio,cue.motif==='shell'||cue.motif==='blast'?'heavy':cue.motif==='dive'?'air':cue.motif==='charge'?'cavalry':'neutral',.36))return;
  try {
    const note = (pitch:number, end:number, wave:OscillatorType, offset:number, length:number, level:number) => {
      const osc=audio.createOscillator(), gain=audio.createGain(), t=audio.currentTime+offset;
      osc.type=wave;
      osc.frequency.setValueAtTime(pitch,t);
      osc.frequency.exponentialRampToValueAtTime(end,t+length);
      gain.gain.setValueAtTime(.0001,t);
      gain.gain.exponentialRampToValueAtTime(level,t+.009);
      gain.gain.exponentialRampToValueAtTime(.0001,t+length);
      osc.connect(gain); gain.connect(audio.destination);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      osc.start(t); osc.stop(t+length);
    };
    const heavy = cue.motif === 'shell' || cue.motif === 'blast';
    note(cue.pitch, cue.defused ? 910 : heavy ? 32 : cue.pitch*.42,
      cue.motif === 'ambush' || cue.defused ? 'sine' : 'triangle',0,heavy ? .32 : .18, cue.critical ? .054 : .04);
    const finish = cue.outcome === 'MUTUAL' ? 50 : cue.outcome === 'DEFENDER' ? 130 : 392;
    note(cue.defused ? 698 : heavy ? 93 : 210,finish,'sine',.072,cue.critical ? .24 : .14,.027);
    const tail=cue.outcome==='MUTUAL'?.5:cue.outcome==='DEFENDER'?.75:1.5;
    note(cue.pitch*tail, cue.pitch*tail*(cue.motif==='standard'?1.33:1.01),
      cue.rings===3?'triangle':'sine',.14,cue.critical?.28:.13,.019);
  } catch { /* Optional audio cannot interrupt the renderer. */ }
}
export function closeSound(){enabled=false;clearEffects();void context?.close().catch(()=>{});context=null;}

export const AUDIO_DUCK_EVENT='military-chess:celebration-audio';
/** Only the already user-enabled audio context is used; no new autoplay permission. */
export function playVictory() {
  if(!enabled||!context||context.state!=='running')return;
  try {
    window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT));
    const now=context.currentTime;
    [392,523.25,659.25,783.99,1046.5].forEach((frequency,i)=>{
      const osc=context!.createOscillator(),gain=context!.createGain(),start=now+1.25+i*.15;
      osc.type='triangle';osc.frequency.value=frequency;gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(.035,start+.02);gain.gain.exponentialRampToValueAtTime(.0001,start+.45);
      osc.connect(gain);gain.connect(context!.destination);osc.start(start);osc.stop(start+.46);osc.onended=()=>{osc.disconnect();gain.disconnect();};
    });
    for(let i=0;i<2;i++){
      const osc=context.createOscillator(),gain=context.createGain(),start=now+1.1+i*.5;
      osc.type='triangle';osc.frequency.setValueAtTime(90,start);osc.frequency.exponentialRampToValueAtTime(35,start+.3);gain.gain.setValueAtTime(.035,start);gain.gain.exponentialRampToValueAtTime(.0001,start+.3);osc.connect(gain);gain.connect(context.destination);osc.start(start);osc.stop(start+.31);osc.onended=()=>{osc.disconnect();gain.disconnect();};
    }
  }catch{/* Celebration can never affect play or saving. */}
}

/** Fixed public event IDs only; no hidden identity or player state enters audio. */
export function playEpic(id:import('../cinematic/events').EpicId) {
  if(!enabled||!context||context.state!=='running')return;
  if(playEffect(context,id,.43))return;
  const motifs:Record<string,number[]>={E01:[147,196,294],E02:[220,330,440],E03:[196,294,392],E04:[65,82,55],E05:[131,196,262],E06:[262,330,523],E07:[87,43,65],E08:[196,247,330],E09:[110,165,220],E10:[98,92,49],E11:[147,220,294],E12:[110,123,147],E13:[196,262,392],E14:[147,220,440],E15:[131,196,262]};
  try{const ctx=context;motifs[id].forEach((f,i)=>{const osc=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.115;osc.type=i===0?'triangle':'sine';osc.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.022,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+.26);osc.connect(g);g.connect(ctx.destination);osc.start(t);osc.stop(t+.27);osc.onended=()=>{osc.disconnect();g.disconnect();};});}catch{/* optional */}
}
