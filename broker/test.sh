#!/usr/bin/env bash
set -euo pipefail
docker run --rm -i --network none --read-only --pull never --cap-drop ALL --security-opt no-new-privileges:true --user 1000:1000 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m -v /run/neural-noteworks-media:/run/neural-noteworks-media:ro --entrypoint node neural-noteworks-video:local --input-type=module - <<'JS'
import http from 'node:http'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
for (const kind of ['image','video']) {
 const image=kind==='image'
 const file='/tmp/test.'+(image?'png':'mp4')
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=320x240:duration=1',...(image?['-frames:v','1','-threads','1']:['-c:v','libx264']),file])
 const data=readFileSync(file)
 const result=await new Promise((resolve,reject)=>{
 const req=http.request({socketPath:'/run/neural-noteworks-media/broker.sock',method:'POST',path:'/v1/jobs/'+kind,headers:{'Content-Length':data.length,'Content-Type':'application/octet-stream','Connection':'close'}},res=>{
 const chunks=[]
 res.on('data',b=>chunks.push(b)).on('error',reject).on('end',()=>res.statusCode===200?resolve(Buffer.concat(chunks)):reject(Error(kind+' HTTP '+res.statusCode)))
 })
 req.setTimeout(65000,()=>req.destroy(Error('timeout'))).on('error',reject).end(data)
 })
 const codec=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name','-of','csv=p=0','pipe:0'],{input:result}).toString().trim()
 assert.equal(codec,image?'webp':'h264')
 console.log('PASS',kind,codec)
}
JS
