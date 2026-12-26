import math,random
from playwright.sync_api import sync_playwright
random.seed(5)
def cresta(base,amp,s,n=60):
    p=[]
    for i in range(n+1):
        x=1400*i/n; y=base-amp*(abs(math.sin(i*s))*.6+abs(math.sin(i*s*2.3+1))*.28+random.random()*.12); p.append(f'{x:.0f} {y:.0f}')
    return 'M0 933L'+'L'.join(p)+'L1400 933Z'
defs='<defs><linearGradient id="k" x2="0" y2="1"><stop stop-color="#050506"/><stop offset=".55" stop-color="#1d1608"/><stop offset=".8" stop-color="#4a3510"/></linearGradient><linearGradient id="m1" x2="0" y2="1"><stop stop-color="#20231f"/><stop offset="1" stop-color="#0d0e0d"/></linearGradient><linearGradient id="m2" x2="0" y2="1"><stop stop-color="#121514"/><stop offset="1" stop-color="#060707"/></linearGradient><radialGradient id="l"><stop stop-color="#f2c04c" stop-opacity=".9"/><stop offset=".35" stop-color="#d7a935" stop-opacity=".35"/><stop offset="1" stop-color="#d7a935" stop-opacity="0"/></radialGradient><linearGradient id="t" x2="1" y2="1"><stop stop-color="#f0c865"/><stop offset="1" stop-color="#7a5a16"/></linearGradient></defs>'
est=''.join(f'<circle cx="{random.random()*1400:.0f}" cy="{random.random()*380:.0f}" r="{random.random()*1.7+.4:.1f}" fill="#f4e6c0" opacity="{random.random()*.7+.2:.2f}"/>' for _ in range(150))
fondo=f'<rect width="1400" height="933" fill="url(#k)"/>{est}<path d="{cresta(640,330,.23)}" fill="url(#m1)"/><path d="{cresta(760,260,.17)}" fill="url(#m2)"/>'
camp=fondo+'<path d="M0 790Q400 730 760 780T1400 750V933H0Z" fill="#050606"/><ellipse cx="960" cy="800" rx="330" ry="150" fill="url(#l)"/><path d="M800 812L950 602 1118 812Z" fill="url(#t)"/><path d="M950 602L1118 812 1190 780 1004 592Z" fill="#3b2c0c"/><path d="M950 602L916 812H1000Z" fill="#1a1204"/><path d="M800 812L740 836M1190 780L1240 798M950 602l-8-20M1004 592l6-20" stroke="#c9d0d0" stroke-width="3"/>'
sen='M640 933C760 860 1020 850 1010 780S620 720 640 660 860 610 850 566 760 520 772 492'
ent=fondo+f'<path d="M0 800Q360 560 700 480T1400 700V933H0Z" fill="#080a0a"/><path d="{sen}" fill="none" stroke="#1c1506" stroke-width="52" stroke-linecap="round"/><path d="{sen}" fill="none" stroke="#d7a935" stroke-width="5" stroke-dasharray="26 18" stroke-linecap="round"/>'+''.join(f'<path d="M{x-s} {y}L{x-s*.25} {y-s*2.2}h{s*.5}L{x+s} {y}Z" fill="url(#t)"/><path d="M{x-s*.72} {y-s*.8}h{s*1.44}" stroke="#0a0903" stroke-width="{s*.36}"/><ellipse cx="{x}" cy="{y}" rx="{s*1.5}" ry="{s*.3}" fill="#000" opacity=".5"/>' for x,y,s in [(1090,800,36),(560,690,26),(930,585,18),(700,505,12)])
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=b.new_page(viewport={'width':1400,'height':933})
    for n,c in (('campamento',camp),('entrenamiento',ent)):
        g.set_content(f'<style>body{{margin:0}}</style><svg width=1400 height=933>{defs}{c}</svg>'); g.screenshot(path=f'public/marca/{n}.jpg',type='jpeg',quality=84)
