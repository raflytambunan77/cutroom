// Decode bounded windows. Keep a single global silence threshold across window joins.
async function scanRecording(file,project,language,report=wait,signal,range){
 const M=Mediabunny,input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS})
 try{
 const duration=await input.computeDuration(),track=await input.getPrimaryAudioTrack()
 if(!track)return []
 if(!range&&duration<=90&&file.size<128*1048576&&language)return recognizeWindow(file,language,project,report,signal)
 if(!await track.canDecode()) {
 if(duration>90)throw Error('Browser cannot stream this audio codec. Use AAC or supply a timed transcript.')
 if(range)throw Error('Local retry needs a browser-decodable audio track.')
 if(language)return recognizeWindow(file,language,project,report,signal)
 const b=await audioBuffer(file,16000);project.silences=measureSilence(b.getChannelData(0),project);return []
 }
 const sink=new M.AudioBufferSink(track),rms=[],words=[]
 const total=Math.round(duration*30),end=range?.[1]??total
 for(let lo=range?.[0]??0;lo<end;lo+=1800){
 signal?.throwIfAborted()
 const hi=Math.min(lo+1800,end),a=Math.max(0,lo-(language?60:0)),b=Math.min(total,hi+(language?60:0))
 const start=a/30,n=Math.ceil((b-a)*16000/30),channels=Math.min(2,track.numberOfChannels)
 const raw=new AudioBuffer({length:n,sampleRate:16000,numberOfChannels:channels})
 for await(const block of sink.buffers(Math.max(0,start-.1),b/30)){
 signal?.throwIfAborted()
 const z=block.buffer,base=Math.round((block.timestamp-start)*16000)
 for(let k=0;k<channels;k++){
 const data=z.getChannelData(k),out=raw.getChannelData(k)
 for(let j=Math.max(0,-base);j<Math.min(n-base,Math.round(z.duration*16000));j++){
 const l=Math.floor(j*z.sampleRate/16000),h=Math.min(data.length,Math.max(l+1,Math.floor((j+1)*z.sampleRate/16000)))
 let sum=0
 for(let m=l;m<h;m++)sum+=data[m]
 out[base+j]=sum/(h-l)||0
 }
 }
 }
 const peak=new Float32Array(n)
 for(let k=0;k<channels;k++){const c=raw.getChannelData(k);for(let j=0;j<n;j++)peak[j]=Math.max(peak[j],Math.abs(c[j]))}
 for(let i=lo-a;i<hi-a;i++){
 let power=0
 for(let j=Math.floor(i*16000/30);j<Math.floor((i+1)*16000/30);j++)power+=peak[j]**2
 rms.push(Math.sqrt(power/533))
 }
 if(language){
 const part=await recognizeWindow(raw,language,{},s=>report(time(lo/30)+' / '+time(end/30)+' · '+s),signal)
 for(const w of part){
 const mid=a+(w.a+w.b)/2
 if(mid<lo||mid>=hi)continue
 const prev=words.at(-1)
 if(prev&&prev.b>w.a+a&&prev.t.toLowerCase()===w.t.toLowerCase())continue
 words.push({...w,a:w.a+a,b:w.b+a})
 }
 }
 }
 if(!range)project.silences=quietLevels(rms,project)
 return words
 }finally{input.dispose()}
}
function speech(file,language,project,report,signal){project.language=language;return scanRecording(file,project,language,report,signal)}
function cleanupRows(x){
 const takes=earlierTakes(x.words,x.scenes)
 return [...takes,...speechCandidates(x.words,x.scenes).filter(r=>r.key!=='retake')]
}
const defaultGapFrames=3 // Three frames on the 30 fps edit timeline retain 0.10 seconds.
function applyPlan(d,rows,quiet){
 if(quiet){d.gaps=true;d.gapTargetFrames??=defaultGapFrames}
 for(const r of rows)for(let i=r.i;i<r.j;i++){
 const w=d.words[i]
 if(!w.cut&&!w.kept)Object.assign(w,{cut:true,flag:false,auto:r.key,group:r.i,reviewBefore:w.flag})
 }
}
async function newProjectWrite(x,entries){
 const total=entries.reduce((n,[key,b])=>n+b.size,0)
 await requireSpace(total)
 await commit(x,new Map(entries),false,{format:2,origin:x.originId?'Imported copy':'Initial import',started:Date.now(),undo:[],redo:[]})
}
async function requireSpace(bytes){
 const q=await navigator.storage?.estimate().catch(()=>null)
 if(q&&bytes>q.quota-q.usage)throw Error('This operation needs '+mb(bytes)+' of browser storage. Free space in Project tools first.')
}
async function orphanList(){
 const keys=await storeOp('files','getAllKeys'),ids=new Set(await storeOp('projects','getAllKeys'))
 return keys.filter(k=>/^[a-f0-9]{32}\/[^/]+$/.test(k)&&!ids.has(k.split('/')[0]))
}
async function clearOrphans(keys){
 const tx=(await db).transaction(['files','projects'],'readwrite')
 return new Promise((ok,no)=>{
 tx.onabort=()=>no(Error('Cleanup failed. Retry after closing other tabs.'));tx.oncomplete=()=>ok()
 for(const k of keys){
 const read=tx.objectStore('projects').getKey(k.split('/')[0])
 read.onsuccess=()=>{if(!read.result)tx.objectStore('files').delete(k)}
 }
 })
}
async function orphanTools(parent){
 const keys=await orphanList()
 if(!keys.length||!parent.isConnected)return
 let size=0
 for(const k of keys)size+=(await storeOp('files','get',k))?.size||0
 const list=el('details'),clear=el('button','Remove abandoned imports')
 list.append(el('summary',keys.length+' files from unfinished imports · '+mb(size)),el('p',keys.map(k=>k.split('/')[1]).join(', ')),clear)
 parent.append(list)
 clear.onclick=async()=>{
 if(!confirm('Remove only these unfinished imports?')||!confirm('Permanently delete '+mb(size)+'?'))return
 try{await clearOrphans(keys);list.remove();msg('Storage cleanup finished')}catch(e){alert(e.message)}
 }
}
