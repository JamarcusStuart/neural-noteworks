// A standard, independently readable PDF with a source-document attachment.
// The attachment is the authoritative rich-text state. No JSON note sidecar.
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFRawStream,decodePDFRawStream} from 'pdf-lib'
import fs from 'node:fs'
import {isId,assertDoc,requireThat,mediaFile} from './storage.mjs'
const N=PDFName.of
const SOURCE='noteworks-source.json'
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
const clamp=(v,min,max,fallback)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback
const simpleColor=v=>hex(v)?v:'#222222'
const family=v=>typeof v==='string'&&/^[a-zA-Z][a-zA-Z0-9 -]{0,40}$/.test(v)?v:'Arial'
const paper=`
@page{size:A4;margin:19mm 18mm}*{box-sizing:border-box;print-color-adjust:exact}
body{font:11.5pt/1.5 Arial,sans-serif;color:#242424;margin:0;overflow-wrap:anywhere}
.note-title{font-size:22pt;line-height:1.18;font-weight:700;margin:0 0 14pt;padding-bottom:8pt;border-bottom:1px solid #e0e2e4}
h1,h2,h3,h4,h5,h6,figcaption{break-after:avoid;line-height:1.2}
p{margin:.55em 0;orphans:3;widows:3;min-height:1em}ul,ol{padding-left:1.6em}
figure{margin:1em 0;break-inside:avoid}img,svg{display:block;max-width:100%;height:auto;max-height:220mm;object-fit:contain}
table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border:1px solid #bbc1c6;text-align:left;padding:5pt;white-space:pre-wrap}tr{break-inside:avoid}th{background:#eef1f4}
figcaption{font-weight:bold;margin-bottom:8px}pre{white-space:pre-wrap;padding:8pt;background:#f1f2f3;border-radius:3px;font-family:monospace}
blockquote{margin-left:0;padding-left:16px;border-left:3px solid #aaa}a{color:#235a85}hr{border:0;border-bottom:1px solid #ddd}.page-break{break-after:page;height:0}.video{border:1px solid #ddd;padding:12pt;color:#555}
`
function chart(a){
 const rows=Array.isArray(a.rows)?a.rows.slice(0,100).map(r=>Array.isArray(r)?r.slice(0,20):[]):[]
 const title=a.title?'<figcaption>'+escape(a.title)+'</figcaption>':''
 const table='<table>'+rows.map((r,i)=>'<tr>'+r.map(v=>'<'+(i?'td':'th')+'>'+escape(v)+'</'+(i?'td':'th')+'>').join('')+'</tr>').join('')+'</table>'
 if(!['bar','line'].includes(a.mode)||rows.length<2)return '<figure>'+title+table+'</figure>'
 const d=rows.slice(1).filter(r=>Number.isFinite(Number(r[1]))).slice(0,35),values=d.map(r=>Number(r[1])),lo=Math.min(0,...values),hi=Math.max(0,...values)
 const scale=v=>(v-lo)/(hi-lo||1),ink=hex(a.ink)?a.ink:'#589e98',w=570
 let svg=''
 if(a.mode==='bar'){
  const z=scale(0);svg='<svg viewBox="0 0 '+w+' '+(d.length*29+8)+'" xmlns="http://www.w3.org/2000/svg">'+d.map((r,i)=>{
   const y=i*29+4,t=scale(Number(r[1]));return '<text x="2" y="'+(y+15)+'" font-size="12">'+escape(String(r[0]).slice(0,19))+'</text><rect x="'+(143+Math.min(z,t)*350)+'" y="'+y+'" width="'+Math.abs(t-z)*350+'" height="19" fill="'+ink+'"/><text x="566" y="'+(y+15)+'" text-anchor="end" font-size="12">'+escape(r[1])+'</text>'
  }).join('')+'</svg>'
 }else{
  const points=d.map((r,i)=>[35+500*i/Math.max(1,d.length-1),180-148*scale(Number(r[1]))])
  svg='<svg viewBox="0 0 570 222" xmlns="http://www.w3.org/2000/svg"><path d="M20 '+(180-148*scale(0))+' H550" stroke="#ccc"/><polyline fill="none" stroke="'+ink+'" stroke-width="2.5" points="'+points.map(p=>p.join(',')).join(' ')+'"/>'+points.map(([x,y],i)=>'<circle cx="'+x+'" cy="'+y+'" r="4" fill="'+ink+'"/><text x="'+x+'" y="'+(y-8)+'" text-anchor="middle" font-size="10">'+escape(d[i][1])+'</text><text x="'+x+'" y="209" text-anchor="middle" font-size="10">'+escape(String(d[i][0]).slice(0,10))+'</text>').join('')+'</svg>'
 }
 return '<figure>'+title+svg+table+'</figure>'
}
function markText(n){
 let s=escape(n.text)
 for(const m of n.marks||[]){
  const a=m.attrs||{}
  const tag={bold:'strong',italic:'em',underline:'u',strike:'s',code:'code',subscript:'sub',superscript:'sup'}[m.type]
  if(tag)s='<'+tag+'>'+s+'</'+tag+'>'
  else if(m.type==='link'){try{const u=new URL(a.href);if(['https:','http:','mailto:'].includes(u.protocol))s='<a href="'+escape(u.href)+'">'+s+'</a>'}catch{}}
  else if(m.type==='textStyle'){
   const styles=[]
   if(hex(a.color))styles.push('color:'+(/^#fff(?:fff)?$/i.test(a.color)?'#222222':a.color))
   if(typeof a.fontSize==='string'&&/^\d{1,3}px$/.test(a.fontSize))styles.push('font-size:'+clamp(parseInt(a.fontSize),10,72,16)+'px')
   if(a.fontFamily)styles.push('font-family:'+family(a.fontFamily))
   if(styles.length)s='<span style="'+styles.join(';')+'">'+s+'</span>'
  }else if(m.type==='highlight'){const c=hex(a.color)?a.color:'#fff176';const r=parseInt(c.slice(1,3),16),g=parseInt(c.slice(3,5),16),b=parseInt(c.slice(5,7),16);s='<mark style="background:'+c+';color:'+(r*.299+g*.587+b*.114>145?'#151515':'#ffffff')+'">'+s+'</mark>'}
 }
 return s
}
export function noteHTML(note,mediaDir,{allowMissing=false}={}){
 assertDoc(note.content)
 let total=0
 function render(n){
  const a=n.attrs||{},children=()=>Array.isArray(n.content)?n.content.map(render).join(''):''
  if(n.type==='text')return markText(n)
  if(n.type==='doc')return children()
  const tags={paragraph:'p',blockquote:'blockquote',bulletList:'ul',orderedList:'ol',listItem:'li',codeBlock:'pre',table:'table',tableRow:'tr',tableCell:'td',tableHeader:'th',taskList:'ul',taskItem:'li'}
  const tag=n.type==='heading'?'h'+clamp(a.level,1,6,2).toFixed(0):tags[n.type]
  if(tag){
   const styles=[]
   if(['left','center','right','justify'].includes(a.textAlign))styles.push('text-align:'+a.textAlign)
   if(['1','1.15','1.3','1.5','1.75','2','2.5'].includes(String(a.leading)))styles.push('line-height:'+a.leading)
   const start=tag==='ol'&&Number.isInteger(a.start)&&a.start>0?' start="'+a.start+'"':''
   return '<'+tag+start+(styles.length?' style="'+styles.join(';')+'"':'')+'>'+(children()||(tag==='p'?'<br>':''))+'</'+tag+'>'
  }
  if(n.type==='horizontalRule')return '<hr>'
  if(n.type==='hardBreak')return '<br>'
  if(n.type==='printBreak')return '<div class="page-break"></div>'
  if(n.type==='deskGrid')return chart(a)
  if(n.type==='noteMedia'){
   if(a.kind==='video')return '<figure class="video">Video attachment'+(a.alt?' — '+escape(a.alt):'')+'</figure>'
   let file
   try{file=mediaFile(mediaDir,a.attachmentId)}catch(e){if(allowMissing)return '<figure class="video">Image attachment (not yet available)</figure>';throw e}
   requireThat(file.type.startsWith('image/'),'Invalid image attachment',422)
   const size=fs.statSync(file.p).size; total+=size
   requireThat(size<=25*1024*1024&&total<=100*1024*1024,'Images exceed the PDF size limit',413)
   const width=clamp(a.width,10,100,64),x=clamp(a.x,0,100-width,0)
   return '<figure><img alt="'+escape(a.alt)+'" style="width:'+width+'%;margin-left:'+x+'%" src="data:'+file.type+';base64,'+fs.readFileSync(file.p).toString('base64')+'"></figure>'
  }
  if(n.type==='image')return '<p>[External image: '+escape(a.alt||'image link')+']</p>'
  return children()
 }
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+escape(note.title)+'</title><style>'+paper+'</style></head><body><h1 class="note-title">'+escape(note.title)+'</h1>'+render(note.content)+'</body></html>'
}
export async function makeNotePDF(note,mediaDir,render,{allowMissing=false}={}){
 requireThat(typeof render==='function','PDF renderer unavailable',503)
 const html=noteHTML(note,mediaDir,{allowMissing})
 const printed=await render(html)
 const doc=await PDFDocument.load(printed,{updateMetadata:false})
 requireThat(doc.getPageCount()>0,'PDF renderer produced no pages',500)
 doc.setTitle(note.title);doc.setCreator('Neural Noteworks');doc.setProducer('Neural Noteworks')
 await doc.attach(Buffer.from(JSON.stringify({version:1,note})),SOURCE,{mimeType:'application/json',description:'Editable Neural Noteworks document',creationDate:new Date(note.createdAt),modificationDate:new Date(note.updatedAt)})
 return Buffer.from(await doc.save({useObjectStreams:true}))
}
export async function readNotePDF(file){
 return readNotePDFBytes(fs.readFileSync(file))
}
export async function readNotePDFBytes(bytes){
 const doc=await PDFDocument.load(bytes,{updateMetadata:false})
 const names=doc.catalog.lookup(N('Names'),PDFDict).lookup(N('EmbeddedFiles'),PDFDict).lookup(N('Names'),PDFArray)
 let data
 for(let i=0;i<names.size();i+=2){
  const name=names.lookup(i)
  if(name.decodeText()!==SOURCE)continue
  const spec=names.lookup(i+1,PDFDict),stream=spec.lookup(N('EF'),PDFDict).lookup(N('F'),PDFRawStream)
  data=decodePDFRawStream(stream).decode()
 }
 requireThat(data&&data.byteLength<1_100_000,'Missing or oversized editable note source',422)
 const parsed=JSON.parse(Buffer.from(data).toString('utf8')),n=parsed.note
 requireThat(parsed.version===1&&isId(n?.id)&&isId(n.workspaceId)&&typeof n.title==='string'&&n.title.length<=500,'Invalid embedded note',422)
 assertDoc(n.content);return n
}
