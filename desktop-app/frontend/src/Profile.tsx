import {useEffect,useLayoutEffect,useRef,useState} from 'react'

type Picture={id:string;photo:string|null}
const path='/api/account/photo'
export function useProfile(enabled:boolean){
  const [picture,set]=useState<Picture|null>(null)
  const [issue,error]=useState('')
  useEffect(()=>{
    if(!enabled){set(null);return}
    let request:AbortController|undefined
    function load(){
      request?.abort()
      const ctl=request=new AbortController()
      void fetch(path,{signal:ctl.signal,cache:'no-store'}).then(async r=>{
        if(!r.ok)throw Error()
        const v:Picture=await r.json()
        if(!ctl.signal.aborted){set(v);error('')}
      }).catch(()=>{if(!ctl.signal.aborted){set(null);error('Photo unavailable. Retry when connected.')}})
    }
    load()
    window.addEventListener('focus',load)
    window.addEventListener('photo-refresh',load)
    return ()=>{request?.abort();window.removeEventListener('focus',load);window.removeEventListener('photo-refresh',load)}
  },[enabled])
  return {picture,issue}
}
export type Profile=ReturnType<typeof useProfile>
const clamp=(n:number,m:number)=>Math.min(m,Math.max(-m,n))
export function PhotoDialog({owner,remove,done}:{owner:string;remove:boolean;done:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const [img,set]=useState<HTMLImageElement|null>(null)
  const [zoom,scale]=useState(1)
  const [pos,pan]=useState({x:0,y:0})
  const [busy,working]=useState(false)
  const [error,report]=useState('')
  const serial=useRef(0)
  useLayoutEffect(()=>{dialog.current?.showModal();return ()=>{serial.current++}},[])
  const ratio=img?384*zoom/Math.min(img.width,img.height):1
  const mx=img?Math.max(0,(img.width*ratio-384)/2):0
  const my=img?Math.max(0,(img.height*ratio-384)/2):0
  const x=clamp(pos.x,mx),y=clamp(pos.y,my)
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext('2d')
    if(img&&ctx){
      ctx.clearRect(0,0,384,384)
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(img,x-mx,y-my,img.width*ratio,img.height*ratio)
    }
  },[img,x,y,mx,my,ratio])
  async function pick(file:File){
    const token=++serial.current
    set(null);report('')
    if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>12*1024**2){report('Choose a JPEG, PNG or WebP up to 12 MiB.');return}
    const url=URL.createObjectURL(file)
    try{
      const image=new Image();image.src=url;await image.decode()
      if(image.width*image.height>40000000)throw Error()
      if(serial.current===token){set(image);scale(1);pan({x:0,y:0})}
    }catch{if(serial.current===token)report('Choose a readable image up to 40 megapixels.')}
    finally{URL.revokeObjectURL(url)}
  }
  async function save(){
    working(true);report('')
    try{
      const init:RequestInit={method:remove?'DELETE':'POST',headers:{'x-photo-owner':owner}}
      if(!remove){
        const c=canvas.current!
        const blob=await new Promise<Blob|null>(resolve=>c.toBlob(resolve,'image/webp',.91))
        if(!blob)throw Error('Could not crop photo.')
        const form=new FormData();form.append('file',blob,'photo.webp');init.body=form
      }
      const r=await fetch(path,init)
      if(!r.ok)throw Error((await r.json()).error||'Save failed.')
      window.dispatchEvent(new Event('photo-refresh'))
      done()
    }catch(e){working(false);report(e instanceof Error?e.message:'Save failed.')}
  }
  return <dialog className="photo-dialog" ref={dialog} aria-label="Profile picture" onCancel={e=>{e.preventDefault();if(!busy)done()}}>
    <h2>{remove?'Remove profile picture?':'Profile picture'}</h2>
    {remove?<p>Your default avatar will appear across all workspaces.</p>:<>
      <input type="file" aria-label="Choose photo" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void pick(f)}}/>
      {img&&<>
        <canvas width={384} height={384} ref={canvas} tabIndex={0} aria-label="Drag or use arrow keys to position photo"
          onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e=>{if(!busy&&e.currentTarget.hasPointerCapture(e.pointerId)){
            const k=384/e.currentTarget.clientWidth
            pan({x:clamp(x+k*e.movementX,mx),y:clamp(y+k*e.movementY,my)})
          }}}
          onKeyDown={e=>{if(e.key.startsWith('Arrow')){e.preventDefault();pan({x:x+(e.key==='ArrowLeft'?-5:e.key==='ArrowRight'?5:0),y:y+(e.key==='ArrowUp'?-5:e.key==='ArrowDown'?5:0)})}}}/>
        Drag to reposition or use the arrow keys.
        <label>Zoom<input type="range" min="1" max="4" step=".01" disabled={busy} value={zoom} onChange={e=>scale(+e.target.value)}/></label>
      </>}
    </>}
    {error&&<p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={done}>Cancel</button>
      <button type="button" disabled={busy||(!remove&&!img)} onClick={()=>void save()}>{busy?'Saving…':remove?'Remove':'Save photo'}</button></footer>
  </dialog>
}
