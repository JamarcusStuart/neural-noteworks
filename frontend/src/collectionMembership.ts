export type Group={id:string,name:string,members:string[],query:string,days:number}
export type OrganizerData={stars:string[],parents:Record<string,string>,groups:Group[],revision:number,times:Record<string,string>}
export type Request=<T>(path:string,init?:RequestInit)=>Promise<T>
export const isSmart=(group:Group)=>!!(group.days||group.query)
export const NOTE_DRAG='application/x-neural-notes'
export function dragNotes(transfer:DataTransfer,path:string,ids:string[],name:string){
 transfer.effectAllowed='copyMove'
 transfer.setData(NOTE_DRAG,JSON.stringify({path,ids}))
 transfer.setData('text/plain',name)
}
export function readNotes(transfer:DataTransfer,path:string,known:Set<string>):string[]{
 try{
  const value=JSON.parse(transfer.getData(NOTE_DRAG))
  if(value.path!==path||!Array.isArray(value.ids))return []
  return [...new Set<string>(value.ids.filter((id:unknown)=>typeof id==='string'&&known.has(id)))]
 }catch{return []}
}
export function addMembers(groups:Group[],groupId:string,ids:string[]):Group[]{
 const target=groups.find(g=>g.id===groupId)
 if(!target||isSmart(target))throw Error('This collection no longer accepts manual additions.')
 return groups.map(g=>g.id===groupId?{...g,members:[...new Set([...g.members,...ids])]}:g)
}
export function setMemberships(groups:Group[],noteId:string,groupIds:string[]):Group[]{
 const targets=new Set(groupIds)
 return groups.map(g=>isSmart(g)?g:{...g,members:targets.has(g.id)?[...new Set([...g.members,noteId])]:g.members.filter(id=>id!==noteId)})
}
export async function saveGroups(request:Request,path:string,data:OrganizerData,groups:Group[]){
 const {times,...payload}=data
 const known=new Set(Object.keys(times))
 const next={...payload,stars:payload.stars.filter(id=>known.has(id)),groups:groups.map(g=>({...g,members:g.members.filter(id=>known.has(id))}))}
 const result=await request<{revision:number}>(path,{method:'PUT',body:JSON.stringify(next)})
 return {...next,times,revision:result.revision}
}
