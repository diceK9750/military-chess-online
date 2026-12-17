import type { EpicId } from './events';
import { AUDIO_DUCK_EVENT } from '../ui/sound';
// Public event IDs map to fixed offline-synthesized original dialogue.
// No game state, secret piece type, network TTS or browser voice is consulted.
export const VOICE_LINES = {E01:'任務完了。',E02:'発進します。',E03:'前線を突破。',E04:'装甲部隊、交戦。',E05:'進撃開始。',E06:'処理完了。',E09:'ここが正念場だ。',E13:'本陣を占領。',E14:'最後まで諦めなかった。',E15:'戦闘終了。'} as const;
let enabled=false, active:HTMLAudioElement|null=null;
export function enableVoice(value:boolean){enabled=value&&typeof Audio!=='undefined';if(!enabled)stopVoice();return enabled;}
export function stopVoice(){if(active){active.pause();active=null;}}
export function playVoice(id:EpicId, preview=false){
  if(!enabled||!Object.prototype.hasOwnProperty.call(VOICE_LINES,id))return;
  try{
    stopVoice(); const clip=new Audio(`${import.meta.env.BASE_URL}cinematic/voice/${id}.mp3`);
    clip.volume=.70;active=clip;
    clip.onended=()=>{if(active===clip)active=null;};
    clip.onerror=()=>{if(active===clip)active=null;};
    if(!preview)window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT));
    void clip.play().catch(()=>{if(active===clip)active=null;});
  }catch{/* optional */}
}
