import type { EpicId } from './events';
// Original dialogue, with device-local Japanese speech only. Never transmit text.
const lines:Partial<Record<EpicId,string>>={E01:'任務完了。',E02:'発進します。',E03:'前線を突破。',E04:'装甲部隊、交戦。',E05:'進撃開始。',E06:'処理完了。',E09:'ここが正念場だ。',E13:'本陣を占領。',E14:'最後まで諦めなかった。',E15:'戦闘終了。'};
let enabled=false, active:SpeechSynthesisUtterance|null=null;
const voices=()=>typeof speechSynthesis!=='undefined'?speechSynthesis.getVoices().filter(v=>v.localService&&/^ja(?:-|$)/i.test(v.lang)):[];
export function enableVoice(value:boolean){enabled=value&&voices().length>0;if(!enabled)stopVoice();return enabled;}
export function stopVoice(){if(active&&typeof speechSynthesis!=='undefined'){speechSynthesis.cancel();active=null;}}
export function playVoice(id:EpicId){
  if(!enabled||!lines[id])return;
  const local=voices();if(!local.length)return;
  try{stopVoice();const u=new SpeechSynthesisUtterance(lines[id]);u.lang='ja-JP';u.voice=local[Number(id.slice(1))%local.length];u.rate=.95;u.volume=.65;active=u;u.onend=()=>{if(active===u)active=null;};u.onerror=()=>{if(active===u)active=null;};speechSynthesis.speak(u);}catch{/* Device audio is optional. */}
}
