export type Space={id:string,name:string}
export type Dot={id:string,title:string,color:string,hub:string}
export type Pair={a:string,b:string}
export type Snapshot={spaces:Space[],notes:Dot[],links:Pair[],bridges:Pair[]}
export type Ball={id:string,name:string,hub:string,space:boolean,color:string,degree:number,x?:number,y?:number}
export type Edge={source:string|Ball,target:string|Ball,cross:boolean}
export function network(data:Snapshot,prior:Ball[]=[]){
 const old=new Map(prior.map(n=>[n.id,n]))
 const nodes:Ball[]=[],links:Edge[]=[]
 const add=(n:Ball)=>{
  const last=old.get(n.id)
  if(last&&typeof last.x==='number'&&typeof last.y==='number'){n.x=last.x;n.y=last.y}
  nodes.push(n)
 }
 data.spaces.forEach((s,i)=>add({id:'h:'+s.id,hub:s.id,name:s.name,space:true,color:['#47cbb2','#a39ae5','#daae76','#93b5d4','#d891aa'][i%5]!,degree:0}))
 const spaces=new Set(data.spaces.map(s=>s.id))
 for(const n of data.notes)if(spaces.has(n.hub))add({id:n.id,hub:n.hub,name:n.title,space:false,color:n.color,degree:0})
 const index=new Map(nodes.map(n=>[n.id,n]))
 for(const n of nodes)if(!n.space){
  const hub=index.get('h:'+n.hub)!
  hub.degree++ // One spoke per owned note, independent of note-to-note links.
  links.push({source:hub.id,target:n.id,cross:false})
 }
 function link(pair:Pair,cross:boolean){
  const a=index.get(pair.a),b=index.get(pair.b)
  if(!a||!b||a.space||b.space||a===b||(a.hub!==b.hub)!==cross)return
  a.degree++;b.degree++
  links.push({source:a.id,target:b.id,cross})
 }
 data.links.forEach(l=>link(l,false))
 data.bridges.forEach(l=>link(l,true))
 return {nodes,links,index}
}

// Interpolate at the current zoom so the cap never exceeds the old hub.
export function hubRadius(count:number,k:number){
 const t=Math.sqrt(Math.min(64,Math.max(0,count))/64)
 const small=Math.min(2.45,7.5/k)
 return small+(Math.min(12,20/k)-small)*t
}

// The spring acts on a whole workspace so it does not collapse its internal links.
type Moving = Ball & { vx?:number; vy?:number; fx?:number|null; fy?:number|null }
export function atlasSpacing(nodes:Moving[]){
 const groups=new Map<string,Moving[]>()
 for(const n of nodes){
  const list=groups.get(n.hub)
  if(list)list.push(n)
  else groups.set(n.hub,[n])
 }
 const hubs=nodes.filter(n=>n.space).map(n=>({
  node:n, members:groups.get(n.hub)!,
  radius:Math.min(105,32+13*Math.sqrt(n.degree)),
  dx:0,dy:0
 }))
 const reach= Math.max(48,Math.sqrt(hubs.reduce((sum,h)=>sum+h.radius*h.radius,0))*1.02)
 const cellSize=210
 return (alpha:number)=>{
  if(hubs.length<2)return
  const grid=new Map<string,typeof hubs>()
  for(const h of hubs){
   h.dx=0;h.dy=0
   const {x,y}=h.node
   if(x==null||y==null)continue
   const d=Math.hypot(x,y)
   // Light pressure in the middle, stronger only beyond a content-sized boundary.
   const pull=.012+.085*Math.max(0,1-reach/Math.max(1,d))
   h.dx=-x*pull;h.dy=-y*pull
   const gx=Math.floor(x/cellSize),gy=Math.floor(y/cellSize)
   for(let i=gx-1;i<=gx+1;i++)for(let j=gy-1;j<=gy+1;j++){
    const near=grid.get(i+','+j)
    if(!near)continue
    for(const other of near){
     let sx=x-other.node.x!,sy=y-other.node.y!
     if(!sx&&!sy)sx=1
     const distance=Math.hypot(sx,sy)
     const gap=h.radius+other.radius-distance
     if(gap<=0)continue
     const push=.33*gap/distance
     h.dx+=sx*push;h.dy+=sy*push
     other.dx-=sx*push;other.dy-=sy*push
    }
   }
   const key=gx+','+gy
   const bucket=grid.get(key)
   if(bucket)bucket.push(h)
   else grid.set(key,[h])
  }
  for(const h of hubs){
   const factor=alpha*Math.min(1,(32+.05*Math.hypot(h.node.x??0,h.node.y??0))/Math.max(1,Math.hypot(h.dx,h.dy)))
   for(const n of h.members){
    if(n.fx==null)n.vx=(n.vx??0)+factor*h.dx
    if(n.fy==null)n.vy=(n.vy??0)+factor*h.dy
   }
  }
 }
}
