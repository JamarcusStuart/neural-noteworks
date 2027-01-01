import type {Editor} from '@tiptap/react'
const paper=`
@page{margin:18mm}body{font:11.5pt/1.5 Arial,sans-serif;color:#222;max-width:780px;margin:auto;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6,figcaption{break-after:avoid;line-height:1.2}p{orphans:3;widows:3}
figure{margin:1em 0}img,svg{display:block;max-width:100%;height:auto;max-height:220mm;break-inside:avoid}
table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border:1px solid #bbc1c6;text-align:left;padding:5pt;white-space:pre-wrap}tr{break-inside:avoid}th{background:#eef1f4}
figcaption{font-weight:bold;margin-bottom:8px}pre{white-space:pre-wrap}blockquote{margin-left:0;padding-left:16px;border-left:3px solid #aaa}
a{color:#235a85}.desk-break{break-after:page;height:0;border-top:1px dashed #ccc}*{print-color-adjust:exact}
@media print{.desk-break{border:0}}@media screen{body{padding:24px}}`
function save(name:string,type:string,content:string){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
export async function output(editor:Editor,format:string){
  const root=editor.view.dom
  const title=root.closest('.note-editor-main')?.querySelector<HTMLInputElement>('.note-title-input')?.value||document.querySelector<HTMLInputElement>('.note-title-input')?.value||'Note'
  const name=title.replace(/[\\/:*?"<>|]/g,'-').slice(0,120)
  if(format==='txt'){save(name+'.txt','text/plain',title+'\n\n'+root.innerText);return}
  const copy=root.cloneNode(true) as HTMLElement
  const media=Array.from(copy.querySelectorAll('figure.nn-media'))
  let index=0
  editor.state.doc.descendants(n=>{
    if(n.type.name!=='noteMedia')return
    const f=media[index++],im=f?.querySelector('img')
    if(!f)return
    f.removeAttribute('style')
    if(im){
      im.style.width=Number(n.attrs.width)+'%'
      im.style.marginLeft=Number(n.attrs.x)+'%'
      f.replaceChildren(im)
    }else f.textContent='[Video: '+String(n.attrs.alt||'Open in Neural Noteworks')+']'
  })
  copy.querySelectorAll('button,input,script,iframe,style,.nn-reservations,.ProseMirror-separator,.ProseMirror-widget').forEach(n=>n.remove())
  copy.querySelectorAll('.desk-break').forEach(n=>n.textContent='')
  copy.querySelectorAll('svg').forEach(el=>el.style.minWidth='0')
  copy.querySelectorAll('span').forEach(el=>{if(/^(white|#fff(?:fff)?|rgb\(255, 255, 255\))$/i.test(el.style.color)&&!el.closest('mark'))el.style.color='#222'})
  for(const im of copy.querySelectorAll('img')){
    im.loading='eager'
    const u=new URL(im.src,location.href)
    if(!/^(https?|noteworks):$/.test(u.protocol))throw Error('Unsupported image source')
    if(u.protocol!==location.protocol||u.host!==location.host){im.replaceWith('[External image: '+(im.alt||'link omitted')+']');continue}
    if(!/^\/api\/workspaces\/[\da-f-]+\/notes\/[\da-f-]+\/attachments\/[\da-f-]+\/media$/i.test(u.pathname))throw Error('Unsupported image path')
    const r=await fetch(u,{redirect:'error'})
    const blob=await r.blob()
    if(!r.ok||!/^image\/(webp|png|jpeg)$/.test(blob.type))throw Error('An image could not be included. Retry after it loads.')
    im.src=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob)})
  }
  const doc=document.implementation.createHTMLDocument(title)
  const style=doc.createElement('style');style.textContent=paper;doc.head.append(style)
  const h=doc.createElement('h1');h.textContent=title;doc.body.append(h,...Array.from(copy.childNodes))
  if(format==='pdf'){
    const response=await fetch('/desktop/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:name,html:'<!doctype html>'+doc.documentElement.outerHTML})})
    if(!response.ok)throw Error((await response.json()).error||'PDF export failed.')
    return
  }
  if(format==='html'){save(name+'.html','text/html','<!doctype html><meta charset="utf-8">'+doc.documentElement.outerHTML);return}
  const frame=document.createElement('iframe')
  frame.style.cssText='position:fixed;left:-9999px;top:0;width:800px;height:1000px;border:0'
  document.body.append(frame)
  try{
    const d=frame.contentDocument!,win=frame.contentWindow!
    d.title=title;d.head.append(style.cloneNode(true));d.body.replaceChildren(...Array.from(doc.body.childNodes))
    await Promise.all(Array.from(d.images,i=>i.decode()))
    await d.fonts.ready
    win.addEventListener('afterprint',()=>frame.remove(),{once:true})
    win.focus();win.print();setTimeout(()=>frame.remove(),180000)
  }catch{frame.remove();throw Error('Print preview failed. Try HTML export.')}
}
