import {Node} from '@tiptap/core'
export type Grid={title:string;mode:'table'|'bar'|'line';rows:string[][];ink:string}
export function drawGrid(g:Grid){
  const root=document.createElement('figure')
  root.className='desk-grid'
  root.contentEditable='false'
  root.title='Double-click to edit data'
  const title=document.createElement('figcaption')
  title.textContent=g.title
  if(g.title)root.append(title)
  const table=document.createElement('table')
  for(const [i,row] of g.rows.entries()){
    const tr=table.insertRow()
    row.forEach(v=>{
      const cell=document.createElement(i?'td':'th')
      cell.textContent=v
      tr.append(cell)
    })
  }
  if(g.mode==='table'){root.append(table);return root}
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const data=g.rows.slice(1)
  const values=data.map(r=>Number(r[1]))
  const lo=Math.min(0,...values),hi=Math.max(0,...values)
  const scale=(v:number)=>(v-lo)/(hi-lo||1)
  const bar=g.mode==='bar'
  const width=bar?580:Math.max(580,data.length*94)
  const height=bar?data.length*35+20:268
  svg.setAttribute('viewBox','0 0 '+width+' '+height)
  svg.setAttribute('width','100%')
  svg.style.minWidth=(bar?380:width*.85)+'px'
  svg.setAttribute('role','img')
  svg.setAttribute('aria-label',g.title+' '+data.map(r=>r.join(' ')).join(', '))
  const add=(tag:string,attrs:Record<string,string|number>,label?:string)=>{
    const el=document.createElementNS(svg.namespaceURI,tag)
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v))
    if(label!==undefined)el.textContent=label
    svg.append(el)
  }
  const label=(x:number,y:number,text:string,anchor='middle')=>add('text',{x,y,'text-anchor':anchor,fill:'currentColor','font-size':13},text)
  const points=values.map((v,i)=>({x:48+(width-96)*i/Math.max(1,data.length-1),y:212-178*scale(v)}))
  if(!bar){
    add('path',{d:'M30 '+(212-178*scale(0))+' H'+(width-30),stroke:'currentColor',opacity:.28})
    add('polyline',{points:points.map(p=>p.x+','+p.y).join(' '),fill:'none',stroke:g.ink,'stroke-width':3})
  }
  points.forEach(({x,y},i)=>{
    const row=data[i]!,v=values[i]!
    const name=row[0]||String(i+1)
    if(bar){
      const top=i*35+15,z=scale(0),t=scale(v)
      label(4,top+14,name.length>18?name.slice(0,17)+'…':name,'start')
      add('rect',{x:155+Math.min(z,t)*306,y:top,width:Math.abs(t-z)*306,height:19,rx:3,fill:g.ink})
      label(574,top+14,String(v),'end')
    }else{
      add('circle',{cx:x,cy:y,r:5,fill:g.ink})
      label(x,y-12,String(v));label(x,245,name.length>11?name.slice(0,10)+'…':name)
    }
  })
  root.append(svg)
  return root
}
export const GridBlock=Node.create({
  name:'deskGrid',group:'block',atom:true,selectable:true,
  addAttributes(){return {title:{default:''},rows:{default:[[''],['']]},mode:{default:'table'},ink:{default:'#589e98'}}},
  renderHTML({node}){return drawGrid(node.attrs as Grid)}
})
export const PrintBreak=Node.create({
  name:'printBreak',group:'block',atom:true,
  renderHTML(){return ['div',{class:'desk-break'},'Page break']}
})
