import type {FastifyInstance,FastifyRequest} from 'fastify'
import {processImageFile} from '../attachments/broker-client.js'
import type {AttachmentStorage} from '../attachments/storage.js'
import {requireTrustedOrigin,withRequestSession,handleAuthError} from './security.js'

export function registerPhoto(app:FastifyInstance,storage:AttachmentStorage|null,socket:string|null){
  const url='/api/account/photo'
  const owner=(r:FastifyRequest)=>withRequestSession(r,async c=>
    (await c.query('SELECT auth.current_app_user_id() AS id')).rows[0].id as string)
  app.get(url,async(r,reply)=>{
    reply.header('Cache-Control','private, no-store')
    try{
      const row=await withRequestSession(r,async c=>(await c.query(
        'SELECT auth.current_app_user_id() AS id,(SELECT photo FROM public.account_photos WHERE user_id=auth.current_app_user_id()) AS photo')).rows[0])
      return {id:row.id,photo:row.photo?.toString('base64')??null}
    }catch(e){return handleAuthError(e,reply)}
  })
  app.delete(url,{onRequest:requireTrustedOrigin},async(r,reply)=>{
    try{
      const id=await owner(r)
      if(!id||r.headers['x-photo-owner']!==id)return reply.code(409).send({error:'Refresh your account.'})
      await withRequestSession(r,c=>c.query('DELETE FROM public.account_photos WHERE user_id=auth.current_app_user_id() AND user_id=$1',[id]))
      return reply.code(204).send()
    }catch(e){return handleAuthError(e,reply)}
  })
  app.post(url,{onRequest:requireTrustedOrigin,bodyLimit:1048576},async(r,reply)=>{
    try{
      const id=await owner(r)
      if(!id||r.headers['x-photo-owner']!==id)return reply.code(409).send({error:'Refresh your account.'})
      if(!storage||!socket)return reply.code(503).send({error:'Image processing unavailable.'})
      if(!r.isMultipart())return reply.code(400).send({error:'Expected a photo.'})
      const part=await r.file({limits:{fileSize:786432,files:1,fields:0,parts:1}})
      if(!part)return reply.code(400).send({error:'Missing photo.'})
      const bytes=await part.toBuffer()
      if(part.file.truncated||!bytes.length||part.fieldname!=='file'||!['image/png','image/jpeg','image/webp'].includes(part.mimetype))
        return reply.code(400).send({error:'Invalid photo.'})
      const tmp=await storage.createTemporary()
      try{
        await tmp.handle.writeFile(bytes)
        await tmp.handle.sync()
        const result=await processImageFile(socket,tmp.path,bytes.length).catch(()=>null)
        if(!result||result.width!==384||result.height!==384||result.data.length>524288)
          return reply.code(422).send({error:'Could not process the square photo. Check the image broker.'})
        await withRequestSession(r,c=>c.query(
          'INSERT INTO public.account_photos(user_id,photo) VALUES ($1,$2) ON CONFLICT(user_id) DO UPDATE SET photo=EXCLUDED.photo',[id,result.data]))
        return reply.code(204).send()
      }finally{await storage.removeTemporary(tmp)}
    }catch(e){return handleAuthError(e,reply)}
  })
}
