import {randomBytes,createHash} from 'node:crypto'
const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
export class Codes {
  private entries=new Map<string,{parent:string,expires:number}>()
  issue(parent:string,now=Date.now()){
    for(const [k,v] of this.entries)if(v.expires<=now||v.parent===parent)this.entries.delete(k)
    if(this.entries.size>=1000)return null
    const code=randomBytes(32).toString('base64url')
    this.entries.set(digest(code),{parent,expires:now+60000})
    return code
  }
  consume(code:unknown,now=Date.now()){
    if(typeof code!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(code))return null
    const k=digest(code),entry=this.entries.get(k)
    this.entries.delete(k)
    return entry&&entry.expires>now?entry.parent:null
  }
}
