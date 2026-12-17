"""Generate a 24-cue original audio sprite, fixed 1.4 second slots."""
import numpy as np, pathlib, subprocess
sr=24000; slot=1.4;n=int(sr*slot);t=np.arange(n)/sr
rng=np.random.default_rng(510)
def noise(low,high):
    x=rng.normal(size=n);f=np.fft.rfftfreq(n,1/sr);a=np.fft.rfft(x);a[(f<low)|(f>high)]=0
    y=np.fft.irfft(a,n=n);return y/max(.01,np.max(abs(y)))
def tone(f0,f1,decay,attack=.012):
    return np.sin(2*np.pi*(f0*t+(f1-f0)*t*t/(2*slot)))*np.exp(-t*decay)*np.minimum(1,t/attack)
def transient(low,high,decay,attack=.006):return noise(low,high)*np.exp(-t*decay)*np.minimum(1,t/attack)
def shift(x,s):return np.roll(x,int(s*sr))* (t>=s)
def fan(freqs):return sum(shift(tone(f,f*.99,5,.025),i*.12)*.26 for i,f in enumerate(freqs))
boom=lambda: .7*tone(100,24,6)+.45*transient(40,2200,9)
swoosh=lambda: .5*transient(300,6500,3,.11)+.2*tone(480,100,3,.07)
metal=lambda: .4*transient(900,7500,11)+.38*tone(740,720,7)+.23*tone(1213,1180,10)
horse=lambda: sum(shift(.34*tone(105,55,15)+.32*transient(100,2200,14),i*.16) for i in range(5))
effects=[
 .58*swoosh()+shift(metal()*.5,.19)+fan([146,196,294]), # espionage
 swoosh()+.4*tone(210,530,2,.09),swoosh()+fan([196,294,392]),
 boom()+shift(metal()*.45,.14), horse(),metal()*.38+fan([262,330,523]),
 boom()+shift(boom()*.32,.22), fan([196,247,330])+swoosh()*.2,
 metal()*.44+fan([110,165,220]),boom()*.55+shift(metal()*.44,.07),
 horse()*.45+fan([147,220,294]),tone(110,120,3,.07)*.4+shift(boom()*.3,.33),
 fan([196,262,392,523])+boom()*.36,fan([147,220,330,440])+boom()*.26,
 fan([131,196,262,330]),
 tone(400,310,18)*.5,tone(135,90,13)*.42+transient(100,1800,18)*.3,
 fan([440,620])*.38,boom()*.65,fan([196,262,392]),
 boom(),swoosh(),horse(),metal()*.42+boom()*.32]
assert len(effects)==24
bank=[]
for x in effects:
    x=x/max(.4,np.max(abs(x)))*.69
    x*=np.minimum(1,t/.007)*np.minimum(1,(slot-t)/.06)
    bank.append(x)
out=pathlib.Path(__file__).resolve().parents[1]/'public/cinematic/effects.mp3'
subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(sr),'-ac','1','-i','-','-b:a','48k',str(out)],input=(np.clip(np.concatenate(bank),-1,1)*32767).astype('<i2').tobytes(),check=True)
