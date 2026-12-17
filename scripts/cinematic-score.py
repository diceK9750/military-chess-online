"""Original procedural score; only numpy and ffmpeg, no downloaded samples."""
import numpy as np, subprocess, pathlib
sr=22050
out=pathlib.Path(__file__).resolve().parents[1]/'public/cinematic'
tracks=[
 ('overture',86,[0,-3,-5,-7],[0,7,10,12,10,7,5,3]),
 ('deployment',74,[0,5,-3,-5],[0,3,7,5,3,0,-2,0]),
 ('march',104,[0,-5,-3,-7],[0,0,7,7,10,7,5,3]),
 ('tension',112,[0,1,-3,-2],[0,1,7,6,0,3,2,1]),
 ('clash',128,[0,-3,1,-5],[0,7,12,10,8,7,3,1]),
 ('decisive',92,[0,-5,3,-2],[0,7,12,15,14,12,10,7]),
 ('aftermath',66,[0,-3,5,-5],[7,5,3,0,-2,0,3,0])]
for idx,(name,bpm,roots,melody) in enumerate(tracks):
 beat=60/bpm; length=16*beat; mix=np.zeros(int(length*sr),dtype=float)
 def add(pos, dur, pitch, amp, kind):
  n=int(dur*sr);t=np.arange(n)/sr; phase=2*np.pi*440*2**((pitch-69)/12)*t
  if kind=='strings':
   x=sum(np.sin(phase*k+0.12*np.sin(2*np.pi*5*t))*k**-1.8 for k in range(1,6));attack=.18
  elif kind=='horn':
   x=np.sin(phase)+.38*np.sin(2*phase)+.18*np.sin(3*phase);attack=.06
  else:
   x=np.sin(2*np.pi*(65*t+1.5*(1-np.exp(-10*t))))*np.exp(-8*t);attack=.008
  env=np.minimum(1,t/attack)*np.minimum(1,(dur-t)/.12)
  start=int(pos*sr); end=min(len(mix),start+n)
  mix[start:end]+=amp*x[:end-start]*env[:end-start]
 for bar,root in enumerate(roots):
  base=48+root+(idx%3)*2;pos=bar*4*beat
  for interval in [0,7,12,15]:add(pos,4*beat,base+interval,.055,'strings')
  for b in range(4):
   add(pos+b*beat,beat*.82,base-12,.07,'strings')
   if b%2==0:add(pos+b*beat,beat*.75,32,.09 if idx in [2,3,4,5] else .035,'drum')
  for b in range(4):
   note=melody[(bar*4+b)%len(melody)]
   add(pos+b*beat,beat*.94,60+(idx%3)*2+note,.095 if idx!=6 else .06,'horn')
 # gentle stereo room tail, loop-safe fade, conservative headroom
 fade=np.minimum(1,np.arange(len(mix))/(sr*.08))*np.minimum(1,(len(mix)-np.arange(len(mix)))/(sr*.15))
 mix*=fade; left=mix+np.roll(mix,441)*.13;right=mix+np.roll(mix,660)*.16
 pcm=(np.clip(np.column_stack([left,right]),-.9,.9)*32767).astype('<i2')
 subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(sr),'-ac','2','-i','-','-codec:a','libmp3lame','-b:a','48k',str(out/(name+'.mp3'))],input=pcm.tobytes(),check=True)
