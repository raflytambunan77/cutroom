// Audition newly attached media against the selected review's word timings.
function installRollPreview(record,script,video,screen,toolbar){
 const clips=[]
 for(const s of p.scenes){
 if(!s.file||!files.has(s.file)||!record.pending&&(!s.reviewRoll||record.sceneFiles?.includes(s.file)||p.output||p.reviewDraft))continue
 const span=script.filter(w=>w.index>=s.i&&w.index<=s.j&&!p.words[w.index]?.cut)
 if(span.length)clips.push({file:s.file,framing:sceneFraming(s),start:span[0].a,end:span.at(-1).b})
 }
 if(!clips.length)return
 const label=el('label'),toggle=el('input')
 toggle.type='checkbox';toggle.checked=true;toggle.id='rollOverlay'
 label.append(toggle,' Local B-roll')
 const caption=el('small')
 const indicate=()=>{caption.textContent=toggle.checked?'Local preview · publish to update the shared video':'Showing saved footage'}
 label.append(caption);indicate()
 label.title='Preview attached visuals here. Publish a revision to update the shared link.'
 toolbar.insertBefore(label,$('latestCut'))
 let active,layer,frame
 function clear(){
 layer?.pause?.();layer?.remove();layer=null;active=null
 }
 function sync(){
 cancelAnimationFrame(frame)
 if(!video.isConnected||!toggle.checked)return clear()
 const t=record.pending?video.timeline.toCut(sourceTime(video)):video.currentTime
 const clip=clips.find(c=>t>=c.start&&t<c.end)
 if(clip!==active){
 clear()
 if(clip){
 active=clip
 const image=files.get(clip.file)?.type?.startsWith('image/')||/\.(png|jpe?g|webp|avif|gif)$/i.test(clip.file)
 layer=el(image?'img':'video');layer.id='localRoll'
 layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;background:black;border:0;margin:0;max-height:none'
 if(!image){layer.muted=true;layer.loop=true;layer.playsInline=true;layer.onloadedmetadata=sync}
 layer.onerror=event=>{if(layer===event.target){toggle.checked=false;clear();msg('Cannot preview this visual. Try H.264 MP4 or a JPEG.')}}
 if(clip.framing?.fit==='fill'){layer.style.objectFit='cover';layer.style.objectPosition=clip.framing.x+'% '+clip.framing.y+'%'}
 layer.src=path(clip.file);screen.append(layer)
 }
 }
 if(layer?.tagName==='VIDEO'&&layer.duration>0){
 const start=clip.framing?.start||0,hold=clip.framing?.end==='hold'
 const pos=hold?Math.min(layer.duration-.025,start+t-clip.start):start+(t-clip.start)%Math.max(.025,layer.duration-start)
 if(!layer.seeking&&Math.abs(layer.currentTime-pos)>(video.paused ? .025 : .12))layer.currentTime=pos
 layer.playbackRate=video.playbackRate
 if(hold&&pos>=layer.duration-.025||video.paused||video.seeking||video.readyState<3)layer.pause()
 else if(layer.paused)layer.play().catch(()=>{})
 }
 if(!video.paused)frame=requestAnimationFrame(sync)
 }
 toggle.onchange=()=>{indicate();sync()}
 for(const event of ['play','pause','timeupdate','seeked','loadedmetadata','ratechange'])video.addEventListener(event,sync)
 sync()
}

// Use one edited-time media stream for the working player and its published draft.
const reviewMixJobs=new WeakMap()
function reviewMixKey(fps=exportFormat(p).fps,settings={},volume=p.volume){
 const {look=p.color,captions=p.subtitles,duck=p.duck,fades=p.fades}=settings
 const edit={...p,color:look||null,subtitles:captions?.enabled?captions:null,duck:!!duck,fades:fades||[.1,.25],volume}
 return JSON.stringify(['review',p.id,p.source,previewSource(p),editSignature(edit),fps,p.w,p.h,p.words.map(w=>[w.a,w.b]),p.scenes.map(s=>!!s.layers?.type)])
}
async function waitForReviewMix(job,info,signal){
 signal.throwIfAborted()
 job.info=info
 info.textContent=job.message
 let cancel
 try{
  return await Promise.race([job.movie,new Promise((_,reject)=>{
   cancel=()=>reject(signal.reason)
   signal.addEventListener('abort',cancel,{once:true})
  })])
 }finally{
  signal.removeEventListener('abort',cancel)
  job.info=null
 }
}
function installReviewMix(record,video,status,screen,latest){
 const key=reviewMixKey(),controller=new AbortController(),signal=controller.signal
 const job={key,message:'Preparing review…'}
 const summary=[p.music?p.track+' · '+p.volume+'%':'',record.warning].filter(Boolean).join(' · ')||'Full cut ready'
 const banner=el('button','Preparing review…')
 banner.id='mixProgress'
 banner.style.cssText='position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:94%;width:max-content;white-space:normal;z-index:2'
 screen.append(banner)
 const play=video.tryPlay
 let url,queued=false
 const report=text=>{
  job.message=text
  if(job.info)job.info.textContent=text
  banner.textContent=text+(queued?' · Cancel autoplay':' · Play when ready')
  status.textContent=text
 }
 video.tryPlay=banner.onclick=()=>{queued=!queued;report(job.message)}
 video.controls=false
 latest.hidden=true
 report(job.message)
 const observer=new MutationObserver(()=>{
  if(video.isConnected)return
  observer.disconnect()
  controller.abort()
  video.pause()
  if(url)URL.revokeObjectURL(url)
 })
 observer.observe($('main'),{childList:true,subtree:true})
 const fail=error=>{
  if(signal.aborted)return
  reviewMixJobs.delete(record)
  banner.hidden=false
  status.textContent=error.message||'Review unavailable'
  video.controls=false
  banner.textContent='Retry review preview'
  video.tryPlay=banner.onclick=()=>{if(!busy){observer.disconnect();if(url)URL.revokeObjectURL(url);reviewScreen()}}
  latest.hidden=false
 }
 reviewMixJobs.set(record,job)
 job.movie=previewCache?.key===key&&previewCache.movie.type==='video/mp4'?Promise.resolve(previewCache.movie):
  renderRange(0,0,{preview:true,reviewDraft:true,signal,report},true)
 job.movie.then(movie=>{
  if(signal.aborted||!video.isConnected)return
  previewCache={key,movie}
  url=URL.createObjectURL(movie)
  video.onerror=()=>{if(previewCache?.key===key)previewCache=null;fail(Error('This browser could not play the review MP4.'))}
  video.addEventListener('loadedmetadata',()=>{
   if(signal.aborted)return
   banner.hidden=true
   video.controls=true
   video.tryPlay=play
   status.textContent=summary
   if(queued&&!document.querySelector('dialog[open]'))play()
  },{once:true})
  video.src=url
 }).catch(fail)
}
