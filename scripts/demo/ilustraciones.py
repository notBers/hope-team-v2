import math
from playwright.sync_api import sync_playwright
G='#d7a935'; W='#e9ecec'; S='#8b9696'
P={}
def rot(n,f): return ''.join(f(i,360*i/n) for i in range(n))
# cadena: serpiente de eslabones
def cadena():
    pts=[]
    path=[]
    for i in range(27):
        t=i/26; x=200+118*math.sin(t*math.pi*3.05); y=88+t*324; pts.append((x,y))
    o=''
    for i in range(26):
        (x1,y1),(x2,y2)=pts[i],pts[i+1]; a=math.degrees(math.atan2(y2-y1,x2-x1)); L=math.hypot(x2-x1,y2-y1); m=((x1+x2)/2,(y1+y2)/2)
        w=11 if i%2 else 8
        o+=f'<g transform="translate({m[0]:.1f} {m[1]:.1f}) rotate({a:.1f})"><path d="M{-L/2-6} 0C{-L/2-6} {-w} {-L/4} {-w} 0 {-w*0.55}C{L/4} {-w} {L/2+6} {-w} {L/2+6} 0C{L/2+6} {w} {L/4} {w} 0 {w*0.55}C{-L/4} {w} {-L/2-6} {w} {-L/2-6} 0Z" class="{"c1" if i%2 else "c2"} l"/></g>'
    for x,y in pts: o+=f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.6" fill="{G}"/>'
    return o
P['cad']=cadena()
pad='<path d="M0 0h92q14 0 16 14l10 78q2 18-16 18H-10q-18 0-16-18L-16 14Q-14 0 0 0Z" class="c1 l"/><path d="M4 16h84l12 74H-8Z" class="c3 l"/><path d="M28-34q0-10 10-10h16q10 0 10 10V0H28Z" class="c1 l"/><circle cx="46" cy="-24" r="8" class="h g"/><path d="M46 20v66" class="t"/>'
P['pas']=f'<g transform="translate(88 190) rotate(-8)">{pad}</g><g transform="translate(212 268) rotate(9)">{pad}</g>'
def llanta():
    k=rot(44,lambda i,a:f'<rect x="-9" y="-168" width="18" height="17" rx="3" class="c1 l" transform="rotate({a:.2f})"/>')
    k2=rot(44,lambda i,a:f'<rect x="-6" y="-150" width="12" height="11" rx="2" class="c3 l" transform="rotate({a+4:.2f})"/>')
    return f'<g transform="translate(200 250)">{k}<circle r="156" class="c2 l"/>{k2}<circle r="132" class="c1 l"/><circle r="112" class="t"/><circle r="100" fill="#0b0d0d" stroke="{G}" stroke-width="3"/><path id="z" d="M-122 0A122 122 0 0 1 122 0" fill="none"/><text class="tx"><textPath href="#z" startOffset="50%" text-anchor="middle">29 × 2.4 TUBELESS</textPath></text></g>'
P['lla']=llanta()
pins=''.join(f'<circle cx="{x}" cy="{y}" r="4.5" fill="{G}"/>' for x,y in [(-86,-78),(-52,-88),(52,-88),(86,-78),(-86,78),(-52,88),(52,88),(86,78),(-100,-30),(-100,30),(100,-30),(100,30)])
P['ped']=f'<g transform="translate(200 270) rotate(-14)"><path d="M-104-70Q-100-98-72-98H72q28 0 32 28L112 0l-8 70q-4 28-32 28H-72q-28 0-32-28L-112 0Z" class="c1 l"/><path d="M-76-66H-22V66H-76L-84 0ZM76-66H22V66H76L84 0Z" class="h l"/><rect x="-18" y="-98" width="36" height="196" class="c3 l"/><path d="M-10-98v-52q0-8 10-8t10 8v52Z" class="c2 l"/><path d="M-10-108h20M-10-118h20M-10-128h20M-10-138h20" class="t"/>{pins}</g>'
def puno(y): 
    r=''.join(f'<path d="M{x}-25v50" class="t2"/>' for x in range(-104,96,11))
    return f'<g transform="translate(200 {y}) rotate(-22)"><rect x="-116" y="-27" width="222" height="54" rx="9" class="c1 l"/>{r}<rect x="98" y="-32" width="30" height="64" rx="5" class="c2 l"/><circle cx="113" cy="0" r="7" class="h g"/><rect x="-130" y="-30" width="18" height="60" rx="8" class="c3 l"/></g>'
P['pun']=puno(190)+puno(318)
def bote(cap,tag,h=250,w=120,cuello=30):
    x=200-w/2;y=400-h
    return f'<path d="M{x} {y+44}q0-34 {w/2-cuello} -44h{cuello*2}q{w/2-cuello} 10 {w/2-cuello} 44V{400-14}q0 14-14 14H{x+14}q-14 0-14-14Z" class="c1 l"/><rect x="{200-cuello+2}" y="{y-44}" width="{cuello*2-4}" height="46" rx="4" class="c2 g"/>{cap(y)}<rect x="{x}" y="{y+78}" width="{w}" height="{h-120}" class="c4"/><path d="M{x} {y+78}h{w}M{x} {y+h-42}h{w}" class="g"/>{tag(y)}'
topo=lambda cx,cy:''.join(f'<path d="M{cx-r} {cy}q{r*.4} {-r*1.1} {r} {-r*.7}t{r} {r*.7}q{-r*.2} {r*.9} {-r} {r*.6}t{-r} {-r*.6}Z" class="t"/>' for r in (12,22,32,42))
P['sel']=bote(lambda y:f'<path d="M192 {y-44}l4-40h8l4 40Z" class="c3 l"/>',lambda y:topo(200,y+148))
P['lub']=bote(lambda y:f'<path d="M190 {y-44}l7-64h6l7 64Z" class="c3 l"/><circle cx="200" cy="{y-126}" r="6" fill="{G}"/>',lambda y:f'<path d="M200 {y+92}q34 44 34 66a34 34 0 0 1-68 0q0-22 34-66Z" class="h g"/><path d="M182 {y+162}q4 18 20 20" class="t"/>',240,96,24)
P['cas']='<path d="M78 270C70 170 128 104 214 106c78 2 124 56 128 128 2 30-2 52-10 74l-34 14-26-34-60 6-24 58-68-10q-36-22-42-72Z" class="c1 l"/><path d="M82 236 46 214q-10-8 2-14l120-62q22-8 26 14l4 34Z" class="c2 l"/><path d="M60 208l116-56" class="g"/><path d="M212 140q52 0 78 38l-58 6q-16-10-20-44ZM214 204l92-4q8 24 4 48l-62-6q-26-8-34-38ZM150 214l46-6q8 30 34 44l-54 8q-20-14-26-46Z" class="h l"/><path d="M190 346q10 44 46 50t52-36l10-38" class="t3"/><path d="M106 284l-8 52q20 16 60 14l28-4" class="t"/><path d="M106 178q40-52 108-52" class="t"/>'
P['rod']='<path d="M118 92h164l14 90-10 60 6 84-22 86H130l-22-86 6-84-10-60Z" class="c1 l"/><path d="M142 178q58-34 116 0l10 58q-6 56-68 78-62-22-68-78Z" class="c3 g"/><path d="M160 196q40-20 80 0M154 226q46-22 92 0M160 256q40-18 80 0" class="t"/><path d="M118 112h164M124 128h152M128 376h144M132 392h136" class="t"/><path d="M170 340h60l-8 26h-44Z" class="h l"/>'
P['gua']='<path d="M136 400q-4-60-18-96l-44-70q-10-20 8-28t26 8l34 48-8-134q0-22 18-22t20 22l8 92 4-116q2-20 20-20t20 20l0 116 14-98q4-20 21-17t16 23l-12 104 22-58q8-17 23-12t11 23l-34 128q-12 46-14 87Z" class="c1 l"/><path d="M150 292q54-30 120 0l-8 56q-50 18-104 0Z" class="c3 g"/><path d="M172 306q32-14 76 0M172 322q32-12 74 0M174 338q32-10 70 0" class="t"/><rect x="128" y="394" width="148" height="30" rx="5" class="c2 l"/><path d="M153 170h36M200 150h40M250 168h34" class="t"/>'
P['jer']='<path d="M150 98l-82 40-34 120 58 20 16-46v190h184V232l16 46 58-20-34-120-82-40q-50 34-100 0Z" class="c1 l"/><path d="M108 268l184-72v60l-184 72Z" class="c4"/><path d="M108 268l184-72M108 328l184-72" class="g"/><path d="M108 298l184-72" class="t"/><path d="M150 98q50 40 100 0M156 94q44 30 88 0" class="t3"/><path d="M58 172l54 24M342 172l-54 24" class="t"/><path d="M34 258l58 20M366 258l-58 20" class="g"/>'
P['gor']='<path d="M76 288q-6-152 124-156t132 142q-60-22-122-14T76 288Z" class="c1 l"/><path d="M200 132q-34 50-30 130M204 132q50 44 66 128M112 176q22 44 18 98" class="t"/><circle cx="202" cy="130" r="9" class="c2 g"/><path d="M76 288q66-34 134-28 74 4 142 36 22 14 0 26-90 34-172 4-58-10-104-38Z" class="c2 l"/><path d="M96 292q64-22 116-18 70 4 128 30" class="t"/><circle cx="222" cy="210" r="27" fill="none" class="g"/><circle cx="222" cy="210" r="18" class="t"/><circle cx="222" cy="210" r="10" class="t"/>'
P['ter']='<rect x="142" y="150" width="116" height="272" rx="16" class="c1 l"/><rect x="152" y="96" width="96" height="58" rx="8" class="c2 l"/><path d="M168 96q0-30 32-30t32 30" class="t3"/><path d="M152 112h96M152 126h96M152 140h96" class="t"/><path d="M142 178h116M142 392h116" class="g"/><path d="M142 300l116-46v48l-116 46Z" class="c4"/><path d="M142 300l116-46M142 348l116-46" class="g"/><path d="M160 190v190" class="t3"/>'
def multi():
    o=''
    for a,l,t in [(-70,120,'h'),(-42,136,'f'),(-14,128,'t'),(16,138,'h'),(46,120,'f')]:
        tip={'h':f'<path d="M-6{-l}h12v-10h-12Z" class="c2 l"/>','f':f'<path d="M-8{-l}h16l-3-16h-10Z" class="c2 l"/>','t':f'<path d="M-5{-l}l5-18 5 18Z" class="c2 l"/>'}[t]
        o+=f'<g transform="rotate({a})"><rect x="-6.5" y="{-l}" width="13" height="{l}" rx="2" class="c2 l"/>{tip}</g>'
    return f'<g transform="translate(200 276)">{o}<rect x="-104" y="-26" width="208" height="104" rx="24" class="c1 l"/><circle cx="-72" cy="4" r="13" class="h g"/><circle cx="72" cy="4" r="13" class="h g"/><path d="M-60 40h120M-60 52h120" class="t"/><path d="M-36-8h72v24h-72Z" class="h l"/></g>'
P['mul']=multi()
P['bol']='<path d="M74 178h252q18 0 14 18l-26 142q-4 18-22 18H190q-14 0-24-10L64 206q-14-20 10-28Z" class="c1 l"/><path d="M92 202h218" class="g"/><path d="M92 208l12 0M116 208h12M140 208h12M164 208h12M188 208h12M212 208h12M236 208h12M260 208h12" class="t"/><rect x="118" y="146" width="28" height="78" rx="6" class="c2 l"/><rect x="254" y="146" width="28" height="78" rx="6" class="c2 l"/><path d="M196 262l88-26-12 66-60 18Z" class="c4"/><path d="M196 262l88-26M212 320l60-18" class="g"/><path d="M314 202l18 30" class="t3"/>'
P['gog']='<path d="M40 236q40-10 62-34M360 236q-40-10-62-34" class="t3" style="stroke-width:26;stroke:#1b2020"/><path d="M40 236q40-10 62-34M360 236q-40-10-62-34" class="g" style="stroke-dasharray:14 8"/><path d="M92 214q2-50 60-54h96q58 4 60 54v44q-2 54-54 56-26 0-40-22-6-10-14-10t-14 10q-14 22-40 22-52-2-54-56Z" class="c1 l"/><path d="M112 218q2-36 46-38h84q44 2 46 38v36q-2 38-38 40-18-2-28-20-8-14-22-14t-22 14q-10 18-28 20-36-2-38-40Z" fill="url(#v)" class="g"/><path d="M134 262l40-68M156 276l50-88" stroke="#fff" stroke-opacity=".35" stroke-width="7"/>'
css='''.l{stroke:#c9d0d0;stroke-width:2;stroke-linejoin:round}.g{stroke:#d7a935;stroke-width:2.5;fill:none}.c1{fill:url(#a)}.c2{fill:url(#b)}.c3{fill:url(#c)}.c4{fill:#d7a935;fill-opacity:.16}.h{fill:#070808}.t{stroke:#9aa5a5;stroke-width:1.4;fill:none;opacity:.8}.t2{stroke:#070808;stroke-width:3.5}.t3{stroke:#c9d0d0;stroke-width:5;fill:none;stroke-linecap:round}.h.g{fill:#070808}.c2.g{fill:url(#b)}.c3.g{fill:url(#c)}.tx{font:700 13px "Archivo",Arial;letter-spacing:2px;fill:#d7a935}'''
defs='<defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#39424a"/><stop offset=".45" stop-color="#1a1f22"/><stop offset="1" stop-color="#0c0e0f"/></linearGradient><linearGradient id="b" x2=".8" y2="1"><stop stop-color="#7f8b8f"/><stop offset=".5" stop-color="#3a4346"/><stop offset="1" stop-color="#1d2224"/></linearGradient><linearGradient id="c" x2="1" y2="1"><stop stop-color="#262c2f"/><stop offset="1" stop-color="#121516"/></linearGradient><linearGradient id="v" x2="1" y2="1"><stop stop-color="#e3b84a"/><stop offset=".5" stop-color="#6b5216"/><stop offset="1" stop-color="#141008"/></linearGradient><radialGradient id="f" cx=".5" cy=".42" r=".62"><stop stop-color="#5a4314"/><stop offset=".5" stop-color="#1f180a"/><stop offset="1" stop-color="#060606"/></radialGradient><radialGradient id="s"><stop stop-color="#000" stop-opacity=".85"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>'
curv=''.join(f'<path d="M-20 {y}C80 {y-50+i*4} 150 {y+38} 240 {y-14}S360 {y+34-i*5} 430 {y-24}" fill="none" stroke="#d7a935" stroke-opacity=".10" stroke-width="1.2"/>' for i,y in enumerate(range(20,520,34)))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=b.new_page(viewport={'width':880,'height':1100})
    for k,v in P.items():
        g.set_content(f'<style>body{{margin:0}}{css}</style><svg width=880 height=1100 viewBox="0 0 400 500">{defs}<rect width=400 height=500 fill="url(#f)"/>{curv}<ellipse cx=200 cy=432 rx=150 ry=20 fill="url(#s)"/>{v}</svg>')
        g.screenshot(path=f'{k}.jpg',type='jpeg',quality=86)
