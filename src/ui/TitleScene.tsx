import { stageArt } from '../cinematic/stage';
import type { CSSProperties } from 'react';
import { portraitStyle } from '../cinematic/events';
/** A fixed cast from the public catalogue. Never bind these to a saved deployment. */
export function TitleScene() {
  return <div className="title-scene" aria-hidden="true" style={{'--title-landscape':`url("${stageArt('dawn')}")`} as CSSProperties}>
    <svg viewBox="0 0 720 600" fill="none">
      <defs>
        <radialGradient id="sun"><stop stopColor="#fff7d1"/><stop offset=".74" stopColor="#ffde94"/><stop offset="1" stopColor="#d8934f"/></radialGradient>
        <linearGradient id="mist" x2="0" y2="1"><stop stopColor="#c0c8ac"/><stop offset="1" stopColor="#467477" stopOpacity=".3"/></linearGradient>
        <pattern id="survey" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M44 0H0V44" stroke="#f2daa1" strokeOpacity=".14"/></pattern>
        <g id="pine"><path d="M0 0 3-96 6 0Z M-16-54 3-104 21-54 9-58 28-28 14-31 34-4 3-13-30-4-12-30-22-28-4-59Z"/></g>
      </defs>
      <path fill="url(#survey)" d="M0 0H720V600H0z"/>
      <g transform="translate(366 280)" stroke="#dbbf82">
        <circle r="254" opacity=".5"/><circle r="243" strokeWidth="6" strokeDasharray="1 6.63" opacity=".7"/>
        <circle r="229" opacity=".45"/><circle r="194" opacity=".6"/>
        {Array.from({length:24},(_,i)=><path key={i} transform={`rotate(${i*15})`} d={i%3?'M0-232v-14':'M-5-250 0-271 5-250 0-235Z'} fill="#e8c67b"/>)}
        <circle r="186" fill="url(#sun)" stroke="none"/>
      </g>
      <g stroke="#fbdfac" strokeWidth="2" opacity=".65"><path d="M45 204h224m-136-7h84m-50 15h126m154 2h231m-182-8h107m-69 17h170"/></g>
      <path fill="url(#mist)" d="M0 270 75 248 141 269 242 205 267 228 321 238 412 314 451 298 518 243 574 222 720 314V536H0Z"/>
      <path fill="#527476" d="M0 300 117 316 184 277 226 291 270 270 404 344 544 289 589 301 683 225 720 232V510H0Z"/>
      <path fill="#244e55" d="m0 302 85-11 94 68 48-22 171 63 93-45 50 6 131-75 48 35v196H0Z"/>
      <g fill="#112f37">{Array.from({length:35},(_,i)=><use href="#pine" key={i} transform={`translate(${i*22} ${440-75*Math.cos(i/6)}) scale(${.25+(i*73%79)/110})`}/>)}</g>
      <path d="M0 404Q170 351 360 429Q510 381 720 370V600H0Z" fill="#102933"/>
      <g stroke="#d3ac64" opacity=".45">
        {[170,218,261,311].map(r=><ellipse key={r} cx="368" cy="485" rx={r} ry={r*.23}/>)}
        <path d="M10 485h700m-520-69 310 167M583 416 161 569" strokeDasharray="4 5"/>
      </g>
    </svg>
    <div className="scene-flag cast-tile" style={portraitStyle("flag")}/>
    <div className="scene-horse cast-tile" style={portraitStyle("cavalry")}/>
    <div className="scene-lead cast-tile" style={portraitStyle("general")}/>
    <div className="scene-dust"/>
  </div>;
}
