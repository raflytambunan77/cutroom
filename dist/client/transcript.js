function fillerPreference(){
 try{return localStorage.getItem('cutroom:cutFillers')!=='off'}catch{return true}
}
function linkFillers(input){
 input.checked=fillerPreference()
 input.onchange=()=>{
  try{localStorage.setItem('cutroom:cutFillers',input.checked?'on':'off')}catch{}
  for(const id of ['importFillers','dropFillers'])if($(id))$(id).checked=input.checked
 }
}
function importStrip(parent){
 const bar=el('div',null,'importStrip')
 bar.innerHTML='<button type="button" id="choose">＋ Drop a video here or browse</button><label title="Applies to new transcripts. Ambiguous words stay yellow for review."><input type="checkbox" id="dropFillers"> Cut filler words on import</label>'
 parent.append(bar)
 linkFillers($('dropFillers'))
 $('choose').onclick=newVideo
 bar.ondragover=e=>{
  if(!e.dataTransfer.types.includes('Files'))return
  e.preventDefault();e.dataTransfer.dropEffect='copy';bar.classList.add('ready')
 }
 bar.ondragleave=e=>{if(!bar.contains(e.relatedTarget))bar.classList.remove('ready')}
 bar.ondrop=e=>{
  e.preventDefault();bar.classList.remove('ready')
  const [f]=e.dataTransfer.files
  if(busy||!f)return
  if(e.dataTransfer.files.length!==1||!(/^video\//.test(f.type)||/\.(mov|mp4|webm|mkv|m4v|avi)$/i.test(f.name)))return msg('Drop one video file at a time.',true)
  task(()=>importFootage(f))
 }
}
async function importFootage(f){
 wait('Preparing browser import · '+f.name)
 const created=await request('upload/new/'+f.name.split('.').pop().toLowerCase(),null,f)
 if(!created?.id)return
 await init(created.id,1)
 await automaticDraft()
}
function fixSpelling(range,mutate){
 const dialog=sheet('Fix spelling','<p>Correct each word in place. Timing and cuts stay the same.</p><form><div class="spellFields"></div><div class="row"><button type="button">Cancel</button><button class="primary push">Save corrections</button></div></form>')
 const form=dialog.querySelector('form'),list=form.firstElementChild
 const fields=p.words.slice(range.i,range.j+1).map((word,n)=>{
  const label=el('label',time(word.a/30)+' · '+word.t),input=el('input')
  input.value=word.t;input.required=true;input.spellcheck=true;input.pattern='.*\\S.*'
  input.setAttribute('aria-label','Word '+(range.i+n+1))
  label.append(input);list.append(label);return input
 })
 form.querySelector('button').onclick=()=>dialog.close()
 form.onsubmit=e=>{
  e.preventDefault()
  const text=fields.map(f=>f.value.trim().replace(/\s+/g,' '))
  dialog.close()
  if(text.some((t,k)=>t!==p.words[range.i+k].t))mutate(d=>text.forEach((t,k)=>d.words[range.i+k].t=t))
 }
 fields[0].focus();fields[0].select()
}
// Use the text nodes, excluding the separator and the next word at offset zero.
function transcriptSelection(root,e){
 const r=getSelection()
 if(!r.isCollapsed&&r.rangeCount){
  const range=r.getRangeAt(0)
  if(root.contains(range.startContainer)||root.contains(range.endContainer)){
   const hits=[...root.querySelectorAll('span[data-i]')].filter(node=>{
    const t=node.firstChild
    return t?.nodeType===3&&t.length&&range.intersectsNode(t)&&
     !(range.startContainer===t&&range.startOffset===t.length)&&
     !(range.endContainer===t&&range.endOffset===0)
   })
   if(hits.length)return [+hits[0].dataset.i,+hits.at(-1).dataset.i]
  }
 }
 const word=e.target.closest('span[data-i]')
 if(word)return [+word.dataset.i,+word.dataset.i]
 return []
}
function transcriptCaret(root,index,painted=false){
 root.hideReview?.()
 sel=null
 $('selection').hidden=true;$('web').hidden=true
 if(!painted){highlightNav();paint()}
 root.boundary=Math.max(0,Math.min(p.words.length,index))
 const atEnd=root.boundary===p.words.length
 const node=$('w'+(atEnd?root.boundary-1:root.boundary))
 node?.classList.add(atEnd?'afterWord':'beforeWord')
 root.focus({preventScroll:true})
}
function nearestBoundary(root,e){
 // Line-height and wrapping leave blank areas above and below the glyphs.
 let best=Infinity,index
 for(const node of root.querySelectorAll('span[data-i]')){
  for(const r of node.getClientRects()){
   const dy=Math.max(0,r.top-e.clientY,e.clientY-r.bottom)
   const dx=Math.max(0,r.left-e.clientX,e.clientX-r.right)
   const distance=dy*100000+dx
   if(distance<best){best=distance;index=+node.dataset.i+(e.clientX>(r.left+r.right)/2?1:0)}
  }
 }
 return index
}
function transcriptKeys(mutate){
 const root=$('script')
 root.tabIndex=0
 const workspace=$('workspace')
 workspace.addEventListener('pointerdown',e=>{
  if(e.button||e.shiftKey||e.target!==workspace)return
  const bounds=root.getBoundingClientRect()
  if(e.clientY<bounds.top-8||e.clientY>bounds.bottom+8)return
  root.blankStart={boundary:nearestBoundary(root,e),x:e.clientX,y:e.clientY}
  document.addEventListener('mouseup',up=>{
   if(root.isConnected&&root.blankStart&&!root.contains(up.target))root.onmouseup(up)
  },{once:true})
 })
 root.setAttribute('aria-keyshortcuts','Delete Backspace')
 root.handleDelete=e=>{
  if(busy||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
     e.target.isContentEditable||e.target.closest('input,textarea,select,video,[role="textbox"],.rangeGrip')||
     document.querySelector('dialog[open]')||root.adjust)return
  const backward=e.key==='Backspace'||e.code==='Backspace'
  if(!backward&&e.key!=='Delete'&&e.code!=='Delete')return
  if(!sel&&root.boundary==null&&!e.target.matches('#script span[data-i]'))return
  e.preventDefault()
  if(e.repeat)return
  let range=sel
  const focus=e.target.closest('#script span[data-i]')?.dataset.i
  if(focus!=null)range={i:+focus,j:+focus}
  if(!range){
   if(root.boundary==null)return
   const step=backward?-1:1
   let i=root.boundary+(step<0?-1:0)
   while(p.words[i]?.cut)i+=step
   if(!p.words[i])return
   range={i,j:i}
  }
  const {i,j}=range
  if(!p.words.some((w,k)=>!w.cut&&(k<i||k>j)))return msg('Leave at least one spoken word.',true)
  const id=p.id
  mutate(d=>{
   for(let k=i;k<=j;k++){
    const w=d.words[k];if(w.auto)undoSpeech(w)
    w.cut=true;w.flag=false;w.kept=false
   }
  }).then(()=>{
   if(id===p.id&&page===1&&!sel)transcriptCaret($('script'),backward?i:j+1,true)
  })
 }
}
document.addEventListener('keydown',e=>{if(page===1)$('script')?.handleDelete?.(e)})

// Keep one saved scene while previewing a different word range.
function highlightHandles(root,scene){
 if(!scene)return
 for(const side of ['i','j']){
  const node=$('w'+sel[side]),start=side==='i'
  const grip=el('button',null,'rangeGrip '+(start?'startGrip':'endGrip'))
  grip.type='button'
  grip.title='Drag highlight '+(start?'start':'end')+' or use arrow keys'
  grip.setAttribute('aria-label',grip.title)
  grip.dataset.edge=side
  grip.onpointerdown=e=>beginResize(e,root,scene,side)
  grip.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key)||busy)return
   e.preventDefault();e.stopPropagation()
   const dir=e.key==='ArrowLeft'?-1:1
   let n=scene[side]+dir
   while(p.words[n]?.cut)n+=dir
   const next=resizeLimit(scene,side,n)
   if(next!==scene[side])commitHighlight(scene,{i:scene.i,j:scene.j,[side]:next},side)
  }
  node.classList.add('gripWord');node.append(grip)
 }
}
function resizeLimit(scene,side,n){
 const start=side==='i',k=p.scenes.indexOf(scene)
 const lo=start?(p.scenes[k-1]?.j??-1)+1:scene.i
 const hi=start?scene.j:(p.scenes[k+1]?.i??p.words.length)-1
 n=Math.min(hi,Math.max(lo,n))
 while(n!==scene[side]&&p.words[n].cut)n+=Math.sign(scene[side]-n)
 return n
}
function commitHighlight(scene,next,focus){
 const from={i:scene.i,j:scene.j}
 const note=sel?.i===scene.i&&sel?.j===scene.j?$('note').value:scene.note||''
 return task(async()=>{
  sel=next
  try{
   await save('resize-highlight',{from,...next,note})
  }catch(err){
   sel=from;paint();activeRange();$('note').value=note
   throw err
  }
  if(focus)document.querySelector('.rangeGrip[data-edge="'+focus+'"]')?.focus({preventScroll:true})
  else $('script').focus({preventScroll:true})
 })
}
function beginResize(e,root,scene,side){
 e.stopPropagation();e.preventDefault()
 if(busy||!e.isPrimary||e.button!==0||root.adjust)return
 const id=e.pointerId,original=sel,area=$('workspace'),dock=$('highlightDock')
 const rect=$('w'+scene[side]).getBoundingClientRect()
 const shift=(rect.top+rect.bottom)/2-e.clientY
 let x=e.clientX,y=e.clientY,moved=false,raf=0
 const controller=new AbortController(),opts={signal:controller.signal}
 root.adjust={scene}
 root.hideReview?.();getSelection().removeAllRanges();$('player').pause()
 root.setPointerCapture(id)
 root.classList.add('resizing')
 const quote=$('quote'),height=quote.getBoundingClientRect().height
 quote.style.height=height+'px';quote.style.overflow='hidden'
 function update(){
  raf=0
  if(!root.isConnected||page!==1||!p.scenes.includes(scene))return finish(false)
  const box=area.getBoundingClientRect(),top=Math.max(0,box.top,dock.getBoundingClientRect().bottom),bottom=Math.min(innerHeight,box.bottom)
  const pointY=Math.max(top+2,Math.min(y+shift,bottom-2))
  const pointX=Math.max(box.left+6,Math.min(x,box.right-6))
  const node=document.elementFromPoint(pointX,pointY)?.closest('#script span[data-i]')
  const hit=node?Number(node.dataset.i):nearestBoundary(root,{clientX:pointX,clientY:pointY})
  if(hit!=null){
   const n=resizeLimit(scene,side,hit)
   if(sel[side]!==n){
    sel={i:scene.i,j:scene.j,[side]:n}
    paint()
    quote.textContent=words(sel.i,sel.j)
    if(side==='j')quote.scrollTop=quote.scrollHeight
    rangeTimestamp()
   }
  }
  const scroll=y<top+12?-9:y>bottom-12?9:0
  if(scroll){
   const before=area.scrollTop
   area.scrollTop+=scroll
   if(before!==area.scrollTop)raf=requestAnimationFrame(update)
  }
 }
 function finish(apply){
  controller.abort();cancelAnimationFrame(raf)
  if(root.hasPointerCapture(id))root.releasePointerCapture(id)
  root.classList.remove('resizing');delete root.adjust
  quote.style.height='';quote.style.overflow=''
  if(!root.isConnected||page!==1||!p.scenes.includes(scene))return
  const next=sel
  sel=original
  if(apply&&!busy&&(next.i!==scene.i||next.j!==scene.j))return commitHighlight(scene,next)
  paint();quote.textContent=words(sel.i,sel.j);rangeTimestamp()
 }
 root.addEventListener('pointermove',ev=>{
  if(ev.pointerId!==id)return
  x=ev.clientX;y=ev.clientY
  if(!moved&&Math.hypot(x-e.clientX,y-e.clientY)<4)return
  moved=true
  if(!raf)raf=requestAnimationFrame(update)
 },opts)
 root.addEventListener('pointerup',ev=>{
  if(ev.pointerId!==id)return
  if(moved){cancelAnimationFrame(raf);x=ev.clientX;y=ev.clientY;update()}
  if(root.adjust)finish(true)
 },opts)
 for(const type of ['pointercancel','lostpointercapture'])root.addEventListener(type,ev=>{if(ev.pointerId===id)finish(false)},opts)
 window.addEventListener('blur',()=>finish(false),opts)
 window.addEventListener('keydown',ev=>{
  if(ev.key==='Escape'){ev.preventDefault();finish(false)}
  else if(['Delete','Backspace'].includes(ev.key))ev.preventDefault()
 },{...opts,capture:true})
}

let redoEdits=[]
const sceneOperations=new Set(['scene','resize-highlight','asset','detach','remove','auto-highlights','restore-highlights','framing'])
function resetEditHistory(){
 undo.length=redoEdits.length=0
 updateEditButtons()
}
function updateEditButtons(){
 if(page!==1)return
 if($('undo'))$('undo').disabled=!undo.length
 if($('redo'))$('redo').disabled=!redoEdits.length
}
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey))return
 const key=e.key.toLowerCase()
 if(!['y','z'].includes(key)||page!==1||!$('script')||document.querySelector('dialog[open]'))return
 if(e.target.isContentEditable||e.target.closest('input,textarea,select,[role="textbox"]'))return
 e.preventDefault()
 if(!e.repeat)stepHistory(key==='y'||e.shiftKey)
})

// An entry stores the fields changed by one action. Move across the stacks
// in memory so a jump renders and commits just the destination.
function historyMove(state,entry){
 const {historyAt,...fields}=entry
 const inverse={historyAt}
 for(const key of Object.keys(fields))inverse[key]=state[key]
 if(fields.renders){
  fields.renders=(state.renders||[]).map(record=>{
   const old=entry.renders.find(r=>r.name===record.name)
   return old?{...record,script:old.script}:record
  })
 }
 return {next:{...state,...fields,comments:state.comments},inverse}
}
function historyDescription(a,b,entry){
 const clip=t=>String(t||'').trim().slice(0,85)
 const phrase=(x,i,j)=>clip(x.words.slice(i,j+1).filter(w=>!w.cut).map(w=>w.t).join(' '))
 if(entry.words){
  if(a.words.length!==b.words.length)return ['Revised transcript',a.words.length+' → '+b.words.length+' words']
  const spelling=[],cuts=[],restores=[],flags=[]
  b.words.forEach((w,k)=>{
   const old=a.words[k]
   if(old.t!==w.t)spelling.push(k)
   if(!!old.cut!==!!w.cut)(w.cut?cuts:restores).push(k)
   if(old.flag!==w.flag)flags.push(k)
  })
  if(spelling.length){
   const k=spelling[0]
   return ['Corrected spelling',clip(a.words[k].t)+' → '+clip(b.words[k].t)+(spelling.length>1?' · +'+(spelling.length-1)+' more':'')]
  }
  if(cuts.length||restores.length){
   const count=(n,verb)=>n?verb+' '+n+(n===1?' word':' words'):''
   const ids=cuts.length?cuts:restores
   return [[count(cuts.length,'Cut'),count(restores.length,'Restored')].filter(Boolean).join(' · '),clip(ids.slice(0,12).map(i=>b.words[i].t).join(' '))]
  }
  if(a.gaps!==b.gaps)return [b.gaps?'Shortened pauses':'Restored pauses',b.gaps?'Bulk gap cleanup':'Original timing']
  if(flags.length)return ['Reviewed flagged words',clip(flags.map(i=>b.words[i].t).join(' '))]
  return ['Adjusted gaps or speech timing',a.gapTargetFrames!==b.gapTargetFrames&&b.gapTargetFrames!=null?'Keep '+(b.gapTargetFrames/30).toFixed(2)+'s':'Transcript timing']
 }
 const n=b.scenes.length-a.scenes.length
 const k=Math.max(0,Array.from({length:Math.max(a.scenes.length,b.scenes.length)},(_,i)=>i).find(i=>JSON.stringify(a.scenes[i])!==JSON.stringify(b.scenes[i]))??0)
 const old=a.scenes[k],next=b.scenes[k],s=n<0?old:next
 if(!s)return ['Changed highlights','Scene library']
 const detail=phrase(n<0?a:b,s.i,s.j)
 if(Math.abs(n)>1)return ['Updated highlights',b.scenes.length+' highlights']
 if(n)return [(n>0?'Added':'Removed')+' highlight '+(k+1),detail]
 if(old.i!==next.i||old.j!==next.j)return ['Resized highlight '+(k+1),detail]
 if(old.layers?.visual?.file!==next.layers?.visual?.file&&next.layers?.visual?.file)return ['Updated visual '+(k+1),sceneTitle(next)+' · '+detail]
 if(old.note!==next.note&&sceneTitle(old)===sceneTitle(next))return ['Updated scene note',clip(next.note)||detail]
 return ['Changed highlight '+(k+1),sceneTitle(s)+' · '+detail]
}
const historyLabels={'accept-review':'Applied review edits',checkpoint:'Applied restore point',music:'Updated music',color:'Changed color',subtitles:'Changed subtitles',reviewMix:'Updated mix',shots:'Changed framing',framing:'Reframed visual'}
const editFields=['words','scenes','previousHighlights','joinPlan','gaps','gapTargetFrames','gapKeeps','gapOffsets','gapRestores','music','track','volume','fades','musicRange','loopSeconds','duck','shots','color','subtitles','done']
let historyOrigin={}
function recordEdit(){return {record:true}}
function editDelta(a,b,op,at,legacy=false){
 const left={},right={},tokens=[]
 for(const field of editFields){
  const from=a[field],to=b[field]
  if(from===to)continue
  if(field==='words'&&from.length===to.length){
   for(let i=0;i<from.length;i++)if(from[i]!==to[i]&&JSON.stringify(from[i])!==JSON.stringify(to[i]))tokens.push([i,from[i],to[i]])
  }else if(JSON.stringify(from)!==JSON.stringify(to)){
   left[field]=from;right[field]=to
  }
 }
 const [title,detail]=historyLabels[op]?[historyLabels[op],op==='music'?b.track||'No soundtrack':'']:
  historyDescription(a,b,{words:tokens.length||left.words||!left.scenes&&op==='edit'})
 return {left,right,tokens,title,detail,at,legacy}
}
function restoreEditHistory(history){
 historyOrigin={format:2,origin:history?.origin||'Earliest saved point',started:history?.started}
 if(history?.format===2){
  undo=history.undo;redoEdits=history.redo
 }else{
  // Older projects use inverse snapshots. Convert only what was actually saved.
  function migrate(stack,forward){
   let state={...p,...payload()}
   const entries=[]
   for(const entry of (stack||[]).slice().reverse()){
    const {next}=historyMove(state,entry)
    entries.push(editDelta(forward?state:next,forward?next:state,entry.words?'edit':'scene',entry.historyAt,true))
    state=next
   }
   return entries.reverse()
  }
  undo=migrate(history?.undo,false);redoEdits=migrate(history?.redo,true)
 }
 updateEditButtons()
}
function walkEdits(index){
 const stacks={...historyOrigin,undo:undo.slice(),redo:redoEdits.slice()}
 const forward=index>undo.length,source=forward?stacks.redo:stacks.undo,dest=forward?stacks.undo:stacks.redo
 const fields={}
 let legacy=false
 while(stacks.undo.length!==index){
  const entry=source.pop()
  legacy||=entry.legacy
  const patch=forward?entry.right:entry.left
  Object.assign(fields,patch)
  if(patch.words)fields.words=patch.words.slice()
  if(entry.tokens.length){
   fields.words??=p.words.slice()
   for(const token of entry.tokens)fields.words[token[0]]=token[forward?2:1]
  }
  dest.push(entry)
 }
 return {fields,stacks,legacy}
}
function captureProjectEdit(history,a,b,op){
 const at=Date.now()
 let past=undo.slice()
 if(redoEdits.length){
  // Keep the abandoned path, then append a return to the chosen point.
  const latest=walkEdits(undo.length+redoEdits.length)
  past=latest.stacks.undo
  const back=editDelta({...a,...latest.fields},a,'edit',at,latest.legacy)
  back.title='Returned to point '+undo.length;back.detail='New edit path'
  past.push(back)
 }
 past.push(editDelta(a,b,op,at))
 delete history.record
 Object.assign(history,historyOrigin,{undo:past,redo:[]})
}
function stepHistory(forward){
 return jumpHistory(undo.length+(forward?1:-1),forward?'Edit redone':'Edit undone')
}
function jumpHistory(index,message){
 if(page!==1||busy||$('script')?.adjust||!Number.isInteger(index)||index<0||
    index>undo.length+redoEdits.length||index===undo.length)return
 return task(async()=>{
  const {fields,stacks,legacy}=walkEdits(index)
  await save('history-jump',{fields:structuredClone(fields),legacy},true,stacks)
  msg(message||'Restored history point '+index)
 })
}
function showEditHistory(){
 if(busy||$('script')?.adjust)return
 $('player')?.pause();$('script')?.hideReview?.()
 const current=undo.length,total=current+redoEdits.length
 const d=sheet('Edit history','<div class="historySummary"></div><div class="historyJump"><button id="oldestEdit">First</button><button id="currentEdit">Current</button><button id="latestEdit">Latest</button><form><input type="number" aria-label="History point" required min="0" step="1"><button>Go</button></form></div><div class="historyList"></div><div class="row"><button id="olderEdits">Older</button><button id="newerEdits">Newer</button><button class="closeHistory push">Done</button></div>')
 d.classList.add('historyDialog')
 const list=d.querySelector('.historyList'),summary=d.querySelector('.historySummary'),input=d.querySelector('input')
 input.max=total;input.value=current
 function jump(i){if(i!==current){d.close();jumpHistory(i)}else draw(i)}
 const batch=50
 function draw(point){
  const start=Math.floor(point/batch)*batch,end=Math.min(total,start+batch-1)
  summary.textContent='Point '+current+' of '+total+' · Showing '+start+'–'+end+'. Choose a point to restore it. Later edits stay in History.'
  list.replaceChildren()
  for(let i=end;i>=start;i--){
   const entry=i===0?{title:historyOrigin.origin,detail:historyOrigin.started?'Original saved state':'Earlier edits were not recorded',at:historyOrigin.started}:i<=current?undo[i-1]:redoEdits[total-i]
   const row=el('button',null,'historyPoint')
   row.dataset.point=i
   const body=el('span'),meta=el('small')
   body.append(el('strong',entry.title),el('small',entry.detail))
   if(i===current){row.setAttribute('aria-current','step');row.disabled=true;meta.append(el('b','Current'))}
   if(entry.at)meta.append(el('span',new Date(entry.at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})))
   row.append(el('span',String(i).padStart(2,'0')),body,meta)
   row.onclick=()=>jump(i);list.append(row)
  }
  $('olderEdits').disabled=!start;$('newerEdits').disabled=end===total
  $('olderEdits').onclick=()=>draw(start-1)
  $('newerEdits').onclick=()=>draw(Math.min(total,end+batch))
  const active=list.querySelector('[data-point="'+point+'"]')
  list.scrollTop=Math.max(0,active.offsetTop-(list.clientHeight-active.offsetHeight)/2)
 }
 $('oldestEdit').onclick=()=>jump(0)
 $('latestEdit').onclick=()=>jump(total)
 $('currentEdit').onclick=()=>draw(current)
 d.querySelector('form').onsubmit=e=>{e.preventDefault();jump(input.valueAsNumber)}
 d.querySelector('.closeHistory').onclick=()=>d.close()
 draw(current)
}
