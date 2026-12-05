import numpy as np, wave
SR=44100; DUR=24.0; N=int(SR*DUR); out=np.zeros((N,2))
rng=np.random.default_rng(7)
f=lambda m:440*2**((m-69)/12)
def add(sig,t0,gain=1.0,pan=0.0):
    i=int(round(t0*SR)); s=sig[:max(0,min(len(sig),N-i))]*gain
    out[i:i+len(s),0]+=s*(1-pan)**.5*1.0; out[i:i+len(s),1]+=s*(1+pan)**.5*1.0
def env(n,a,d):
    t=np.arange(n)/SR; return np.minimum(1,t/max(a,1e-4))*np.exp(-t/d)
def tone(m,dur,a=.005,d=.3,harm=(1,),bright=1.0):
    n=int(dur*SR); t=np.arange(n)/SR; s=sum(np.sin(2*np.pi*f(m)*k*t)*(bright**(k-1))/k for k in harm)
    return s*env(n,a,d)
def lp(x,k=8):  # cheap one-pole lowpass
    y=np.empty_like(x); acc=0; a=1/k
    for i in range(len(x)): acc+=a*(x[i]-acc); y[i]=acc
    return y
CH=[[57,60,64],[53,57,60],[48,52,55],[55,59,62]]  # Am F C G
ROOT=[45,41,48,43]
chord=lambda t:int(t//2)%4
# pad, whole piece
for b in range(12):
    t0=b*2.0; n=int(2.15*SR); tt=np.arange(n)/SR
    e=np.minimum(1,tt/0.35)*np.minimum(1,(2.15-tt)/0.3)
    s=sum(np.sin(2*np.pi*f(m)*tt+0.3*np.sin(2*np.pi*0.3*tt))+0.25*np.sin(2*np.pi*f(m+12)*tt*1.003) for m in CH[b%4])*e
    g=0.05 if t0<3 else 0.045
    if t0>=21.5: g=0.06
    add(s,t0,g,pan=(-.3 if b%2 else .3))
# final Am sustain + bell
n=int(2.6*SR); tt=np.arange(n)/SR; fade=np.minimum(1,(2.6-tt)/1.6)
add(sum(np.sin(2*np.pi*f(m)*tt) for m in [45,57,60,64])*np.exp(-tt/1.6)*fade,21.5,0.07)
for k,m in enumerate([69,72,76,81]): add(tone(m,2.0,d=.9,harm=(1,2,3),bright=.3),21.5+k*0.125,0.06,pan=-.4+.27*k)
def kick():
    n=int(.35*SR); t=np.arange(n)/SR; fr=45+80*np.exp(-t/0.04); ph=2*np.pi*np.cumsum(fr)/SR
    return np.sin(ph)*np.exp(-t/0.12)
def hat():
    n=int(.06*SR); x=rng.standard_normal(n); x=np.diff(x,prepend=0); return x*np.exp(-np.arange(n)/SR/0.012)
def clap():
    n=int(.2*SR); x=rng.standard_normal(n); x=x-lp(x,3); return x*np.exp(-np.arange(n)/SR/0.05)
K,H,C=kick(),hat(),clap()
for i in range(int(DUR*2)):
    t=i*0.5
    if 3.0<=t<21.5:
        if 11.5<=t<14.0:
            if t%2==0: add(K,t,0.5)
        else: add(K,t,0.55)
        if 14.0<=t<21.5 and (t%2 in (0.5,1.5)): add(C,t,0.16,pan=.1)
        # bass on 8ths
        if not (11.5<=t<14.0):
            for h in (0,0.25):
                b=tone(ROOT[chord(t)]-12,0.24,a=.004,d=.12,harm=(1,2,3),bright=.4); add(b,t+h,0.22)
    if t<21.5:
        add(H,t+0.25,0.05 if t<3 else 0.07,pan=-.2)
        if t>=3 and not (11.5<=t<14): add(H,t,0.03,pan=.2)
# arp in proof section, 16ths subtle
for i in range(int((19-14)/0.125)):
    t=14+i*0.125; c=CH[chord(t)]; m=c[i%3]+12+(12 if i%6>=3 else 0)
    add(tone(m,0.2,d=.08,harm=(1,2),bright=.3),t,0.035,pan=(-.5 if i%2 else .5))
# ---- SFX, in key, on the grid ----
tick=lambda m,g=.06,p=0: tone(m,0.18,d=.05,harm=(1,2,4),bright=.25)
LOGS_S=[3.5,4.0,4.5,5.0,5.5,6.0,6.5,7.0]; LOGS_P=[3.5,4.0,4.5,5.0]
for t in LOGS_S: add(tick(76),t,0.05,pan=-.35)
for t in LOGS_P: add(tick(72),t,0.04,pan=.35)
# hook: words land
for i,t in enumerate([0.15,1.0]): add(tone(64+i*3,0.4,d=.18,harm=(1,2,3),bright=.3),t,0.05)
add(tick(81),2.0,0.07)  # cart flips
# shopper edit at 4.5: soft amber double tick
add(tick(79),4.5,0.05); add(tick(79),4.625,0.035)
# conflict 5.0 (shaped): low muted hit
n=int(.5*SR); tt=np.arange(n)/SR
hit=np.sin(2*np.pi*f(33)*tt)*np.exp(-tt/.18)+0.3*lp(rng.standard_normal(n),20)*np.exp(-tt/.08)
add(hit,5.0,0.35,pan=-.3)
# wrong 5.5 (pleading): dull low minor-second-free note, muted
add(lp(tone(41,0.9,a=.01,d=.35,harm=(1,2,3,4),bright=.6),6),5.5,0.5,pan=.3)
# correct 7.5: bright fifth
for m in (81,88): add(tone(m,1.2,d=.5,harm=(1,2,3),bright=.25),7.5,0.06,pan=-.3)
# punch: words
add(tone(57,0.6,d=.3,harm=(1,2)),11.5,0.08); add(tone(64,0.6,d=.3,harm=(1,2)),12.0,0.07)
# stat cards land
for k,t in enumerate([14.25,14.75,15.25]): add(tone([76,79,84][k],0.4,d=.15,harm=(1,2,3),bright=.3),t,0.05)
# lint meters
add(tone(72,0.3,d=.12,harm=(1,2)),19.5,0.05); add(tone(67,0.3,d=.12,harm=(1,2)),19.75,0.05)
# riser into end card
n=int(1.0*SR); tt=np.arange(n)/SR; r=rng.standard_normal(n); r=r-lp(r,4); add(r*(tt/1.0)**2*0.5,20.5,0.12)
# master: fade-in, fade-out, soft limit
t=np.arange(N)/SR; out*=np.minimum(1,t/0.05)[:,None]*np.minimum(1,(DUR-t)/0.6)[:,None]
out=np.tanh(out*1.6)/np.tanh(1.6); out/=np.max(np.abs(out))*1.12
w=wave.open('music.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
w.writeframes((out*32767).astype('<i2').tobytes()); w.close(); print('ok')
