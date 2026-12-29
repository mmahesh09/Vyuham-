"""Writes the seven scenes. A shot is a list of camera moves over one real screen: (time, seconds, centre x, centre y, scale)."""
import html
W,H=1728,760  # the window every screen plays in
FONTS="""@font-face{font-family:"Instrument Sans";src:url("assets/fonts/instrument.woff2") format("woff2");font-weight:400 700}
@font-face{font-family:"Geist";src:url("assets/fonts/geist.woff2") format("woff2");font-weight:100 900}"""
BASE=FONTS+"""
#root{position:absolute;inset:0;background:#0a0a0b;color:#f4f3f0;font-family:"Geist",sans-serif}
.head{position:absolute;left:96px;top:72px;font-family:"Instrument Sans",sans-serif;font-weight:500;font-size:76px;line-height:1.05;letter-spacing:-.04em;white-space:nowrap}
.sub{position:absolute;left:98px;top:168px;font-size:36px;line-height:1.3;color:#a9a8a4;white-space:nowrap}
.win{position:absolute;left:96px;top:248px;width:1728px;height:760px;overflow:hidden;border:2px solid #2a2a2c;border-radius:20px;background:#0a0a0b}
.shot{position:absolute;left:0;top:0;transform-origin:0 0;display:block}
.tag{position:absolute;right:98px;top:178px;font-size:28px;color:#8a8985}
"""
def cam(size,cx,cy,s):
    w,h=size; x=W/2-cx*s; y=H/2-cy*s
    x=(W-w*s)/2 if w*s<=W else min(0,max(W-w*s,x)); y=(H-h*s)/2 if h*s<=H else min(0,max(H-h*s,y))
    return f"x:{x:.1f},y:{y:.1f},scale:{s}"
def scene(id,dur,body,js,css=""):
    open(f"compositions/{id}.html","w",encoding="utf8",newline="\n").write(f"""<template>
<style>{BASE}{css}</style>
<div id="root" data-composition-id="{id}" data-width="1920" data-height="1080">
{body}
</div>
<script>
const tl = gsap.timeline({{ paused: true }});
{js}
window.__timelines["{id}"] = tl;
</script>
</template>
"""); SCENES.append((id,dur))
SCENES=[]
def screen(id,dur,texts,shots,tag=True):
    """texts: (start, end, headline, line). shots: (start, end, file, (w,h), moves)."""
    b=[];j=[]
    for i,(a,z,h,l) in enumerate(texts):
        for cls,t,d in (("head",h,0),("sub",l,.12)):
            e=f"{id}-{cls}{i}"; b.append(f'<div id="{e}" class="clip" data-start="{a}" data-duration="{z-a}" data-track-index="{1 if cls=="head" else 2}"><div id="{e}-t" class="{cls}">{html.escape(t)}</div></div>')
            j.append(f'tl.fromTo("#{e}-t",{{opacity:0,y:18}},{{opacity:1,y:0,duration:.45,ease:"power3.out"}},{a+d+.05});')
    b.append(f'<div id="{id}-win" class="win" data-layout-allow-overflow>')
    for i,(a,z,f,size,moves) in enumerate(shots):
        e=f"{id}-shot{i}"; b.append(f'<div id="{e}" class="clip" data-start="{a}" data-duration="{z-a}" data-track-index="{3+i}"><img id="{e}-i" class="shot" src="assets/{f}" width="{size[0]}" height="{size[1]}" alt=""></div>')
        t,d,x,y,s=moves[0]; prev=cam(size,x,y,s)
        j.append(f'tl.fromTo("#{e}-i",{{opacity:0,{prev}}},{{opacity:1,{prev},duration:.35,ease:"none"}},{a});')
        for t,d,x,y,s in moves[1:]:
            nxt=cam(size,x,y,s); j.append(f'tl.fromTo("#{e}-i",{{{prev}}},{{{nxt},duration:{d},ease:"power3.inOut",immediateRender:false}},{t});'); prev=nxt
    b.append('</div>')
    if tag: b.append(f'<div id="{id}-tag" class="tag">Sample data</div>')
    scene(id,dur,"\n".join(b),"\n".join(j))

scene("number",5.5,"""<div id="number-big" class="big">3.2M</div>
<div id="number-a" class="line">Revenue from direct orders.</div>
<div id="number-b" class="line two">Where does that number come from?</div>""",
"""tl.fromTo("#number-big",{opacity:0,y:40},{opacity:1,y:0,duration:.6,ease:"power4.out"},.1);
tl.fromTo("#number-a",{opacity:0},{opacity:1,duration:.5,ease:"power2.out"},.7);
tl.fromTo("#number-b",{opacity:0,y:18},{opacity:1,y:0,duration:.5,ease:"power3.out"},2.1);""",
""".big{position:absolute;left:188px;top:216px;font-family:"Instrument Sans",sans-serif;font-weight:500;font-size:340px;line-height:1;letter-spacing:-.06em;color:#fb8a3c}
.line{position:absolute;left:206px;top:600px;font-size:52px;line-height:1.2;color:#a9a8a4}.two{top:700px;font-family:"Instrument Sans",sans-serif;font-weight:500;font-size:76px;letter-spacing:-.04em;color:#f4f3f0}""")
S=(1888,1180)
screen("connect",9,[(0,9,"Connect your database","Vyuham reads the tables you pick. It never writes to them.")],
 [(0,4.4,"step-connect.webp",S,[(0,0,944,400,.915),(1.6,1.1,470,190,1.75)]),
  (4.4,9,"check-readonly.webp",S,[(4.4,0,480,300,1.75),(5.6,1.2,480,720,1.75)])],tag=False)
screen("ask",12,[(0,6,"Ask in plain English","You don\u2019t need to know SQL."),(6,12,"Get a chart and a straight answer","Direct brings in 41% of the total.")],
 [(0,12,"step-ask.webp",S,[(0,0,460,60,1.8),(4.9,1.2,944,560,.915),(9.0,1.1,460,330,1.6)])])
R=(2628,1194);Q=(2628,1044)
screen("rows",14,[(0,8.5,"Open the rows behind it","2,305 direct orders add up to that 3.2M."),(8.5,14,"Or read the query","The same SQL you could run yourself.")],
 [(0,8.5,"rows.png",R,[(0,0,1314,597,.6575),(1.7,1.2,2080,390,1.55),(5.2,1.0,2080,800,1.55)]),
  (8.5,14,"sql.png",Q,[(8.5,0,1314,522,.6575),(9.6,1.1,2080,330,1.55)])])
P=(1799,444)
screen("clean",7,[(0,7,"Clean the data first","A pipeline can stop when a quality check fails.")],
 [(0,7,"pipeline-canvas.webp",P,[(0,0,900,222,.96),(2.2,1.3,560,222,1.7),(4.4,1.4,1240,222,1.7)])])
D=(2400,1500)
screen("share",6.5,[(0,6.5,"Share it with your team","Dashboards stay tied to the same tables.")],
 [(0,6.5,"dashboard.webp",D,[(0,0,1000,520,1.1),(1.6,1.6,1200,560,.72)])])
scene("end",6,"""<img id="end-mark" class="mark" src="assets/mark.svg" alt="">
<div id="end-name" class="name">Vyuham</div>
<div id="end-line" class="line">Ask your data a question.<br>Check the answer yourself.</div>
<div id="end-cta" class="cta">Try the live demo. No sign-up.</div>""",
"""tl.fromTo("#end-mark",{opacity:0,scale:.8},{opacity:1,scale:1,duration:.6,ease:"power3.out"},.1);
tl.fromTo("#end-name",{clipPath:"inset(0 100% 0 0)"},{clipPath:"inset(0 0% 0 0)",duration:.6,ease:"power3.inOut"},.45);
tl.fromTo("#end-line",{opacity:0,y:18},{opacity:1,y:0,duration:.5,ease:"power3.out"},1.2);
tl.fromTo("#end-cta",{opacity:0},{opacity:1,duration:.5,ease:"power2.out"},2.1);""",
""".mark{position:absolute;left:640px;top:196px;width:170px;height:170px}
.name{position:absolute;left:838px;top:196px;height:170px;padding-right:24px;font-family:"Instrument Sans",sans-serif;font-weight:600;font-size:136px;line-height:166px;letter-spacing:-.04em}
.line{position:absolute;left:0;right:0;top:470px;text-align:center;font-family:"Instrument Sans",sans-serif;font-weight:500;font-size:92px;line-height:1.12;letter-spacing:-.04em}
.cta{position:absolute;left:0;right:0;top:770px;text-align:center;font-size:44px;color:#fb8a3c}""")
t=0;hosts=[]
for id,d in SCENES:
    hosts.append(f'<div id="{id}" data-composition-id="{id}" data-composition-src="compositions/{id}.html" data-start="{t}" data-duration="{d}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>'); t+=d
print("seconds",t)
nl="\n"
open("index.html","w",encoding="utf8",newline="\n").write(f"""<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><title>Vyuham in 60 seconds</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>*{{margin:0;padding:0;box-sizing:border-box}}html,body{{width:1920px;height:1080px;overflow:hidden;background:#0a0a0b}}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="{t}" data-width="1920" data-height="1080">
{nl.join(hosts)}
</div><script>window.__timelines = window.__timelines || {{}}; window.__timelines["main"] = gsap.timeline({{ paused: true }});</script></body></html>
""")
