async function changeSummary(x){
 const data={
 Color:[x.color,x.shots||[]],Subtitles:x.subtitles?.enabled?x.subtitles:null,
 Music:x.music?[x.music,x.musicRange,x.volume,x.duck,x.fades]:null,
 Timing:x.kept,
 Typography:x.scenes.filter(s=>s.layers?.type).map(s=>[s.i,s.j,s.layers.type.kind,s.layers.type.custom,s.layers.type.level,s.layers.type.back]),
 Visuals:x.scenes.filter(s=>s.layers?.visual&&!types.includes(s.kind)&&s.kind!=='Uploaded B-roll').map(s=>[s.i,s.j,s.layers.visual.kind,s.layers.visual.art]),
 Framing:x.scenes.filter(s=>s.framing).map(s=>[s.i,s.j,s.framing])
 }
 const out={}
 for(const [k,v] of Object.entries(data)){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))
 out[k]=Array.from(new Uint8Array(bytes,0,12),n=>n.toString(16).padStart(2,'0')).join('')
 }
 return out
}
async function rollSnapshot(x){
 const shots=[]
 for(const s of x.scenes){
 const visual=s.layers?.visual||s
 if(!s.file||!visual.file||![...types,'Uploaded B-roll'].includes(visual.kind))continue
 const [a,b]=sceneRange(s.i,s.j)
 if(b<=a)continue
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode((x.originId||x.id)+'|'+visual.file))
 const asset=Array.from(new Uint8Array(bytes,0,16),v=>v.toString(16).padStart(2,'0')).join('')
 shots.push({asset,i:s.i,j:s.j,kind:visual.kind,start:a/30,end:b/30})
 }
 return shots
}
function renderScript(x){
 const rows=[]
 let part=0
 for(const [index,w] of x.words.entries()){
 if(w.cut)continue
 while(part<x.kept.length&&x.kept[part][1]<=w.a)part++
 const r=x.kept[part]
 if(!r||w.b<=r[0])continue
 const [start,end,at]=r
 rows.push({index,t:w.t,a:(at+Math.max(start,w.a)-start)/30,b:(at+Math.min(end,w.b)-start)/30})
 }
 return rows
}
async function reviewAPI(route,data,owner,signal){
 const res=await fetch('/reviews/'+route,{signal,cache:'no-store',...(data!==undefined?{method:'POST',headers:{'x-cutroom':'review',...(owner?{'x-owner':owner}:{})},body:data instanceof Blob?data:JSON.stringify(data)}:{})})
 const reply=await res.json().catch(()=>null)
 if(!res.ok||!reply)throw Object.assign(Error(reply?.error||'Review service unavailable. Retry shortly.'),{status:res.status})
 return reply
}
function addFinishStep(){
 const next=el('button','Continue to Export')
 next.id='finishEdit'
 next.onclick=()=>{if(!busy){$('player').pause();go(5)}}
 $('shareRender').parentElement.append(next)
}
function currentReview(records){
 const missing=p.scenes.filter(s=>s.kind!=='Highlight'&&!s.file&&words(s.i,s.j)).length
 const script=renderScript(p)
 const name='D'+((p.draftCount||0)+1)
 const draft={name,draft:true,pending:true,parts:p.kept,script,length:p.editedFrames/30,notes:[]}
 $('main').innerHTML='<section><small>04 / Review</small><h2>'+esc(p.title)+'</h2><select id="versions" aria-label="Review history"></select><p id="renderStatus"></p>'+player()+'</section><section><small>Current edit</small><h2>Share a draft</h2><p>Reviewers can suggest cuts, correct words and leave timed comments. You decide when to apply their edits.</p><div class="row" style="margin:16px 0"><span id="shareSlot" hidden></span></div><p id="draftSummary"></p><p>The working preview includes your saved music and ready B-roll. Publish a revision to update a shared link.</p><hr><div id="notes"></div></section>'
 $('versions').add(new Option('Current edit · '+time(draft.length),'current'))
 for(const r of records)$('versions').add(new Option((r.draft?'Draft ':'Export ')+r.name+' · '+versionSize(r.name),r.name))
 $('versions').onchange=()=>{$('player').pause();viewing=$('versions').value;reviewScreen()}
 $('renderStatus').textContent='Working edit · '+script.length+' words'
 draft.warning=missing?missing+' unfinished scene'+(missing===1?' uses':'s use')+' camera footage.':''
 $('draftSummary').textContent=draft.warning||'No final export needed.'
 $('player').timeline=cutMap()
 notes(false);attachSharing(draft);addFinishStep();ownerReview(draft)
 if(!script.length){$('shareRender').disabled=true;$('draftSummary').textContent='Keep at least one timed word on Page 1 to share this cut.'}
}
async function prepareDraft(record,info,signal){
 if(p.scenes.some(s=>s.stale&&words(s.i,s.j)))throw Error('Reapply the flagged scene on Page 1 before sharing.')
 const x=structuredClone(p)
 info.textContent='Preparing review video…'
 const mix=reviewMixJobs.get(record)
 const blob=mix&&mix.key===reviewMixKey()?await waitForReviewMix(mix,info,signal):await renderRange(0,0,{preview:true,reviewDraft:true,signal,report:t=>info.textContent=t},true)
 signal.throwIfAborted()
 await requireSpace(blob.size)
 const filename=record.name+'.mp4'
 x.draftCount=Number(record.name.slice(1));x.reviewDraft=record.name
 record.summary=await changeSummary(x);record.rolls=await rollSnapshot(x)
 x.renders.push({...record,sceneFiles:x.scenes.map(s=>s.file),pending:false,size:'Preview quality',date:Date.now(),track:x.track})
 await commit(x,new Map([[filename,blob]]),true)
 bindFile(filename,blob);p=x
 record.pending=false
 return blob
}
const trackerKey='cutroom:automation'
function notionTracker(){
 const box=el('details'),title=el('summary'),info=el('p'),code=el('input'),toggle=el('button')
 const active=()=>localStorage.getItem(trackerKey)
 function refresh(){
   const on=!!active()
   title.textContent='Notion sync '+(on?'· Enabled on this browser':'· Off')
   toggle.textContent=on?'Stop automatic sharing':'Enable automatic sharing'
   code.hidden=on
 }
 code.type='password';code.autocomplete='off';code.placeholder='Private pairing code'
 code.setAttribute('aria-label','Private pairing code')
 const setup=el('a','Setup instructions')
 setup.href='/sync.txt';setup.target='_blank';setup.rel='noopener'
 box.append(title,el('p','Every new import on this browser uploads a review draft and timed transcript before yellow-word review. Anyone with the link can view and suggest edits. A public tracker makes the draft public. Only pair your own automation.'),setup,el('p','Use the pairing code from your private script. Never paste a Notion token here.'),code,toggle,info)
 toggle.onclick=async()=>{
   if(active()){localStorage.removeItem(trackerKey);refresh();info.textContent='Off. Existing drafts and queued rows remain.';return}
   const value=code.value.trim()
   if(!/^[a-f0-9]{32}$/.test(value)){info.textContent='Enter the 32-character pairing code.';return}
   toggle.disabled=true
   try{
     await reviewAPI('channel/check',{},value)
     localStorage.setItem(trackerKey,value);code.value='';refresh()
     info.textContent='Ready for new imports. Keep this tab open until each upload finishes.'
   }catch(e){info.textContent=e.message}finally{toggle.disabled=false}
 }
 refresh()
 if(p&&active()){
   const retry=el('button','Retry pending sync')
   retry.onclick=()=>task(async()=>{if(!localStorage.getItem('sync:'+p.id)){info.textContent='No pending upload for this project.';return}
     box.closest('dialog')?.close();await automaticDraft(true)})
   box.append(retry)
 }
 return box
}
async function automaticDraft(retry=false){
 const channel=localStorage.getItem(trackerKey)
 if(!channel||!p)return
 const pending='sync:'+p.id,version='D1',key='cutroom-link:'+p.id+':'+version
 let data=JSON.parse(localStorage.getItem(key)||'null')
 let draft
 try{
   if(!retry)localStorage.setItem(pending,channel)
   if(localStorage.getItem(pending)!==channel)throw Error('The pairing has changed.')
   if(data?.pending)data=await reconcilePublish(key,data)
   if(!data){
     const script=renderScript(p)
     if(!script.length)throw Error('No kept words.')
     const ctrl=new AbortController()
     const record=(p.renders??=[]).find(r=>r.name===version)||{name:version,draft:true,pending:true,parts:p.kept,script,length:p.editedFrames/30,notes:[]}
     const info={set textContent(t){wait('Notion draft: '+t)}}
     const blob=record.pending?await prepareDraft(record,info,ctrl.signal):files.get(version+'.mp4')
     if(!blob)throw Error('Draft video is unavailable.')
     const project=p.id
     ctrl.signal.throwIfAborted()
     info.textContent='Preparing upload…'
     draft=await reviewAPI('new',{access:'suggest',summary:record.summary,title:p.title.slice(0,300),version,length:record.length||p.editedFrames/30,size:blob.size,rolls:record.rolls,words:record.script.map(({a,b,t,index})=>({a,b,t,index}))},null,ctrl.signal)
     draft.title=p.title;draft.origin=p.originId||project
     const parts=[]
     for(let off=0;off<blob.size;off+=draft.chunk){
     info.textContent='Uploading '+Math.round(off/blob.size*100)+'%'
     parts.push(await reviewAPI(draft.key+'/part/'+(parts.length+1),blob.slice(off,off+draft.chunk),draft.owner,ctrl.signal))
     }
     info.textContent='Finishing review…'
     localStorage.setItem(key,JSON.stringify({...draft,pending:true,finish:parts}))
     await reviewAPI(draft.key+'/finish',parts,draft.owner)
     localStorage.setItem(key,JSON.stringify(draft))
     data=draft
   }
   await reviewAPI('channel/add',{id:data.key,proof:data.owner},channel)
   localStorage.removeItem(pending)
   msg('Draft uploaded. Queued for Notion.')
 }catch(e){
   if(draft&&!localStorage.getItem(key))await reviewAPI(draft.key+'/abort',{},draft.owner).catch(()=>{})
   alert('Video saved. Automatic sharing incomplete. '+e.message+' Open Links > Notion sync to retry.')
 }
}
let preferredReview
function sharedLinks(project){
 const prefix='cutroom-link:'+project+':'
 const links=[]
 for(let i=0;i<localStorage.length;i++){
 const k=localStorage.key(i)
 if(!k?.startsWith(prefix))continue
 const item=JSON.parse(localStorage.getItem(k)||'null')
 if(item?.key&&!item.pending)links.push({...item,storage:k,label:k.slice(prefix.length)})
 }
 return links
}
function attachSharing(record){
 const project=p.id,version=record.name,key='cutroom-link:'+project+':'+version
 const local=()=>JSON.parse(localStorage.getItem(key)||'null')
 const link=id=>location.origin+'/review.html#'+id
 const button=el('button','Share','primary')
 button.id='shareRender'
 const slot=$('shareSlot')||$('xmlReview')
 slot.before(button)
 const banner=el('span');banner.id='sharedStatus';$('renderStatus').after(banner)
 button.reviewKey=local()?.pending?null:local()?.key
 button.showReview=s=>open(s,local())
 button.onclick=()=>task(async()=>{let data=local();if(data?.pending)data=await reconcilePublish(key,data);open(data?await reviewAPI(data.key):null,data)})
 function open(s,data){
 $('player').pause()
 const script=record.script||(version===p.output?renderScript(p):null)
 let blob=files.get(version+'.mp4')
 const d=sheet('Share '+version,'<div id="sharing"></div><p id="shareInfo" role="status"></p><button id="shareClose">Close</button>')
 const body=$('sharing'),info=$('shareInfo'),close=$('shareClose')
 const make=(text,id,action)=>{
 const b=el('button',text);b.id=id
 b.onclick=async()=>{b.disabled=true;try{await action()}catch(e){info.textContent=e.message}finally{b.disabled=false}}
 b.style.margin='4px 6px 4px 0';body.append(b);return b
 }
 close.onclick=()=>d.close()
 if(!data){
 if(!script?.length){body.append(el('p','This older export has no timed script. Render a new version first.'));return}
 const existing=sharedLinks(project)
 const roots=existing.filter(v=>!v.root||v.root===v.key)
 const choices=el('select')
 choices.id='shareDestination'
 choices.setAttribute('aria-label','Review link destination')
 for(const root of roots){
 const group=existing.filter(v=>(v.root||v.key)===root.key)
 choices.add(new Option('Update link · '+group.map(v=>v.label).join(', '),root.key))
 }
 choices.add(new Option('Create a separate link',''))
 if(roots.length){
 const recent=existing.find(v=>v.label===preferredReview)||existing.sort((a,b)=>(p.renders.find(v=>v.name===b.label)?.date||0)-(p.renders.find(v=>v.name===a.label)?.date||0))[0]
 choices.value=recent.root||recent.key
 body.append(el('p','Where should reviewers see this version?'),choices)
 }
 const role=el('select');role.id='reviewAccess'
 for(const [id,label] of [['suggest','Suggest cuts, upload B-roll and comment'],['comment','Comment only'],['view','View only']])role.add(new Option(label,id))
 const field=el('label','Access for this version ');field.append(role);body.append(field)
 const hint=el('p')
 body.append(hint)
 body.append(el('p',(record.pending?(record.warning?record.warning+' ':'')+'Create and upload a lightweight draft':'Upload '+mb(blob.size)+(record.draft?' of review video':' of rendered video'))+' and its timed transcript with B-roll timing for comparisons. Anyone with this link can view this version with the selected permissions. Your raw footage and private notes stay on this device.'),el('p','The link stays active until you revoke it here. Keep this browser’s site data to manage it.'))
 const create=make('Create review link','createShare',async()=>{
 const parent=roots.find(v=>v.key===choices.value)
 role.disabled=choices.disabled=true
 const ctrl=new AbortController()
 let draft
 const wasPending=record.pending
 close.textContent='Cancel'
 d.addEventListener('close',()=>ctrl.abort(),{once:true})
 try{
 if(record.pending){
 if(busy)throw Error('Please wait for the current edit.')
 busy=true
 try{blob=await prepareDraft(record,info,ctrl.signal)}finally{busy=false}
 }
 ctrl.signal.throwIfAborted()
 info.textContent='Preparing upload…'
 draft=await reviewAPI('new',{access:role.value,summary:record.summary,title:p.title.slice(0,300),version,length:record.length||p.editedFrames/30,size:blob.size,rolls:record.rolls,words:script.map(({a,b,t,index})=>({a,b,t,index}))},null,ctrl.signal)
 draft.title=p.title;draft.origin=p.originId||project
 const parts=[]
 for(let off=0;off<blob.size;off+=draft.chunk){
 info.textContent='Uploading '+Math.round(off/blob.size*100)+'%'
 parts.push(await reviewAPI(draft.key+'/part/'+(parts.length+1),blob.slice(off,off+draft.chunk),draft.owner,ctrl.signal))
 }
 close.disabled=true;d.oncancel=e=>e.preventDefault()
 info.textContent='Finishing review…'
 if(parent)draft.root=parent.key
 localStorage.setItem(key,JSON.stringify({...draft,pending:true,finish:parent?{parts,root:parent.key,proof:parent.owner}:parts}))
 await reviewAPI(draft.key+'/finish',parent?{parts,root:parent.key,proof:parent.owner}:parts,draft.owner)
 localStorage.setItem(key,JSON.stringify(draft))
 }catch(e){
 if(draft&&local()?.key!==draft.key)await reviewAPI(draft.key+'/abort',{},draft.owner).catch(()=>{})
 if(draft&&local()?.key===draft.key){d.close();if(page===4)go(4);reviewManager();return}
 if(wasPending&&!record.pending&&p?.id===project&&page===4)go(4)
 role.disabled=choices.disabled=false;close.disabled=false;close.textContent='Close';throw e
 }
 d.close();d.remove()
 if(wasPending&&p?.id===project&&page===4){go(4);$('shareRender').click()}
 else{reviewScreen();$('shareRender').click()}
 })
 create.classList.add('primary')
 choices.onchange=()=>{
 create.textContent=choices.value?'Publish to same link':'Create review link'
 hint.textContent=choices.value?'Everyone with this link will see the new version. Previous videos and their comments will stay available in the version menu.':''
 }
 choices.onchange()
 return
 }
 const address=el('input');address.readOnly=true;address.value=link(data.root||data.key);address.style.width='100%';address.setAttribute('aria-label','Review link')
 body.append(el('p','Access for this version · '+(s.access==='view'?'View only':s.access==='comment'?'Comment only':'Suggest and comment')+''),address)
 make('Copy link','copyShare',async()=>{address.select();try{await navigator.clipboard.writeText(address.value);info.textContent='Copied'}catch{info.textContent='Copy the selected link.'}})
 const a=el('a','Open review','btn');a.href=address.value;a.target='_blank';a.rel='noopener noreferrer';body.append(a)
 if(navigator.share)make('Send link','nativeShare',()=>navigator.share({title:p.title,url:address.value}))

 const count=proposals(s).length
 if(count)make('Review changes ('+count+')','shareDecisions',()=>{d.close();button.showDecisions?.()})
 body.append(el('h3','Shared comments · '+s.notes.length))
 for(const n of s.notes){
 const item=el('p'),jump=el('button',time(n.at));jump.onclick=()=>{d.close();$('player').currentTime=n.at}
 item.append(jump,document.createTextNode(' '+n.name+' · '+n.text+(n.done?' · Resolved':'')));body.append(item)
 }
 make('Revoke entire link','revokeShare',async()=>{
 const root=data.root||data.key,group=sharedLinks(project).filter(item=>(item.root||item.key)===root)
 const parent=group.find(item=>item.key===root)
 if(!parent)throw Error('Use the browser that created this link to revoke it.')
 if(!confirm('Revoke this entire link and delete all '+group.length+' shared versions and their feedback? Local videos stay on this device.'))return
 await reviewAPI(root+'/revoke',{},parent.owner)
 forgetRoom(root)
 d.close();reviewScreen()
 })
 }
}
