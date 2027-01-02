// Optional integration test using an installed headless Chromium and Playwright.
// Run from desktop-app; no external content is requested.
import {createRequire} from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {PDFDocument} from 'pdf-lib'
import {makeNotePDF,readNotePDFBytes} from '../desktop/pdf.mjs'
import {uuid,stamp,atomic} from '../desktop/storage.mjs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'nn-pdf-print-'))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']})
try{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')
 const aid=uuid();atomic(path.join(root,aid+'.png'),png)
 const note={id:uuid(),workspaceId:uuid(),title:'Circuit analysis',createdAt:stamp(),updatedAt:stamp(),color:'#83def4',folderId:null,content:{type:'doc',content:[
  {type:'heading',attrs:{level:2},content:[{type:'text',text:'Ohm’s law'}]},
  {type:'paragraph',attrs:{textAlign:'center',leading:'1.75'},content:[{type:'text',text:'Voltage and current — V = I × R',marks:[{type:'bold'},{type:'textStyle',attrs:{fontFamily:'Georgia',fontSize:'22px',color:'#2468ac'}}]}]},
  {type:'noteMedia',attrs:{attachmentId:aid,kind:'image',width:30,x:30}},
  {type:'deskGrid',attrs:{title:'Lab results',mode:'bar',rows:[['Trial','Volts'],['First','3'],['Second','8']],ink:'#537dba'}},
  {type:'printBreak'},
  {type:'paragraph',content:[{type:'text',text:'Second page — α β γ'}]}
 ]}}
 const bytes=await makeNotePDF(note,root,async html=>{
  const page=await browser.newPage({javaScriptEnabled:false})
  try{await page.setContent(html,{waitUntil:'load'});return await page.pdf({printBackground:true,preferCSSPageSize:true})}finally{await page.close()}
 })
 const file=path.join(root,'Circuit analysis.pdf');fs.writeFileSync(file,bytes)
 assert.deepEqual(await readNotePDFBytes(bytes),note)
 assert.equal((await PDFDocument.load(bytes)).getPageCount(),2)
 const text=execFileSync('pdftotext',[file,'-'],{encoding:'utf8'})
 for(const word of ['Circuit analysis','Voltage and current','Lab results','Second page','α β γ'])assert(text.includes(word),word)
 console.log('PASS: real two-page PDF, Unicode, formatted text, image, chart, and embedded editable source')
 if(process.env.PDF_SAMPLE)fs.copyFileSync(file,process.env.PDF_SAMPLE)
}finally{await browser.close();fs.rmSync(root,{recursive:true,force:true})}
