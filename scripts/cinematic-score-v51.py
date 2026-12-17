"""Original 7-track cinematic arrangements with layered ensemble synthesis."""
import pathlib, subprocess, numpy as np
sr=24000;out=pathlib.Path(__file__).resolve().parents[1]/'public/cinematic'
scores=[('overture',92,[0,-3,5,-5,0,-3,-7,-5],[0,7,10,12,10,7,5,3]),('deployment',76,[0,5,-3,-5,0,5,3,-5],[0,3,7,5,3,0,-2,0]),('march',110,[0,-5,-3,-7,0,3,-5,-7],[0,0,7,7,10,7,5,3]),('tension',115,[0,1,-3,-2,0,3,1,-2],[0,1,7,6,0,3,2,1]),('clash',128,[0,-3,1,-5,0,3,-2,-5],[0,7,12,10,8,7,3,1]),('decisive',100,[0,-5,3,-2,0,5,3,-5],[0,7,12,15,14,12,10,7]),('aftermath',72,[0,-3,5,-5,0,3,-3,-5],[7,5,3,0,-2,0,3,0])]
for idx,(name,bpm,roots,melody) in enumerate(scores):
 beat=60/bpm;dur=32*beat;mix=np.zeros((int(dur*sr),2));rng=np.random.default_rng(510+idx)
 def note(pos,length,midi,amp,kind,pan):
  n=int(length*sr);t=np.arange(n)/sr;f=440*2**((midi-69)/12); phase=2*np.pi*f*t
  if kind=='strings':
   x=sum(np.sin(phase*k+0.20*np.sin(2*np.pi*5.1*t)+.1*k)*k**-1.5 for k in range(1,7));x+=.28*np.sin(phase*1.003+.3)+.22*np.sin(phase*.997);attack=.13;release=.18
  elif kind=='horn':
   x=np.sin(phase+.12*np.sin(2*np.pi*4.2*t))+.47*np.sin(phase*2)+.23*np.sin(phase*3)+.11*np.sin(phase*4);attack=.11;release=.16
  elif kind=='pulse':
   x=(np.sin(phase)+.35*np.sin(phase*2))*np.exp(-4*t);attack=.018;release=.07
  elif kind=='cymbal':
   noise=rng.normal(size=n);x=np.diff(noise,prepend=0)*.18*np.exp(-3.8*t);attack=.012;release=.1
  else:
   x=(np.sin(2*np.pi*(59*t+2*(1-np.exp(-10*t))))+.18*rng.normal(size=n))*np.exp(-7*t);attack=.005;release=.1
  envelope=np.minimum(1,t/attack)*np.minimum(1,(length-t)/release);start=int(pos*sr);end=min(len(mix),start+n);y=(amp*x*envelope)[:end-start]
  mix[start:end,0]+=y*np.sqrt((1-pan)/2);mix[start:end,1]+=y*np.sqrt((1+pan)/2)
 for bar,root in enumerate(roots):
  base=48+root+(idx%3)*2;pos=bar*4*beat
  for j,intv in enumerate([0,7,12,15]):note(pos,4*beat,base+intv,.085,'strings',[-.75,-.25,.30,.7][j])
  for b in range(4):
   note(pos+b*beat,beat*.87,base-12,.105,'strings',-.1)
   if idx in [2,3,4,5]:note(pos+b*beat+.05,beat*.42,base+7+(b%2)*5,.045,'pulse',.5)
   if b%2==0:note(pos+b*beat,beat*.92,32,.13 if idx in [2,3,4,5] else .04,'drum',0)
   if idx in [0,4,5] and b==0 and bar%2==0:note(pos,3*beat,60,.12,'cymbal',.3)
  for b in range(4):
   m=60+(idx%3)*2+melody[(bar*4+b)%8]
   note(pos+b*beat,beat*.92,m,.13 if idx!=6 else .075,'horn',.1)
   if bar>=4 and idx!=6:note(pos+b*beat,beat*.92,m+7,.045,'strings',-.45)
 # stereo cross-reflections; zero tail prevents wrap artifact
 for delay,gain in [(0.027,.12),(.059,.08),(.113,.04)]:k=int(sr*delay);mix[k:]+=mix[:-k,::-1]*gain
 fade=np.minimum(1,np.arange(len(mix))/(sr*.09))*np.minimum(1,(len(mix)-np.arange(len(mix)))/(sr*.2));mix*=fade[:,None]
 mix=np.tanh(mix*1.4)*.85
 subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(sr),'-ac','2','-i','-','-b:a','48k',str(out/('v51-'+name+'.mp3'))],input=(mix*32767).astype('<i2').tobytes(),check=True)
