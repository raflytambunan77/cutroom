function codecSession(file){
 const worker=new Worker('proxy-worker.js?v=398')
 let pending,first=true,timer
 return {
 run(job,progress=()=>{}){return new Promise((ok,no)=>{
 if(job.kind==='frames')timer=setTimeout(()=>{worker.terminate();no(Error('Original video decoding timed out. Retry the render or use a device with hardware decoding.'))},90000)
 pending=no
 worker.onerror=e=>{clearTimeout(timer);no(Error(e.message||'Video decoder failed.'))}
 worker.onmessage=({data})=>{
 if(data.error||data.result)clearTimeout(timer)
 if(data.error)no(Error(data.error))
 else if(data.result)ok(data.result)
 else progress(data)
 }
 worker.postMessage({...job,file:first?file:null});first=false
 })},
 close(){clearTimeout(timer);worker.terminate();pending?.(new DOMException('Canceled','AbortError'))}
 }
}
async function withDecoder(file,job){
 const decoder=codecSession(file)
 try{return await decoder.run(job)}finally{decoder.close()}
}
function originalReader(blob,duration,fps=30){
 const decoder=codecSession(blob)
 return {duration,async frame(t){
 const [frame]=await decoder.run({kind:'frames',start:t,count:1})
 return createImageBitmap(frame)
 },async *frames(times){
 for(let i=0;i<times.length;){
 let count=1
 while(count<6&&i+count<times.length&&Math.abs(times[i+count]-times[i]-count/fps)<.001)count++
 const batch=await decoder.run({kind:'frames',start:Math.floor(times[i]*fps)/fps,first:Math.floor(times[i]*fps),count,fps})
 if(batch.length<count-1)throw Error('Original footage ended before the cut. Check the source file.')
 for(let j=0;j<count;j++){
 const canvas=await createImageBitmap(batch[Math.min(j,batch.length-1)])
 try{yield {canvas}}finally{canvas.close()}
 }
 i+=count
 }
 },close(){decoder.close()}}
}
function importPreview(file,v,notice,compat){
 const links=[]
 function link(blob){const url=URL.createObjectURL(blob);links.push(url);return url}
 let decoder,proxy,closed=false,started=false,failed=false,timer,report=wait
 function stop(){closed=true;clearTimeout(timer);decoder?.close();v.onerror=null;v.pause();v.removeAttribute('src');v.load();links.forEach(url=>URL.revokeObjectURL(url))}
 function progress(text){
 notice.textContent=text
 if(started)report(text)
 }
 function prepare(){
 if(proxy||closed)return proxy
 clearTimeout(timer)
 v.onerror=null;v.pause();v.removeAttribute('src');v.load()
 decoder=editingProxy(file)
 progress('Preparing an editing proxy on this device…')
 compat.textContent='The original stays attached for final video and XML export.'
 proxy=decoder.run({kind:'proxy'},data=>{
 if(closed)return
 if(data.poster)v.poster=link(data.poster)
 if(data.percent!=null)progress('Creating editing proxy · '+data.percent+'%')
 }).then(blob=>{
 if(closed)return
 v.onerror=()=>{notice.textContent='Proxy playback failed. Start editing to use software playback.'}
 v.onloadedmetadata=()=>{notice.textContent='Proxy preview · '+time(v.duration)+' · '+v.videoWidth+' × '+v.videoHeight}
 v.src=link(blob)
 progress('Editing proxy ready')
 return blob
 }).catch(e=>{
 if(!closed){failed=true;notice.textContent='Proxy failed. '+e.message;compat.textContent='You can still try software playback in the editor.'}
 }).finally(()=>decoder.close())
 return proxy
 }
 const metadata=(async()=>{
 const M=Mediabunny,input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS})
 try{
 const track=await input.getPrimaryVideoTrack()
 if(!track)return {}
 const w=track.displayWidth,h=track.displayHeight
 const decode=await track.canDecode().catch(()=>false)
 return {w,h,software:!decode,needsProxy:!decode||track.codec==='hevc'||Math.max(w,h)>1920}
 }catch{return {}}finally{input.dispose()}
 })()
 v.onerror=prepare
 v.onloadedmetadata=()=>{if(!proxy)notice.textContent=time(v.duration)+' · '+v.videoWidth+' × '+v.videoHeight+' · Original'}
 v.onloadeddata=()=>clearTimeout(timer)
 timer=setTimeout(()=>{if(!closed&&v.readyState<2)prepare()},5000)
 v.src=link(file)
 metadata.then(info=>{if(info.needsProxy)prepare()})
 const ready=async(update=wait)=>{
 report=update
 started=true;v.pause()
 const info=await metadata
 if(v.error||v.readyState<2&&info.needsProxy)prepare()
 if(proxy)report(notice.textContent)
 const blob=await proxy
 if(closed)throw new DOMException('Canceled','AbortError')
 return {blob,software:info.software||failed}
 }
 return {ready,stop}
}
function previewSource(x){return x.proxy&&files.has(x.proxy)?x.proxy:x.source}

// Match common fractional rates exactly. Use a stable rate for variable-frame-rate sources.
async function proxyRate(track){
 const stats=await track?.computePacketStats(150).catch(()=>null)
 const fps=stats?.averagePacketRate
 if(!Number.isFinite(fps)||fps<=0)return 30
 const rates=[15,24000/1001,24,25,30000/1001,30,48,50,60000/1001,60]
 const closest=rates.reduce((a,b)=>Math.abs(fps-a)<Math.abs(fps-b)?a:b)
 if(Math.abs(fps-closest)<.3)return closest
 return Math.max(1,Math.min(60,Math.round(fps)))
}
function editingProxy(file){
 const jobs=new Set()
 let stopped=false,conversion
 function close(){
 stopped=true
 if(conversion?.state==='executing')conversion.cancel().catch(()=>{})
 for(const job of jobs)job.close()
 }
 async function run(_,report){
 const M=Mediabunny,input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS})
 let seconds=0,fps=30
 try{
 const track=await input.getPrimaryVideoTrack()
 seconds=await input.computeDuration()
 fps=await proxyRate(track)
 if(track&&await track.canDecode()&&M.Conversion&&!stopped){
 const w=track.displayWidth,h=track.displayHeight,scale=Math.min(1,960/Math.max(w,h))
 const target=new M.BufferTarget()
 const output=new M.Output({target,format:new M.Mp4OutputFormat()})
 conversion=await M.Conversion.init({input,output,tracks:'primary',
 video:{width:Math.round(w*scale/2)*2,height:Math.round(h*scale/2)*2,fit:'contain',codec:'avc',frameRate:fps,bitrate:Math.round(1800000*Math.max(1,fps/30)),keyFrameInterval:.25,forceTranscode:true,allowRotationMetadata:false},
 audio:{codec:'aac',bitrate:128000}})
 if(!stopped&&conversion.isValid&&!conversion.discardedTracks.length){
 let last=-1
 conversion.onProgress=n=>{
 const percent=Math.floor(n*100)
 if(percent>last){last=percent;report({percent})}
 }
 await conversion.execute()
 if(target.buffer?.byteLength)return new Blob([target.buffer],{type:'video/mp4'})
 }
 }
 }catch(e){if(!stopped)console.warn('Using local software preview',e.message)}
 finally{input.dispose()}
 if(stopped)throw new DOMException('Canceled','AbortError')
 const cores=navigator.hardwareConcurrency||2,ram=navigator.deviceMemory||4
 const limited=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
 const lanes=limited?1:cores>=16&&ram>=16?5:cores>=12&&ram>=8?4:cores>=10&&ram>=8?3:cores>=6&&ram>=4?2:1
 const count=Number.isFinite(seconds)&&seconds>=10?Math.min(lanes,Math.max(2,Math.floor(seconds/6))):1
 async function part(job,update){
 if(stopped)throw new DOMException('Canceled','AbortError')
 const session=codecSession(file);jobs.add(session)
 try{return await session.run({...job,fps},update)}finally{session.close();jobs.delete(session)}
 }
 if(count>1){
 try{
 const levels=Array(count).fill(0),total=Math.round(seconds*fps)
 const pieces=await Promise.all(levels.map((_,i)=>{
 const first=Math.floor(i*total/count),last=Math.floor((i+1)*total/count)
 return part({kind:'piece',first,count:last-first},data=>{
 if(data.poster)return report(data)
 levels[i]=data.percent
 report({percent:Math.floor(levels.reduce((a,b)=>a+b,0)/count*.98)})
 })
 }))
 return await part({kind:'join',pieces})
 }catch(e){
 for(const session of jobs)session.close()
 if(stopped)throw e
 console.warn('Switching to a single preview worker',e.message)
 }
 }
 return part({kind:'proxy'},report)
 }
 return {run,close}
}
