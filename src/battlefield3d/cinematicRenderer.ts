import { approach, duel } from './duel';
import { impactKit } from './impact';
import { finish } from './terrain';
import * as THREE from 'three';
import {createBackend} from './backend';
import {sitePoint} from './state';
import type {BattlefieldViewState,BattlefieldPiece,BattlefieldHandlers,CameraPreset} from './state';
import type {BattlefieldRenderer} from './renderer';
import {qualityProfile} from './settings';
import {PIECES} from '../game/pieces';
import {identity} from './identity';
import {addOfficerRegalia,officerLook} from './regalia';
import {CINEMA_BRIDGE_TOP,cinemaGroundHeight,cinemaPose,cinemaManualPose,cinemaRetime,cinemaRoute,cinemaRouteDirection,cinemaRoutePoint,type CinemaPose} from './cinemaDirector';

import {squadFormation} from './squad';
import {cinemaTiming} from './cinemaPresentation';
import { CharacterPlanes, RenderPool, setCell } from './renderPool';
import {spriteFrame,spritePhase,spriteSheet,spriteUrl} from './sprites';
import {SPRITE_SHEETS,type SpriteSheetKey} from './spriteSheets';
import {tvFlyoverPose,tvLingerPose,tvMood,tvMovePose,type TvMood} from './tvDirector';
/** Opening crane length; only runs while the chronicle's title card is on air. */
export const TV_FLYOVER_MS=2400;
/** Dedicated terrain and character units. Receives only a finished-source, allowlisted display adapter. */
export async function createBattlefield(host:HTMLElement,initial:BattlefieldViewState,onFailure:()=>void,handlers:BattlefieldHandlers,forceWebGL=false):Promise<BattlefieldRenderer>{
 if(initial.phase!=='replay'||!initial.finished||!initial.result||!initial.cinematic||initial.pieces.some(p=>p.unknown))throw new Error('終局後の正式戦史のみ再現できます');
 const backend=await createBackend(onFailure,forceWebGL),canvas=backend.canvas,engine=backend.engine;
 canvas.dataset.backend=backend.kind;canvas.dataset.mode='cinematic';canvas.setAttribute('aria-label','操作可能な三次元戦場');canvas.setAttribute('role','img');
 const scene=new THREE.Scene(),sky=new THREE.Color('#263d43'),fog=new THREE.Fog('#263d43',32,100);scene.background=sky;scene.fog=fog;
 const camera=new THREE.PerspectiveCamera(42,1,.1,150),target=new THREE.Vector3(0,.3,0);
 const terrain=new THREE.Group(),units=new THREE.Group(),effects=new THREE.Group(),routes=new THREE.Group();scene.add(terrain,units,effects,routes);
 // Broadcast lighting: warm key, cool rim from behind the enemy line, soft sky fill; graded per shot.
 const hemi=new THREE.HemisphereLight('#fff1d0','#385a49',2.2),sun=new THREE.DirectionalLight('#ffe9be',3),rim=new THREE.DirectionalLight('#9cc2ff',1.1),impact=new THREE.PointLight('#ffd27a',0,5,2);sun.position.set(-6,9,8);rim.position.set(5,6,-9);impact.name='historical-impact-light';scene.add(hemi,sun,rim,impact);
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 const contacts = impactKit(geometries,materials);
 const geo=<T extends THREE.BufferGeometry>(g:T)=>{geometries.add(g);return g;};
 const mat=(c:string)=>{const metallic=['#e4c060','#cbd9d8','#9bcdd4','#e4b352'].includes(c.toLowerCase());const m=new THREE.MeshStandardMaterial({color:c,roughness:metallic?.34:.78,metalness:metallic?.42:.06,flatShading:true});materials.add(m);return m;};
 const box=geo(new THREE.BoxGeometry(1,1,1)),cylinder=geo(new THREE.CylinderGeometry(.5,.5,1,6)),cone=geo(new THREE.ConeGeometry(.5,1,6)),head=geo(new THREE.IcosahedronGeometry(.5,0)),plane=geo(new THREE.PlaneGeometry(1,1));
 const soil=mat('#887552'),grass=mat('#73845c'),road=mat('#b49a70'),wood=mat('#604731'),river=mat('#368ea0'),blue=mat('#477aa0'),red=mat('#9b4d43'),skin=mat('#d4c4a4'),dark=mat('#263232'),gold=mat('#e4c060'),silver=mat('#cbd9d8'),pale=mat('#9bcdd4'),amber=mat('#e4b352'),olive=mat('#626e48');
 const shadowDisc=geo(new THREE.CircleGeometry(.5,20).rotateX(-Math.PI/2)),sideRing=geo(new THREE.RingGeometry(.32,.39,28).rotateX(-Math.PI/2));
 const shadowMaterial=new THREE.MeshLambertMaterial({color:'#10181a',transparent:true,opacity:.42,depthWrite:false});materials.add(shadowMaterial);
 const ownTrim=new THREE.MeshStandardMaterial({color:'#5fb3e0',emissive:'#1d5f86',roughness:.5}),enemyTrim=new THREE.MeshStandardMaterial({color:'#d36a52',emissive:'#7a2a1c',roughness:.5});materials.add(ownTrim);materials.add(enemyTrim);
 // The route outlives the moving actors when a shot settles.
 const castPool = new RenderPool(), shotPool = new RenderPool();
 function mesh(g:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D){
  const o=parent===terrain?new THREE.Mesh(g,m):(parent===routes||parent===effects?shotPool:castPool).take(g,m);
  o.position.set(x,y,z);o.scale.set(sx,sy,sz);parent.add(o);return o;}
 const textCache=new Map<string,THREE.MeshBasicMaterial>(),labels:THREE.Object3D[]=[];
 function text(value:string,tone='plain'){const key=tone+value;if(textCache.has(key))return textCache.get(key)!;const c=document.createElement('canvas');c.width=Math.max(144,value.length*56+32);c.height=96;const x=c.getContext('2d')!;x.fillStyle=tone==='general'?'#e4c060':tone==='colonel'?'#cbd9d8':'#162e34e8';x.fillRect(0,0,c.width,96);x.fillStyle=tone==='plain'?'#fff1c7':'#192f33';x.font='bold 56px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(value,c.width/2,50,c.width-20);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;textures.add(t);const m=new THREE.MeshBasicMaterial({map:t,transparent:true,depthTest:false,depthWrite:false});materials.add(m);textCache.set(key,m);return m;}
 function sign(value:string,x:number,y:number,z:number,width:number,parent:THREE.Object3D){const label=text(value),o=mesh(plane,label,x,y,z,width,width*96/(label.map!.image as HTMLCanvasElement).width,1,parent);o.renderOrder=10;labels.push(o);return o;}
 // Character units reuse the board's anime-board-v1 atlases (public types only; replay sources have no unknowns).
 const SPRITE_SIZE=1.2;
 type Actor={mesh:THREE.Mesh;sheet:SpriteSheetKey;phase:number;index:number};
 let actors:Actor[]=[],spritesEnabled=true;
 const planes = new CharacterPlanes(SPRITE_SIZE, geometries);
 const sheetMaterials=new Map<SpriteSheetKey,THREE.MeshBasicMaterial>(),loadedSheets=new Set<SpriteSheetKey>(),textureLoader=new THREE.TextureLoader();
 const billboard=new THREE.Quaternion(),parentTurn=new THREE.Quaternion(),billboardEuler=new THREE.Euler(0,0,0,'YXZ'),viewOffset=new THREE.Vector3();
 function sheetMaterial(sheet:SpriteSheetKey){
  const cached=sheetMaterials.get(sheet);if(cached)return cached;
  const texture=textureLoader.load(spriteUrl(sheet),()=>{loadedSheets.add(sheet);requestDraw();},undefined,()=>{
   // Missing art falls back to the original modelled squads rather than empty ground.
   if(disposed||!spritesEnabled)return;spritesEnabled=false;if(!animation){populateUnits(state.pieces,state.lastMove?.to);requestDraw();}
  });
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;textures.add(texture);
  const m=new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.08,side:THREE.DoubleSide,color:moodNow.tint});materials.add(m);sheetMaterials.set(sheet,m);return m;
 }
 function tickSprites(now:number){for(const actor of actors){if(!loadedSheets.has(actor.sheet))continue;const index=spriteFrame(actor.sheet,now+actor.phase);if(index!==actor.index){actor.index=index;setCell(actor.mesh.geometry,actor.sheet,index);}}}
 function orientActors(){
  if(!actors.length)return;viewOffset.copy(camera.position).sub(target);
  const yaw=Math.atan2(viewOffset.x,viewOffset.z),pitch=Math.atan2(viewOffset.y,Math.hypot(viewOffset.x,viewOffset.z));
  for(const actor of actors){if(!actor.mesh.parent)continue;billboardEuler.set(-Math.max(0,pitch)*.5,yaw,actor.mesh.userData.lean??0);billboard.setFromEuler(billboardEuler);actor.mesh.parent.getWorldQuaternion(parentTurn);actor.mesh.quaternion.copy(parentTurn.invert().multiply(billboard));}
 }
 // Shot grading (sky, fog, key/rim light and a matching tint on the character art).
 type Mood=TvMood&{tint:string};
 const moodOf=(m:TvMood):Mood=>({...m,tint:m.sun==='#ffb26b'?'#ffe6cf':m.sun==='#ffc38a'?'#fff0dd':'#ffffff'});
 let moodNow:Mood=moodOf(tvMood('opening')),moodFrom:Mood=moodNow,moodTo:Mood=moodNow,moodStart=0;
 const colorA=new THREE.Color(),colorB=new THREE.Color();
 const blendColor=(a:string,b:string,t:number,out:THREE.Color)=>out.copy(colorA.set(a)).lerp(colorB.set(b),t);
 function applyMood(t:number){
  const p=Math.max(0,Math.min(1,t)),a=moodFrom,b=moodTo;
  blendColor(a.sky,b.sky,p,sky);blendColor(a.fog,b.fog,p,fog.color);fog.near=a.fogNear+(b.fogNear-a.fogNear)*p;fog.far=a.fogFar+(b.fogFar-a.fogFar)*p;
  blendColor(a.sun,b.sun,p,sun.color);sun.intensity=a.sunIntensity+(b.sunIntensity-a.sunIntensity)*p;blendColor(a.rim,b.rim,p,rim.color);hemi.intensity=a.hemi+(b.hemi-a.hemi)*p;
  blendColor(a.tint,b.tint,p,tint);sheetMaterials.forEach(m=>m.color.copy(tint));
  if(p>=1)moodNow=b;canvas.dataset.mood=p>=1?moodName:'blend';
 }
 let moodName='opening';const tint=new THREE.Color('#ffffff');
 function setMood(name:string,next:TvMood,now:number){
  // Blend from whatever is on screen now, so a seek mid-transition never pops.
  moodFrom={sky:'#'+sky.getHexString(),fog:'#'+fog.color.getHexString(),fogNear:fog.near,fogFar:fog.far,sun:'#'+sun.color.getHexString(),sunIntensity:sun.intensity,rim:'#'+rim.color.getHexString(),hemi:hemi.intensity,tint:'#'+tint.getHexString()};
  moodTo=moodOf(next);moodStart=now;moodName=name;
 }
 finish(grass,'meadow',textures,5);
 finish(soil,'walnut',textures,3);
 finish(road,'path',textures);
 finish(river,'stream',textures);
 const pine=mat('#255148'),slate=mat('#3b5554'),moss=mat('#4e644b');
 moss.map=grass.map;
 const lacquer=mat('#3e3026'),verge=mat('#b4975f');
 // Keep the tabletop outside the playfield dark, so the landscape reads as a relief map.
 const table=mat('#344549');
 table.map=soil.map;
 // A layered terrain plinth and low ridgelines frame the recorded board without changing
 // its sites, elevations, bridge crossings, or movement geometry.
 mesh(box,table,0,-.58,0,26,.3,27,terrain);
 mesh(box,lacquer,0,-.3,0,12,.5,13,terrain);
 mesh(box,moss,0,-.11,0,11.65,.16,12.65,terrain);
 mesh(box,grass,0,-.065,0,7,.12,9,terrain);
 for (const side of [-1,1]) {
  mesh(box,verge,5.9*side,-.036,0,.06,.05,12.8,terrain);
  mesh(box,verge,0,-.036,6.4*side,11.85,.05,.06,terrain);
  mesh(box,wood,0,.002,.23*side,11.6,.035,.08,terrain);
 }
 // No chess grid or piece bases: an abstract encampment with two actual crossing roads.
 for(const x of [-4.3,4.3]) for(let i=0;i<7;i++){
   const z=-4.5+i*1.5, h=.7+(i*7%5)*.2;
   mesh(cone,slate,x,-.1,z,1.1,h,1.4,terrain);
   mesh(cone,pine,x,.45+h*.25,z,.82,h,1,terrain);
 }
 mesh(box,river,0,.015,0,11.65,.055,.4,terrain);
 for(const x of [-1.5,1.5]){mesh(box,road,x,.01,0,.65,.045,8.6,terrain);mesh(box,wood,x,CINEMA_BRIDGE_TOP-.05,0,.8,.1,.62,terrain);for(const dx of [-.4,.4])mesh(box,wood,x+dx,CINEMA_BRIDGE_TOP+.06,0,.04,.2,.62,terrain);}
 for (const owner of [1,2] as const) {
  const side=owner===1?1:-1, z=side*4.35,cloth=owner===1?blue:red;
  mesh(box,cloth,0,.42,z,2.1,.84,.065,terrain);
  mesh(box,gold,0,.86,z,2.18,.04,.09,terrain);
  mesh(cone,cloth,0,.76,z+side*.4,1.8,1.15,1.1,terrain);
  for(const x of [-1.1,1.1]){
   mesh(cylinder,wood,x,.64,z,.05,1.3,.05,terrain);
   mesh(head,gold,x,1.32,z,.14,.18,.14,terrain);
   const post=x*2.8;
   mesh(cylinder,wood,post,.9,z,.055,1.8,.055,terrain);
   mesh(box,cloth,post,1.05,z,.46,1.16,.055,terrain);
   mesh(box,gold,post,.55,z,.47,.07,.07,terrain);
   mesh(box,gold,post,1.19,z,.23,.23,.07,terrain).rotation.z=Math.PI/4;
  }
  sign(owner===1?'自軍本陣':'敵軍本陣',0,owner===1?1.25:1.12,z+side*.32,1.65,terrain);
 }
 for(const side of [-1,1])for(let i=0;i<6;i++){
  const z=-5+i*2, x=side*(4.7+.32*Math.sin(i*7));
  mesh(cone,moss,x,.3,z,2,1.1+i%2,2.5,terrain);
  mesh(cylinder,wood,x*.79,.3,z,.09,.6,.09,terrain);
  mesh(cone,pine,x*.79,.67,z,.76,1.15,.76,terrain);
  mesh(cone,pine,x*.79,1.05,z,.54,.8,.54,terrain);
 }
 const dustMaterial=new THREE.MeshBasicMaterial({color:'#deceb1',transparent:true,opacity:.55,depthWrite:false});materials.add(dustMaterial);
 const smokeGeo=geo(new THREE.IcosahedronGeometry(.18,0)),routeRing=geo(new THREE.RingGeometry(.29,.34,24));
 const routeMaterial=new THREE.MeshBasicMaterial({color:'#ffdc8c',depthWrite:false});materials.add(routeMaterial);
 const tracerMaterial=new THREE.MeshBasicMaterial({color:'#fff2bb',depthWrite:false});materials.add(tracerMaterial);
 const burstMaterial=new THREE.MeshBasicMaterial({color:'#ffe7a8',transparent:true,opacity:.8,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide});materials.add(burstMaterial);
 const routeRibbonGeometry=geo(new THREE.BufferGeometry()),routeRibbonMesh=new THREE.Mesh(routeRibbonGeometry,routeMaterial);
 // Fixed-capacity vertex and index buffers for the route, including bends through HQ.
 const ribbonPoints=128;
 const vertices=new THREE.BufferAttribute(new Float32Array(ribbonPoints*6),3).setUsage(THREE.DynamicDrawUsage);
 const triangles:number[]=[];
 for(let i=0;i<ribbonPoints-1;i++){const a=i*2,b=a+2;triangles.push(a,b,a+1,a+1,b,b+1);}
 routeRibbonGeometry.setAttribute('position',vertices);
 routeRibbonGeometry.setIndex(triangles);
 routeRibbonMesh.frustumCulled=false;
 function drawRouteRibbon(path:ReturnType<typeof cinemaRoute>){
  const samples:{x:number;y:number;z:number}[]=[];
  for(let i=1;i<path.length;i++){const from=path[i-1],to=path[i],dx=to.x-from.x,dz=to.z-from.z,steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)*10));for(let step=i===1?0:1;step<=steps;step++){const t=step/steps,x=from.x+dx*t,z=from.z+dz*t;samples.push({x,y:cinemaGroundHeight(x,z)+.035,z});}}
  const half=.0275;
  if(samples.length<2)return;
  const count=Math.min(samples.length,ribbonPoints);
  for(let i=0;i<count;i++){
   const k=Math.round(i*(samples.length-1)/(count-1)),point=samples[k];
   const previous=samples[Math.max(0,k-1)],next=samples[Math.min(samples.length-1,k+1)];
   const dx=next.x-previous.x,dz=next.z-previous.z,length=Math.hypot(dx,dz)||1,nx=-dz/length*half,nz=dx/length*half;
   vertices.setXYZ(i*2,point.x+nx,point.y,point.z+nz);
   vertices.setXYZ(i*2+1,point.x-nx,point.y,point.z-nz);
  }
  vertices.needsUpdate=true;
  routeRibbonGeometry.setDrawRange(0,Math.max(0,count-1)*6);
  routes.add(routeRibbonMesh);
 }
 let state=initial,disposed=false,raf=0,lastSize='',frameNumber=0,animation:((now:number)=>boolean)|undefined,started=0,paused:number|null=null,hiddenAt:number|null=document.visibilityState==='hidden'?performance.now():null,routeMotion:THREE.Object3D[]=[],preset:CameraPreset='full',reportedPreset:CameraPreset='full',manualUntil=-Infinity,manualCamera=false,populated=false;
 let activeTiming:ReturnType<typeof cinemaTiming>|undefined,actionPose:CinemaPose,overviewPose:CinemaPose,shotStart:CinemaPose,shotProgress=1,settled=true;
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
 const observer=new ResizeObserver(resize);
 // An idle WebGL canvas may be discarded while off-screen. Repaint on return,
 // without turning the event-driven renderer into a permanent animation loop.
 const visibility=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))requestDraw();});
 function visible(){const now=performance.now();if(document.visibilityState==='hidden'){if(hiddenAt===null)hiddenAt=now;return;}if(hiddenAt!==null){const hiddenDuration=Math.max(0,now-hiddenAt);started+=hiddenDuration;if(paused!==null)paused+=hiddenDuration;hiddenAt=null;}requestDraw();}
 function reportCamera(value:CameraPreset){canvas.dataset.cameraPreset=value;if(value!==reportedPreset){reportedPreset=value;handlers.onCameraChange?.(value);}}
 function applyPose(pose:CinemaPose){if(!manualCamera)reportCamera(pose.framing==='overview'?'full':'last');camera.position.set(...pose.position);target.set(...pose.target);camera.lookAt(target);canvas.dataset.shot=pose.shot;canvas.dataset.framing=pose.framing;canvas.dataset.cameraPose=camera.position.toArray().join('/')+'/'+target.toArray().join('/');}
 function currentPose():CinemaPose{return {position:camera.position.toArray(),target:target.toArray(),shot:state.cinematic?.shot??'opening',framing:'action'};}
 function refreshShots(){actionPose=cinemaPose(state,camera.aspect);overviewPose=cinemaPose(state,camera.aspect,true);}
 function blendPose(from:CinemaPose,to:CinemaPose,progress:number){reportCamera(to.framing==='overview'?'full':'last');const t=Math.max(0,Math.min(1,progress)),ease=t*t*(3-2*t);camera.position.set(...from.position).lerp(new THREE.Vector3(...to.position),ease);target.set(...from.target).lerp(new THREE.Vector3(...to.target),ease);camera.lookAt(target);canvas.dataset.shot=to.shot;canvas.dataset.framing=to.framing;canvas.dataset.cameraPose=camera.position.toArray().join('/')+'/'+target.toArray().join('/');}
 function mixPose(from:CinemaPose,to:CinemaPose,t:number,framing:CinemaPose['framing']):CinemaPose{const v=(a:readonly number[],b:readonly number[])=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t] as const;return {position:v(from.position,to.position),target:v(from.target,to.target),shot:to.shot,framing};}
 function cameraShot(overview=false){applyPose(overview?overviewPose:actionPose);}
 function setCamera(value:CameraPreset){preset=value;manualUntil=performance.now()+3000;manualCamera=true;applyPose(cinemaManualPose(state,camera.aspect,preset));canvas.dataset.cameraDirector='manual';reportCamera(preset);requestDraw();}
 function resize(){if(disposed)return;const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,qualityProfile(state.quality??'standard').pixelRatio),key=`${w}/${h}/${ratio}`;if(key===lastSize)return;lastSize=key;engine.setPixelRatio(ratio);engine.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();canvas.dataset.quality=state.quality??'standard';canvas.dataset.pixelRatio=String(ratio);refreshShots();if(manualCamera)applyPose(cinemaManualPose(state,camera.aspect,preset));else{shotStart=overviewPose;cameraShot(settled||shotProgress>=1);}requestDraw();}
 const signPoint=new THREE.Vector3();
 function draw(){orientActors();
  // The two HQ banners are wide always-on-top captions: hide them in close and medium shots so they never cover the action.
  for(let i=0;i<2&&i<labels.length;i++){labels[i].getWorldPosition(signPoint);labels[i].visible=camera.position.distanceTo(signPoint)>9;}
  const orientation=new THREE.Quaternion();labels.forEach(o=>{if(o.parent)o.parent.getWorldQuaternion(orientation);else orientation.identity();o.quaternion.copy(orientation.invert().multiply(camera.quaternion));});engine.render(scene,camera);canvas.dataset.frame=String(++frameNumber);const info=(engine as unknown as {info?:{render?:{calls?:number;triangles?:number;drawCalls?:number}}}).info?.render;if(info){canvas.dataset.drawCalls=String(info.calls??info.drawCalls??0);canvas.dataset.triangles=String(info.triangles??0);}}
 let completedMove=-1;
 function requestDraw(){if(disposed||raf)return;raf=requestAnimationFrame(now=>{raf=0;if(disposed)return;try{const visibleFrame=hiddenAt===null,active=visibleFrame&&paused===null&&!!animation?.(now);applyMood(active&&!reduced.matches?(now-moodStart)/900:1);draw();if(!active&&paused===null&&settled&&state.cinematic?.ending&&completedMove!==state.moveCount){completedMove=state.moveCount;handlers.onReplayComplete?.(state.moveCount);}if(active)requestDraw();else if(visibleFrame&&paused===null)animation=undefined;}catch{onFailure();}});}
 function unit(piece:BattlefieldPiece,parent:THREE.Object3D,plaque=false):THREE.Group{
  const g=new THREE.Group(),p=sitePoint(piece.position);g.position.set(p.x,cinemaGroundHeight(p.x,p.z),p.z);g.rotation.y=piece.owner===1?0:Math.PI;g.name='historical-squad';g.userData.piece=piece;parent.add(g);
  let top=Math.max(1.45,1.26*officerLook(identity(piece).rank).height);
  if(spritesEnabled){
   // Soft contact shadow + side ring (blue own / red CPU) + one billboarded character from the public type's atlas.
   const wide=!piece.unknown&&(piece.type==='tank'||piece.type==='aircraft');mesh(shadowDisc,shadowMaterial,0,.012,0,wide?.95:.66,1,.46,g);
   mesh(sideRing,piece.owner===1?ownTrim:enemyTrim,0,.02,0,1,1,1,g);
   const sheet=spriteSheet(piece),phase=spritePhase(piece,piece.owner);
   const index=reduced.matches?0:spriteFrame(sheet,performance.now()+phase);
   const sprite=mesh(planes.take(sheet,index),sheetMaterial(sheet),0,0,0,1,1,1,g);
   sprite.name='historical-character';sprite.renderOrder=2;actors.push({mesh:sprite,sheet,phase,index});
   top=SPRITE_SIZE*(SPRITE_SHEETS[sheet].foot-SPRITE_SHEETS[sheet].top)+.22;
  }else{
    const uniform=piece.owner===1?blue:red,style=identity(piece),type=piece.unknown?'unknown':piece.type;
    const model=(kind:string,dx:number,dz:number,commander:boolean)=>{
     const b=new THREE.Group();b.position.set(dx,0,dz);g.add(b);
     const part=(shape:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number)=>mesh(shape,m,x,y,z,sx,sy,sz,b);
     if(kind==='aircraft'){part(cone,silver,0,.72,0,.23,1,.23).rotation.x=Math.PI/2;part(box,silver,0,.74,0,1.16,.07,.29);part(box,uniform,0,.85,-.4,.06,.32,.23);part(box,uniform,0,.75,-.4,.46,.06,.2);part(head,dark,0,.72,.48,.14,.14,.14);part(box,dark,0,.72,.53,.045,.65,.04);return;}
     if(kind==='tank'){part(box,olive,0,.32,0,.65,.3,.8);for(const x of [-.34,.34]){part(box,dark,x,.19,0,.15,.25,.9);for(const z of [-.3,0,.3])part(cylinder,silver,x,.2,z,.12,.06,.12).rotation.z=Math.PI/2;}part(cylinder,olive,0,.56,0,.42,.25,.42);part(cylinder,dark,0,.59,.37,.07,.7,.07).rotation.x=Math.PI/2;return;}
     if(kind==='mine'){for(const x of [-.17,.17]){part(cylinder,dark,x,.09,0,.27,.14,.27);part(cylinder,amber,x,.17,0,.22,.025,.22);for(const dz of [-.08,.08])part(cone,silver,x,.24,dz,.045,.12,.045);}return;}
     if(kind==='cavalry'){part(box,wood,0,.44,0,.31,.31,.65);part(box,dark,0,.64,.19,.09,.26,.25);part(cone,wood,0,.73,.26,.19,.39,.24);part(box,wood,0,.87,.34,.16,.13,.24);for(const x of [-.06,.06])part(cone,dark,x,.98,.29,.05,.16,.05);for(const x of [-.1,.1])for(const z of [-.22,.22])part(box,dark,x,.19,z,.06,.4,.07);}
     const y=kind==='cavalry'?.35:0,low=kind==='spy'?.78:1;
     part(kind==='spy'?cone:cylinder,kind==='spy'?dark:uniform,0,(.33+y)*low,0,kind==='spy'?.19:.24,.37,.19);part(head,skin,0,(.58+y)*low,0,.16,.16,.16);part(kind==='spy'?cone:cylinder,kind==='spy'?dark:kind==='engineer'?amber:uniform,0,(.71+y)*low,0,kind==='engineer'?.34:.23,kind==='spy'?.26:.12,.24);
     if(kind!=='cavalry')for(const x of [-.07,.07])part(box,dark,x,.1,0,.06,.2,.07);
     for(const x of [-.16,.16])part(box,uniform,x,(.34+y)*low,0,.07,.27,.08);
     if(kind==='flag'){part(cylinder,wood,-.3,.75,0,.035,1.5,.035);part(box,gold,.05,1.19,0,.69,.57,.035);part(box,uniform,.05,1.19,.025,.55,.43,.02);part(cone,gold,-.3,1.55,0,.09,.15,.09);}
     if(kind==='engineer'){part(box,amber,0,.37,.08,.27,.19,.06);part(box,wood,0,.35,-.18,.3,.3,.18);part(cylinder,olive,0,.55,-.18,.33,.12,.12).rotation.z=Math.PI/2;part(box,wood,.2,.35,.05,.06,.57,.06);part(box,silver,.2,.67,.05,.32,.06,.07);part(box,silver,-.21,.19,.08,.19,.2,.05);}
     if(kind==='spy'){part(cone,dark,0,.33,-.08,.23,.55,.25);part(box,silver,.16,.23,.12,.025,.18,.04).rotation.z=.4;b.rotation.x=-.12;}
     if(style.rank&&commander){b.scale.y=officerLook(style.rank).height;const shapes={box,cylinder,cone},colors={gold,silver,pale,uniform,dark};addOfficerRegalia(style.rank,(shape,color,x,y,z,sx,sy,sz,rz=0)=>{part(shapes[shape],colors[color],x,y,z,sx,sy,sz).rotation.z=rz;});}
    };
    model(type,0,0,true);
    if(!piece.unknown)for(const member of squadFormation(piece.type,qualityProfile(state.quality??'standard').followers)){model(member.type,member.x,member.z,false);g.children.at(-1)?.scale.multiplyScalar(member.scale);}
  }
  // Nameplates only for the units the shot is about; the art itself identifies every other unit.
  if(plaque&&!piece.unknown){const style=identity(piece),label=sign(PIECES[piece.type].label,0,top,0,Math.min(.66,.3+PIECES[piece.type].label.length*.1),g);label.rotation.y=-g.rotation.y;if(style.rank>=4)label.material=text(PIECES[piece.type].label,style.rank>=7?'general':'colonel');}
  return g;
 }
 /** Static squads share geometry/material draw calls. Moving actors remain separate groups. */
 const batches = new Map<string, THREE.InstancedMesh>();
 function batchStatic(groups:readonly THREE.Group[]){
  const collected=new Map<THREE.BufferGeometry,Map<THREE.Material,THREE.Mesh[]>>();scene.updateMatrixWorld(true);
  for(const group of groups)group.traverse(o=>{if(!(o instanceof THREE.Mesh)||Array.isArray(o.material)||(!(o.material instanceof THREE.MeshLambertMaterial)&&!(o.material instanceof THREE.MeshStandardMaterial)))return;let byMaterial=collected.get(o.geometry);if(!byMaterial){byMaterial=new Map();collected.set(o.geometry,byMaterial);}const list=byMaterial.get(o.material)??[];list.push(o);byMaterial.set(o.material,list);});
  for(const [geometry,byMaterial] of collected)for(const [material,meshes] of byMaterial){
   const key=geometry.id+'/'+material.uuid;
   let batch=batches.get(key);
   if(!batch||batch.instanceMatrix.count<meshes.length){
    batch?.dispose();
    batch=new THREE.InstancedMesh(geometry,material,Math.max(46,meshes.length));
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batches.set(key,batch);
   }
   batch.count=meshes.length;
   for(const [index,object] of meshes.entries()){
    batch.setMatrixAt(index,object.matrixWorld);
    object.removeFromParent();
   }
   batch.instanceMatrix.needsUpdate=true;
   batch.computeBoundingSphere();
   units.add(batch);
  }
 }
 function clearUnits(){actors=[];for(let i=labels.length-1;i>=2;i--){let parent:THREE.Object3D|null=labels[i];while(parent&&parent!==units)parent=parent.parent;if(parent===units)labels.splice(i,1);}units.clear();castPool.reset();planes.reset();}
 function populateUnits(pieces:readonly BattlefieldPiece[],focus?:string){clearUnits();const groups=pieces.map(p=>unit(p,units,p.position===focus));batchStatic(groups);canvas.dataset.renderedSquads=String(groups.length);canvas.dataset.followers=spritesEnabled?'0':String(qualityProfile(state.quality??'standard').followers);canvas.dataset.characters=spritesEnabled?'anime-board-v1':'models';}
 function update(next:BattlefieldViewState){
  if(disposed)return;if(next.phase!=='replay'||!next.finished||!next.result||!next.cinematic||next.pieces.some(p=>p.unknown))throw new Error('未終局の映画は禁止されています');
  const previous=state,hadFrame=populated;state=next;
  if(hadFrame&&next.moveCount===previous.moveCount&&next.quality===previous.quality&&next.pieces===previous.pieces){
   const now=performance.now();
   if(animation&&activeTiming&&next.cinematic.speed!==previous.cinematic?.speed){const reference=paused??now,updated=cinemaTiming(next.cinematic.speed,!!next.battleOutcome,next.cinematic.shot==='decisive');started=reference-cinemaRetime(reference-started,activeTiming,updated);activeTiming=updated;}
   // Skipping the title card lands the opening crane on the master shot at once.
   if(previous.cinematic?.intro&&!next.cinematic.intro&&canvas.dataset.tvCamera==='flyover'){animation=undefined;delete canvas.dataset.tvCamera;if(!manualCamera)cameraShot(true);requestDraw();return;}
   if(previous.cinematic?.playing&&!next.cinematic.playing&&animation)paused=now;
   else if(!previous.cinematic?.playing&&next.cinematic.playing&&paused!==null){started+=now-paused;paused=null;requestDraw();}
   return;
  }
  completedMove=-1;populated=true;animation=undefined;activeTiming=undefined;paused=null;settled=true;shotProgress=1;effects.clear();clearUnits();routes.clear();shotPool.reset();routeMotion=[];labels.length=2;delete canvas.dataset.battleEffect;delete canvas.dataset.motif;delete canvas.dataset.battlePhase;delete canvas.dataset.marching;
  const last=next.lastMove,sequential=hadFrame&&next.moveCount===previous.moveCount+1&&last&&!reduced.matches,mover=sequential?previous.pieces.find(p=>p.position===last.from):undefined,defender=sequential?previous.pieces.find(p=>p.position===last.to):undefined;
  const outcome=next.battleOutcome,battle=!!sequential&&next.battleSite===last?.to&&!!outcome;
  const staticGroups:THREE.Group[]=[];
  setMood(next.cinematic.ending&&!sequential?'summary':battle?'battle':next.cinematic.shot,tvMood(next.cinematic.ending&&!sequential?'summary':next.cinematic.shot,battle),performance.now());impact.intensity=0;
  for(const p of next.pieces){if(mover&&p.position===last!.to)continue;staticGroups.push(unit(p,units,!mover&&p.position===last?.to));}
  batchStatic(staticGroups);
  canvas.dataset.unitCount=String(next.pieces.length);canvas.dataset.renderedSquads=String(staticGroups.length);canvas.dataset.followers=spritesEnabled?'0':String(qualityProfile(next.quality??'standard').followers);canvas.dataset.characters=spritesEnabled?'anime-board-v1':'models';
   let routeTracer:THREE.Mesh|undefined,routeHalo:THREE.Mesh|undefined;
   if(last){const path=cinemaRoute(last),a=path[0],b=path[path.length-1];
    drawRouteRibbon(path);
    const prior=path[path.length-2],tipY=cinemaGroundHeight(b.x,b.z)+.05,priorY=cinemaGroundHeight(prior.x,prior.z)+.035,direction=new THREE.Vector3(b.x-prior.x,tipY-priorY,b.z-prior.z).normalize(),tip=mesh(cone,routeMaterial,b.x,tipY,b.z,.24,.3,.1,routes);tip.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction);
    for(const p of [a,b])mesh(routeRing,routeMaterial,p.x,cinemaGroundHeight(p.x,p.z)+.025,p.z,1,1,1,routes).rotation.x=-Math.PI/2;
    if(sequential&&mover&&!reduced.matches){routeTracer=mesh(cone,tracerMaterial,a.x,cinemaGroundHeight(a.x,a.z)+.12,a.z,.16,.24,.16,routes);routeTracer.name='historical-route-tracer';routeMotion=[routeTracer];routeHalo=mesh(routeRing,tracerMaterial,a.x,cinemaGroundHeight(a.x,a.z)+.025,a.z,.72,.72,.72,routes);routeHalo.rotation.x=-Math.PI/2;routeHalo.name='historical-route-pulse';routeMotion.push(routeHalo);}
    sign('発',a.x,cinemaGroundHeight(a.x,a.z)+.15,a.z,.35,routes);sign('着',b.x,cinemaGroundHeight(b.x,b.z)+.15,b.z,.35,routes);canvas.dataset.lastMove=`${last.from}/${last.to}`;
   }else delete canvas.dataset.lastMove;
  // A manual view survives resize/quality/pause. Only a new recorded move can resume direction.
  if(hadFrame&&next.moveCount!==previous.moveCount&&performance.now()>manualUntil)manualCamera=false;
  refreshShots();shotStart=currentPose();canvas.dataset.cameraDirector=manualCamera?'manual':'focus';
  if(manualCamera)applyPose(cinemaManualPose(next,camera.aspect,preset));else if(!sequential||!mover)cameraShot(!!next.cinematic.ending||reduced.matches);else if(next.cinematic.shot==='march')cameraShot();
  delete canvas.dataset.tvCamera;
  if(!last&&next.cinematic.intro&&!reduced.matches&&!manualCamera){
   // Title sequence: a rotated high crane that lands exactly on the overview master shot.
   canvas.dataset.tvCamera='flyover';started=performance.now();
   animation=now=>{const p=Math.min(1,Math.max(0,now-started)/TV_FLYOVER_MS);applyPose(tvFlyoverPose(overviewPose,p));tickSprites(now);if(p>=1){delete canvas.dataset.tvCamera;return false;}return true;};
  }
  if(sequential&&mover&&last){
   canvas.dataset.marching='true';
   const attacker=unit(mover,units,true),defending=defender?unit(defender,units,true):undefined,path=cinemaRoute(last),a=path[0],b=path[path.length-1],first=path[1],prior=path[path.length-2],direction=new THREE.Vector3(first.x-a.x,0,first.z-a.z).normalize(),contactDirection=new THREE.Vector3(b.x-prior.x,0,b.z-prior.z).normalize();
   activeTiming=cinemaTiming(next.cinematic.speed,battle,next.cinematic.shot==='decisive');settled=false;shotProgress=0;
   attacker.rotation.y=Math.atan2(direction.x,direction.z);if(defending)defending.rotation.y=Math.atan2(-contactDirection.x,-contactDirection.z);
   canvas.dataset.renderedSquads=String(staticGroups.length+1+(defending?1:0));
    const dust=battle?Array.from({length:qualityProfile(next.quality??'standard').particles},()=>mesh(smokeGeo,dustMaterial,b.x,cinemaGroundHeight(b.x,b.z)+.25,b.z,1,1,1,effects)):[];
   const cue = battle ? duel(mover,defender,outcome,last.to.startsWith('HQ') || next.cinematic.ending || next.cinematic.shot==='decisive') : null;
   const show = cue ? contacts.begin(effects,cue,next.quality??'standard',new THREE.Vector3(b.x,cinemaGroundHeight(b.x,b.z),b.z),contactDirection) : null;
   if(cue){canvas.dataset.battleEffect=cue.outcome;canvas.dataset.battlePhase='approach';canvas.dataset.motif=cue.motif;impact.color.set(cue.color);}
   const shot=next.cinematic.shot,decisive=shot==='decisive',dwell=Math.max(0,next.cinematic.dwell??0),plan={from:a,to:b,battle,decisive,aspect:camera.aspect},partial=next.cinematic.shot==='march'&&!battle;
   const burst=battle?mesh(routeRing,burstMaterial,b.x,cinemaGroundHeight(b.x,b.z)+.55,b.z,1,1,1,effects):undefined;
   let held:CinemaPose|undefined,landed=false;
   impact.position.set(b.x,cinemaGroundHeight(b.x,b.z)+.9,b.z);
   started=performance.now();
    animation=now=>{
    const timing=activeTiming!,duration=timing.march+timing.clash+timing.exit,elapsed=Math.max(0,now-started),travel=Math.min(1,elapsed/timing.march),kind=mover.unknown?'soldier':mover.type;
      const run = cue ? approach(cue.attacker, travel) : null;
      const t=run ? run.along : kind==='cavalry'?1-Math.pow(1-travel,2):kind==='engineer'?travel:travel*travel*(3-2*travel),point=cinemaRoutePoint(path,t),before=cinemaRoutePoint(path,Math.max(0,t-.025)),ahead=cinemaRoutePoint(path,Math.min(1,t+.025)),heading=cinemaRouteDirection(path,t),tangent=new THREE.Vector3(heading.x,cinemaGroundHeight(ahead.x,ahead.z)-cinemaGroundHeight(before.x,before.z),heading.z);
     if(tangent.lengthSq()<1e-8)tangent.copy(contactDirection);else tangent.normalize();
     if(tangent.lengthSq()>0)attacker.rotation.y=Math.atan2(tangent.x,tangent.z);
    const bob=run ? run.lift : kind==='aircraft'?Math.sin(t*Math.PI)*1.1:kind==='tank'||kind==='spy'?0:Math.sin(travel*Math.PI*12)*(kind==='cavalry'?.07:kind==='engineer'?.04:.02)*(1-travel);
      const groundY=cinemaGroundHeight(point.x,point.z);
      if(routeTracer&&routeHalo){routeTracer.position.set(point.x,groundY+.12,point.z);routeTracer.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),tangent);routeHalo.position.set(point.x,groundY+.025,point.z);routeHalo.scale.setScalar(.68+.16*Math.sin(now*.012));canvas.dataset.routeProgress=travel.toFixed(3);}
     attacker.position.set(point.x,groundY+bob,point.z);
    const clash=Math.max(0,Math.min(1,(elapsed-timing.march)/Math.max(1,timing.clash))),exit=Math.max(0,Math.min(1,(elapsed-timing.march-timing.clash)/Math.max(1,timing.exit)));
    if(battle){canvas.dataset.battlePhase=elapsed<timing.march?'approach':elapsed<timing.march+timing.clash?'contact':'resolution';
     // Keep both forces readable at contact; only formal removals disappear.
      attacker.position.addScaledVector(contactDirection,-.3*travel*(1-exit));attacker.position.y=cinemaGroundHeight(attacker.position.x,attacker.position.z)+bob;if(defending){defending.position.set(b.x+contactDirection.x*.22*travel*(1-exit),0,b.z+contactDirection.z*.22*travel*(1-exit));defending.position.y=cinemaGroundHeight(defending.position.x,defending.position.z);}
     if (run && show) {
       attacker.position.x+=tangent.z*run.sway;
       attacker.position.z-=tangent.x*run.sway;
       show((attacker.position.x-b.x)*contactDirection.x+(attacker.position.z-b.z)*contactDirection.z,bob,travel,clash,exit);
     }
     dustMaterial.opacity=clash>0?(1-exit)*.35:0;dust.forEach((o,i)=>{const angle=i/dust.length*Math.PI*2;o.position.set(b.x+Math.cos(angle)*clash*.5,cinemaGroundHeight(b.x,b.z)+.15+Math.sin(clash*Math.PI)*.35,b.z+Math.sin(angle)*clash*.5);o.scale.setScalar(.5+clash*1.1);});
     attacker.rotation.z=clash>0&&clash<1?Math.sin(clash*Math.PI*6)*.055:run?.lean??0;if(defending)defending.rotation.z=-attacker.rotation.z;
      if(outcome==='DEFENDER'||outcome==='MUTUAL'){attacker.scale.setScalar(1-exit);attacker.position.y=cinemaGroundHeight(attacker.position.x,attacker.position.z)-exit*.25;}
      if(defending&&(outcome==='ATTACKER'||outcome==='MUTUAL')){defending.scale.setScalar(1-exit);defending.position.y=cinemaGroundHeight(defending.position.x,defending.position.z)-exit*.25;}
    }
    if(battle){impact.intensity=clash>0&&exit<1?Math.sin(Math.min(1,clash*1.6)*Math.PI)*(cue?.critical?10:7)*(1-exit):0;if(burst){burst.visible=clash>0&&clash<1;burst.scale.setScalar(.6+clash*2.6);burstMaterial.opacity=(1-clash)*.85;burst.quaternion.copy(camera.quaternion);}}
    shotProgress=exit;tickSprites(now);
    if(!manualCamera&&elapsed<duration){
     // Broadcast direction: tracking dolly on the march, low push-in and orbit at contact, crane back out.
     if(exit>0&&!(decisive&&dwell>0))blendPose(held??actionPose,overviewPose,exit);
     else if(exit<=0){const shake=battle&&clash>0&&clash<1?1-clash:0,tracked=tvMovePose(plan,point,travel,clash,shot,shake);
      held=partial?mixPose(overviewPose,tracked,.4,'overview'):tracked;blendPose(shotStart,held,Math.min(1,travel/.3));canvas.dataset.tvCamera=clash>0?'push-in':partial?'drift':'tracking';}
    }
     if(elapsed>=duration&&!landed){landed=true;effects.clear();impact.intensity=0;if(routeTracer)routeTracer.visible=false;if(routeHalo)routeHalo.visible=false;routeMotion=[];delete canvas.dataset.routeProgress;delete canvas.dataset.battleEffect;delete canvas.dataset.motif;delete canvas.dataset.battlePhase;populateUnits(next.pieces,last.to);settled=true;delete canvas.dataset.marching;if(!manualCamera&&!(decisive&&dwell>0&&held))cameraShot(true);}
     if(elapsed>=duration){
      // Narration dwell: a slow documentary drift; the decisive capture orbits the hero shot, then cranes to the summary.
      const linger=dwell>0&&!manualCamera?Math.min(1,(elapsed-duration)/dwell):1;
      if(linger<1){tickSprites(now);canvas.dataset.tvCamera='linger';if(decisive&&held){const out=Math.max(0,Math.min(1,(linger-.55)/.45));blendPose(tvLingerPose(held,Math.min(1,linger/.55),true),overviewPose,out);}else applyPose(tvLingerPose(overviewPose,linger));return true;}
      delete canvas.dataset.tvCamera;if(dwell>0&&!manualCamera)cameraShot(true);return false;
     }
     return true;
   };
   animation(started);
  }
  if(next.quality!==previous.quality)lastSize='';resize();requestDraw();
 }
 function motionChanged(){if(reduced.matches&&animation){animation=undefined;activeTiming=undefined;paused=null;effects.clear();routeMotion.forEach(object=>object.visible=false);routeMotion=[];delete canvas.dataset.routeProgress;delete canvas.dataset.battleEffect;delete canvas.dataset.motif;delete canvas.dataset.battlePhase;delete canvas.dataset.marching;delete canvas.dataset.tvCamera;impact.intensity=0;populateUnits(state.pieces,state.lastMove?.to);settled=true;if(!manualCamera)cameraShot(true);requestDraw();}}
 function lost(e:Event){e.preventDefault();onFailure();}
 function dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(raf);observer.disconnect();visibility.disconnect();document.removeEventListener('visibilitychange',visible);canvas.removeEventListener('webglcontextlost',lost);reduced.removeEventListener('change',motionChanged);batches.forEach(b=>b.dispose());geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());scene.clear();backend.dispose();canvas.remove();}
 try{
  host.append(canvas);canvas.addEventListener('webglcontextlost',lost);observer.observe(host);visibility.observe(canvas);document.addEventListener('visibilitychange',visible);reduced.addEventListener('change',motionChanged);resize();
  // The first frame is the exact historical snapshot, never an invented predecessor.
  update(initial);
  return {backend:backend.kind,update,reset:()=>setCamera('full'),setCamera,dispose,capture:async()=>{if(disposed)throw new Error('戦場は閉じられています');if(backend.kind==='webgpu'&&engine.renderAsync)await engine.renderAsync(scene,camera);else draw();const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;const context=copy.getContext('2d');if(!context)throw new Error('画像作成に失敗しました');context.drawImage(canvas,0,0);return copy;}};
 }catch(error){dispose();throw error;}
}




