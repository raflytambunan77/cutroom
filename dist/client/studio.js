// Project-local session state. Uploads require explicit sharing.
const mixDrafts=new Map(),checkpoints=new Map()
let previewCache=null,viewing='',lastProject=''
const mb=n=>(n/1048576).toFixed(1)+' MB'
function editSignature(x){
 return JSON.stringify([x.kept,x.words.map(w=>[w.t,w.cut]),x.scenes.map(s=>[s.i,s.j,s.file,s.stale,s.framing]),x.color,x.subtitles,x.music,x.musicRange,x.volume,x.duck,x.shots,x.fades])
}
function sourceAt(parts,sec){
 for(const [a,b,t] of parts||[])if(sec*30<t+b-a)return (a+Math.max(0,sec*30-t))/30
 return null
}
function historyFor(x){
 const entries=x.renders??=[]
 for(const key of files.keys())if(/^[VD]\d+\.mp4$/.test(key)&&!entries.some(v=>v.name+'.mp4'===key)){
 const name=key.slice(0,-4)
 entries.push({name,size:name===x.output?x.movieSize:'Earlier render',notes:[]})
 }
 if(!x.notesMigrated){
 x.legacyNotes=[...(x.legacyNotes||[]),...(x.review||[])]
 x.notesMigrated=true
 }
 return entries.filter(v=>files.has(v.name+'.mp4')||remoteMovie(x,v.name)).sort((a,b)=>(b.date||0)-(a.date||0)||+b.name.slice(1)- +a.name.slice(1))
}
function reviewScreen(){
 const records=historyFor(p)
 const latest=records.find(r=>r.name===(p.output||p.reviewDraft))
 if(!records.length||(!viewing&&!latest)||viewing==='current')return currentReview(records)
 let current=records.find(r=>r.name===viewing)||latest||records[0]
 viewing=current.name
 $('main').innerHTML='<section><small>04 / Review</small><h2>'+esc(p.title)+'</h2><select id="versions" aria-label="Rendered version"></select><p id="renderStatus"></p><div class="row" style="margin:12px 0"><span id="shareSlot" hidden></span></div>'+player(true)+'<div class="row"><a class="btn primary" download="'+viewing+'.mp4" href="'+path(viewing+'.mp4')+'">Download '+viewing+'</a>'+button('Download XML + media','xmlReview')+button('Export feedback','feedback')+'</div><p>XML uses the current edit. Transfer copies exclude rendered movies.</p></section><section id="notes"></section>'
 $('versions').add(new Option('Current edit','current'))
 for(const r of records)$('versions').add(new Option((r.draft?'Draft ':'Export ')+r.name+' · '+(r.size||'')+' · '+versionSize(r.name)+(r.date?' · '+new Date(r.date).toLocaleString():''),r.name))
 if(!files.has(viewing+'.mp4'))$('main').querySelector('[download]').remove()
 $('versions').value=viewing
 $('versions').onchange=()=>{$('player').pause();viewing=$('versions').value;reviewScreen()}
 $('renderStatus').textContent=(viewing===p.output?'Current export':viewing===p.reviewDraft?'Current review draft · preview quality':'Earlier version · the edit may have changed')+(current.track?' · '+current.track:'')
 $('xmlReview').disabled=viewing!==p.output
 on('xmlReview',()=>task(()=>downloadXML(p.movieFps)))
 const draw=()=>{
 const rows=current.notes||[]
 $('notes').innerHTML='<small>'+viewing+' feedback</small><textarea id="comment" placeholder="Note at playhead"></textarea>'+button('Add comment','add')
 const store=notes=>task(async()=>{await save('review',{target:viewing,review:notes},false);current.notes=notes;draw()})
 on('add',()=>{const text=$('comment').value.trim(),at=$('player').currentTime
 if(text)store([...rows,{text,at,source:sourceAt(current.parts,at)}])})
 rows.forEach((r,i)=>{
 const row=el('article'),jump=el('button',time(r.at)),change=el('button','Edit'),done=el('button',r.done?'Reopen':'Resolve'),remove=el('button','Delete')
 jump.onclick=()=>{$('player').currentTime=r.at}
 change.onclick=()=>{const text=prompt('Edit note',r.text);if(text)store(rows.map(v=>v===r?{...v,text}:v))}
 done.onclick=()=>store(rows.map(v=>v===r?{...v,done:!r.done}:v))
 remove.onclick=()=>{if(confirm('Delete this note?'))store(rows.filter(v=>v!==r))}
 row.append(jump,change,done,remove,el('p',(r.done?'✓ ':'')+r.text),el('small',r.source==null?'Legacy note':'Source '+time(r.source)));$('notes').append(row)
 })
 if(p.legacyNotes?.length)$('notes').append(el('p','Earlier unassigned notes'),...p.legacyNotes.map(n=>el('p',time(n.at)+' '+n.text)))
 }
 on('feedback',()=>downloadBlob(new Blob([(current.notes||[]).map(r=>viewing+' · '+time(r.at)+(r.source==null?'':' · source '+time(r.source))+' · '+(r.done?'Resolved':'Open')+' · '+r.text).join('\n')]),viewing+'-feedback.txt'))
 draw();attachSharing(current)
 if(current.draft)$('xmlReview').hidden=true
 addFinishStep();ownerReview(current)
}
function sceneSignature(x,s){
 const start=x.words[s.i].a,end=x.words[s.j].b
 return JSON.stringify([x.words.slice(s.i,s.j+1).map(w=>w.cut?null:w.t),x.kept.filter(([a,b])=>a<end&&b>start).map(([a,b])=>[Math.max(start,a),Math.min(b,end)])])
}
async function titleLayer(s,kind,custom,back='',level){
 const style=typePins.find(v=>v.name===kind)?.k
 if(style==null)throw Error('Reselect the title style for this highlight.')
 const [a,b]=sceneRange(s.i,s.j),shadow=style===302
 const canvas=makeCanvas(p.w,p.h*(shadow?2:1)),sequence=[]
 if(style===304){
 paintStrips(canvas,custom||words(s.i,s.j),level)
 sequence.push({start:0,file:await autoPNG(canvas)})
 }else for(const q of timeShadow(custom||words(s.i,s.j),s.i,s.j,Math.max(1,b-a))){
 if(shadow)shadowArt(canvas,q.text,back)
 else paintType(canvas,style,q.text)
 sequence.push({start:q.start,file:await autoPNG(canvas)})
 }
 return {kind,custom,back,level,sequence,art:sequence[0].file,file:''}
}
async function alignScenes(x,only){
 const previous=p
 try{
 p=x
 for(const s of x.scenes){
 if(only&&s!==only)continue
 if(s.kind==='Highlight'||!words(s.i,s.j))continue
 const before=previous.scenes.find(a=>a.i===s.i)
 if(!s.stale&&before&&sceneSignature(previous,before)===sceneSignature(x,s))continue
 if(!s.layers){if(s.file?.startsWith('scene-')){s.stale=true;s.file=''}continue}
 const v=s.layers.visual,t=s.layers.type
 if(!t&&!v?.file?.startsWith('scene-'))continue
 wait('Updating highlight '+(x.scenes.indexOf(s)+1)+'…')
 if(v?.file?.startsWith('scene-')){
 if(!v.recipe){s.stale=true;s.file='';continue}
 const [a,b]=sceneRange(s.i,s.j),r={...v.recipe,i:s.i,j:s.j}
 if(r.poses)r.poses=Array.from({length:Math.max(1,b-a)},(_,i)=>r.poses[Math.floor(i*r.poses.length/Math.max(1,b-a))])
 v.file=(await request('speaker',r)).file
 }
 if(t){
 if(t.custom===undefined&&!s.automatic){s.stale=true;s.file='';continue}
 s.layers.type=await titleLayer(s,t.kind,t.custom,t.back,t.level)
 }
 s.stale=false;await combineScene(s)
 }
 }finally{p=previous}
}
function checkpoint(x){
 const fields=['joinPlan','words','scenes','color','subtitles','music','track','musicRange','loopSeconds','volume','duck','shots','fades','gaps','gapKeeps','gapRestores','gapOffsets','gapTargetFrames','previousHighlights']
 return structuredClone(Object.fromEntries(fields.map(k=>[k,x[k]])))
}
function attachTools(){
 if(!p)return
 const control=el('button','Project tools · saved locally')
 control.id='projectTools'
 control.onclick=()=>{
 const d=sheet('Project tools','<p>Saved on this browser only. Transfer a backup to continue on another device.</p><div class="row"><button id="pack">Transfer</button><button id="space">Storage</button><button id="checkpoint">Set restore point</button><button id="revert">Restore point</button><button id="toolsClose">Close</button></div><p>One restore point stays with this project on this device. Setting a new one replaces it. A Transfer file is your portable backup.</p>')
 try{
 const last=localStorage.getItem('transfer:'+p.id)
 const remind=document.createElement('input');remind.type='checkbox';remind.checked=localStorage.getItem('backupReminder')==='yes'
 remind.onchange=()=>localStorage.setItem('backupReminder',remind.checked?'yes':'no')
 const label=el('label','Remind me before closing a project with unsaved backup changes ')
 label.append(remind)
 $('revert').parentElement.after(el('p',last?'Last backup requested '+new Date(JSON.parse(last).at).toLocaleString():'No backup requested here yet'),label)
 }catch{}
 $('revert').disabled=!p.restorePoint
 $('pack').onclick=()=>{d.close();transfer()}
 $('space').onclick=()=>{d.close();storagePanel()}
 $('checkpoint').onclick=()=>{d.close();task(async()=>{await save('restorePoint',checkpoint(p),false);msg('Restore point saved on this device')})}
 $('revert').onclick=()=>{if(confirm('Restore the saved edit decisions?')){d.close();mixDrafts.delete(p.id);if($('colorPanel'))$('colorPanel').skip=true;task(async()=>{await save('checkpoint',p.restorePoint,false);go(1)})}}
 $('toolsClose').onclick=()=>d.close()
 }
 if($('ownerMore'))$('ownerMore').append(control);else $('main').querySelector('section')?.append(control)
}

// Keep a requested pause length, shifting only the splice inside measured silence.
async function lowMotion(gap,n){
 if(!gap.interior||n<2||gap.max!==gap.limit||n>=gap.limit)return null
 const r=await reader(previewSource(p)),c=makeCanvas(36,36),g=c.getContext('2d',{willReadFrequently:true})
 let best=null
 async function samples(f){
 const im=await r.frame(f/30)
 g.drawImage(im,0,0,36,36)
 return g.getImageData(0,0,36,36).data
 }
 try{
 for(const left of new Set([.5,.25,.75,.1,.9].map(f=>Math.max(1,Math.min(n-1,Math.round(n*f)))))){
 const a=await samples(gap.start+left-1),b=await samples(gap.end-(n-left))
 let difference=0
 for(let i=0;i<a.length;i+=4)difference+=Math.abs(a[i+1]-b[i+1])
 if(!best||difference<best.score)best={left,score:difference}
 }
 return best.left
 }finally{r.close()}
}
async function auditionJoin(gap,n){
 const original=p,x=structuredClone(p)
 x.gapKeeps={...x.gapKeeps,[gap.id]:n};x.gapRestores={...x.gapRestores,[gap.id]:n>gap.max}
 const left=await lowMotion(gap,n).catch(()=>null)
 x.gapOffsets={...x.gapOffsets,[gap.id]:left}
 timeline(x)
 if(!x.editedFrames)throw Error('Keep some speech to review the join.')
 let blob
 try{
 p=x
 const mid=Math.round(cutMap().toCut((gap.start+gap.end)/60)*30)
 blob=await renderRange(0,0,{preview:true,window:[Math.max(0,mid-36),Math.min(x.editedFrames,mid+36)]})
 }finally{p=original}
 const url=URL.createObjectURL(blob)
 const d=sheet('Review pause','<video id="joinMovie" playsinline controls loop></video><p>Camera and speech · '+(n/30).toFixed(2)+'s retained. '+(left==null?'':'Compared nearby joins for similar frames. ')+'If the movement still jumps, leave more time or cover the cut with B-roll.</p><div class="row"><button id="acceptJoin" class="primary">Apply this join</button><button id="dismissJoin">Cancel</button></div>')
 const v=$('joinMovie');v.src=url;v.play().catch(()=>{})
 d.addEventListener('close',()=>{v.pause();URL.revokeObjectURL(url)})
 $('dismissJoin').onclick=()=>d.close()
 $('acceptJoin').onclick=()=>{d.close();task(async()=>{
 const before=payload()
 await save('edit',{...before,gapOffsets:x.gapOffsets,gapKeeps:x.gapKeeps,gapRestores:x.gapRestores,done:false},true,recordEdit(before))
 })}
}
async function purgeProject(x){
 if(ownerEntries(x.id).length&&!confirm('This project has review links. They stay online after local deletion. Use Links to revoke them or save your private owner file. Continue deleting only local media?'))return
 if(!confirm('Permanently delete '+x.title+' and all its local media?'))return
 if(!confirm('This cannot be undone. Delete permanently?'))return
 const tx=(await db).transaction(['projects','files'],'readwrite'),store=tx.objectStore('projects'),read=store.get(x.id)
 await new Promise((ok,no)=>{
 tx.oncomplete=()=>ok();tx.onabort=()=>no(Error('Project changed. Open Trash again.'))
 read.onsuccess=()=>{
 if(!read.result?.trash||read.result.version!==x.version){tx.abort();return}
 tx.objectStore('files').delete(IDBKeyRange.bound(x.id+'/',x.id+'/\uffff'))
 store.delete(x.id)
 }
 })
 checkpoints.delete(x.id);mixDrafts.delete(x.id);try{sessionStorage.removeItem('editing:'+x.id)}catch{}
 await videoMenu(true)
}

function compareTakes(mutate){
 const groups=new Map()
 p.words.forEach((w,i)=>{
 if(w.auto!=='retake'||!w.cut)return
 const key=w.group??i
 if(!groups.has(key))groups.set(key,[])
 groups.get(key).push(i)
 })
 const d=sheet('Compare takes','<p>Last matching take is kept. Check the final delivery for a complete ending before committing to it.</p><video id="takeMovie" controls playsinline></video><div id="comparisons"></div><button id="takeClose">Close</button>')
 const v=$('takeMovie')
 v.src=path(previewSource(p))
 const play=(start,end)=>{
 const a=p.words[start].a/30,b=p.words[end].b/30
 v.currentTime=Math.max(0,a-.12)
 v.ontimeupdate=()=>{if(v.currentTime>b+.15)v.pause()}
 v.play().catch(()=>msg('Use the original player or rebuild your proxy.'))
 }
 for(const indices of groups.values()){
 const i=indices[0],j=indices.at(-1),last=p.words.findIndex((w,k)=>k>j&&!w.cut)
 const row=el('article'),before=el('button','Earlier'),after=el('button','Kept take'),restore=el('button','Restore this attempt')
 before.onclick=()=>play(i,j);after.disabled=last<0
 let end=last
 if(last>=0){
 while(end+1<p.words.length&&!p.words[end+1].cut&&p.words[end].b-p.words[last].a<30*18)end++
 after.onclick=()=>play(last,end)
 }
 const excerpt=(a,b)=>p.words.slice(a,b+1).map(w=>w.t).join(' ')
 row.append(el('small',time(p.words[i].a/30)+' · earlier'),el('p',excerpt(i,j)))
 if(last>=0){
 row.append(el('small',time(p.words[last].a/30)+' · kept'),el('p',excerpt(last,end)))
 if((end-last+1)<Math.min(5,indices.length)||!/[.!?…]$/.test(p.words[end].t))row.append(el('p','Check whether the kept take ends early.'))
 }
 restore.onclick=()=>{d.close();mutate(x=>{for(const k of indices){undoSpeech(x.words[k]);x.words[k].kept=true}})}
 row.append(before,after,restore);$('comparisons').append(row)
 }
 $('takeClose').onclick=()=>d.close()
 d.addEventListener('close',()=>{v.pause();v.removeAttribute('src')})
}
addEventListener('beforeunload',event=>{
 if(!p||localStorage.getItem('backupReminder')!=='yes')return
 if(JSON.parse(localStorage.getItem('transfer:'+p.id)||'null')?.version===p.version)return
 event.preventDefault();event.returnValue=true
})
async function sampleEncoder(M){
 const c=makeCanvas(640,360);c.getContext('2d').fillRect(0,0,640,360)
 const target=new M.BufferTarget(),out=new M.Output({format:new M.Mp4OutputFormat(),target})
 const video=new M.CanvasSource(c,{codec:'avc',bitrate:1000000}),audio=new M.AudioBufferSource({codec:'aac',bitrate:128000})
 out.addVideoTrack(video,{frameRate:30});out.addAudioTrack(audio)
 await out.start()
 await audio.add(new AudioBuffer({length:4800,sampleRate:48000,numberOfChannels:2}));audio.close()
 for(let i=0;i<3;i++)await video.add(i/30,1/30)
 video.close();await out.finalize()
 const input=new M.Input({source:new M.BlobSource(new Blob([target.buffer])),formats:M.ALL_FORMATS})
 try{
 const frame=await new M.CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(0)
 const sound=await new M.AudioBufferSink(await input.getPrimaryAudioTrack()).getBuffer(0)
 return !!(frame&&sound)
 }finally{input.dispose()}
}
async function checkDevice(file,box){
 try{
 const M=Mediabunny,track=await Promise.all([M.canEncodeVideo('avc',{width:640,height:360,bitrate:1000000}),M.canEncodeAudio('aac')])
 const ok=track.every(Boolean)&&await sampleEncoder(M).catch(()=>false)
 const storage=await navigator.storage.estimate()
 if(!box.isConnected)return
 box.textContent=(ok?'MP4 sample passed at 360p.':'MP4 sample unavailable. Try a short export or XML.')+' File '+mb(file.size)+' · estimated space '+mb(storage.quota-storage.usage)+'. '+(file.size*2>storage.quota-storage.usage?'Storage is tight. Back up and free space before importing.':'')
 }catch{box.textContent='Use a short sample to check export support on this device.'}
}
