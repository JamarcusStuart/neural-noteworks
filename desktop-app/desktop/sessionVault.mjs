// The vault is separate from all note files. Never fall back to plaintext.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {atomic,ensure} from './storage.mjs'
const validToken=t=>typeof t==='string'&&/^[0-9a-f]{64}$/.test(t)
export class SessionVault{
  constructor(root,crypto,{platform=process.platform}={}){this.root=root;this.crypto=crypto;this.platform=platform}
  available(){
    try{
      if(!this.crypto?.isEncryptionAvailable())return false
      if(this.platform==='linux'&&!['kwallet','kwallet5','kwallet6','gnome_libsecret'].includes(this.crypto.getSelectedStorageBackend()))return false
      return true
    }catch{return false}
  }
  file(origin){return path.join(this.root,createHash('sha256').update(origin).digest('hex')+'.enc')}
  read(origin){
    if(!this.available())return ''
    try{
      const file=this.file(origin),st=fs.lstatSync(file)
      if(!st.isFile()||st.isSymbolicLink()||st.size>16384)return ''
      const token=this.crypto.decryptString(fs.readFileSync(file))
      return validToken(token)?token:''
    }catch{return ''}
  }
  save(origin,token){
    if(!validToken(token)||!this.available())return false
    try{ensure(this.root);atomic(this.file(origin),this.crypto.encryptString(token));return true}catch{return false}
  }
  forget(origin){try{fs.rmSync(this.file(origin),{force:true})}catch{}}
}
