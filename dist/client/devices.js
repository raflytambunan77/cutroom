(()=>{
 const chunk=4*1024*1024,utf=new TextEncoder()
 const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
 const digest=async s=>hex(await crypto.subtle.digest('SHA-256',utf.encode(s)))
 const mapping=id=>'cutroom-device:'+id
 const read=id=>{try{return JSON.parse(localStorage.getItem(mapping(id))||'null')}catch{return null}}
 const write=(id,link)=>localStorage.setItem(mapping(id),JSON.stringify(link))
 const label=(id,t)=>{if(p?.id===id)$('portable').textContent=t}
 const progress=t=>{if($('deviceStatus'))$('deviceStatus').textContent=t}
 const conflict='Both devices have edits. Both copies are safe. Save a Transfer backup, then open the cloud version as a separate copy.'
 let running=false
 const pending=new Set()
 function checkDraft(){
  const note=$('ownerBoard')?.shadowRoot?.getElementById('body')
  if(note?.reviewSaving?.()||note?.value.trim()||$('comment')?.value.trim())throw Error('Finish saving your review or comment before switching devices.')
  if(!p)return
  if($('note')&&sel&&$('note').value!==(p.scenes.find(s=>s.i===sel.i&&s.j===sel.j)?.note||''))throw Error('Save your scene note before switching devices.')
  const panel=$('colorPanel'),mix=panel?.currentMix?.()
  if(mixDrafts.get(p.id)?.dirty||mix&&(panel.pending()||+$('level').value!==p.volume||mix.duck!==!!p.duck||JSON.stringify(mix.fades)!==JSON.stringify(p.fades||[.1,.25])))throw Error('Apply or discard pending changes on Assets & music first.')
 }
 async function connect(code){
  if(!/^[a-f0-9]{64}$/.test(code))throw Error('Enter the full 64-character device code.')
  const auth=await digest('cutroom-device:'+code)
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(code.match(/../g),h=>parseInt(h,16)),'AES-GCM',false,['encrypt','decrypt'])
  async function request(name='head',method='HEAD',body,base){
   const headers={'X-Cutroom-Device':auth}
   if(base)headers['X-Base']=base
   const r=await fetch('/reviews/devices/'+name,{method,body,headers,cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(120000)})
   if(r.status===410)throw Error('Cloud copy removed. Your local edits are safe. Disconnect to start again.')
   if(r.status===409&&name==='head')throw Error(conflict)
   if(r.status===413)throw Error('Snapshot too large. Keep editing locally and save a Transfer backup.')
   if(r.status===404&&method==='HEAD')return null
   if(r.status===409&&name!=='head')return r
   if(!r.ok||!r.headers.has('X-Revision')&&method!=='DELETE')throw Error('Sync unavailable. Check the code, network and host, then retry.')
   return r
  }
  async function put(name,bytes,base){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf.encode(name)},key,bytes)
   const r=await request(name,'PUT',new Blob([iv,encrypted]),base)
   return r.headers.get('X-Revision')
  }
  async function get(name){
   const r=await request(name,'GET'),b=new Uint8Array(await r.arrayBuffer())
   const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.subarray(0,12),additionalData:utf.encode(name)},key,b.subarray(12))
   return [bytes,r.headers.get('X-Revision')]
  }
  async function revision(){return (await request())?.headers.get('X-Revision')||'new'}
  return {request,get,put,revision}
 }
 async function snapshot(c){
  const [bytes,rev]=await c.get('head')
  const data=JSON.parse(fflate.strFromU8(fflate.gunzipSync(new Uint8Array(bytes))))
  if(data.format!==1||!data.media.some(m=>m.name===data.x.source)||!Array.isArray(data.x.words)||!Array.isArray(data.x.scenes))throw Error('Unsupported project snapshot.')
  return {...data,rev}
 }
 async function upload(id,link,c){
  const x=await storeOp('projects','get',id)
  if(!x||x.trash)throw Error('Open the original project first.')
  const media=[],prefix=id+'/'
  const used=protectedMedia(x)
  for(const k of await storeOp('files','getAllKeys',IDBKeyRange.bound(prefix,prefix+'\uffff'))){
   const name=k.slice(prefix.length)
   if(!used.has(name)||name==='transcript.txt'||name===proxyFile||renderFile.test(name))continue
   const f=await storeOp('files','get',k)
   const part=await digest(link.code+':'+name+':'+f.size)
   if(!link.parts.includes(part)){
    label(id,'Syncing…')
    for(let n=0;n*chunk<f.size;n++){
     const path=part+'-'+n
     progress('Uploading '+name+' · '+Math.round(n*chunk/f.size*100)+'%')
     if(!await c.request(path))await c.put(path,await f.slice(n*chunk,(n+1)*chunk).arrayBuffer())
    }
   }
   media.push({name,part,size:f.size,type:f.type})
  }
  if(!media.some(m=>m.name===x.source))throw Error('Original footage is missing. Upload paused.')
  const state={...x,output:'',reviewDraft:'',proxy:'',proxyRebuild:!!(x.proxy||x.proxyRebuild)}
  const packed=fflate.gzipSync(fflate.strToU8(JSON.stringify({format:1,x:state,media,page:p?.id===id?page:1})),{level:2})
  if(read(id)?.code!==link.code)throw Error('Disconnected.')
  const rev=await c.put('head',packed,link.rev)
  write(id,{...link,rev,version:x.version,parts:media.map(m=>m.part)})
  return 'Synced. You can continue on another device.'
 }
 async function receive(c,code,id,link,copy=false,fromLink=false){
  checkDraft()
  const {x,media,rev,page:step}=await snapshot(c)
  const fresh=!link||copy
  const localId=fresh?uid():id
  const blobs=[]
  for(const m of media){
   if(!/^[\w.-]+$/.test(m.name)||!Number.isSafeInteger(m.size)||m.size<0||m.part!==await digest(code+':'+m.name+':'+m.size))throw Error('Invalid media.')
   const old=!fresh&&link.parts.includes(m.part)&&await storeOp('files','get',localId+'/'+m.name)
   if(old?.size===m.size)continue
   const pieces=[]
   for(let n=0;n*chunk<m.size;n++){
    progress('Downloading '+m.name+' · '+Math.round(n*chunk/m.size*100)+'%')
    const [data]=await c.get(m.part+'-'+n)
    pieces.push(new Blob([data]))
   }
   const blob=new Blob(pieces,{type:m.type})
   if(blob.size!==m.size)throw Error('Incomplete download. Retry to finish.')
   blobs.push([m.name,blob])
  }
  x.originId=x.originId||x.id
  x.id=localId;x.trash=false;x.updated=Date.now()
  x.version=fresh?1:link.version+1
  if(copy)x.title+=' · cloud copy'
  if(await c.revision()!==rev)throw Error('The project changed during download. Retry for the latest edits.')
  const tx=(await db).transaction(['projects','files'],'readwrite')
  await new Promise((ok,no)=>{
   const projects=tx.objectStore('projects'),r=projects.get(localId)
   tx.onabort=()=>no(Error('Restore stopped. Check free space and local edits.'))
   tx.oncomplete=ok
   r.onsuccess=()=>{
    if(fresh?r.result:!r.result||r.result.trash||r.result.version!==link.version){tx.abort();return}
    for(const [name,b] of blobs)tx.objectStore('files').put(b,localId+'/'+name)
    projects.put(x,localId)
   }
  })
  if(!copy)write(localId,{code,rev,version:x.version,parts:media.map(m=>m.part)})
  await init(localId,!fromLink&&[1,2,3].includes(step)?step:1)
  return copy?'Opened an independent copy.':'Latest saved project opened.'
 }
 async function sync(id,manual=false,fromLink=false){
  const link=read(id)
  if(!link)return
  const c=await connect(link.code)
  const remote=await c.revision()
  const local=await storeOp('projects','get',id)
  if(!local||local.trash)return
  if(remote!==link.rev){
   if(remote==='new')throw Error('Cloud project unavailable. Local copy retained.')
   if(local.version!==link.version)throw Error(conflict)
   if(!manual){label(id,'New edits ↓');return}
   if(local.version!==p?.version)throw Error('Reopen the project first.')
   return receive(c,link.code,id,link,false,fromLink)
  }
  if(local.version!==link.version)return upload(id,link,c)
  return 'Up to date. Ready on your other devices.'
 }
 async function background(id){
  if(!id||!read(id)){pending.delete(id);return}
  if(running||busy||document.hidden||$('deviceStatus'))return
  pending.delete(id)
  running=true
  try{const result=await sync(id);if(result&&!pending.has(id))label(id,'Synced ✓')}
  catch{label(id,'Check sync')}
  finally{running=false}
 }
 function queue(){
  const id=p?.id
  if(id&&read(id)){label(id,'Sync pending');pending.add(id);setTimeout(()=>background(id),1800)}
  else $('portable').textContent='Devices'
 }
 window.addEventListener('cutroomSaved',e=>{
  if(!read(e.detail))return
  pending.add(e.detail)
  if(e.detail===p?.id)queue()
  else setTimeout(()=>background(e.detail),2000)
 })
 window.addEventListener('cutroomOpened',queue)
 window.addEventListener('online',queue)
 window.addEventListener('focus',()=>background(p?.id))
 setInterval(()=>{if(pending.size)background(pending.values().next().value)},4000)
 setInterval(()=>background(p?.id),30000)
 window.addEventListener('beforeunload',e=>{
  if(running||p&&read(p.id)&&read(p.id).version!==p.version){e.preventDefault();e.returnValue=true}
 })
 $('shareHub').onclick=()=>{
  if(!p||busy||running)return msg('Wait for the current operation to finish.')
  const project=p
  const d=sheet('Share','<p></p><button class="choice" id="shareEditChoice"><b>01</b><strong>Editing link</strong><span>Transcript · Full access to the synced project and original footage.</span></button><button class="choice" id="shareReviewChoice"><b>04</b><strong>Review link</strong><span>Review · Choose who can suggest changes, comment or just watch.</span></button><button id="shareCancel">Cancel</button>')
  d.classList.add('shareChoices')
  d.querySelector('p').textContent=project.title
  $('shareCancel').onclick=()=>d.close()
  function choose(edit){
   if(busy||running||p!==project)return d.querySelector('p').textContent='Project changed or saving. Close and try again.'
   try{checkDraft()}catch(e){d.querySelector('p').textContent=e.message;return}
   d.close()
   if(edit)return window.shareSyncedProject(project)
   if(page!==4)go(4)
   if(page!==4)return
   const share=$('shareRender')
   if(share?.disabled)return msg('Keep at least one timed word to share a review.',true)
   share?.click()
  }
  $('shareEditChoice').onclick=()=>choose(true)
  $('shareReviewChoice').onclick=()=>choose(false)
 }
 window.shareSyncedProject=x=>{
  const d=sheet('Share editable project','<strong id="sharedTitle"></strong><p>Anyone with this private link can download the original footage, edit this synced project and remove the cloud copy. Share only with a trusted editor. Work on one device at a time.</p><p>Use Share on the Review page for comments and suggestions.</p><p id="deviceStatus" role="status"></p><input id="projectLink" hidden readonly aria-label="Project link" style="width:100%"><div class="row"><button class="primary" id="makeProjectLink"></button><button id="closeProjectLink">Close</button></div>')
  $('sharedTitle').textContent=x.title
  const make=$('makeProjectLink'),close=$('closeProjectLink'),field=$('projectLink')
  close.onclick=()=>d.close()
  make.textContent=read(x.id)?'Get project link':'Enable sync and create link'
  d.oncancel=e=>{if(make.disabled)e.preventDefault()}
  make.onclick=async()=>{
   if(field.value){
    try{await navigator.clipboard.writeText(field.value);progress('Private project link copied.')}
    catch{field.focus();field.select();progress('Copy the selected link.')}
    return
   }
   if(busy||running)return progress('A save is running. Try again shortly.')
   running=true;busy=true;make.disabled=close.disabled=true
   try{
    if(p?.id===x.id)checkDraft()
    const local=await storeOp('projects','get',x.id)
    if(!local||local.trash||local.version!==x.version)throw Error('Reopen Videos to share the latest saved edit.')
    if(!read(x.id))write(x.id,{code:hex(crypto.getRandomValues(new Uint8Array(32))),rev:'new',version:-1,parts:[]})
    progress('Checking project and media…')
    const status=await sync(x.id)
    const link=read(x.id)
    if(!link||!status||link.version!==x.version)throw Error('Open this video and choose Sync now in Devices to get newer edits first.')
    field.value=location.origin+location.pathname+'#project='+link.code
    field.hidden=false
    make.textContent='Copy project link'
    label(x.id,'Synced ✓')
    progress('Ready. Saved changes will sync through this link.')
   }catch(e){progress(e.message);if(read(x.id))label(x.id,'Check sync')}
   finally{running=false;busy=false;make.disabled=close.disabled=false}
  }
 }
 function incoming(){
  const match=/^#project=([a-f0-9]{64})$/.exec(location.hash)
  if(!match)return
  history.replaceState(history.state,'',location.pathname+location.search)
  const d=sheet('Open synced project?','<p>This link lets you edit the same project as the sender. Only open links from someone you trust. Original media will download to this browser. Work on one device at a time.</p><div class="row"><button id="acceptProjectLink" class="primary">Open synced project</button><button id="declineProjectLink">Cancel</button></div>')
  $('declineProjectLink').onclick=()=>d.close()
  $('acceptProjectLink').onclick=()=>{
   if(busy||running)return alert('Finish the current operation and try again.')
   d.close();d.remove()
   $('portable').click()
   $('deviceInput').value=match[1]
   $('deviceOpen').openProject(true)
  }
 }
 window.addEventListener('hashchange',incoming)
 window.addEventListener('load',incoming,{once:true})
 $('portable').onclick=()=>{
  const id=p?.id,link=id&&read(id)
  const d=sheet('Continue on another device',`
   <p>Sync saved edits, history, video, B-roll and music. Keep this tab open until synced. Proxies and exports stay on this device.</p>
   <div id="deviceCurrent" class="row"></div>
   <div id="deviceSecret" hidden><p>Private device code · Anyone with this code can read, edit or remove your cloud copy. Only use your own codes.</p>
   <input readonly type="password" id="myDeviceCode" aria-label="Your private device code">
   <button id="copyDevice">Copy code</button><button id="showDevice">Show</button></div>
   <p role="status" id="deviceStatus"></p>
   <hr><p>Enter a code you created on your other device. Never open codes from strangers.</p>
   <div class="row"><input type="password" id="deviceInput" placeholder="Private device code" autocomplete="off" aria-label="Enter private device code"><button id="deviceOpen">Open project</button></div>
   <p>Work on one device at a time. Only saved edits sync. Apply pending changes before switching.</p>
   <div class="row"><button id="offlineTransfer">File transfer</button><button id="deviceDone">Done</button></div>`)
  d.style.width='min(540px,94vw)'
  d.style.maxHeight='90dvh'
  d.style.overflow='auto'
  d.oncancel=e=>{if(busy)e.preventDefault()}
  const showCode=code=>{$('deviceSecret').hidden=false;$('myDeviceCode').value=code}
  const button=(title,fn,primary=false)=>{
   const b=document.createElement('button');b.textContent=title;b.onclick=fn
   if(primary)b.className='primary'
   $('deviceCurrent').append(b);return b
  }
  async function action(fn,fromLink=false){
   if(running||busy)return progress('Another operation is running. Please try again shortly.')
   running=true;busy=true;progress('Checking saved changes…')
   for(const b of d.querySelectorAll('button'))b.disabled=true
   try{
    const message=await fn()
    if(message&&fromLink){
     if(page!==1)go(1)
     d.close();d.remove();label(p.id,'Synced ✓');msg('Synced project opened in Transcript.')
     return
    }
    if(message){
     if(p?.id!==id||!!read(id)!==!!link){d.close();d.remove();$('portable').click()}
     progress(message)
     if(p&&read(p.id))label(p.id,'Synced ✓')
    }
   }catch(e){
    progress(e.message||'Unable to sync. Your local copy is safe.')
    if(id&&read(id))label(id,'Check sync')
    if(e.message===conflict&&!$('conflictCopy'))button('Open cloud as copy',()=>action(async()=>receive(await connect(link.code),link.code,id,link,true))).id='conflictCopy'
   }finally{
    running=false;busy=false;wait('')
    for(const b of d.querySelectorAll('button'))b.disabled=false
   }
  }
  if(link){
   showCode(link.code)
   button('Sync now',()=>action(()=>{checkDraft();return sync(id,true)}),true)
   button('Disconnect',()=>{if(confirm('Stop syncing this device? Save the code first. The local project stays here.')){
    localStorage.removeItem(mapping(id));d.close();queue()
   }})
   button('Remove cloud copy',()=>action(async()=>{
    if(!confirm('Permanently delete the encrypted cloud project and media for all devices? Local projects stay intact.'))return
    const current=read(id)
    if(current?.code!==link.code)throw Error('Connection changed. Reopen Devices.')
    const c=await connect(current.code)
    let response
    do{response=await c.request('head','DELETE',null,current.rev)}while(response.status===202)
    localStorage.removeItem(mapping(id));queue();return 'Cloud copy removed. Local project retained.'
   }))
   progress('Choose Sync now before switching devices or to load newer edits.')
  }else if(id){
   button('Enable device sync',()=>action(async()=>{
    checkDraft()
    if(!confirm('Upload an encrypted copy of this project and its original media to Cutroom? Future saved changes sync automatically while open.'))return
    const code=hex(crypto.getRandomValues(new Uint8Array(32)))
    write(id,{code,rev:'new',version:-1,parts:[]})
    try{return await sync(id,true)}catch(e){d.close();d.remove();$('portable').click();throw e}
   }),true)
  }
  $('copyDevice').onclick=async()=>{try{await navigator.clipboard.writeText($('myDeviceCode').value);progress('Code copied. Keep it private.')}catch{$('myDeviceCode').type='text';$('myDeviceCode').select()}}
  $('showDevice').onclick=e=>{const field=$('myDeviceCode');field.type=field.type==='password'?'text':'password';e.target.textContent=field.type==='text'?'Hide':'Show'}
  $('deviceOpen').onclick=()=>$('deviceOpen').openProject(false)
  $('deviceOpen').openProject=fromLink=>action(async()=>{
   checkDraft()
   const code=$('deviceInput').value.trim().toLowerCase()
   const c=await connect(code)
   const existing=(await storeOp('projects','getAll')).find(x=>read(x.id)?.code===code)
   if(existing){
    if(existing.trash)throw Error('Restore this project from Trash first.')
    if(existing.id!==id)await init(existing.id)
    return sync(existing.id,true,fromLink)
   }
   return receive(c,code,undefined,undefined,false,fromLink)
  },fromLink)
  $('offlineTransfer').onclick=()=>{d.close();transfer()}
  $('deviceDone').onclick=()=>d.close()
 }
})()
