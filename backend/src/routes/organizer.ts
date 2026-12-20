import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { handleAuthError, requireTrustedOrigin, withRequestSession } from './security.js'

const id=z.string().uuid()
const ids=z.array(id).max(10000)
const schema=z.object({
  revision:z.number().int().min(0),
  stars:ids,
  parents:z.record(id,id),
  groups:z.array(z.object({
    id,name:z.string().trim().min(1).max(100),members:ids,
    query:z.string().max(120),days:z.number().int().min(0).max(3650)
  }).strict()).max(500)
}).strict()
const path='/api/workspaces/:workspaceId/organizer'
const params=z.object({workspaceId:id})
const origin={preHandler:requireTrustedOrigin}

export async function organizer(app:FastifyInstance){
 app.get(path,async(req,reply)=>{
  const p=params.safeParse(req.params)
  if(!p.success)return reply.code(400).send({error:'Invalid workspace'})
  const w=p.data.workspaceId
  try{
   const result=await withRequestSession(req,async c=>{
    const row=(await c.query('SELECT o.data,o.revision FROM public.workspaces w LEFT JOIN public.organizers o ON o.workspace_id=w.id WHERE w.id=$1',[w])).rows[0]
    if(!row)return null
    const notes=(await c.query('SELECT id,updated_at FROM public.notes WHERE workspace_id=$1',[w])).rows
    return {...(row.data??{stars:[],parents:{},groups:[]}),revision:row.revision??0,times:Object.fromEntries(notes.map(n=>[n.id,n.updated_at]))}
   })
   return result??reply.code(404).send({error:'Workspace unavailable'})
  }catch(e){return handleAuthError(e,reply)}
 })
 app.put(path,origin,async(req,reply)=>{
  const p=params.safeParse(req.params),body=schema.safeParse(req.body)
  if(!p.success||!body.success)return reply.code(400).send({error:'Invalid organizer settings'})
  const {revision,...data}=body.data,w=p.data.workspaceId
  try{
   const status=await withRequestSession(req,async c=>{
    if(!(await c.query('SELECT id FROM public.workspaces WHERE id=$1',[w])).rowCount)return 404
    const notes=new Set((await c.query('SELECT id FROM public.notes WHERE workspace_id=$1',[w])).rows.map(r=>r.id))
    const folders=new Set((await c.query('SELECT id FROM public.folders WHERE workspace_id=$1',[w])).rows.map(r=>r.id))
    if([...data.stars,...data.groups.flatMap(g=>g.members)].some(n=>!notes.has(n))||new Set(data.groups.map(g=>g.id)).size!==data.groups.length)return 400
    for(const child of Object.keys(data.parents)){
     let key:string|undefined=child
     for(let depth=0;key;depth++){
      if(depth>20||!folders.has(key))return 400
      key=data.parents[key]
     }
    }
    const r=revision===0?await c.query('INSERT INTO public.organizers(workspace_id,data) VALUES($1,$2) ON CONFLICT DO NOTHING',[w,data]):
     await c.query('UPDATE public.organizers SET data=$2,revision=revision+1 WHERE workspace_id=$1 AND revision=$3',[w,data,revision])
    return r.rowCount?200:409
   })
   if(status!==200)return reply.code(status).send({error:status===409?'Changed in another tab. Reload this view.':'Invalid notes or folder hierarchy.'})
   return {revision:revision+1}
  }catch(e){return handleAuthError(e,reply)}
 })
 app.post(path+'/move',origin,async(req,reply)=>{
  const p=params.safeParse(req.params),body=z.object({notes:ids.min(1),folder:id.nullable()}).strict().safeParse(req.body)
  if(!p.success||!body.success)return reply.code(400).send({error:'Invalid move'})
  const {notes,folder}=body.data,w=p.data.workspaceId
  try{
   const result=await withRequestSession(req,async c=>{
    if(!(await c.query('SELECT id FROM public.workspaces WHERE id=$1',[w])).rowCount)return null
    const f=folder?(await c.query('SELECT color FROM public.folders WHERE workspace_id=$1 AND id=$2 FOR SHARE',[w,folder])).rows[0]:{color:'#83def4'}
    if(!f)return null
    if((await c.query('SELECT id FROM public.notes WHERE workspace_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',[w,notes])).rowCount!==notes.length)return null
    await c.query('UPDATE public.notes SET folder_id=$3,color=$4,updated_at=now() WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[w,notes,folder,f.color])
    return {color:f.color}
   })
   return result??reply.code(404).send({error:'Note or folder unavailable'})
  }catch(e){return handleAuthError(e,reply)}
 })
}
