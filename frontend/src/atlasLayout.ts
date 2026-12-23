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
