// Original procedural artwork. Cached sprite frames keep graph animation cost
// independent of the complexity of each icon.
const TAU=Math.PI*2
const frames=64
const cache=new Map<string,HTMLCanvasElement>()
const dot=(c:CanvasRenderingContext2D,x:number,y:number,r:number,color:string|CanvasGradient)=>{
  c.beginPath();c.arc(x,y,r,0,TAU);c.fillStyle=color;c.fill()
}
const halo=(c:CanvasRenderingContext2D,r:number,color:string,alpha=0.35)=>{
  const g=c.createRadialGradient(0,0,0,0,0,r)
  g.addColorStop(0,color);g.addColorStop(.48,color);g.addColorStop(1,color+'00')
  c.save();c.globalAlpha=alpha;dot(c,0,0,r,g);c.restore()
}
function ring(c:CanvasRenderingContext2D,rx:number,ry:number,a:number,color:string,width=.055){
  c.beginPath();c.ellipse(0,0,rx,ry,a,0,TAU);c.strokeStyle=color;c.lineWidth=width;c.stroke()
}
function orb(c:CanvasRenderingContext2D,color:string,r=.85){
  const g=c.createRadialGradient(-r*.32,-r*.4,.025,0,0,r)
  g.addColorStop(0,'#fff8e8');g.addColorStop(.23,color);g.addColorStop(1,'#22223b')
  c.beginPath();c.arc(0,0,r,0,TAU);c.fillStyle=g;c.fill()
  ring(c,r,r,0,color,.06)
}
function star(c:CanvasRenderingContext2D,r:number,angle:number,color:string,inner=.24){
  c.save();c.rotate(angle);c.beginPath()
  for(let i=0;i<8;i++){
    const a=i*TAU/8,q=i%2?r*inner:r
    const x=Math.cos(a)*q,y=Math.sin(a)*q
    if(i===0)c.moveTo(x,y);else c.lineTo(x,y)
  }
  c.closePath();c.fillStyle=color;c.fill();c.restore()
}
function galaxy(c:CanvasRenderingContext2D,a:number,color:string,arms=3){
  c.save();c.rotate(-.32);c.scale(1,.68);c.rotate(a)
  halo(c,1.65,color,.28)
  for(let j=0;j<arms;j++){
    for(let i=0;i<36;i++){
      const d=i/35,r=.18+1.45*d,t=j*TAU/arms+d*3.9
      const spread=.15*Math.sin(i*17.17+j*6)
      dot(c,(r+spread)*Math.cos(t),(r+spread)*Math.sin(t),.035+(1-d)*.04,i%5===0?'#fff9dc':i%2?color:'#9ab5ff')
      if(i%3===0)dot(c,r*Math.cos(t+.16),r*Math.sin(t+.16),.035,'#f2d8ff')
    }
  }
  halo(c,.65,'#fff0c4',.7);dot(c,0,0,.21,'#fff9e8')
  c.restore()
}
function flame(c:CanvasRenderingContext2D,a:number){
  halo(c,1.5,'#f77743',.24)
  for(let layer=0;layer<3;layer++){
    c.save();const scale=1-layer*.24;c.scale(scale,scale)
    c.translate(0,layer*.14)
    const w=Math.sin(a*2+layer*.8)*.27
    c.beginPath();c.moveTo(0,1.02)
    c.bezierCurveTo(-1.12,.92,-1.25,.15,-.55,-.42)
    c.bezierCurveTo(-.47,.16,-.16,-.43,-.28+w,-1.63)
    c.bezierCurveTo(.74+w,-.87,.58,-.37,.72,-.2)
    c.bezierCurveTo(1.08,.28,1.04,.81,0,1.02)
    const g=c.createLinearGradient(0,1,0,-1.65)
    g.addColorStop(0,['#ff8d4b','#ffd064','#fff4bb'][layer])
    g.addColorStop(1,['#ed3e34','#ff8348','#ffd179'][layer])
    c.fillStyle=g;c.fill();c.restore()
  }
  for(let i=0;i<5;i++){
    const p=(a/TAU+i*.23)%1
    c.globalAlpha=(1-p)*.95
    dot(c,Math.sin(i*12+a)*.58,-.4-p*1.29,.045+(1-p)*.025,'#ffbd6d')
  }
  c.globalAlpha=1
}
function paint(c:CanvasRenderingContext2D,effect:string,color:string,a:number){
  c.save()
  if(effect==='stone'||effect==='tablet'||effect==='scroll'){
    c.fillStyle=color;c.strokeStyle='#49372f';c.lineWidth=.1;c.lineCap='round'
    if(effect==='stone'){
      c.beginPath()
      for(let i=0;i<7;i++){
        const t=i*TAU/7,r=i%2?.88:1.05
        c.lineTo(r*Math.cos(t),r*Math.sin(t))
      }
      c.closePath();c.fill()
      c.beginPath();c.moveTo(-.5,.38);c.lineTo(-.18,-.4);c.lineTo(.14,.33);c.lineTo(.45,-.32);c.stroke()
    }else{
      c.rotate(-.16);c.fillRect(-.7,-.87,1.4,1.74)
      if(effect==='scroll')for(const y of [-.86,.86]){
        c.fillRect(-.88,y-.1,1.76,.2);dot(c,.83,y,.11,'#936441')
      }
      for(let i=0;i<3;i++){c.beginPath();c.moveTo(-.43,i*.36-.36);c.lineTo(i===2?.12:.4,i*.36-.36);c.stroke()}
    }
  }else if(effect==='wave'||effect==='cluster'){
    halo(c,1.6,color);orb(c,color,.54)
    for(let i=0;i<3;i++){
      const t=a+TAU*i/3
      if(effect==='wave')ring(c,1.32,.43,t,color,.08)
      else star(c,.4,t,'#fff7e1')
      dot(c,Math.cos(t)*1.13,Math.sin(t)*1.13,.18,color)
    }
  }else if(effect==='glass'){
    c.rotate(a);c.strokeStyle=color;c.lineWidth=.12
    c.beginPath();c.moveTo(-.68,-1);c.lineTo(.68,-1);c.lineTo(-.68,1);c.lineTo(.68,1);c.closePath();c.stroke()
    dot(c,0,.5*Math.sin(a),.16,'#ffdf9a')
  }else if(effect==='flare'){
    halo(c,1.65,color);star(c,1.43,a,color,.42);star(c,1.19,-a,color,.35);orb(c,color,.54)
  }else if(effect==='moon'||effect==='eclipse'){
    halo(c,1.52,color);dot(c,0,0,.94,color)
    dot(c,.18*Math.sin(a)+(effect==='moon'?.38:0),-.1,.82,'#26243b')
    ring(c,1.25,1.25,0,color+'66')
  }else if(effect==='fire')flame(c,a)
  else if(effect==='galaxy')galaxy(c,a,color)
  else if(effect==='plain'){dot(c,0,0,.82,color)}
  else if(effect==='ink'){orb(c,color);ring(c,1.22,.57,a*.5,color);dot(c,Math.cos(a)*1.17,Math.sin(a)*.67,.12,'#e4f0ff')}
  else if(effect==='gold'){
    halo(c,1.4,color);orb(c,color);star(c,.64,a,color,.45);star(c,.35,a+.2,'#fff7ce')
    for(let i=0;i<4;i++){const t=a+i*TAU/4;star(c,.14,t,'#fff1a8');dot(c,Math.cos(t)*1.12,Math.sin(t)*1.12,.045,color)}
  }
  else if(effect==='crystal'){
    halo(c,1.45,color);c.rotate(a)
    for(let i=0;i<6;i++){
      c.rotate(TAU/6);c.beginPath();c.moveTo(0,-1.15);c.lineTo(.68,-.38);c.lineTo(0,.15);c.lineTo(-.68,-.38);c.closePath()
      c.fillStyle=['#96dcff','#c7acff','#efc7ff'][i%3];c.fill()
      c.strokeStyle='#f6efff';c.lineWidth=.025;c.stroke()
    }
  }
  else if(effect==='planet'){
    halo(c,1.45,color);orb(c,color);ring(c,1.52,.47,-.35,color,.13)
    ring(c,1.72,.57,-.35,'#d5ccff88',.045)
    dot(c,1.42*Math.cos(a),.75*Math.sin(a),.14,'#fff6d4')
  }
  else if(effect==='nebula'){
    for(let i=0;i<7;i++){
      c.save();const t=a+i*TAU/7;c.translate(.63*Math.cos(t),.55*Math.sin(t))
      halo(c,.95,['#ca92ff','#7f90ff','#ff94cd'][i%3],.33);c.restore()
    }
    galaxy(c,a*.5,color,2)
  }
  else if(effect==='blackhole'){
    halo(c,1.72,color,.45);c.save();c.rotate(-.35)
    ring(c,1.4,.55,0,'#ffb274',.2);ring(c,1.65,.67,0,color,.07)
    dot(c,0,0,.66,'#15111f');ring(c,.71,.71,0,'#f9daa6',.1)
    c.beginPath();c.ellipse(0,0,1.4,.55,0,0,Math.PI);c.strokeStyle='#fff2cc';c.lineWidth=.15;c.stroke()
    c.restore()
    dot(c,Math.cos(a)*1.34,Math.sin(a)*1.34,.06,color)
  }
  else if(effect==='clock'){
    halo(c,1.65,color);orb(c,'#a59469',.68)
    ring(c,1.22,1.22,0,color,.09)
    for(let i=0;i<12;i++){const t=i*TAU/12;dot(c,1.02*Math.cos(t),1.02*Math.sin(t),.049,color)}
    c.strokeStyle='#fff4d0';c.lineWidth=.09;c.lineCap='round'
    c.beginPath();c.moveTo(0,0);c.lineTo(.86*Math.cos(a),.86*Math.sin(a));c.moveTo(0,0);c.lineTo(.55*Math.cos(a+1),.55*Math.sin(a+1));c.stroke()
  }
  else if(effect==='infinity'){
    halo(c,1.7,color)
    c.beginPath()
    for(let i=0;i<=96;i++){const t=i*TAU/96,x=1.42*Math.sin(t),y=.72*Math.sin(t*2);if(!i)c.moveTo(x,y);else c.lineTo(x,y)}
    c.strokeStyle=color;c.lineWidth=.16;c.stroke()
    dot(c,1.42*Math.sin(a),.72*Math.sin(a*2),.16,'#fff8da')
  }
  else if(effect==='multiverse'||effect==='eternity'){
    halo(c,1.7,color)
    const count=effect==='eternity'?6:4
    for(let i=0;i<count;i++){
      const t=a+i*TAU/count
      c.save();c.translate(Math.cos(t)*.93,Math.sin(t)*.81);c.scale(.45,.45)
      galaxy(c,-a+i,['#c8b0ff','#89e9ff','#ffc38b'][i%3],2);c.restore()
    }
    star(c,.63,-a,color,.33);star(c,.33,a,'#fffceb')
  }
  else {
    const power=effect==='supernova'?1.35:effect==='quasar'?1.18:1
    halo(c,1.68,color,.4+.1*Math.sin(a))
    if(effect==='pulsar'||effect==='quasar'){
      c.save();c.rotate(a)
      const g=c.createLinearGradient(-1.78,0,1.78,0)
      g.addColorStop(0,color+'00');g.addColorStop(.5,'#fff7db');g.addColorStop(1,color+'00')
      c.fillStyle=g;c.fillRect(-1.78,-.075,3.56,.15);c.restore()
    }
    star(c,power,a,color,.2);star(c,.78*power,-a*.5,'#fff5da',.31)
    dot(c,0,0,.24,'#fffcf0')
    ring(c,1.32,.66,a*.5,color+'90',.055)
  }
  c.restore()
}
export function sparkSprite(effect:string,color:string,time:number,still=false){
  const frame=still||['stone','tablet','scroll'].includes(effect)?0:Math.floor(time/62.5)%frames
  const key=effect+color+frame
  let sprite=cache.get(key)
  if(!sprite){
    sprite=document.createElement('canvas');sprite.width=112;sprite.height=112
    const c=sprite.getContext('2d')
    if(c){c.translate(56,56);c.scale(31,31);paint(c,effect,color,frame*TAU/frames)}
    cache.set(key,sprite)
  }
  return sprite
}
