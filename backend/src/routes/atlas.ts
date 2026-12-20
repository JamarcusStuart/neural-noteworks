import type {FastifyInstance} from 'fastify'
import {z} from 'zod'
import {handleAuthError,requireTrustedOrigin,withRequestSession} from './security.js'

export async function atlas(app:FastifyInstance){
 app.get('/api/atlas',async(req,reply)=>{
  reply.header('Cache-Control','private, no-store')
  try{
   return await withRequestSession(req,async c=>{
    const owner='w.owner_id=auth.current_app_user_id()'
    const spaces=(await c.query('SELECT w.id,w.name FROM public.workspaces w WHERE '+owner+' ORDER BY lower(w.name),w.id')).rows
    const notes=(await c.query('SELECT n.id,n.title,n.color,n.workspace_id AS hub FROM public.notes n JOIN public.workspaces w ON w.id=n.workspace_id WHERE '+owner+' ORDER BY n.created_at,n.id')).rows
    const links=(await c.query('SELECT l.source_note_id AS a,l.target_note_id AS b FROM public.note_links l JOIN public.workspaces w ON w.id=l.workspace_id WHERE '+owner)).rows
    const bridges=(await c.query('SELECT a,b FROM public.atlas_note_links WHERE owner_id=auth.current_app_user_id()')).rows
    return {spaces,notes,links,bridges}
   })
  }catch(e){return handleAuthError(e,reply)}
 })
 app.put('/api/atlas/note-links',{onRequest:requireTrustedOrigin},async(req,reply)=>{
  const body=z.object({a:z.string().uuid(),b:z.string().uuid(),connected:z.boolean()}).strict().safeParse(req.body)
  if(!body.success)return reply.code(400).send({error:'Invalid note pair'})
  const one=body.data.a.toLowerCase(),two=body.data.b.toLowerCase()
  if(one===two)return reply.code(400).send({error:'Choose two different notes'})
  const pair=[one,two].sort()
  try{
   const ok=await withRequestSession(req,async c=>{
    const rows=(await c.query('SELECT n.workspace_id AS hub FROM public.notes n JOIN public.workspaces w ON n.workspace_id=w.id WHERE w.owner_id=auth.current_app_user_id() AND n.id=ANY($1::uuid[]) ORDER BY n.id',[pair])).rows
    if(rows.length!==2||rows[0].hub===rows[1].hub)return false
    await c.query(body.data.connected?
     'INSERT INTO public.atlas_note_links(owner_id,a,b,wa,wb) VALUES(auth.current_app_user_id(),$1,$2,$3,$4) ON CONFLICT DO NOTHING':
     'DELETE FROM public.atlas_note_links WHERE owner_id=auth.current_app_user_id() AND a=$1 AND b=$2',body.data.connected?[...pair,rows[0].hub,rows[1].hub]:pair)
    return true
   })
   return ok?{ok}:reply.code(404).send({error:'Select notes from two different workspaces'})
  }catch(e){return handleAuthError(e,reply)}
 })
}
