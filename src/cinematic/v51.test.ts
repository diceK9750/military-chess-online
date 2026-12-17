import { describe, expect, test, vi, afterEach } from 'vitest';
import { STAGE_DESIGN, readPiecePresentation, stageArt } from './stage';
import { scoreTrack, scoreUrl } from './score';
import { EFFECT_KEYS, EFFECT_SLOT, loadEffects, playEffect, clearEffects } from './effects';
import { VOICE_LINES, enableVoice, playVoice, stopVoice } from './voice';
afterEach(()=>{clearEffects();stopVoice();enableVoice(false);vi.unstubAllGlobals();});
describe('v5.1 presentation catalogue',()=>{
 test('three distinct scenery assets and palettes; geometry stays outside theme',()=>{
   expect(Object.keys(STAGE_DESIGN)).toEqual(['dawn','storm','night']);
   expect(new Set(Object.values(STAGE_DESIGN).map(x=>x.grass)).size).toBe(3);
   expect(new Set(Object.values(STAGE_DESIGN).map(x=>x.landmark)).size).toBe(3);
   expect(stageArt('night')).toMatch(/cinematic\/night.webp$/);
   expect(readPiecePresentation()).toBe('anime');
 });
 test('adaptive music derives solely from public route and phase',()=>{
   expect(scoreTrack('home',2,false)).toBe('overture');
   expect(scoreTrack('cpu-setup',0,false)).toBe('deployment');
   expect([0,1,2].map(p=>scoreTrack('cpu-game',p,false))).toEqual(['march','tension','decisive']);
   expect(scoreTrack('cpu-game',2,true)).toBe('aftermath');
   expect(scoreUrl('standard','home',0,false)).toMatch(/audio\/shenyang.mp3$/);
   expect(scoreUrl('march-score','home',0,false)).toMatch(/cinematic\/march.mp3$/);
 });
 test('24 fixed distinct cues with bounded public access, no bank required for fallback',async()=>{
   expect(EFFECT_KEYS).toHaveLength(24);expect(new Set(EFFECT_KEYS).size).toBe(24);
   const start=vi.fn(),stop=vi.fn(),source={connect:vi.fn(),disconnect:vi.fn(),start,stop,onended:null,buffer:null};
   const ctx={state:'running',destination:{},decodeAudioData:async()=>({duration:EFFECT_SLOT*24}),createBufferSource:()=>source,createGain:()=>({gain:{value:0},connect:vi.fn(),disconnect:vi.fn()})} as unknown as AudioContext;
   vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)})));
   expect(playEffect(ctx,'E01')).toBe(false);
   await loadEffects(ctx);expect(playEffect(ctx,'E01')).toBe(true);
   expect(start).toHaveBeenCalledWith(0,0,EFFECT_SLOT-.02);
   clearEffects();expect(stop).toHaveBeenCalledOnce();expect(playEffect(ctx,'E01')).toBe(false);
 });
 test('recorded voice uses only allowlisted public event IDs and can be stopped',()=>{
   const play=vi.fn(async()=>{}),pause=vi.fn(),srcs:string[]=[];
   vi.stubGlobal('Audio',class{volume=0;onended=null;onerror=null;play=play;pause=pause;constructor(src:string){srcs.push(src);}});
   expect(Object.keys(VOICE_LINES)).toHaveLength(10);
   playVoice('E01',true);expect(play).not.toHaveBeenCalled();
   expect(enableVoice(true)).toBe(true);playVoice('E07',true);expect(play).not.toHaveBeenCalled();
   playVoice('E01',true);expect(srcs[0]).toMatch(/voice\/E01.mp3$/);expect(play).toHaveBeenCalledOnce();
   stopVoice();expect(pause).toHaveBeenCalledOnce();
 });
});
