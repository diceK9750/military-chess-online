import { enableVoice, playVoice } from '../cinematic/voice';
import { useEffect, useState } from 'react';
import { closeSound, enableSound, playCue } from './sound';
export function SoundControls(){
 const [voice,setVoice]=useState(false),[voiceNotice,setVoiceNotice]=useState('');
 const [enabled,setEnabled]=useState(false),[error,setError]=useState('');
 useEffect(()=>()=>{closeSound();enableVoice(false);},[]);
 return <div className="sound-controls"><button className="secondary" aria-pressed={enabled} onClick={()=>{void enableSound(!enabled).then(value=>{setEnabled(value);setError(!enabled&&!value?'効果音は利用できません。対局は続けられます。':'');if(value)playCue('select');});}}>効果音 {enabled?'OFFにする':'ONにする'}</button>{error&&<small role="status">{error}</small>}<button className="secondary" aria-pressed={voice} onClick={()=>{const next=enableVoice(!voice);setVoice(next);setVoiceNotice(!voice&&!next?'音声再生に対応していません。字幕で続行します。':'');}}>日本語ボイス {voice?'OFFにする':'ONにする'}</button>{voice&&<><button type="button" className="secondary" onClick={()=>playVoice('E01',true)}>女性ボイス試聴</button><button type="button" className="secondary" onClick={()=>playVoice('E14',true)}>男性ボイス試聴</button></>}{voiceNotice&&<small role="status">{voiceNotice}</small>}</div>;
}
