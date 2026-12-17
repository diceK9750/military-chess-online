/** Fixed cue catalogue: no secret information can choose a sound. */
export const EFFECT_KEYS = ['E01','E02','E03','E04','E05','E06','E07','E08','E09','E10','E11','E12','E13','E14','E15','select','move','analysis','battle','end','heavy','air','cavalry','neutral'] as const;
export type EffectKey=typeof EFFECT_KEYS[number];
export const EFFECT_SLOT=1.4;
let buffer:AudioBuffer|null=null,owner:AudioContext|null=null;
const active=new Set<AudioBufferSourceNode>();
export function stopEffects(){for(const node of active){try{node.stop();}catch{/* finished */}}active.clear();}
export function clearEffects(){stopEffects();buffer=null;owner=null;}
export async function loadEffects(context:AudioContext){
  if(typeof context.decodeAudioData!=='function'||typeof fetch!=='function')return;
  owner=context;buffer=null;
  try{const r=await fetch(`${import.meta.env.BASE_URL}cinematic/effects.mp3`);if(!r.ok)return;const decoded=await context.decodeAudioData(await r.arrayBuffer());if(owner===context&&decoded.duration>=EFFECT_KEYS.length*EFFECT_SLOT-.08)buffer=decoded;}catch{/* legacy synthesized cues remain available */}
}
export function playEffect(ctx:AudioContext,key:EffectKey,volume=.45){
  if(owner!==ctx||!buffer||ctx.state!=='running')return false;
  try{const index=EFFECT_KEYS.indexOf(key);if(index<0)return false;const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=volume;source.connect(gain);gain.connect(ctx.destination);active.add(source);source.onended=()=>{active.delete(source);source.disconnect();gain.disconnect();};source.start(0,index*EFFECT_SLOT,EFFECT_SLOT-.02);return true;}catch{return false;}
}
