import type {FastifyInstance} from 'fastify'
import {z} from 'zod'
import {withRequestSession,requireTrustedOrigin,handleAuthError} from './security.js'
import {measure,settle,mergeLegacy,type Wallet,type OwnedNote} from '../sparks.js'

const id=z.string().uuid()
const actions=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('sync')}).strict(),
  z.object({kind:z.literal('open'),id}).strict(),
  z.object({kind:z.literal('buy'),id,level:z.number().int().positive()}).strict()
])
type GameNote=OwnedNote&{name:string;color:string}
export async function sparks(app:FastifyInstance){
  // Do not let a client running the old per-workspace UI mutate a legacy wallet.
  app.post('/api/workspaces/:workspaceId/sparks',{preHandler:requireTrustedOrigin},async(req,reply)=>{
    try{
      await withRequestSession(req,async()=>true)
      return reply.code(409).send({error:'Study Sparks has been updated. Refresh the app.'})
    }catch(e){return handleAuthError(e,reply)}
  })
  app.post('/api/sparks',{preHandler:requireTrustedOrigin},async(req,reply)=>{
    const action=actions.safeParse(req.body)
    if(!action.success)return reply.code(400).send({error:'Invalid game action'})
    try{
      const view=await withRequestSession(req,async c=>{
        await c.query('INSERT INTO public.study_sparks_accounts(owner_id) VALUES(auth.current_app_user_id()) ON CONFLICT DO NOTHING')
        const wallet=(await c.query<{state:Wallet}>('SELECT state FROM public.study_sparks_accounts WHERE owner_id=auth.current_app_user_id() FOR UPDATE')).rows[0]
        if(!wallet)return null
        // Reuse saved counts so frequent graph syncs only load changed documents.
        const versions=Object.fromEntries(Object.entries(wallet.state.upgrades??{}).map(([id,e])=>[id,e.stats?.revision]))
        const notes=(await c.query<GameNote&{revision:string;doc:unknown}>(
          `SELECT n.id,n.title AS name,n.color,n.workspace_id AS hub,
            floor(extract(epoch from n.created_at))::float8 AS born,
            floor(extract(epoch from n.updated_at))::float8 AS edited,
            n.updated_at::text AS revision,
            CASE WHEN ($1::jsonb ->> n.id::text) IS DISTINCT FROM n.updated_at::text THEN n.content END AS doc
           FROM public.notes n JOIN public.workspaces w ON w.id=n.workspace_id
           WHERE w.owner_id=auth.current_app_user_id() ORDER BY n.created_at,n.id`,[JSON.stringify(versions)]
        )).rows.map(({doc,revision,...note})=>{
          const cached=wallet.state.upgrades?.[note.id]?.stats
          const stats=cached?.revision===revision?cached:{...measure(doc),revision}
          return {...note,stats}
        })
        const now=Math.floor(Date.now()/1000)
        let old=wallet.state
        if(old.at===undefined){
          const legacy=(await c.query<{hub:string;state:Wallet}>('SELECT s.workspace_id AS hub,s.state FROM public.study_sparks s JOIN public.workspaces w ON w.id=s.workspace_id WHERE w.owner_id=auth.current_app_user_id()')).rows
          old=mergeLegacy(legacy,notes,now)
        }
        const result=settle(old,notes,now,action.data)
        await c.query('UPDATE public.study_sparks_accounts SET state=$1 WHERE owner_id=auth.current_app_user_id()',[result.state])
        if(action.data.kind==='open')return {awarded:result.view.awarded}
        const spaces=(await c.query<{id:string;name:string}>('SELECT id,name FROM public.workspaces WHERE owner_id=auth.current_app_user_id() ORDER BY lower(name),id')).rows
        const links=(await c.query<{source:string;target:string}>('SELECT l.source_note_id AS source,l.target_note_id AS target FROM public.note_links l JOIN public.workspaces w ON w.id=l.workspace_id WHERE w.owner_id=auth.current_app_user_id() UNION SELECT a,b FROM public.atlas_note_links WHERE owner_id=auth.current_app_user_id() ORDER BY source,target')).rows
        return {...result.view,notes:notes.map(({id,name,color,hub})=>({id,name,color,hub})),spaces,links}
      })
      reply.header('Cache-Control','private, no-store')
      return view??reply.code(404).send({error:'Account unavailable'})
    }catch(e){return handleAuthError(e,reply)}
  })
}
