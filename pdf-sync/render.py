"""One JSON document in, one PDF out. No HTML parsing or remote resources."""
import io, sys, json, os, re, hashlib
from xml.sax.saxutils import escape
from PIL import Image as Photo
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (SimpleDocTemplate, Paragraph, PageBreak, Table,
    HRFlowable, Spacer, Image)
from reportlab.graphics.shapes import Drawing, Line, Rect, Circle

for name, suffix in [('Sans','Oblique'), ('Serif','Italic'), ('SansMono','Oblique')]:
    for sub,ext in [('', ''),('B','-Bold'),('I','-'+suffix),('BI','-Bold'+suffix)]:
        pdfmetrics.registerFont(TTFont(name+sub,'/usr/share/fonts/truetype/dejavu/DejaVu'+name+ext+'.ttf'))
    pdfmetrics.registerFontFamily(name,normal=name,bold=name+'B',italic=name+'I',boldItalic=name+'BI')

def clean(s):
    return escape(re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]','',str(s))).replace('\n','<br/>')

def color(v,default):
    return v if isinstance(v,str) and re.fullmatch('#[0-9a-fA-F]{6}',v) else default

def para(s,size=11,font='Sans',left=0,align=None,leading=None):
    return Paragraph(s or '&#160;',ParagraphStyle('notes',fontName=font,fontSize=size,
        leading=size*float(leading or 1.4),autoLeading='max',leftIndent=left,
        alignment={'center':1,'right':2,'justify':4}.get(align,0),spaceAfter=6,
        textColor=colors.HexColor('#20232a'),splitLongWords=True))

def inline(n):
    if n['type']=='hardBreak': return '<br/>'
    text=clean(n.get('text',''))
    for mark in n.get('marks',[]):
        t=mark['type']; a=mark.get('attrs') or {}
        tag={'bold':'b','italic':'i','underline':'u','strike':'strike'}.get(t)
        if tag: text=f'<{tag}>{text}</{tag}>'
        elif t=='code': text='<font name="SansMono">'+text+'</font>'
        elif t=='highlight': text='<span backColor="'+color(a.get('color'),'#fff099')+'">'+text+'</span>'
        elif t=='link': text='<u><font color="#205881">'+text+'</font></u>'
        elif t=='textStyle':
            attrs=''
            if a.get('fontSize'): attrs+=f' size="{max(7,min(54,int(a["fontSize"][:-2])*.75))}"'
            if a.get('fontFamily'):
                family=a['fontFamily']
                face='SansMono' if family in ['Courier New','Consolas','Lucida Console','Monospace'] else 'Serif' if family in ['Cambria','Constantia','Georgia','Times New Roman','Garamond','Palatino Linotype','Book Antiqua','serif'] else 'Sans'
                attrs+=' name="'+face+'"'
            if a.get('color'):
                ink=color(a['color'],'#20232a')
                attrs+=' color="'+('#20232a' if ink.lower()=='#ffffff' else ink)+'"'
            if attrs: text='<font'+attrs+'>'+text+'</font>'
    return text

def chart(a):
    values=[float(r[1]) for r in a['rows'][1:]]
    lo=min([0]+values); hi=max([0]+values)
    ink=colors.HexColor(color(a['ink'],'#309384'))
    g=Drawing(460,160)
    def y(v): return 10+130*(v-lo)/(hi-lo or 1)
    dx=450/len(values)
    g.add(Line(0,y(0),455,y(0),strokeColor=colors.grey))
    for i,v in enumerate(values):
        x=(i+.5)*dx
        if a['mode']=='bar':
            g.add(Rect(x-dx*.32,min(y(v),y(0)),dx*.64,abs(y(v)-y(0)),fillColor=ink,strokeColor=None))
        else:
            if i: g.add(Line(x-dx,y(values[i-1]),x,y(v),strokeColor=ink,strokeWidth=2))
            g.add(Circle(x,y(v),2,fillColor=ink,strokeColor=None))
    return g

def photo(a,media,root):
    key,digest=media[a['attachmentId'].lower()]
    if not re.fullmatch('[a-f0-9]{64}',key): raise ValueError('bad object')
    fd=os.open(os.path.join(root,key),os.O_RDONLY|os.O_NOFOLLOW)
    with os.fdopen(fd,'rb') as f: data=f.read(25*1024*1024+1)
    if hashlib.sha256(data).hexdigest()!=digest: raise ValueError('bad image')
    with Photo.open(io.BytesIO(data),formats=['WEBP']) as im:
        if im.width*im.height>40000000: raise ValueError('image dimensions')
        im.thumbnail((1700,2100))
        buf=io.BytesIO()
        im.convert('RGBA').save(buf,'PNG'); buf.seek(0)
        scale=min(480*a['width']/100/im.width,605/im.height)
        result=Image(buf,width=im.width*scale,height=im.height*scale,mask='auto')
        result.hAlign='LEFT'
        offset=min(480-result.drawWidth,480*a['x']/100)
        return Table([[result]],colWidths=[485],hAlign='LEFT',style=[
            ('LEFTPADDING',(0,0),(0,0),offset),('RIGHTPADDING',(0,0),(0,0),0)])

def render(job,root='/media/objects'):
    buf=io.BytesIO()
    doc=SimpleDocTemplate(buf,pagesize=(612,792),leftMargin=50,rightMargin=50,
        topMargin=48,bottomMargin=48,title=job['title'],author='Neural Noteworks')
    story=[para(clean(job['title']),21,'SansB'),Spacer(1,9)]
    def visit(n,depth=0,prefix=''):
        t=n['type']; a=n.get('attrs') or {}; children=n.get('content',[])
        left=min(120,depth*14)
        if t in ('paragraph','heading','codeBlock'):
            head=t=='heading'; code=t=='codeBlock'
            value=''.join(map(inline,children))
            if code: value=value.replace(' ','&#160;').replace('\t','&#160;'*4)
            story.append(para(prefix+value,[20,17,15,14,13,12][a['level']-1] if head else 11,
                'SansB' if head else 'SansMono' if code else 'Sans',left,a.get('textAlign'),a.get('leading')))
        elif t in ('bulletList','orderedList'):
            for i,item in enumerate(children):
                visit(item,depth+1,'• ' if t=='bulletList' else str(i+a.get('start',1))+'. ')
        elif t in ('doc','blockquote','listItem'):
            for i,node in enumerate(children):
                visit(node,depth+(t=='blockquote'),prefix if i==0 else '')
        elif t=='printBreak': story.append(PageBreak())
        elif t=='horizontalRule': story.append(HRFlowable(width='100%',spaceAfter=8))
        elif t=='noteMedia' and a['kind']=='image':
            story.append(photo(a,job['media'],root))
        elif t in ('image','noteMedia'):
            story.append(para('['+('Video' if t=='noteMedia' else 'External image')+': '+clean(a.get('alt') or 'Open in Neural Noteworks')+']'))
        elif t=='deskGrid':
            if a['title']: story.append(para(clean(a['title']),12,'SansB'))
            if a['mode']!='table': story.append(chart(a))
            data=[[para(clean(v),9,'Sans' if i else 'SansB') for v in row] for i,row in enumerate(a['rows'])]
            story.append(Table(data,colWidths=[485/len(data[0])]*len(data[0]),repeatRows=1,
                splitInRow=1,spaceAfter=9,style=[('GRID',(0,0),(-1,-1),.5,colors.lightgrey),
                ('BACKGROUND',(0,0),(-1,0),colors.whitesmoke),('VALIGN',(0,0),(-1,-1),'TOP')]))
        else: raise ValueError('unsupported block')
    if job['content']: visit(job['content'])
    def footer(c,d):
        c.setFont('Sans',9); c.drawRightString(555,26,str(d.page))
    doc.build(story,onFirstPage=footer,onLaterPages=footer)
    return buf.getvalue()

if __name__=='__main__':
    sys.stdout.buffer.write(render(json.load(sys.stdin)))
