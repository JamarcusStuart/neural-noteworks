import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'

export const uuid=()=>randomUUID()
export const stamp=()=>new Date().toISOString()
export const isId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export const idsOnly=list=>Array.isArray(list)&&list.every(isId)
export const ensure=p=>fs.mkdirSync(p,{recursive:true,mode:0o700})
export function atomic(p,data){
  ensure(path.dirname(p))
  const tmp=p+'.tmp-'+uuid()
  let fd
  try {
    fd=fs.openSync(tmp,'wx',0o600)
    fs.writeFileSync(fd,data);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined
    fs.renameSync(tmp,p)
    if(process.platform!=='win32'){
      try{const dir=fs.openSync(path.dirname(p),'r');try{fs.fsyncSync(dir)}finally{fs.closeSync(dir)}}catch{}
    }
  }finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
}
export const writeJSON=(p,data)=>atomic(p,JSON.stringify(data,null,2)+'\n')
export function readJSON(p,fallback){
  try{return JSON.parse(fs.readFileSync(p,'utf8'))}
  catch(e){if(e.code==='ENOENT'&&fallback!==undefined)return structuredClone(fallback);throw e}
}
export const directories=p=>{ensure(p);return fs.readdirSync(p,{withFileTypes:true}).filter(x=>x.isDirectory()&&isId(x.name)).map(x=>x.name)}
export const emptyDoc=()=>({type:'doc',content:[{type:'paragraph'}]})
export const emptyOrg=()=>({revision:0,stars:[],parents:{},groups:[]})
export const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
export const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}})
export class ApiError extends Error{constructor(status,message){super(message);this.status=status}}
export const requireThat=(x,message='Invalid request',status=400)=>{if(!x)throw new ApiError(status,message)}
export const notFound=()=>{throw new ApiError(404,'Not found')}
export function text(v,max,empty=false){requireThat(typeof v==='string'&&(empty||v.trim())&&v.length<=max,'Invalid text');return v.trim()}
export function assertDoc(doc){
  requireThat(doc&&doc.type==='doc'&&Array.isArray(doc.content),'Invalid note document')
  requireThat(Buffer.byteLength(JSON.stringify(doc))<=1_000_000,'Note exceeds 1 MB',413)
  let count=0
  function walk(n,depth){
    requireThat(n&&typeof n==='object'&&typeof n.type==='string'&&++count<=20000&&depth<=50,'Invalid note document')
    if(n.type==='noteMedia')requireThat(isId(n.attrs?.attachmentId)&&['image','video'].includes(n.attrs.kind),'Invalid media reference')
    if(n.content!==undefined){requireThat(Array.isArray(n.content),'Invalid document');n.content.forEach(x=>walk(x,depth+1))}
  }
  walk(doc,0);return doc
}
export function mediaRefs(doc){
  const refs=new Set()
  function visit(n){if(!n||typeof n!=='object')return;if(n.type==='noteMedia'&&isId(n.attrs?.attachmentId))refs.add(n.attrs.attachmentId);if(Array.isArray(n.content))n.content.forEach(visit)}
  visit(doc);return [...refs]
}
export const formats={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'}
export const mimeFromExt=ext=>Object.keys(formats).find(k=>formats[k]===ext)
export function sniff(b){
  if(b.length>8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png'
  if(b.length>3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg'
  if(b.length>12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp'
  if(b.length>12&&b.toString('ascii',4,8)==='ftyp')return 'video/mp4'
  if(b.length>4&&b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return 'video/webm'
}
export function mediaFile(base,id){
  requireThat(isId(id))
  for(const [type,ext] of Object.entries(formats)){
    const p=path.join(base,id+'.'+ext)
    if(fs.existsSync(p))return {p,type}
  }
  notFound()
}
export function bytesResponse(file,range){
  const {p,type}=file
  const size=fs.statSync(p).size
  const headers={'content-type':type,'accept-ranges':'bytes','x-content-type-options':'nosniff','cache-control':'private, no-store'}
  if(!range)return new Response(fs.readFileSync(p),{headers:{...headers,'content-length':String(size)}})
  const m=/^bytes=(\d*)-(\d*)$/.exec(range)
  if(!m||!m[1]&&!m[2])return new Response(null,{status:416,headers:{'content-range':'bytes */'+size}})
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
  const end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=size)return new Response(null,{status:416,headers:{'content-range':'bytes */'+size}})
  const fd=fs.openSync(p,'r'),data=Buffer.alloc(end-start+1)
  try{fs.readSync(fd,data,0,data.length,start)}finally{fs.closeSync(fd)}
  return new Response(data,{status:206,headers:{...headers,'content-length':String(data.length),'content-range':`bytes ${start}-${end}/${size}`}})
}
