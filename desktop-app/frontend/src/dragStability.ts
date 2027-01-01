// Lock only isolated vertices during reheat. Leave every linked node to D3.
type Point = {id?: string | number, x?:number,y?:number,vx?:number,vy?:number}
type Endpoint = string | number | Point | undefined
type Edge = {source?:Endpoint,target?:Endpoint}
type Graph = {nodes:Point[],links:Edge[]}
type Anchor = {node:Point,x:number,y:number}

const nodeId=(n:Endpoint)=>typeof n==='object' ? n.id : n
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)

export class DragStability {
 private active:Graph|undefined
 private dragged:Point|undefined
 private anchors:Anchor[]=[]
 private dragging=false
 private isolated=false

 // Return true only when a new drag begins, so the renderer registers the
 // stabilizing force once per drag instead of once per pointer event.
 begin(node:Point,graph:Graph):boolean{
  if(this.dragging&&this.active===graph&&this.dragged===node)return false
  this.active=graph
  this.dragged=node
  this.dragging=true
  const linked=new Set<string|number|undefined>()
  for(const edge of graph.links){
   linked.add(nodeId(edge.source))
   linked.add(nodeId(edge.target))
  }
  this.isolated=!linked.has(node.id)
  this.anchors=[]
  for(const n of graph.nodes){
   if(n!==node&&!linked.has(n.id)&&finite(n.x)&&finite(n.y)){
    this.anchors.push({node:n,x:n.x,y:n.y})
   }
  }
  this.force()
  return true
 }

 // D3 calls this after charge, links and centering, before integrating velocity.
 force=()=>{
  for(const a of this.anchors){
   a.node.x=a.x
   a.node.y=a.y
   a.node.vx=0
   a.node.vy=0
  }
 }

 end(node:Point){
  if(node!==this.dragged||!this.dragging)return
  if(this.isolated&&finite(node.x)&&finite(node.y)){
   this.anchors.push({node,x:node.x,y:node.y})
  }
  this.force()
  this.dragging=false
 }

 settle(){
  this.force()
  if(!this.dragging)this.reset()
 }

 // Called after changing graph topology or leaving a graph. There are no fixed
 // position flags to clean up, and a later drag can pick any node immediately.
 reset(){
  this.active=undefined
  this.dragged=undefined
  this.dragging=false
  this.anchors=[]
 }
}
