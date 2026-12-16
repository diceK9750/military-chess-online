import type { TacticalView } from '../intelligence/public';
import { anchors } from '../game/board';

export const phaseEvent='military-chess:march';
export function scorePhase(view:TacticalView){
  if(view.history.at(-1)?.kind==='END')return 0;
  const near=view.pieces.some(p=>p.owner===2?anchors(p.position)[0].y<=2:anchors(p.position)[0].y>=7);
  return near||view.pieces.length<=22?2:view.history.slice(-4).some(e=>e.kind==='MOVE'&&e.battle)?1:0;
}

// Original eight-bar march. Replace the orchestration on a beat boundary,
// retaining one transport and one gain control for the entire piece.
const melody=[0,4,7,12,11,7,4,2,5,9,12,14,12,9,7,5,4,7,12,16,14,9,5,2,7,5,4,2,0,7,0,-5];
const roots=[0,-5,5,-5,0,5,-5,0];
export function march(ctx:AudioContext, level:()=>number, phase:()=>number){
  const bus=ctx.createGain();
  bus.connect(ctx.destination);
  let next=ctx.currentTime+.05, step=0;
  const pulse=(at:number,f:number,length:number,power:number,wave:OscillatorType,drop=1)=>{
    const osc=ctx.createOscillator(), gain=ctx.createGain();
    osc.type=wave;
    osc.frequency.setValueAtTime(f,at);
    if(drop!==1)osc.frequency.exponentialRampToValueAtTime(f*drop,at+length);
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(power,at+.012);
    gain.gain.exponentialRampToValueAtTime(.0001,at+length);
    osc.connect(gain);gain.connect(bus);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
    osc.start(at);osc.stop(at+length+.01);
  };
  const tick=()=>{
    bus.gain.setTargetAtTime(level(),ctx.currentTime,.024);
    if(next<ctx.currentTime)next=ctx.currentTime+.03;
    if(next>ctx.currentTime+.12)return;
    const mood=phase(), beat=[.56,.48,.42][mood], note=294*2**(melody[step]/12);
    const bass=73.5*2**(roots[Math.floor(step/4)]/12);
    pulse(next,note,beat*1.42,.126,'triangle');
    pulse(next,note*2,beat*.74,.032,'sine');
    pulse(next,bass*(step%2?1.5:1),beat*1.65,.16,'sine');
    pulse(next,step%2?184:104,.21,.15,'triangle',.39);
    if(mood>0){
      pulse(next+beat*.5,note*1.5,beat*.49,.062,'triangle');
      pulse(next+beat*.75,322,.077,.048,'triangle',.38);
    }
    if(mood===2){
      pulse(next,note*.5,beat*1.6,.12,'triangle');
      pulse(next+beat*.5,90,.13,.11,'sine',.45);
    }
    next+=beat;step=(step+1)%melody.length;
  };
  bus.gain.value=level();tick();
  const timer=setInterval(tick,40);
  return ()=>{clearInterval(timer);bus.disconnect();};
}
