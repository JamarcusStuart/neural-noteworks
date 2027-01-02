import {useEffect,useRef,useState} from 'react'
import type {Editor} from '@tiptap/react'
import {createPortal} from 'react-dom'
import {Printer,Table2,ChartColumn,SpellCheck,ChevronDown,X} from 'lucide-react'
import {NodeSelection} from '@tiptap/pm/state'
import {drawGrid,type Grid} from './GridBlock'
import {leading} from './noteContent'
import {output} from './deskOutput'

function valid(g:Grid){
  return g.mode==='table'||(g.rows[0]?.length===2&&g.rows.slice(1).every(r=>r[1]?.trim()&&Number.isFinite(+r[1])&&Math.abs(+r[1])<=1e10))
}
function GridForm({initial,apply}:{initial:Grid;apply:(g:Grid)=>void}){
  const [g,set]=useState(initial)
  const preview=useRef<HTMLDivElement>(null)
  const [cell,focus]=useState([1,0])
  const rows=g.rows,cols=rows[0]!.length
  const ri=cell[0]!,ci=cell[1]!
  const update=(rows:string[][])=>set({...g,rows})
  useEffect(()=>{if(preview.current&&valid(g))preview.current.replaceChildren(drawGrid(g))},[g])
  return <>
    <div className="desk-fields"><input aria-label="Caption" placeholder="Title (optional)" value={g.title} maxLength={120} onChange={e=>set({...g,title:e.target.value})}/>
      <select aria-label="Display" value={g.mode} onChange={e=>set({...g,mode:e.target.value as Grid['mode']})}>
        <option value="table">Table</option><option disabled={cols!==2} value="bar">Bar chart</option><option disabled={cols!==2} value="line">Line chart</option>
      </select>
      {g.mode!=='table'&&<input aria-label="Chart color" type="color" value={g.ink} onChange={e=>set({...g,ink:e.target.value})}/>}
    </div>
    <p>First row is the header. Paste a range from a spreadsheet into any cell.</p>
    <div className="desk-sheet"><table><tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>
      <input aria-label={`Row ${i+1} column ${j+1}`} maxLength={500} value={v} onFocus={()=>focus([i,j])}
        onChange={e=>update(rows.map((r,a)=>a!==i?r:r.map((s,b)=>b===j?e.target.value:s)))}
        onPaste={e=>{
          const t=e.clipboardData.getData('text/plain').replace(/\0/g,'').replace(/\r/g,'').replace(/\n$/,'')
          if(!/[\n\t]/.test(t))return
          e.preventDefault()
          if(t.length>320000){window.alert('Paste a smaller range.');return}
          const data=t.split('\n').map(s=>s.split('\t'))
          if(i+data.length>51||data.some(r=>j+r.length>(g.mode==='table'?12:2)||r.some(s=>s.length>500))){window.alert('Use up to 51 rows, 12 columns (2 for charts) and 500 characters per cell.');return}
          update(Array.from({length:Math.max(rows.length,i+data.length)},(_,a)=>Array.from({length:Math.max(cols,...data.map(r=>r.length+j))},(_,b)=>data[a-i]?.[b-j]??rows[a]?.[b]??'')))
        }}/>
    </td>)}</tr>)}</tbody></table></div>
    <div className="desk-fields">
      <button disabled={rows.length>=51} onClick={()=>update([...rows,Array<string>(cols).fill('')])}>+ Row</button>
      <button disabled={rows.length<=2||!ri} onClick={()=>{update(rows.filter((_,i)=>i!==ri));focus([1,ci])}}>Delete row {ri+1}</button>
      {g.mode==='table'&&<><button disabled={cols>=12} onClick={()=>update(rows.map(r=>[...r,'']))}>+ Column</button>
      <button disabled={cols<=1} onClick={()=>{update(rows.map(r=>r.filter((_,j)=>j!==ci)));focus([ri,0])}}>Delete column {ci+1}</button></>}
    </div>
    {valid(g)?<div ref={preview} className="desk-preview"/>:<p role="alert">Enter a number in column two for each data row.</p>}
    <button className="desk-primary" disabled={!valid(g)} onClick={()=>apply(g)}>Apply to note</button>
  </>
}
type Hit={from:number;to:number;text:string;fix:string;why:string}
function review(editor:Editor,query:string){
  const hits:Hit[]=[]
  const rules:[RegExp,string,string][]=[
    [/\b([a-z]+)\s+\1\b/gi,'$1','Repeated word'],
    [/\b(I) (?:is|are)\b/g,'I am','Subject and verb'],
    [/\b(he|she|it) (?:are|am)\b/gi,'$1 is','Subject and verb'],
    [/\b(you|we|they) is\b/gi,'$1 are','Subject and verb'],
    [/\b(could|would|should) of\b/gi,'$1 have','Verb phrase'],
    [/\bi\b/g,'I','Capitalization'],[/ +([,.;!?])/g,'$1','Space before punctuation'],
    [/ {2,}/g,' ','Extra spaces']]
  if(query)rules.splice(0,rules.length,[new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'','Match'])
  editor.state.doc.descendants((n,pos,parent)=>{
    if(!n.isText||!n.text||hits.length>=100||(!query&&(parent?.type.name==='codeBlock'||n.marks.some(m=>m.type.name==='code'))))return
    for(const [re,replace,why] of rules){
      for(const m of n.text.matchAll(re)){
        const from=pos+m.index!
        hits.push({from,to:from+m[0].length,text:m[0],fix:m[0].replace(re,replace),why})
        if(hits.length>=100)return
      }
    }
  })
  return hits.sort((a,b)=>a.from-b.from)
}
export function Desk({editor,upload}:{editor:Editor;upload:()=>void}){
  const [menu,open]=useState('')
  const [modal,show]=useState('')
  const [grid,setGrid]=useState<Grid|null>(null)
  const [editing,edit]=useState(false)
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const [spell,toggle]=useState(true)
  const [query,find]=useState('')
  const [replacement,replace]=useState('')
  const [zoom,magnify]=useState(100)
  const bar=useRef<HTMLDivElement>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  function close(){show('');open('');editor.commands.focus()}
  function data(mode:Grid['mode'],current=false){
    const selection=editor.state.selection
    if(current&&selection instanceof NodeSelection&&selection.node.type.name==='deskGrid'){
      setGrid(selection.node.attrs as Grid);edit(true)
    }else{
      setGrid({mode,title:'',ink:'#549e97',rows:mode==='table'?[['','',''],['','',''],['','','']]:[['Label','Value'],['A','12'],['B','20'],['C','16']]})
      edit(false)
    }
    show('Table & chart')
  }
  useEffect(()=>{
    if(modal&&!dialog.current?.open)dialog.current?.showModal()
  },[modal])
  useEffect(()=>{
    const root=editor.view.dom
    const outside=(e:PointerEvent)=>{if(!bar.current?.contains(e.target as Node))open('')}
    const dbl=(e:MouseEvent)=>{
      const target=(e.target as Element).closest('.desk-grid')
      if(!target)return
      editor.state.doc.descendants((node,pos)=>{
        if(node.type.name==='deskGrid'&&editor.view.nodeDOM(pos)===target){editor.commands.setNodeSelection(pos);data('table',true)}
      })
    }
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Enter'&&root.contains(document.activeElement)&&editor.isActive('deskGrid')&&!dialog.current?.open){
        e.preventDefault();e.stopPropagation();data('table',true);return
      }
      if(e.key==='Escape')open('')
      if(dialog.current?.open)return
      if((e.ctrlKey||e.metaKey)&&['p','f'].includes(e.key.toLowerCase())&&root.closest('.rich-editor')?.contains(document.activeElement)){
        e.preventDefault()
        if(e.key.toLowerCase()==='p')void send('print')
        else show('Find & replace')
      }
    }
    document.addEventListener('pointerdown',outside);root.addEventListener('dblclick',dbl);document.addEventListener('keydown',key,true)
    return ()=>{document.removeEventListener('pointerdown',outside);root.removeEventListener('dblclick',dbl);document.removeEventListener('keydown',key,true)}
  },[editor])
  async function send(format:string){
    wait(true);report('')
    try{await output(editor,format)}catch(e){report(e instanceof Error?e.message:'Export failed')}
    finally{wait(false)}
  }
  const chain=()=>editor.chain().focus()
  const actions:Record<string,Array<[string,()=>unknown]>>={
    File:[['Export PDF',()=>send('pdf')],['Print',()=>send('print')],['Download HTML',()=>send('html')],['Download plain text',()=>send('txt')]],
    Edit:[['Undo',()=>chain().undo().run()],['Redo',()=>chain().redo().run()],['Find & replace',()=>show('Find & replace')],['Select all',()=>chain().selectAll().run()]],
    View:[75,90,100,110,125,150].map((z):[string,()=>unknown]=>['Reading size · '+z+'%',()=>{magnify(z);editor.view.dom.style.fontSize=(15*z/100)+'px'}]),
    Insert:[['Table',()=>data('table')],['Bar chart',()=>data('bar')],['Line chart',()=>data('line')],['Edit selected data',()=>{
      if(editor.isActive('deskGrid'))data('table',true);else report('Double-click a table or chart to edit it.')
    }],['Photo or video',upload],['Divider',()=>chain().setHorizontalRule().run()],['Page break',()=>chain().insertContent([{type:'printBreak'},{type:'paragraph'}]).run()]],
    Format:[...leading.map((v):[string,()=>unknown]=>['Line spacing · '+v,()=>chain().updateAttributes('paragraph',{leading:v}).updateAttributes('heading',{leading:v}).run()]),
      ['Reset spacing',()=>chain().updateAttributes('paragraph',{leading:null}).updateAttributes('heading',{leading:null}).run()],
      ['Clear formatting',()=>chain().unsetAllMarks().clearNodes().run()]],
    Tools:[[spell?'Disable spellcheck':'Enable spellcheck',()=>{editor.view.dom.spellcheck=!spell;toggle(!spell)}],['English writing check',()=>show('English writing check')],['Word count',()=>show('Word count')]]
  }
  const searching=modal==='Find & replace'
  const hits=(searching&&query)||modal==='English writing check'?review(editor,searching?query:''):[]
  const text=modal==='Word count'?editor.getText():''
  function apply(h:Hit,value:string){
    const {state,view}=editor
    if(state.doc.textBetween(h.from,h.to)!==h.text)return
    const clean=value.replace(/\0/g,'')
    const marks=state.doc.resolve(h.from).nodeAfter?.marks
    const tr=clean?state.tr.replaceWith(h.from,h.to,state.schema.text(clean,marks)):state.tr.delete(h.from,h.to)
    view.dispatch(tr.scrollIntoView());close()
  }
  return <div className="desk-top" ref={bar}>
    <div className="desk-line">
      {Object.keys(actions).map(name=><button key={name} aria-expanded={menu===name} onMouseDown={e=>e.preventDefault()} onClick={()=>{report('');open(menu===name?'':name)}}>{name}{name==='View'&&<><small>{zoom}%</small><ChevronDown/></>}</button>)}
      <div className="desk-short">
        <button disabled={busy} title="Export PDF" aria-label="Export PDF" onClick={()=>void send('pdf')}><Printer/></button>
        <button title="Table" aria-label="Insert table" onClick={()=>data('table')}><Table2/></button>
        <button title="Chart" aria-label="Insert chart" onClick={()=>data('bar')}><ChartColumn/></button>
        <button title="English writing check" aria-label="English writing check" onClick={()=>show('English writing check')}><SpellCheck/></button>
      </div>
    </div>
    {menu&&<div className="desk-pop" style={{left:'min('+Object.keys(actions).indexOf(menu)*44+'px, max(0px, 100% - 218px))'}}>
      {actions[menu]?.map(([label,run])=><button key={label} disabled={busy} onMouseDown={e=>e.preventDefault()} onClick={()=>{open('');run()}}>{label}</button>)}
    </div>}
    {(busy||error)&&<div role="status">{busy?'Preparing document…':error}<button aria-label="Dismiss" onClick={()=>report('')}><X/></button></div>}
    {modal&&createPortal(<dialog ref={dialog} aria-label={modal} className="desk-modal" onCancel={close}>
      <header><strong>{modal}</strong><button aria-label="Close" onClick={close}><X size={16}/></button></header>
      {modal==='Table & chart'&&grid&&<GridForm initial={grid} apply={g=>{
        if(new Blob([JSON.stringify(editor.getJSON()),JSON.stringify(g)]).size>990000){window.alert('This change may exceed the note size limit. Split the note first.');return}
        if(editing)chain().updateAttributes('deskGrid',g).run()
        else chain().insertContent([{type:'deskGrid',attrs:g},{type:'paragraph'}]).run()
        close()
      }}/>}
      {modal==='Word count'&&<p>{text.match(/\S+/g)?.length??0} words · {Array.from(text).length} characters in the note body</p>}
      {searching&&<div className="desk-fields"><input aria-label="Find" placeholder="Find" value={query} onChange={e=>find(e.target.value)}/><input aria-label="Replacement" placeholder="Replace with" value={replacement} onChange={e=>replace(e.target.value)}/></div>}
      {modal==='English writing check'&&<p>Local checks for repeated words, spacing and common English grammar slips. Right-click underlined spelling errors for browser suggestions.</p>}
      {(searching||modal==='English writing check')&&<>
        <p>{hits.length===100?'First 100':hits.length} matches in text runs</p>
        {hits.map((h,i)=><div className="desk-hit" key={i}><div><small>{h.why}</small><br/>{editor.state.doc.textBetween(Math.max(0,h.from-24),h.from,' ')}<mark>{h.text}</mark>{editor.state.doc.textBetween(h.to,Math.min(editor.state.doc.content.size,h.to+24),' ')}</div>
          <button onClick={()=>{close();chain().setTextSelection({from:h.from,to:h.to}).scrollIntoView().run()}}>Show</button>
          <button onClick={()=>apply(h,searching?replacement:h.fix)}>{searching?(replacement?'Replace':'Delete'):'Use “'+h.fix+'”'}</button></div>)}
      </>}
    </dialog>,document.body)}
  </div>
}
