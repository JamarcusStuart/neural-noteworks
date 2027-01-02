import {PDFDocument,StandardFonts} from 'pdf-lib'
export async function testRenderer(html){
 const doc=await PDFDocument.create(),page=doc.addPage(),font=await doc.embedFont(StandardFonts.Helvetica)
 const text=html.replace(/<style>[\s\S]*?<\/style>/g,'').replace(/<[^>]*>/g,' ').replace(/[^\x20-\x7e]/g,' ').replace(/\s+/g,' ').slice(0,90)
 page.drawText(text,{x:25,y:720,font,size:10})
 return doc.save()
}
