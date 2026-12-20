import type {FastifyInstance} from 'fastify'
import {z} from 'zod'
import {withRequestSession,requireTrustedOrigin,handleAuthError} from './security.js'

const day=z.iso.date().refine(v=>v.slice(0,4)!=='0000')
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const fields=z.object({
 title:z.string().trim().min(1).max(300),description:z.string().max(10000),
 date:day,startTime:time,endTime:time,color:z.string().regex(/^#[a-f0-9]{6}$/i)
}).strict().refine(v=>v.endTime>v.startTime)
const change=z.discriminatedUnion('action',[
 z.object({action:z.literal('add'),key:z.uuid(),event:fields}).strict(),
 z.object({action:z.literal('edit'),id:z.uuid(),version:z.uuid(),event:fields}).strict(),
 z.object({action:z.literal('delete'),id:z.uuid(),version:z.uuid()}).strict(),
 z.object({action:z.literal('import'),events:z.array(z.object({key:z.string().min(1).max(150),event:fields}).strict()).min(1).max(250)}).strict()
])
const params=z.object({workspaceId:z.uuid()})
const route='/api/workspaces/:workspaceId/schedule'
// Floating wall times. UTC is the storage convention, never convert using the host zone.
export async function schedule(app:FastifyInstance){
 app.get(route,async(req,reply)=>{
  const p=params.safeParse(req.params), q=z.object({from:day}).safeParse(req.query)
  if(!p.success||!q.success)return reply.code(400).send({error:'Invalid calendar range'})
  const workspace=p.data.workspaceId
  reply.header('Cache-Control','no-store')
  try{
   const events=await withRequestSession(req,async c=>{
    if(!(await c.query('SELECT 1 FROM public.workspaces WHERE id=$1',[workspace])).rowCount)return null
    return (await c.query(`SELECT id,title,coalesce(description,'') AS description,color,version,
     to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS date,
     to_char(starts_at AT TIME ZONE 'UTC','HH24:MI') AS "startTime",
     to_char(ends_at AT TIME ZONE 'UTC','HH24:MI') AS "endTime"
     FROM public.calendar_events WHERE workspace_id=$1 AND schedule_key IS NOT NULL
     AND starts_at >= $2::timestamptz AND starts_at < $2::timestamptz + interval '1008 hours'
     ORDER BY starts_at,id`,[workspace,q.data.from+'T00:00Z'])).rows
   })
   return events===null?reply.code(404).send({error:'Workspace unavailable'}):{events}
  }catch(e){return handleAuthError(e,reply)}
 })
 app.post(route,{onRequest:requireTrustedOrigin},async(req,reply)=>{
  const p=params.safeParse(req.params), body=change.safeParse(req.body)
  if(!p.success||!body.success)return reply.code(400).send({error:'Check the date, times and event fields.'})
  const workspace=p.data.workspaceId, data=body.data
  try{
   const count=await withRequestSession(req,async c=>{
    if(!(await c.query('SELECT 1 FROM public.workspaces WHERE id=$1',[workspace])).rowCount)return -1
    if(data.action==='delete'){
     return (await c.query('DELETE FROM public.calendar_events WHERE workspace_id=$1 AND id=$2 AND version=$3 AND schedule_key IS NOT NULL',[workspace,data.id,data.version])).rowCount??0
    }
    const values=(e:z.infer<typeof fields>)=>[workspace,e.title,e.description,e.date+'T'+e.startTime+'Z',e.date+'T'+e.endTime+'Z',e.color]
    if(data.action==='edit'){
     return (await c.query(`UPDATE public.calendar_events SET title=$2,description=$3,starts_at=$4,ends_at=$5,color=$6,
      version=gen_random_uuid(),updated_at=now() WHERE workspace_id=$1 AND id=$7 AND version=$8 AND schedule_key IS NOT NULL`,
      [...values(data.event),data.id,data.version])).rowCount??0
    }
    let inserted=0
    for(const item of data.action==='import'?data.events:[data]){
     const key=(data.action==='import'?'legacy:':'new:')+item.key
     inserted+=(await c.query(`INSERT INTO public.calendar_events(workspace_id,title,description,starts_at,ends_at,color,schedule_key)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(workspace_id,schedule_key) DO NOTHING`,[...values(item.event),key])).rowCount??0
    }
    return inserted
   })
   if(count<0)return reply.code(404).send({error:'Workspace unavailable'})
   if(!count&&(data.action==='edit'||data.action==='delete'))return reply.code(409).send({error:'This event changed elsewhere. Close this form and refresh the calendar.'})
   return {count}
  }catch(e){return handleAuthError(e,reply)}
 })
}
