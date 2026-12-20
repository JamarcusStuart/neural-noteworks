import type {FastifyInstance} from 'fastify'
import type {PoolClient} from 'pg'
import argon2 from 'argon2'
import {z} from 'zod'
import {authPool} from '../db/client.js'
import {requireTrustedOrigin,withRequestSession,handleAuthError} from './security.js'

const current=z.string().min(1).max(128)
const actions=z.discriminatedUnion('op',[
 z.object({op:z.literal('name'),value:z.string().trim().max(80)}).strict(),
 z.object({op:z.literal('logoutOthers')}).strict(),
 z.object({op:z.literal('email'),value:z.string().trim().email().max(254),current}).strict(),
 z.object({op:z.literal('password'),value:z.string().min(12).max(128).refine(v=>v.trim().length>=12),current}).strict()
])
const scope=z.union([z.literal('atlas'),z.uuid()])
const point=z.object({id:z.string().min(1).max(80),x:z.number().min(-1e6).max(1e6),y:z.number().min(-1e6).max(1e6)}).strict()
const layout=z.object({scope,revision:z.uuid().nullable(),points:z.array(point).max(5000)}).strict()
async function details(c:PoolClient){
 return (await c.query('SELECT auth.my_details() AS profile')).rows[0].profile
}
async function allowed(c:PoolClient,key:string){
 return key==='atlas'||(await c.query('SELECT 1 FROM public.workspaces WHERE id=$1',[key])).rowCount===1
}
export async function personal(app:FastifyInstance){
 app.get('/api/personal',async(req,reply)=>{
  reply.header('Cache-Control','no-store')
  try{return await withRequestSession(req,details)}catch(e){return handleAuthError(e,reply)}
 })
 app.post('/api/personal',{onRequest:requireTrustedOrigin,config:{rateLimit:{max:8,timeWindow:'5 minutes'}}},async(req,reply)=>{
  const parsed=actions.safeParse(req.body)
  if(!parsed.success)return reply.code(400).send({error:'Check the fields. Passwords require 12–128 characters.'})
  const d=parsed.data
  reply.header('Cache-Control','no-store')
  try{
   const result=await withRequestSession(req,async c=>{
    let expected:string|null=null
    let value='value' in d?d.value:''
    if('current' in d){
     const profile=await details(c)
     const row=(await authPool.query('SELECT * FROM auth.user_by_email($1)',[profile.email])).rows[0]
     const actor=(await c.query('SELECT auth.current_app_user_id() AS id')).rows[0].id
     if(!row||row.disabled||row.user_id!==actor||!await argon2.verify(row.password_hash,d.current))return null
     expected=row.password_hash
     if(d.op==='password')value=await argon2.hash(value,{type:argon2.argon2id,memoryCost:65536,timeCost:3,parallelism:1,hashLength:32})
    }
    const ok=(await c.query('SELECT auth.my_action($1,$2,$3) AS ok',[d.op,value,expected])).rows[0].ok
    return ok?details(c):null
   })
   return result??reply.code(403).send({error:'Check your current password and try again.'})
  }catch(e){
   if(e instanceof Error&&e.name==='UnauthorizedError')return handleAuthError(e,reply)
   if(e && typeof e==='object'&&'code' in e&&e.code==='23505')return reply.code(409).send({error:'Email unavailable.'})
   return reply.code(500).send({error:'Could not update account.'})
  }
 })
 app.get('/api/layout',async(req,reply)=>{
  const p=z.object({scope}).safeParse(req.query)
  if(!p.success)return reply.code(400).send({error:'Invalid scope'})
  const key=p.data.scope
  reply.header('Cache-Control','no-store')
  try{
   const result=await withRequestSession(req,async c=>{
    if(!await allowed(c,key))return null
    return (await c.query('SELECT revision,points FROM public.graph_layouts WHERE owner_id=auth.current_app_user_id() AND scope=$1',[key])).rows[0]??{revision:null,points:[]}
   })
   return result??reply.code(404).send({error:'Workspace unavailable'})
  }catch(e){return handleAuthError(e,reply)}
 })
 app.put('/api/layout',{onRequest:requireTrustedOrigin},async(req,reply)=>{
  const p=layout.safeParse(req.body)
  if(!p.success)return reply.code(400).send({error:'Invalid layout'})
  const {scope:key,revision,points}=p.data
  try{
   const result=await withRequestSession(req,async c=>{
    if(!await allowed(c,key))return null
    const args=[key,JSON.stringify(points)]
    const r=revision?await c.query('UPDATE public.graph_layouts SET points=$2::jsonb,revision=gen_random_uuid() WHERE scope=$1 AND owner_id=auth.current_app_user_id() AND revision=$3 RETURNING revision',[...args,revision]):
     await c.query('INSERT INTO public.graph_layouts(owner_id,scope,points,workspace_id) VALUES(auth.current_app_user_id(),$1,$2::jsonb,$3::uuid) ON CONFLICT DO NOTHING RETURNING revision',[...args,key==='atlas'?null:key])
    return r.rows[0]??false
   })
   if(result===null)return reply.code(404).send({error:'Workspace unavailable'})
   return result||reply.code(409).send({error:'Layout updated elsewhere'})
  }catch(e){return handleAuthError(e,reply)}
 })
}
