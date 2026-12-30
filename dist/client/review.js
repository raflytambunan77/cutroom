'use strict'
function mountReview(root=document,owner=null){
 const actor=crypto.randomUUID().replaceAll('-','')
 const identities=new Map()
 function identity(key){
 if(!identities.has(key)){
 let value=actor
 try{const name='cutroom-reviewer:'+key;value=sessionStorage.getItem(name)||value;sessionStorage.setItem(name,value)}catch{}
 identities.set(key,value)
 }
 return identities.get(key)
 }
 const embedded=!!owner,local=owner&&!owner.id
 const now=()=>owner?owner.time():v.currentTime
 const connected=()=>!owner||root.host.isConnected
 const events=embedded?root:document
 root.getElementById('body') && (root.getElementById('body').reviewSaving=()=>busy)
 const main=root.querySelector('main')
 if(embedded)root.showDecision=result=>{
 if(!connected()||!state)return
 if(result.rev>=state.rev)state=result
 owner.change(state);draw();status('Live · r'+state.rev)
 }

const $=id=>root.getElementById(id),v=owner?.video||$('movie'),series=owner?.id||location.hash.slice(1)
let id=series,route='/reviews/'+id,ready=embedded
const drafts=new Map()
let versions=[],listing=false
const picker=nodeSelect()
function nodeSelect(){
 if(embedded)return
 const sel=document.createElement('select')
 sel.id='reviewVersions';sel.setAttribute('aria-label','Review version')
 $('version').replaceWith(sel)
 return sel
}
function noteKey(){return 'cutroom-note:'+id+':'+(embedded?'editor':'guest')}
function stash(){
 if(local||!id)return
 try{if($('body').value)sessionStorage.setItem(noteKey(),JSON.stringify({text:$('body').value,anchor}))
 else sessionStorage.removeItem(noteKey())}catch{}
}
function resumeNote(){
 try{const note=JSON.parse(sessionStorage.getItem(noteKey()))
 if(note){$('body').value=note.text;anchor=note.anchor}}catch{}
}
function selectVersion(next){
 if(busy||!versions.some(v=>v.key===next)){picker.value=id;return}
 if(state)drafts.set(id,{text:$('body').value,anchor,at:v.currentTime,filter:$('filter').value})
 v.pause();v.removeAttribute('src');v.load()
 $('changes')?.remove()
 id=next;route='/reviews/'+next
 state=null;offline=false;from=to=index=-1;spans=[];cuts=[];drag=false
 const old=drafts.get(next)
 $('body').value=old?.text||'';anchor=old?.anchor??null;$('filter').value=old?.filter||'Open'
 $('notes').replaceChildren();$('script').replaceChildren();$('history').replaceChildren();$('marks').replaceChildren()
 $('script').scrollTop=$('notes').scrollTop=0
 picker.value=id
 status('Opening…')
 update()
}
async function listVersions(){
 if(embedded||listing||document.hidden||offline||!/^[a-f0-9]{32}$/.test(series))return
 listing=true
 try{
 const response=await fetch('/reviews/'+series+'/versions?count='+versions.length,{cache:'no-store'})
 if(!response.ok)throw Error('Could not read review versions.')
 const result=await response.json()
 if(result.same)return
 versions=result.versions
 picker.replaceChildren()
 const newest=versions.at(-1)
 for(const item of [...versions].reverse()){
 const title=(item.version.startsWith('D')?'Draft ':'Export ')+item.version+(item===newest?' · Latest':'')
 const option=new Option(title,item.key)
 option.title=new Date(item.created).toLocaleString()
 picker.add(option)
 }
 picker.onchange=()=>selectVersion(picker.value)
 if(!ready){ready=true;selectVersion(newest.key)}
 else{
 picker.value=id
 if(newest.key!==id){
 const notice=$('newVersion')||node('button','View latest')
 notice.id='newVersion';notice.textContent='View '+newest.version
 notice.onclick=()=>selectVersion(newest.key);picker.after(notice)
 }
 }
 }catch(error){
 if(!ready){ready=true;picker.add(new Option('Original',series));update()}
 }finally{listing=false}
}
const node=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text||'';if(cls)e.className=cls;return e}
const clock=t=>{const n=Math.floor(t*10);return String(Math.floor(n/600)).padStart(2,'0')+':'+String(Math.floor(n/10)%60).padStart(2,'0')+'.'+n%10}
let extend=false,state,spans=[],cuts=[],index=-1,from=-1,to=-1,drag=false,anchor=null,busy=false,offline=false
function status(text,error=false){owner?.status(text,error);$('sync').textContent=text;$('sync').classList.toggle('bad',error)}
async function update(edit){
 if(busy||!connected()||!ready||edit&&!state)return
 const target=id
 if(edit)busy=true
 try{
 if(!/^[a-f0-9]{32}$/.test(id))throw Error('Invalid review link')
 if(edit)status('Saving…')
 const res=await fetch(route+(state&&!edit?'?rev='+state.rev:''),{cache:'no-store',...(edit?{method:'POST',body:JSON.stringify({...edit,rev:state.rev,name:$('name').value.trim()})}:{}),headers:{'x-cutroom':'review','x-reviewer':identity(target),...(owner?.proof?{'x-owner':owner.proof}:{})}})
 if(target!==id)return
 if(res.status===404){offline=true;v.pause();if(!embedded){v.removeAttribute('src');v.load()};main.hidden=true;$('title').textContent='Link unavailable'}
 const s=await res.json()
 if(!connected()||target!==id)return
 if(!res.ok){
 if(res.status===409&&edit?.type==='note'&&!edit.retried){
 busy=false;await update()
 if(id===target&&state)return await update({...edit,retried:true})
 }
 if(res.status===409)setTimeout(()=>update(),150);throw Error(s.error)
 }
 if(!s.same&&(!state||s.rev>state.rev)){
 if(!state){
 main.hidden=false;resumeNote()
 if(!embedded)$('title').textContent=document.title=s.title+' · Review'
 if(embedded)$('version').textContent=(s.version.startsWith('D')?'Draft ':'')+s.version
 $('duration').textContent=clock(s.length)
 if(!embedded){
 if(versions.at(-1)?.key===id)$('newVersion')?.remove()
 const previous=versions[versions.findIndex(item=>item.key===id)-1]
 if(previous)showChanges(previous,s,jump)
 v.src=route+'/movie'
 const pos=drafts.get(id)?.at
 if(pos)v.currentTime=pos
 }
 }
 owner?.change(s)
 state=s
 if(edit&&!['note','cut','keep'].includes(edit.type))from=to=-1
 draw()
 }
 if(!busy||edit)status('Synced '+new Date().toLocaleTimeString()+' · r'+state.rev)
 return true
 }catch(e){status(e.message,true);if(!state)$('title').textContent='Review unavailable';return false}
 finally{if(edit)busy=false}
}
function jump(at){if(owner)owner.seek(at);else v.currentTime=at;tick()}
function select(){
 const a=Math.min(from,to),b=Math.max(from,to)
 for(const e of $('script').querySelectorAll('.sel'))e.classList.remove('sel')
 if(a>=0)for(let k=a;k<=b;k++)spans[k].classList.add('sel')
 $('cut').disabled=$('keep').disabled=a<0
 if($('roll'))$('roll').disabled=!embedded&&a<0
 $('rangeEnd').disabled=a<0
 if(a<0)extend=false
 $('rangeEnd').classList.toggle('on',extend)
 $('edit').disabled=a!==b||a<0
 if(!embedded&&['view','comment'].includes(state.access)){
 $('tip').textContent=state.access==='view'?'View only · Tap a word to seek.':'Comment only · Tap a word to seek.'
 return
 }
 $('tip').textContent=a<0?'Drag to select words, or tap a word and choose Select end.':(b-a+1)+' selected · '+clock(state.words[a].a)+' – '+clock(state.words[b].b)
}
function draw(){
 const {words,log,length}=state
 const scroll=$('script').scrollTop, noteScroll=$('notes')?.scrollTop||0
 $('script').onpointerdown=e=>{
  if(e.button||e.target.closest('.word,time')||!spans.length)return
  let best=Infinity,nearest
  for(const [i,w] of spans.entries()){
   const box=w.getBoundingClientRect()
   const y=Math.max(0,box.top-e.clientY,e.clientY-box.bottom)
   const x=Math.max(0,box.left-e.clientX,e.clientX-box.right)
   const score=y*100000+x
   if(score<best){best=score;nearest=i}
  }
  spans[nearest]?.onpointerdown(e)
 }
 $('script').replaceChildren();$('marks').replaceChildren();$('history').replaceChildren()
 spans=[];cuts=[];index=-1
 let line,start=-1,removed=0
 for(const [i,w] of words.entries()){
 if(!line||w.a-start>=6||w.a-words[i-1].b>1.3){
 start=w.a
 const row=node('article'),stamp=node('time',clock(start).slice(0,-2))
 stamp.onclick=()=>jump(w.a);line=node('div');row.append(stamp,line);$('script').append(row)
 }
 const word=node('span',w.t,'word'+(w.cut?' deleted':w.t!==w.original?' changed':'')+(w.cut!==!!w.baseCut||w.t!==(w.baseText??w.original)?' proposed':''))
 word.dataset.i=i;word.title=clock(w.a)+' · '+w.original;word.tabIndex=0
 word.onpointerdown=e=>{
 if(e.button)return
 if(e.pointerType==='mouse')e.preventDefault?.()
 if(!extend&&(!e.shiftKey||from<0))from=i
 extend=false;to=i;drag=e.pointerType!=='touch';select();jump(w.a)
 }
 word.onpointerenter=()=>{if(drag){to=i;select()}}
 word.onkeydown=e=>{if(e.key==='Enter'){if(!e.shiftKey||from<0)from=i;to=i;select();jump(w.a)}}
 if(line.childNodes.length)line.lastChild.append(' ')
 line.append(word);spans.push(word)
 if(w.cut){
 removed++
 if(words[i-1]?.cut)cuts.at(-1).b=w.b
 else cuts.push({a:w.a,b:w.b})
 }
 }
 for(const r of cuts){
 const m=node('i');m.style.left=r.a/length*100+'%';m.style.width=(r.b-r.a)/length*100+'%';$('marks').append(m)
 }
 $('stats').textContent=removed+(removed===1?' word':' words')+' cut · '+clock(Math.max(0,length-cuts.reduce((n,r)=>n+r.b-r.a,0)))+' estimated'
 $('undo').textContent='Undo mine'
 $('reset').hidden=!embedded
 $('reset').textContent='Reset all suggestions'
 if(!embedded){
 $('quickComment').hidden=state.access==='view'
 const limited=state.access==='view'||state.access==='comment'
 for(const item of root.querySelectorAll('#transcript .tools'))item.hidden=limited
 $('comments').querySelector('footer').hidden=state.access==='view'
 if(limited)$('tip').textContent=state.access==='view'?'View only · Tap a word to seek.':'Comment only · Tap a word to seek.'
 }
 $('undo').disabled=!state.canUndo;$('reset').disabled=!words.some(w=>w.cut!==!!w.baseCut||w.t!==(w.baseText??w.original))
 for(const entry of [...log,{date:state.created,name:state.version,label:local?'Local edit':'Review opened'}])$('history').append(node('p',new Date(entry.date).toLocaleString()+' · '+entry.name+' · '+entry.label))
 $('script').scrollTop=scroll
 if(!local){select();drawNotes();$('notes').scrollTop=noteScroll}else $('stats').textContent=words.length+' words · '+clock(length)
 tick()
}
function drawNotes(){
 const box=$('notes');box.replaceChildren()
 $('marks').querySelectorAll('button').forEach(e=>e.remove())
 for(const n of [...state.notes].sort((a,b)=>a.at-b.at)){
 const m=node('button');m.title=clock(n.at)+' · '+n.text;m.style.left=Math.min(99,n.at/state.length*100)+'%'
 m.onclick=e=>{e.stopPropagation();jump(n.at)};$('marks').append(m)
 if($('filter').value!=='All'&&n.done!==($('filter').value==='Resolved'))continue
 const item=node('article'),stamp=node('button',clock(n.at)),resolve=node('button',n.done?'Reopen':'Resolve')
 stamp.onclick=()=>jump(n.at);resolve.hidden=!embedded&&['view','comment'].includes(state.access);resolve.onclick=()=>update({type:'resolve',id:n.id})
 item.append(stamp,node('strong',' '+n.name),node('p',n.text),resolve)
 const asset=n.asset&&{...n.asset,url:route+'/roll/'+n.asset.key}
 if(asset){
  const preview=node(asset.type.startsWith('image/')?'img':'video')
  preview.controls=true;preview.preload='none';preview.loading='lazy'
  preview.style.cssText='display:block;width:100%;max-height:170px;object-fit:contain;margin:8px 0;border-radius:10px'
  preview.src=asset.url;item.append(preview)
 }
 if(embedded){
 const roll=node('button','Add B-roll','noteRoll')
 roll.onclick=()=>{
 if(asset)return owner.broll(asset.a,asset.b,n.text,asset)
 const i=state.words.findIndex(w=>w.b>n.at)
 const a=i<0?state.words.length-1:i
 let b=a
 while(b+1<state.words.length&&state.words[b+1].b<=n.at+3)b++
 owner.broll(a,b,n.text)
 }
 item.append(roll)
 }
 box.append(item)
 }
 if(!box.children.length)box.append(node('p',!embedded&&state.access==='view'?'View only · No comments here.':'No comments in this view. Start typing to pin a note to the playhead.'))
}
function tick(){
 if(!state||!connected())return
 const t=now()
 if(!local&&!v.paused&&!v.seeking&&$('skip').checked){
 const r=cuts.find(r=>t>=r.a&&t<r.b-.001)
 if(r){v.currentTime=Math.min(r.b,v.duration||r.b);return}
 }
 $('progress').style.width=$('needle').style.left=Math.min(100,t/state.length*100)+'%'
 $('clock').textContent=clock(t);if(!local)$('stamp').textContent=clock(anchor??t)
 const ws=state.words
 let lo=0,hi=ws.length
 while(lo<hi){const mid=(lo+hi)>>1;if(ws[mid].a<=t)lo=mid+1;else hi=mid}
 const k=lo&&t<ws[lo-1].b?lo-1:-1
 if(k!==index){
 spans[index]?.classList.remove('now');index=k
 const e=spans[k]
 if(e){
 e.classList.add('now')
 const box=$('script'),r=e.getBoundingClientRect(),b=box.getBoundingClientRect()
 if(!drag&&$('follow').classList.contains('on')&&(r.bottom>b.bottom-20||r.top<b.top))box.scrollTop+=r.top-b.top-box.clientHeight*.35
 }
 }
}
events.addEventListener('pointerup',()=>drag=false)
events.addEventListener('pointercancel',()=>drag=false)
if(embedded)root.host.addEventListener('pointerleave',()=>drag=false)
$('script').onwheel=()=>$('follow').classList.remove('on')
$('follow').onclick=()=>{$('follow').classList.toggle('on');spans[index]?.classList.remove('now');index=-1;tick()}
$('rail').onclick=e=>jump((e.clientX-$('rail').getBoundingClientRect().left)/$('rail').clientWidth*state.length)
$('filter').onchange=drawNotes
$('body').oninput=()=>{anchor=$('body').value?anchor??now():null;stash();tick()}
$('stamp').onclick=()=>{anchor=now();stash();tick()}
$('send').onclick=async()=>{
 const text=$('body').value.trim()
 if(!text||busy)return
 $('body').readOnly=true
 if(await update({type:'note',text,at:anchor??now()})){$('body').value='';anchor=null;stash();$('filter').value='Open';drawNotes();tick()}
 $('body').readOnly=false;if($('body').value)status('Comment saved on this tab · retry Send',true)
}
$('play').onclick=()=>v.paused?(v.tryPlay?v.tryPlay():v.play().catch(()=>status('Playback unavailable',true))):v.pause()
v.addEventListener('play',()=>{$('play').textContent='Pause';const frame=()=>{tick();if(!v.paused&&connected())requestAnimationFrame(frame)};frame()})
v.addEventListener('pause',()=>{$('play').textContent='Play'})
v.addEventListener('timeupdate',tick);v.addEventListener('seeked',tick)
for(const speed of [1,1.1,1.5,2]){
 const b=node('button',speed+'×',speed===1?'on':'')
 b.onclick=()=>{v.playbackRate=speed;for(const e of $('speed').children)e.classList.toggle('on',e===b)}
 $('speed').append(b)
}
for(const type of ['cut','keep','edit','undo','reset'])$(type).onclick=()=>{
 const a=Math.min(from,to),b=Math.max(from,to)
 if(!embedded&&['comment','view'].includes(state?.access))return
 if(local){
  if(a>=0&&['keep','cut'].includes(type))owner.editWords?.(a,b,type==='cut')
  return
 }
 if(type==='reset'&&!confirm('Discard all pending suggestions? Accepted edits will remain.'))return
 if(type==='edit'){
 const text=prompt('Correct word',state.words[a].t)?.trim()
 if(text)update({type:'correct',a,b,text})
 }else update({type,a,b})
}
events.addEventListener("keydown",e=>{
 if(local&&!owner.editWords||!state||e.target.matches('input,textarea,select,video'))return
 if(e.target.matches('button')&&e.key===' ')return
 if(e.key===' '&&!embedded&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();if(!e.repeat)$('play').click()}
 if((e.key==='Delete'||e.key==='Backspace'||e.code==='Backspace')&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.isComposing&&!e.target.isContentEditable&&from>=0){
  e.preventDefault();if(!e.repeat)$('cut').click()
 }
 if(e.key==='Escape'){from=to=-1;select()}
})
const end=node('button','Select end')
end.id='rangeEnd';end.title='Select the first word, then tap here and select the final word.'
end.onclick=()=>{extend=!extend;select();if(extend)$('tip').textContent='Tap the last word of your selection.'}
$('edit').before(end)
{
 const roll=node('button','Add B-roll');roll.id='roll';roll.title=embedded?'Use selected words or three seconds from the playhead':'Send a visual for approval · 32 MB max'
 roll.onclick=()=>{
 if(!state?.words.length)return
 if(!embedded){
  if(state.access!=='suggest'||from<0||busy)return
  const input=node('input'),a=Math.min(from,to),b=Math.max(from,to),target=route,rev=state.rev
  input.type='file';input.accept='image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime'
  input.onchange=async()=>{
   const f=input.files[0]
   if(!f||busy||route!==target)return
   if(f.size>32*1024**2)return status('Choose B-roll up to 32 MB.',true)
   if(!confirm('Share this visual with everyone on this review link for the editor to approve?'))return
   busy=true;roll.disabled=true;status('Uploading B-roll…')
   try{
    const res=await fetch(target+'/roll?a='+a+'&b='+b+'&rev='+rev,{method:'POST',body:f,headers:{'x-cutroom':'review','x-reviewer':identity(id)}})
    if(!res.ok)throw Error((await res.json()).error)
    busy=false
    if(route===target){$('filter').value='Open';await update();status('B-roll submitted for approval')}
   }catch(e){status(e.message,true)}finally{busy=false;roll.disabled=false}
  }
  input.click();return
 }
 if(from>=0&&to>=0)return owner.broll(Math.min(from,to),Math.max(from,to))
 const k=state.words.findIndex(w=>w.b>now()),a=k<0?state.words.length-1:k
 let b=a
 while(b+1<state.words.length&&state.words[b+1].b<=now()+3)b++
 owner.broll(a,b)
 }
 $('cut').parentElement.append(roll)
}
if(local){
 state=owner.snapshot
 main.hidden=false
 $('version').textContent=state.version
 $('duration').textContent=clock(state.length)
 $('skip').parentElement.hidden=true
 $('undo').parentElement.hidden=true
 $('edit').hidden=true
 $('cut').hidden=$('keep').hidden=!owner.editWords
 $('comments').innerHTML='<div class="heading"><h2>Private notes</h2></div><slot name="private"></slot>'
 $('tip').textContent='Select words to place B-roll.'
 draw();select()
 return
}
const quick=node('button','Comment now')
 quick.id='quickComment';$('clock').after(quick)
 quick.onclick=()=>{if(!$('body').value)anchor=now();v.pause();tick();$('body').focus();$('body').scrollIntoView({block:'center'})}
 if(embedded)$('name').value='Editor'
else{
 listVersions()
 setInterval(listVersions,5000)
 document.addEventListener('visibilitychange',listVersions)
}
let loading=false
async function refresh(){
 if(!connected()){clearInterval(timer);document.removeEventListener('visibilitychange',refresh);return}
 if(offline||busy||drag||document.hidden||loading)return
 loading=true
 try{await update()}finally{loading=false}
}
const timer=setInterval(refresh,1250)
document.addEventListener('visibilitychange',refresh)
refresh()
}
function reviewMarkup(){
 return '<main hidden>\n<section id="transcript"><div class="heading"><h2>Transcript</h2><button id="follow" class="on">Follow</button></div>\n<div id="stats"></div><div class="tools"><button id="undo">Undo</button><button id="reset">Restore all</button></div>\n<div id="script"></div>\n<footer><div class="tools"><button id="cut">Cut</button><button id="keep">Restore</button><button id="edit">Correct</button></div><p id="tip">Click to seek. Drag or shift-click to select words.</p></footer></section>\n<div id="center">\n<div class="heading"><b id="version"></b><span id="duration"></span><label><input type="checkbox" id="skip" checked> Skip cuts</label></div>\n<div class="screen"><video id="movie" playsinline controls preload="metadata" controlslist="nodownload"></video></div>\n<div id="rail"><div id="progress"></div><div id="marks"></div><i id="needle"></i></div>\n<div id="transport"><button id="play">Play</button><b id="clock">00:00.0</b><div id="speed"></div></div>\n<div class="legend"><span>Playing</span><span>Cut</span><span>Corrected</span><span>Comment</span></div>\n<details open><summary>History</summary><div id="history"></div></details>\n</div>\n<section id="comments"><div class="heading"><h2>Comments</h2><select id="filter" aria-label="Filter comments"><option>Open</option><option>Resolved</option><option>All</option></select></div>\n<div id="notes"></div>\n<footer><button id="stamp" title="Use current playhead">00:00.0</button><textarea id="body" placeholder="Leave a comment…" maxlength="3000"></textarea><div class="tools"><small>Time locks when you type</small><button id="send">Send</button></div></footer></section>\n</main>'
}
if(document.getElementById('reviewApp')){
 document.getElementById('reviewApp').innerHTML=reviewMarkup()
 mountReview()
}
