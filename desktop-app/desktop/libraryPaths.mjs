import fs from 'node:fs'
import path from 'node:path'
import {ensure,requireThat,isId} from './storage.mjs'
// Windows-safe names are also used on Linux so a library can be copied between OSes.
export function cleanName(value,fallback='Untitled'){
 let s=String(value??'').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'-').replace(/\s+/g,' ').trim().replace(/^[. ]+|[. ]+$/g,'')
 if(!s)s=fallback
 if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s='_'+s
 while(Buffer.byteLength(s)>150)s=Array.from(s).slice(0,-1).join('')
 return s.replace(/[. ]+$/g,'')||fallback
}
const caseKey=s=>s.normalize('NFC').toLocaleLowerCase('en-US')
export function availableName(dir,title,ext='',keep=''){
 ensure(dir)
 const used=new Set(fs.readdirSync(dir).filter(n=>n!==keep).map(caseKey)),base=cleanName(title)
 for(let i=1;i<10000;i++){const n=base+(i===1?'':' ('+i+')')+ext;if(!used.has(caseKey(n)))return n}
 throw Error('Too many files with the same name')
}
export function namedDirs(root){
 ensure(root)
 return fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.name.startsWith('.')).map(e=>path.join(root,e.name))
}
export function safeNotePath(workspace,relative){
 requireThat(typeof relative==='string'&&relative.startsWith('notes/')&&relative.endsWith('.pdf')&&relative.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!s.includes('\\')),'Invalid note path',500)
 const target=path.resolve(workspace,relative),root=path.resolve(workspace)
 requireThat(target.startsWith(root+path.sep),'Invalid note path',500)
 let p=root
 for(const s of relative.split('/')){p=path.join(p,s);if(fs.existsSync(p))requireThat(!fs.lstatSync(p).isSymbolicLink(),'Linked note paths are not supported',500)}
 return target
}
export function folderNames(w){
 const parents=w.organizer?.parents||{},folders=w.folders||[],result=new Map(),siblings=new Map()
 for(const folder of [...folders].sort((a,b)=>a.id.localeCompare(b.id))){
  const parent=parents[folder.id]||'',base=cleanName(folder.name,'Folder')
  if(!siblings.has(parent))siblings.set(parent,new Set())
  const used=siblings.get(parent)
  let n=base,i=1
  while(used.has(caseKey(n)))n=base+' ('+(++i)+')'
  used.add(caseKey(n));result.set(folder.id,n)
 }
 return id=>{
  if(!id||!result.has(id))return 'notes'
  const parts=[],seen=new Set()
  while(id&&result.has(id)){
   requireThat(isId(id)&&!seen.has(id)&&parts.length<32,'Invalid folder tree',500)
   seen.add(id);parts.unshift(result.get(id));id=parents[id]
  }
  return ['notes',...parts].join('/')
 }
}
export function cleanupEmpty(dir,stop){
 while(dir!==stop&&dir.startsWith(stop+path.sep)){
  try{fs.rmdirSync(dir)}catch{return}
  dir=path.dirname(dir)
 }
}
