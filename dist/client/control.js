'use strict'
function ownerEntries(project){
 const entries=[]
 for(const storage of Object.keys(localStorage)){
 const match=/^cutroom-link:([^:]+):([VD]\d+)$/.exec(storage)
 if(!match||project&&match[1]!==project)continue
 try{
 const item=JSON.parse(localStorage.getItem(storage))
 if(item?.key&&item.owner)entries.push({...item,project:match[1],label:match[2],storage})
 }catch{}
 }
 return entries
}
function forgetRoom(root){
 for(const item of ownerEntries())if((item.root||item.key)===root)localStorage.removeItem(item.storage)
}
async function reconcilePublish(storage,item){
 if(!item.pending)return item
 try{
 await reviewAPI(item.key+'/verify',{},item.owner)
 }catch(error){
 if(error.status!==404||!item.finish)throw Error('Cannot verify publication yet. Reconnect and retry in Review links. Your owner record is safe.')
 try{await reviewAPI(item.key+'/finish',item.finish,item.owner)}
 catch(e){
 if(e.status===404)throw Error('Draft expired. Check the link before clearing this pending upload.')
 throw e
 }
 }
 const {finish,pending,...saved}=item
 localStorage.setItem(storage,JSON.stringify(saved))
 return saved
}
function recoveryExport(project){
 const records=ownerEntries(project)
 if(!records.length)return msg('No review links for this project.')
 if(!confirm('Private owner file. Anyone with it can control or delete your reviews. Keep it separate from the project and never send it to a reviewer.'))return
 downloadBlob(new Blob([JSON.stringify({format:'cutroom-owner-1',records})],{type:'application/json'}),'Cutroom-private.owner')
}
async function recoveryImport(file){
 if(!p||file.size>5000000)throw Error('Open the transferred project first and choose its private owner file.')
 const {format,records}=JSON.parse(await file.text())
 if(format!=='cutroom-owner-1'||!Array.isArray(records)||!records.length)throw Error('Invalid owner file.')
 const id=p.id,ready=[]
 for(const r of records){
 if(!/^[a-f0-9]{32}$/.test(r.key)||!/^[a-f0-9]{32}$/.test(r.owner)||!/^[VD]\d+$/.test(r.label))throw Error('Invalid review record.')
 if(![p.id,p.originId].includes(r.project)&&r.origin!==(p.originId||p.id))throw Error('Open the matching project transfer first.')
 const verified=await reviewAPI(r.key+'/verify',{},r.owner)
 if(verified.version!==r.label||verified.root!==(r.root||r.key))throw Error('Review version mismatch.')
 const storage='cutroom-link:'+id+':'+r.label
 if(localStorage.getItem(storage)&&JSON.parse(localStorage.getItem(storage)).key!==r.key)throw Error('This version already has a link. Open a fresh transfer.')
 ready.push([storage,{key:r.key,owner:r.owner,root:r.root,title:p.title,origin:p.originId||id},r.label])
 }
 if(!confirm('Restore management of '+ready.length+' shared versions on this device?'))return
 const counts={draftCount:p.draftCount||0,renderCount:p.renderCount||0}
 for(const [,,label] of ready){
 const field=label.startsWith('D')?'draftCount':'renderCount'
 counts[field]=Math.max(counts[field],Number(label.slice(1)))
 }
 await save('ownerCounts',counts,false)
 for(const [k,v] of ready)localStorage.setItem(k,JSON.stringify(v))
 go(4);msg('Owner access restored. Publish the next draft to the existing link.')
}
function reviewManager(){
 const d=sheet('Review links','<p>Links stay online independently of this device. Keep your private owner file separate from Transfer.</p><div id="roomList"></div><div class="row"><button id="ownerImport">Restore owner file</button><button id="roomsDone">Done</button></div>')
 const list=$('roomList')
 list.before(notionTracker())
 $('roomsDone').onclick=()=>d.close()
 $('ownerImport').disabled=!p
 $('ownerImport').onclick=()=>{d.close();pick('.owner',recoveryImport)}
 const entries=ownerEntries()
 if(!entries.length)list.append(el('p','No links stored on this device.'))
 const action=(row,label,run)=>{
 const b=el('button',label)
 b.onclick=()=>task(async()=>{await run(b)})
 row.append(b)
 }
 for(const root of new Set(entries.map(x=>x.root||x.key))){
 const group=entries.filter(x=>(x.root||x.key)===root),parent=group.find(x=>x.key===root)
 const row=el('article')
 row.append(el('b',group[0].title||'Shared project'),el('p',[...new Set(group.map(x=>x.label))].join(' · ')))
 const open=el('a','Open review','btn')
 open.href='/review.html#'+root;open.target='_blank';open.rel='noopener'
 row.append(open)
 action(row,'Save private owner file',()=>recoveryExport(group[0].project))
 for(const item of group.filter(x=>x.pending)){
 action(row,'Retry '+item.label,async()=>{await reconcilePublish(item.storage,item);d.close();if(p&&page===4)go(4);reviewManager()})
 action(row,'Clear failed '+item.label,async()=>{
 try{await reviewAPI(item.key+'/verify',{},item.owner);throw Error('Already online. Use Retry to reconnect.')}catch(e){if(e.status!==404)throw e}
 if(!confirm('Remove this unpublished attempt?'))return
 try{await reviewAPI(item.key+'/abort',{},item.owner)}catch(e){if(e.status!==404)throw e}
 localStorage.removeItem(item.storage);d.close();reviewManager()
 })
 }
 if(parent){
 action(row,'Save feedback',async()=>{
 const versions=(await reviewAPI(root+'/versions')).versions,archive=[]
 for(const v of versions){
 const {version,notes,log,words}=await reviewAPI(v.key)
 archive.push({version,notes,log,words})
 }
 downloadBlob(new Blob([JSON.stringify(archive,null,2)]),'review-feedback.json')
 })
 action(row,'Revoke entire link',async()=>{
 if(!confirm('Remove all published videos and comments on this link? Save feedback first if needed.'))return
 try{await reviewAPI(root+'/revoke',{},parent.owner)}catch(error){if(error.status!==404)throw error}
 forgetRoom(root);d.close();if(p&&page===4)go(4);msg('Link revoked')
 })
 }
 list.append(row)
 }
}
document.getElementById('linksHub').onclick=()=>{if(!busy)reviewManager()}


function frameControls(scene,box){
 if(!scene?.file||scene.layers?.type||![...types,'Uploaded B-roll'].includes(scene.kind))return
 const btn=el('button','Frame & trim')
 box.append(btn)
 btn.onclick=()=>{
 const d=sheet('Frame B-roll',media(scene.file)+'<div class="row"><label>Scale <select id="fitShot"><option value="fit">Fit</option><option value="fill">Fill</option></select></label><label>Horizontal focus <input type="range" min="0" max="100" id="focusX"></label><label>Vertical focus <input type="range" min="0" max="100" id="focusY"></label></div><div class="row" id="timingShot"><label>Start (s) <input id="startShot" type="number" min="0" step=".05"></label><label>End behavior <select id="endShot"><option value="loop">Loop</option><option value="hold">Hold last frame</option></select></label></div><p>MP4 and review previews use these settings. XML users should match cropping and held frames against the reference.</p><div class="row"><button class="primary" id="applyShot">Apply framing</button><button id="cancelFrame">Cancel</button></div>')
 const m=d.querySelector('.asset'),f=scene.framing||{},video=m.tagName==='VIDEO'
 m.style.cssText='display:block;width:auto;height:32vh;max-width:100%;background:black;aspect-ratio:'+p.w+'/'+p.h+';margin:auto'
 $('fitShot').value=f.fit||'fill';$('focusX').value=f.x??50;$('focusY').value=f.y??50
 $('timingShot').hidden=!video;$('startShot').value=f.start||0;$('endShot').value=f.end||'loop'
 const values=()=>({fit:$('fitShot').value,x:+$('focusX').value,y:+$('focusY').value,start:+$('startShot').value,end:$('endShot').value})
 const redraw=()=>{const z=values();m.style.objectFit=z.fit==='fill'?'cover':'contain';m.style.objectPosition=z.fit==='fill'?z.x+'% '+z.y+'%':'center'}
 for(const k of ['fitShot','focusX','focusY'])$(k).oninput=redraw
 redraw()
 if(video){m.preload='auto';m.onloadedmetadata=$('startShot').onchange=()=>{if(d.open)m.currentTime=values().start}}
 d.onclose=()=>m.pause?.()
 $('cancelFrame').onclick=()=>d.close()
 $('applyShot').onclick=()=>{
 const z=values()
 if(video&&(!Number.isFinite(m.duration)||z.start<0||z.start>=m.duration))return alert('Choose a start inside the loaded clip.')
 d.close();task(()=>save('framing',{i:scene.i,framing:z}))
 }
 }
}

