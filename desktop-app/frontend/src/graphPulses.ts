// Canvas glints use wall-clock time, independently of the force simulation.
type Point={x?:number;y?:number}
type Edge={source:unknown;target:unknown}
type Flight={start:number;duration:number;reverse:boolean}
type State={next:number;flight?:Flight}
const point=(v:unknown):v is Required<Point>=>!!v&&typeof v==='object'&&Number.isFinite((v as Point).x)&&Number.isFinite((v as Point).y)
const MAX_ACTIVE=80
export class GraphPulses{
 private states=new Map<Edge,State>()
 private previous:readonly Edge[]|undefined
 private last=0
 private random:()=>number
 constructor(random:()=>number=Math.random){this.random=random}
 reset(){
  this.states.clear();this.previous=undefined;this.last=0
 }
 frame(ctx:CanvasRenderingContext2D,scale:number,links:readonly Edge[],enabled:boolean,now=performance.now(),light=false){
  if(!enabled||!Number.isFinite(scale)||scale<=0){this.reset();return}
  if(links!==this.previous||now-this.last>500||now<this.last){
   this.reset()
   this.previous=links
   // Independent initial delays avoid a wave of synchronized pulses.
   for(const edge of links)this.states.set(edge,{next:now+100+this.random()*3500})
  }
  this.last=now
  let active=0
  for(const state of this.states.values()){
   if(state.flight&&now>=state.flight.start+state.flight.duration){
    state.flight=undefined
    state.next=now+1000+this.random()*5200
   }
   if(state.flight)active++
  }
  const budget=Math.min(MAX_ACTIVE,Math.max(1,Math.ceil(links.length*.45)))
  ctx.save()
  for(const [edge,state] of this.states){
   const {source,target}=edge
   if(!point(source)||!point(target))continue
   const dx=target.x-source.x,dy=target.y-source.y,dist=Math.hypot(dx,dy)
   if(dist*scale<9)continue
   if(!state.flight&&now>=state.next){
    if(active>=budget){state.next=now+200+this.random()*700;continue}
    state.flight={start:now,duration:Math.max(700,Math.min(3200,dist*scale/(55+this.random()*95)*1000)),reverse:this.random()<.5}
    active++
   }
   if(!state.flight)continue
   const fraction=(now-state.flight.start)/state.flight.duration
   const t=state.flight.reverse?1-fraction:fraction
   const fade=Math.min(1,Math.max(0,fraction*10),Math.max(0,(1-fraction)*10))
   // Leave a short, fading tail behind the bright moving point.
   const tail=Math.max(0,Math.min(1,t+(state.flight.reverse?1:-1)*Math.min(.22,10/(dist*scale))))
   const x=source.x+dx*t,y=source.y+dy*t
   ctx.globalAlpha=fade*.45
   ctx.strokeStyle=light?'#286e71':'#8fe7df'
   ctx.lineWidth=1.15/scale;ctx.lineCap='round'
   ctx.beginPath();ctx.moveTo(source.x+dx*tail,source.y+dy*tail);ctx.lineTo(x,y);ctx.stroke()
   ctx.globalAlpha=fade*.2
   ctx.fillStyle=light?'#286e71':'#a2eee6'
   ctx.beginPath();ctx.arc(x,y,3/scale,0,2*Math.PI);ctx.fill()
   ctx.globalAlpha=fade*.96
   ctx.fillStyle=light?'#176265':'#e4fff7'
   ctx.beginPath();ctx.arc(x,y,1.5/scale,0,2*Math.PI);ctx.fill()
  }
  ctx.restore()
 }
}
export function pulsesEnabled(prefs:{particles:string;motion:string}){
 return prefs.particles==='On'&&prefs.motion!=='Reduced'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.hidden
}
