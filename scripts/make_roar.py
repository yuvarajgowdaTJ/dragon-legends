# Regenerates public/audio/zephyra-roar.wav (original synthesis, no samples)
import numpy as np
from scipy.signal import butter,sosfilt,fftconvolve
from scipy.io import wavfile
R=32000;D=2.4;t=np.arange(int(R*D))/R;u=t/D;g=np.random.default_rng(3)
def band(x,lo,hi):return sosfilt(butter(2,[lo,hi],'bandpass',fs=R,output='sos'),x)
def slow(hz):
    x=sosfilt(butter(2,hz,fs=R,output='sos'),g.standard_normal(len(t)));return x/np.abs(x).max()
env=np.minimum(1,np.sin(np.pi*u).clip(0)*1.8)**1.3          # same curve that opens the jaw
f0=np.interp(u,[0,.12,.35,.7,1],[48,92,108,76,42])*(1+.09*slow(14))
ph=np.cumsum(f0)/R
voice=sum(np.tanh(3*(2*((ph*m+.1*slow(30))%1)-1))*a for m,a in[(1,1),(1.503,.5),(.5,.7)])
voice*=1+.6*slow(38)                                          # growl flutter
body=band(voice,90,500)*1.4+band(voice,600,1100)*.9+band(voice,1800,2900)*.35
breath=band(g.standard_normal(len(t)),250,2600)*(.35+.3*slow(22))
rumble=np.sin(np.pi*ph)*.6
x=np.tanh((body+breath*.8+rumble)*1.3)*env
n=int(R*.9);ir=g.standard_normal(n)*np.exp(-np.arange(n)/R*5);ir=band(ir,120,3000)
wet=fftconvolve(x,ir)[:len(x)+R//2];wet/=np.abs(wet).max()
y=np.pad(x/np.abs(x).max(),(0,R//2))*.85+wet*.3
y*=np.minimum(1,np.linspace(len(y)/(R*.25),0,len(y)));y*=.92/np.abs(y).max()
wavfile.write('public/audio/zephyra-roar.wav',R,(y*32767).astype(np.int16))
print('seconds',len(y)/R,'rms',round(float(np.sqrt((y**2).mean())),3),'peak',.92)
