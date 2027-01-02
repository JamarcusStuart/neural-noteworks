export type MediaLayout = { x:number; width:number; gap:number; floatY?:number | null }
export type Corner = 'nw' | 'ne' | 'sw' | 'se'
const clamp = (v:number, lo:number, hi:number) => Math.min(hi,Math.max(lo,v))

// Keep fractional coordinates during the gesture. Round once for the note schema.
export function boundLayout(a: MediaLayout): MediaLayout {
  const width = clamp(Math.round(a.width),15,100)
  return {width,x:clamp(Math.round(a.x),0,100-width),gap:0,
    floatY:a.floatY == null ? null : clamp(Math.round(a.floatY),0,100000)}
}

export function gesture(a:MediaLayout,mode:Corner|'move',dx:number,dy:number,
  column:number,height:number):MediaLayout {
  const scale = Math.max(1,column)/100
  const top = a.floatY ?? 0
  if (mode === 'move') return {...a,x:clamp(a.x+dx/scale,0,100-a.width),
    floatY:clamp(top+dy,0,100000)}
  const left = mode.endsWith('w'), up = mode.startsWith('n')
  const w = a.width*scale, h = Math.max(1,height)
  const ratio = 1+((left?-dx:dx)*w+(up?-dy:dy)*h)/(w*w+h*h)
  const max = Math.min(left ? a.x+a.width : 100-a.x,up ? a.width*(1+top/h) : 100)
  const width = clamp(a.width*ratio,15,max)
  return { width, x:left ? a.x+a.width-width : a.x, gap:0,
    floatY:clamp(up ? top+h*(1-width/a.width) : top,0,100000) }
}

export type Box = {x:number;y:number;w:number;h:number}
export type Band = {height:number;left:number;right:number}

// Reserve the margins of each vertical strip. A browser line has one continuous
// editable run, so choose the widest available run rather than splitting words
// or inserting synthetic newlines into the user's text.
export function bands(width:number,boxes:Box[]):Band[] {
  const w = Math.floor(width)
  if (w<1) return []
  const rects = boxes.filter(b=>b.h>0).map(b=>({
    top:Math.max(0,Math.floor(b.y-10)),bottom:Math.ceil(b.y+b.h+12),
    left:clamp(Math.floor(b.x-15),0,w),right:clamp(Math.ceil(b.x+b.w+15),0,w)
  })).sort((a,b)=>a.left-b.left)
  const edges = [...new Set([0,...rects.flatMap(r=>[r.top,r.bottom])])].sort((a,b)=>a-b)
  const result:Band[]=[]
  for(let i=1;i<edges.length;i++) {
    const y=edges[i-1], height=edges[i]-y
    let cursor=0, left=0, end=0
    for(const r of rects) {
      if (r.top>y || r.bottom<=y) continue
      if (r.left-cursor>end-left) { left=cursor; end=r.left }
      cursor=Math.max(cursor,r.right)
    }
    if (w-cursor>end-left) { left=cursor; end=w }
    if(end-left<Math.min(118,w*.32)) { left=w; end=w }
    const right=w-end
    const last=result[result.length-1]
    if(last && last.left===left && last.right===right) last.height+=height
    else result.push({height,left,right})
  }
  return result
}

export function paintBands(host:HTMLElement,width:number,boxes:Box[]) {
  const plan=bands(width,boxes)
  const key=JSON.stringify(plan)
  if(host.dataset.plan===key) return
  host.dataset.plan=key
  const frag=document.createDocumentFragment()
  for(const band of plan) {
    function add(side:string,size:number,clear:boolean) {
      const el=document.createElement('span')
      el.style.cssText='display:block;float:'+side+';width:'+size+'px;height:'+band.height+'px;clear:'+(clear?'both':'none')
      frag.append(el)
    }
    if(band.left || !band.right) add('left',band.left || 1,true)
    if(band.right) add('right',band.right,!band.left)
  }
  host.replaceChildren(frag)
}
