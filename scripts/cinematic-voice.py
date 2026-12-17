"""Render original dialogue offline using licensed Open JTalk HTS models.
Usage: python cinematic-voice.py /path/to/nitech_jp_atr503_m001.htsvoice
Install pyopenjtalk-plus==0.4.1.post10 and its dependencies beforehand.
"""
import sys, pathlib, subprocess
import numpy as np
import pyopenjtalk as p
from pyopenjtalk.htsengine import HTSEngine
out=pathlib.Path(__file__).resolve().parents[1]/'public/cinematic/voice'
out.mkdir(parents=True,exist_ok=True)
male=HTSEngine(str(pathlib.Path(sys.argv[1]).resolve()).encode())
female=HTSEngine(p.DEFAULT_HTS_VOICE)
lines={
'E01':('female','任務完了。',1.03,-.5),'E02':('female','発進します。',1.06,.4),
'E03':('male','前線を突破。',1.03,0),'E04':('male','装甲部隊、交戦。',1.10,-.5),
'E05':('male','進撃開始。',1.03,0),'E06':('female','処理完了。',1.04,0),
'E09':('male','ここが正念場だ。',1.04,-.8),'E13':('female','本陣を占領。',1.08,0),
'E14':('male','最後まで諦めなかった。',1.18,0),'E15':('female','戦闘終了。',1.02,-.2)}
for id,(gender,line,speed,pitch) in lines.items():
    engine=male if gender=='male' else female
    labels=p.extract_fullcontext(line,predict_nani=False)
    engine.set_speed(speed);engine.add_half_tone(pitch)
    x=engine.synthesize(labels);sr=engine.get_sampling_frequency()
    x=x/max(np.max(np.abs(x)),1)*.76
    i=np.flatnonzero(np.abs(x)>.012)
    if len(i):x=x[max(0,i[0]-int(sr*.06)):min(len(x),i[-1]+int(sr*.10))]
    fade=min(int(sr*.015),len(x)//2);x[:fade]*=np.linspace(0,1,fade);x[-fade:]*=np.linspace(1,0,fade)
    subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(sr),'-ac','1','-i','-','-af','highpass=f=85,lowpass=f=10000,acompressor=threshold=0.1:ratio=2:attack=5:release=70','-ar','24000','-b:a','48k',str(out/(id+'.mp3'))],input=(np.clip(x,-1,1)*32767).astype('<i2').tobytes(),check=True)
    print(id,gender,round(len(x)/sr,2),line)
