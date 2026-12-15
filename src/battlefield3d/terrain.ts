import * as THREE from 'three';

// A handful of shared, deterministic maps. Neither the board nor the cloth uses
// piece data, game randomness, network requests or per-frame texture uploads.
export function finish(surface: THREE.MeshStandardMaterial, kind: 'meadow'|'stream'|'walnut'|'path'|'felt',
  textures: Set<THREE.Texture>, repeats = 1) {
  const size=128;
  const wavy = kind === 'stream' || kind === 'walnut';
  const pixels=new Uint8Array(size*size*4);
  let seed=9750;
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const grain=seed/4294967296;
    const u=x/size*Math.PI*2, v=y/size*Math.PI*2;
    const ripple=wavy ? Math.sin(11*v+2*Math.cos(2*u)+Math.sin(3*v+u)) : 0;
    const edge=Math.min(x,y,size-1-x,size-1-y);
    let tone=223+grain*24;
    if(kind==='stream') tone=210+32*ripple+14*grain+((y%16)<2?12:0);
    if(kind==='walnut') tone=205+19*ripple+12*Math.sin(v*24+Math.cos(u))+21*grain;
    if(kind==='meadow'||kind==='path') {
      tone=203+grain*42+10*Math.sin(u*3+Math.cos(v*4))+8*Math.cos(v*2+u);
      if (kind==='path' && Math.abs(x-64)<19+grain*5) {
        tone=245+grain*10;
        if(Math.abs(Math.abs(x-64)-14)<2) tone-=24;
      }
      if(repeats===1 && edge<4) tone=173+edge*15;
    }
    // Faint, soft-edged contact pool beneath the base.
    if(kind==='felt') tone=255-185*Math.max(0,1-((x-65)**2+(y-65)**2)/3900)**.7;
    const offset=(y*size+x)*4;
    pixels.fill(Math.max(0,Math.min(255,tone)),offset,offset+3);
    pixels[offset+3]=kind==='felt' ? 255-tone : 255;
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.repeat.set(repeats,repeats);
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  textures.add(map);
  surface.map=map;
  return surface;
}

export function chartBackground(textures:Set<THREE.Texture>) {
  const canvas=document.createElement('canvas');
  canvas.width=1024; canvas.height=768;
  const ctx=canvas.getContext('2d');
  if(!ctx?.createRadialGradient) return new THREE.Color('#142f38');
  const wash=ctx.createRadialGradient(512,368,45,512,368,620);
  wash.addColorStop(0,'#477269');
  wash.addColorStop(.62,'#1e4049');
  wash.addColorStop(1,'#081c29');
  ctx.fillStyle=wash;
  ctx.fillRect(0,0,1024,768);
  ctx.strokeStyle='#a5ddd516';
  ctx.beginPath();
  for(let i=0;i<1024;i+=32) {
    ctx.moveTo(i,0);ctx.lineTo(i,768);
    ctx.moveTo(0,i);ctx.lineTo(1024,i);
  }
  ctx.stroke();
  // Reuse directions along the contour lines instead of reevaluating six
  // trigonometric functions for every point on every contour.
  const compass = Array.from({length:181}, (_,n) => {
    const a=n*Math.PI/90;
    return {a, x:Math.cos(a), y:Math.sin(a)*.87, wave:.03*Math.cos(a*15)};
  });
  for(const [x,y] of [[52,185],[925,655],[10,798],[1000,-60]]) {
    for(let r=10;r<340;r+=13) {
      ctx.strokeStyle=r%5===0?'#d5d5a52c':'#c0dabc19';
      ctx.beginPath();
      for(const point of compass) {
        const d=r*(1+.12*Math.sin(point.a*3+x)+.05*Math.cos(point.a*8+r*.014)+point.wave);
        ctx.lineTo(x+point.x*d,y+point.y*d);
      }
      ctx.stroke();
    }
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  textures.add(map);
  return map;
}
