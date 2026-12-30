// Proposal ranges are on the selected review. Word indices remain tied to the source.
function proposals(state){
 const groups=[]
 for(const [i,w] of state.words.entries()){
 if(w.cut!==!!w.baseCut){
 const kind=w.cut?'Cut':'Restore',edit=w.cutEdit,last=groups.at(-1)
 if(last?.kind===kind&&last.id===edit?.id&&last.end===i-1){last.items.push([i,'cut']);last.end=i}
 else groups.push({kind,id:edit?.id,author:edit?.name,start:i,end:i,items:[[i,'cut']]})
 }
 }
 for(const [i,w] of state.words.entries())if(w.t!==(w.baseText??w.original))groups.push({kind:'Correction',author:w.tEdit?.name,start:i,end:i,items:[[i,'t']]})
 return groups.sort((a,b)=>a.start-b.start)
}
function decisionPlan(record,state,items=[]){
 const script=record.script,base={...(record.decisions||{})},changes=[],selected=new Set(items.map(([i,f])=>i+':'+f))
 if(!script)return {changes,base,error:'This review needs a timed script. Create a new draft.'}
 for(const [i,w] of state.words.entries()){
 const old=base[i]||{t:w.original,cut:false}
 const next={cut:selected.has(i+':cut')?w.cut:!!w.baseCut,t:selected.has(i+':t')?w.t:(w.baseText??w.original)}
 if(next.t===old.t&&next.cut===old.cut)continue
 if(script[i]?.retimed)return {changes,base,error:'The timing of this phrase changed. Edit the current transcript manually or request feedback on a new draft.'}
 const k=script[i]?.index,word=p.words[k]
 if(!word||next.t!==old.t&&word.t!==old.t&&word.t!==next.t)return {changes,base,error:'Conflicting text near “'+w.original+'”. Check this word on Page 1 before applying.'}
 const patch={}
 if(next.cut!==old.cut)Object.assign(patch,{cut:next.cut,flag:false,kept:!next.cut})
 if(next.t!==old.t)Object.assign(patch,{t:next.t,flag:false})
 changes.push({k,patch});base[i]=next
 }
 if(changes.length){
 const words=structuredClone(p.words)
 for(const {k,patch} of changes)Object.assign(words[k],patch)
 if(words.every(w=>w.cut))return {changes,base,error:'Keep some speech in the timeline.'}
 return {changes,base,words}
 }
 return {changes,base}
}
function markLatest(){
 if($('xmlReview'))$('xmlReview').disabled=true
 if($('versions')&&![...$('versions').options].some(o=>o.value==='current'))$('versions').add(new Option('Current edit','current'),0)
 if($('latestCut'))$('latestCut').hidden=false
 msg('Timeline updated. Shared video stays on its original version.')
}
function reviewDecisions(record,initial,refresh){
 let state=initial
 const id='cutroom-link:'+p.id+':'+record.name
 const data=JSON.parse(localStorage.getItem(id))
 if(!data)return
 const video=$('player');video.pause()
 const d=sheet('Review changes','<p id="decisionStatus" role="status"></p><div class="row"><button class="primary" id="acceptAll">Accept all</button><button id="closeDecisions">Done</button></div><div id="suggestions"></div>')
 d.classList.add('decisions')
 const list=$('suggestions'),info=$('decisionStatus'),all=$('acceptAll')
 $('closeDecisions').onclick=()=>d.close()
 let working=false
 d.oncancel=e=>{if(working)e.preventDefault()}
 function draw(note=''){
 const edits=proposals(state),plan=decisionPlan(record,state)
 list.replaceChildren()
 all.hidden=!edits.length
 all.textContent='Accept all ('+edits.length+')'
 all.onclick=()=>run(edits,'accept')
 info.textContent=note||'Accept to update your timeline. Reject to remove the suggestion. The shared video remains unchanged.'
 if(plan.error||plan.changes.length){
 const retry=el('button','Sync accepted edits')
 retry.onclick=()=>run([],'sync')
 list.append(el('p',plan.error||'Some accepted changes still need to be applied to this browser.'),retry)
 }
 for(const e of edits){
 const row=el('article'),w=state.words[e.start],seek=el('button',time(w.a)+'.'+Math.floor(w.a*10)%10),accept=el('button','Accept','acceptOne'),reject=el('button','Reject','rejectOne')
 const text=e.kind==='Correction'?(w.baseText??w.original)+' → '+w.t:state.words.slice(e.start,e.end+1).map(w=>w.t).join(' ')
 const actions=el('div',null,'row')
 const context=el('div',null,'contextLine')
 const excerpt=state.words.slice(Math.max(0,e.start-4),e.start).map(w=>w.t).join(' ')
 const tail=state.words.slice(e.end+1,e.end+5).map(w=>w.t).join(' ')
 context.append(document.createTextNode(excerpt+' '),el('mark',text),document.createTextNode(' '+tail))
 seek.title='Jump to the original review'
 seek.onclick=()=>{d.close();video.currentTime=w.a}
 accept.onclick=()=>run([e],'accept')
 reject.onclick=()=>run([e],'reject')
 actions.append(accept,reject)
 if(e.kind!=='Cut'){
 const b=el('button','Add B-roll')
 b.onclick=()=>{d.close();reviewBroll(record,e.start,e.end)}
 actions.append(b)
 }
 row.append(seek,el('strong',' '+e.kind+' · '+(e.author||'Reviewer')),context,actions)
 list.append(row)
 }
 if(!edits.length&&!plan.changes.length&&!plan.error)list.append(el('p','No pending suggestions.'))
 }
 async function run(edits,choice){
 if(working||busy)return
 const items=edits.flatMap(e=>e.items)
 working=busy=true
 d.querySelectorAll('button').forEach(b=>b.disabled=true)
 info.textContent='Saving decision…'
 let note
 try{
 if(choice==='accept'){
 const first=decisionPlan(record,state,items)
 if(first.error)throw Error(first.error)
 }
 if(choice!=='sync'){
 state=await reviewAPI(data.key+'/decide',{rev:state.rev,choice,items},data.owner)
 refresh(state)
 }
 if(choice!=='reject'){
 const plan=decisionPlan(record,state)
 if(plan.error)throw Error(plan.error)
 if(plan.words){
 if(!checkpoints.has(p.id))checkpoints.set(p.id,checkpoint(p))
 await save('accept-review',{version:record.name,words:plan.words,base:plan.base},false)
 record.decisions=plan.base
 markLatest()
 refresh(state)
 }
 }
 note=choice==='reject'?'Rejected. Your timeline is unchanged.':'Accepted changes applied to your timeline.'
 }catch(e){
 note=e.message
 try{state=await reviewAPI(data.key);refresh(state)}catch{}
 }finally{
 working=busy=false;wait('')
 d.querySelectorAll('button').forEach(b=>b.disabled=false)
 draw(note)
 }
 }
 draw()
}
let reviewReturn=null
function returnToReview(){
 const back=reviewReturn
 reviewReturn=null
 go(4)
 if(!back||p.id!==back.project||page!==4)return
 if(back.version&&files.has(back.version+'.mp4')&&!$('player')?.timeline){
 $('versions').value=back.version
 $('versions').onchange()
 $('player').currentTime=back.at
 }else if($('player')?.timeline)seekSource(back.source)
}
function reviewBroll(record,a,b,comment='',asset){
 const script=record.script
 if(!script?.[a]||busy)return
 const v=$('player')
 v.pause()
 const origin={project:p.id,version:record.pending?'':record.name,at:script[a].a,source:p.words[script[a].index].a/30}
 const d=sheet('Add B-roll','<p id="shotQuote"></p><div class="row"><label>First word <select id="firstShot"></select></label><label>Last word <select id="lastShot"></select></label></div><p id="shotMessage"></p><textarea id="shotDirection" placeholder="Scene direction"></textarea><div class="row"><button class="primary" id="uploadShot">Upload visual</button><button id="stockShot">Storyblocks</button><button id="webShot">Commons search</button><button id="cancelShot">Cancel</button></div>')
 const first=$('firstShot'),last=$('lastShot'),info=$('shotMessage'),note=$('shotDirection')
 note.value=comment
 for(const [i,w] of script.entries()){
 const t=p.words[w.index]
 if(!t||t.cut)continue
 for(const s of [first,last])s.add(new Option(time(w.a)+' · '+t.t,i))
 }
 if(!first.options.length){d.close();return msg('No kept words here.')}
 const options=[...first.options].map(o=>+o.value)
 first.value=options.find(i=>i>=a)??options.at(-1)
 const single=a===b&&!asset
 if(single)b=options.filter(i=>i>=a&&script[i].b<=script[a].a+3).at(-1)??a
 last.value=options.filter(i=>i<=b&&i>=+first.value).at(-1)??first.value
 const match=p.scenes.find(s=>s.i<=script[+first.value].index&&s.j>=script[+first.value].index)
 if(match){
 const align=el('button','Use existing highlight')
 align.onclick=()=>{
 const inside=options.filter(i=>script[i].index>=match.i&&script[i].index<=match.j),firstMatch=inside[0],lastMatch=inside.at(-1)
 if(firstMatch==null||lastMatch==null){info.textContent='One of the boundaries was cut. Adjust this highlight on Page 1.';return}
 first.value=firstMatch;last.value=lastMatch;update()
 }
 info.before(align)
 if(single)align.onclick()
 }
 function selection(){
 const i=script[+first.value].index,j=script[+last.value].index
 const hits=p.scenes.filter(s=>s.i<=j&&s.j>=i)
 const existing=hits.length===1&&hits[0].i<=i&&hits[0].j>=j&&!words(hits[0].i,i-1)&&!words(j+1,hits[0].j)?hits[0]:null
 if(existing)return {i:existing.i,j:existing.j,existing,overlap:false}
 return {i,j,existing,overlap:hits.length&&!existing}
 }
 function update(){
 const {i,j,existing,overlap}=selection()
 $('shotQuote').textContent=i<=j?words(i,j):''
 info.textContent=i>j?'Choose a later end word.':overlap?'This overlaps a highlight. Adjust the range or select its exact boundaries.':existing?'This updates the existing highlight. Typography stays in place.':'The visual will cover these kept words.'
 if(i<=j&&!overlap)info.textContent=(script[+last.value].b-script[+first.value].a).toFixed(2)+'s · '+info.textContent
 for(const id of ['stockShot','webShot','uploadShot'])$(id).disabled=i>j||!!overlap
 }
 first.onchange=last.onchange=update
 update()
 $('cancelShot').onclick=()=>d.close()
 function choose(kind,file){
 const {i,j,existing,overlap}=selection()
 if(overlap||j<i)return
 if(existing&&sceneLayers(existing).visual&&!confirm('Replace the visual on this highlight?'))return
 origin.at=script[+first.value].a+.01;origin.source=p.words[script[+first.value].index].a/30+.01
 d.close()
 task(async()=>{
 const key=file?await upload(file):''
 await save('scene',{i,j,file:key,kind,reviewRoll:true,note:note.value||existing?.note||''},false)
 reviewReturn=origin
 if(file){returnToReview();markLatest()}
 else{manualFocus=i;go(2);seekSource(p.words[i].a/30)}
 })
 }
 if(asset){
 const apply=el('button','Use reviewer B-roll','primary')
 $('uploadShot').before(apply)
 apply.onclick=async()=>{
  if(busy||$('uploadShot').disabled)return
  apply.disabled=true
  try{
   const res=await fetch(asset.url)
   if(!res.ok)throw Error('Attachment unavailable.')
   const blob=await res.blob()
   if(d.open)choose('Uploaded B-roll',new File([blob],'review.'+asset.ext,{type:blob.type}))
  }catch(e){info.textContent=e.message}finally{apply.disabled=false}
 }
 }
 $('stockShot').onclick=()=>choose(types[3])
 $('webShot').onclick=()=>choose(types[0])
 $('uploadShot').onclick=()=>{
 const input=el('input');input.type='file';input.accept='video/*,image/*'
 input.onchange=()=>{const file=input.files[0];if(file)choose('Uploaded B-roll',file)}
 input.hidden=true;d.append(input);input.click()
 }
}
