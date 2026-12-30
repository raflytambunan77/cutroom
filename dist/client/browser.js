// Cutroom 3.0: all project operations stay on this origin.
const urls=new Map(),files=new Map(),found=new Map()
let resultId,deleteTicket
const uid=()=>crypto.randomUUID().replaceAll('-','')
const db=new Promise((ok,no)=>{
 const r=indexedDB.open('cutroom-browser-v3',1)
 r.onupgradeneeded=()=>{for(const name of ['projects','files'])r.result.createObjectStore(name)}
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
})
async function storeOp(name,method,...args){
 const tx=(await db).transaction(name,method.startsWith('get')?'readonly':'readwrite')
 const r=tx.objectStore(name)[method](...args)
 return new Promise((ok,no)=>{tx.oncomplete=()=>ok(r.result);tx.onabort=()=>no(tx.error||Error('Storage full. Export a backup.'))})
}
async function readProjectMedia(id){
 const tx=(await db).transaction(['projects','files'],'readonly')
 const range=IDBKeyRange.bound(id+'/',id+'/\uffff')
 const project=tx.objectStore('projects').get(id),media=tx.objectStore('files')
 // Ordered keys and blobs come from one consistent snapshot, even across tabs.
 const keys=media.getAllKeys(range),blobs=media.getAll(range)
 await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('Unable to read project files.'))})
 if(!project.result||project.result.trash)throw Error('Reopen the video library to select a saved project.')
 resetFiles()
 keys.result.forEach((key,i)=>bindFile(key.slice(id.length+1),blobs.result[i]))
 return project.result
}
function bindFile(key,blob){
 if(urls.has(key))URL.revokeObjectURL(urls.get(key))
 files.set(key,blob);urls.set(key,URL.createObjectURL(blob))
}
function resetFiles(){for(let u of urls.values())URL.revokeObjectURL(u);urls.clear();files.clear()}
async function saveFile(blob,key='upload-'+uid()+'.png',id=p.id){
 await storeOp('files','put',blob,id+'/'+key);bindFile(key,blob);return key
}
function sheet(heading,html){
 const d=document.createElement('dialog');d.className='transferBox'
 d.innerHTML='<h2>'+heading+'</h2>'+html
 document.body.append(d);d.onclose=()=>d.remove();d.showModal();return d
}
function downloadBlob(blob,name){
 const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function transfer(){
 const d=sheet('Move a project','<p>Save a copy with your footage, transcript, scenes and notes. Open the file in Cutroom on another device. Copies edit independently.</p><div class="row">'+(p?'<button class="primary" id="backup">Save project</button>':'')+'<button id="importProject">Open project</button><button id="dismiss">Close</button></div>')
 $('dismiss').onclick=()=>d.close()
 if(p)$('backup').onclick=()=>{d.close();task(async()=>{
 wait('Packing project…')
 const parts=[fflate.strToU8(JSON.stringify({...p,output:''})),],entries=[]
 for(const [key,blob] of files)if(!/^[VD]\d+\./.test(key)){parts.push(blob);entries.push([key,blob.type,blob.size])}
 const header=JSON.stringify({format:'cutroom3',length:parts[0].length,entries})
 downloadBlob(new Blob([String(header.length).padStart(10,'0'),header,...parts]),p.title+'.cutroom')
 try{localStorage.setItem('transfer:'+p.id,JSON.stringify({at:Date.now(),version:p.version}))}catch{}
 })}
 $('importProject').onclick=()=>{d.close();pick('.cutroom',async f=>{
 const n=Number(await f.slice(0,10).text())
 if(!(n>0&&n<=1e7))throw Error('Choose a Cutroom 3 project.')
 const meta=JSON.parse(await f.slice(10,10+n).text())
 if(meta.format!=='cutroom3')throw Error('Unsupported project.')
 let off=10+n
 const x=JSON.parse(await f.slice(off,off+=meta.length).text())
 if(!Number.isSafeInteger(x.w)||!Number.isSafeInteger(x.h)||Math.max(x.w,x.h)>4096||Math.min(x.w,x.h)<1||!Number.isSafeInteger(x.frames)||!Number.isSafeInteger(x.version)||!Array.isArray(x.scenes)||!Array.isArray(x.library))throw Error('Invalid project.')
 x.renderCount=0;x.volume=Math.max(0,Math.min(100,Number(x.volume)||0));x.thumb=String(x.thumb).startsWith('data:image/jpeg;')?x.thumb:'cutroom.svg'
 if(!Number.isSafeInteger(x.w)||!Number.isSafeInteger(x.h)||Math.max(x.w,x.h)>4096||Math.min(x.w,x.h)<1||!Number.isSafeInteger(x.frames)||!Number.isSafeInteger(x.version)||!Array.isArray(x.scenes)||!Array.isArray(x.library))throw Error('Invalid project.')
 x.renderCount=0;x.volume=Math.max(0,Math.min(100,Number(x.volume)||0));x.thumb=String(x.thumb).startsWith('data:image/jpeg;')?x.thumb:'cutroom.svg'
 if(!Array.isArray(x.words)||!meta.entries.some(e=>e[0]===x.source))throw Error('Incomplete project.')
 x.originId=x.originId||x.id;x.id=uid();x.version=0;x.output='';x.reviewDraft='';x.legacyNotes=[...(x.legacyNotes||[]),...(x.renders||[]).flatMap(r=>(r.notes||[]).map(n=>({...n,text:r.name+' · '+n.text})))];x.renders=[];x.title+=' · copy';x.trash=false
 const restored=[]
 for(const [key,mime,size] of meta.entries){
 if(!/^[\w.-]+$/.test(key)||!Number.isSafeInteger(size)||size<0||off+size>f.size)throw Error('Damaged media.')
 restored.push([key,f.slice(off,off+=size,mime)])
 }
 await newProjectWrite(x,restored);await init(x.id)
 })}
}
function options(file){
 wait('')
 return new Promise(resolve=>{
 const d=sheet('Prepare transcript','<video id="instantPreview" preload="auto" playsinline controls style="display:block;width:100%;max-height:32vh;background:#080808;border-radius:15px"></video><p id="fileStatus">Opening video on this device…</p><p id="compat" role="status"></p><p id="deviceCheck">Checking local storage and encoders…</p><div id="importSettings"><label>Speech language <select id="lang"><option>English</option><option>Indonesian</option><option>Spanish</option><option>French</option><option>German</option><option>Japanese</option><option>Portuguese</option></select></label><label style="display:flex;align-items:center;gap:8px"><input type="checkbox" checked id="lastTakeOnly">Keep last matching take · review changed endings</label><label><input id="importFillers" type="checkbox" checked> Cut filler words on import (um, uh, erm)</label><label><input id="importRepeats" type="checkbox" checked> Cut immediate repeats</label><label><input id="importGaps" type="checkbox"> Shorten pauses over 0.6s to '+(defaultGapFrames/30).toFixed(2)+'s</label><p>Keep ambiguous phrases for yellow review. Use Clean up to compare takes before applying more cuts.</p><label>Optional timed transcript instead of speech recognition<input id="subs" type="file" accept=".srt,.vtt"></label><div class="row"><button class="primary" id="startSpeech">Start editing</button><button id="cancelImport">Cancel</button></div></div><p id="importProgress" style="white-space:pre-line;line-height:1.8;font-variant-numeric:tabular-nums" role="status" hidden></p>')
 linkFillers($('importFillers'))
 const v=$('instantPreview'),notice=$('fileStatus'),compat=$('compat')
 let started=false
 $('player')?.pause()
 const preview=importPreview(file,v,notice,compat);checkDevice(file,$('deviceCheck'))
 function closeImport(){preview.stop();d.close()}
 $('startSpeech').onclick=()=>{
 started=true;d.oncancel=e=>e.preventDefault()
 $('importSettings').hidden=true;$('importProgress').hidden=false
 resolve({preview,fillers:$('importFillers').checked,repeats:$('importRepeats').checked,pauses:$('importGaps').checked,keepLast:$('lastTakeOnly').checked,language:$('lang').value.toLowerCase(),sub:$('subs').files[0],closeImport})
 }
 $('cancelImport').onclick=closeImport;d.addEventListener('close',()=>{if(!started){preview.stop();resolve(null)}})
 })
}
async function audioBuffer(blob,rate){
 const decode=async b=>new OfflineAudioContext(1,1,rate).decodeAudioData(await b.arrayBuffer())
 if(blob.size<512*1024*1024)try{return await decode(blob)}catch{}
 return decode(await withDecoder(blob,{kind:'audio',rate}))
}
let speechWorker,releaseSpeech
async function recognizeWindow(file,language,project,report=wait,signal){
 report('Reading original audio…')
 const raw=file instanceof AudioBuffer?file:await audioBuffer(file,16000),audio=new Float32Array(raw.length)
 signal?.throwIfAborted()
 let strongest,energy=0
 for(let i=0;i<raw.numberOfChannels;i++){
 const ch=raw.getChannelData(i)
 let power=0
 for(let j=0;j<ch.length;j++){audio[j]+=ch[j]/raw.numberOfChannels;power+=ch[j]*ch[j]}
 if(power>energy){energy=power;strongest=ch}
 }
 // Avoid canceling speech recorded with inverted stereo polarity.
 let mixed=0
 for(const sample of audio)mixed+=sample*sample
 if(strongest&&mixed<energy*.10)audio.set(strongest)
 const peakChannels=new Float32Array(raw.length);for(let k=0;k<raw.numberOfChannels;k++){const ch=raw.getChannelData(k);for(let j=0;j<ch.length;j++)peakChannels[j]=Math.max(peakChannels[j],Math.abs(ch[j]))}project.silences=measureSilence(peakChannels,project)
 if(!audio.some(v=>Math.abs(v)>.0006))return []
 report('Loading Whisper…')
 clearTimeout(releaseSpeech)
 const worker=speechWorker??=new Worker('speech.js?v=312',{type:'module'})
 let cancel
 try{return await new Promise((ok,no)=>{
 cancel=()=>no(new DOMException("Canceled","AbortError"))
 signal?.addEventListener("abort",cancel,{once:true})
 worker.onerror=e=>no(Error(e.message||'Cannot load Whisper.'))
 worker.onmessage=({data})=>{if(data.progress)report(data.progress);else if(data.error)no(Error(data.error));else {
 // Whisper sometimes assigns an entire quiet stretch to the next word.
 for(const w of data.chunks){
 const voiced=n=>{let sum=0;for(let i=Math.floor(n*16000/30);i<Math.floor((n+1)*16000/30);i++)sum+=Math.abs(audio[i]||0);return sum>1.5}
 let a=w.a,b=w.b
 while(a+3<b&&!voiced(a))a++
 while(a+3<b&&!voiced(b-1))b--
 if(a-w.a>8||w.b-b>8||w.b<=w.a||w.b-w.a>36)w.estimated=true
 if(a-w.a>8)w.a=a-2
 if(w.b-b>8)w.b=b+2
 }
 ok(data.chunks)
 }}
 worker.postMessage({audio,language})
 })}catch(error){worker.terminate();speechWorker=null;throw error}
 finally{signal?.removeEventListener("abort",cancel);worker.onmessage=null;worker.onerror=null;releaseSpeech=setTimeout(()=>{worker.terminate();if(speechWorker===worker)speechWorker=null},90000)}
}
function subtitles(text){
 const stamp=t=>Math.round(30*t.replace(',','.').split(':').reduce((n,x)=>60*n+Number(x),0))
 return text.replace(/\r/g,'').split(/\n\s*\n/).flatMap(block=>{
 const m=block.match(/([\d:,.]+)\s*-->\s*([\d:,.]+).*\n([\s\S]+)/)
 if(!m)return []
 const a=stamp(m[1]),len=stamp(m[2])-a,list=m[3].replace(/<[^>]+>/g,'').trim().split(/\s+/)
 return list.map((t,i)=>({t,estimated:true,a:a+Math.round(len*i/list.length),b:a+Math.round(len*(i+1)/list.length)}))
 })
}
// Pure transcript analysis. A range is [start, end), never an instruction to edit.
function speechCandidates(ws,scenes=[],details=false){
 const N=ws.length,t=ws.map(w=>w.t.toLowerCase().replace(/[^\p{L}0-9]/gu,''))
 const direct=/^(?:u+h+|u+m+|h+m+|e+r+m+|e+h+|e+m+|u+h+m+|e+h+m+|err+|a+h+h+|u+m+h+|huhh+|eee+|mmm+|ummuh+)$/
 const context=/^(?:like|actually|basically|literally|right|so|well|just|really|anyway|okay|ok|anyways|jadi|kayak|gitu|sih|kan)$/
 const lead=/^(?:so|or|and|but|well|then|uh|um)$/
 const norm=t.map(s=>({youre:'you',im:'i',were:'we',weve:'we',theyre:'they',its:'it',thats:'that',ive:'i',are:'are',youve:'you'}[s]||s))
 const boundary=i=>!i||ws[i].a-ws[i-1].b>=10||/[.!?…]$/.test(ws[i-1].t)
 const blocked=new Uint8Array(N)
 for(const s of scenes)blocked.fill(1,s.i,s.j+1)
 ws.forEach((w,i)=>{if(w.cut||w.kept)blocked[i]=1})
 const rows=[]
 if(details){
 // Show spoken hesitations and repetitions even inside a removed take.
 for(let i=0;i<N;i++){
 if(direct.test(t[i])){rows.push({key:'filler',i,j:i+1});continue}
 for(let n=3;n>=1;n--){
 if(i+2*n>N||!t[i]||ws[i+n].a-ws[i+n-1].b>38)continue
 if(t.slice(i,i+n).every((word,k)=>word===t[i+n+k])){
 rows.push({key:'repeat',i,j:i+n})
 i+=n-1
 break
 }
 }
 }
 return rows
 }
 function add(key,i,j,reason,next){
 if(i<0||j>N||i>=j)return false
 for(let k=i;k<j;k++)if(blocked[k])return false
 blocked.fill(1,i,j)
 rows.push({key,i,j,reason,next})
 return true
 }
 // Index recent starts, including partial takes that end with a changed word.
 // Only discard a rejected opening automatically when the replacement
 // repeats two substantial phrases, and the rejection is a short sentence.
 const rejection=/^(no thats not it|thats not it|let me start over|lets start over|cut that|ulang lagi|bukan begitu)$/
 for(let h=1;h<N-6;h++){
 if(!boundary(h))continue
 for(let n=2;n<=5;n++){
 if(!rejection.test(t.slice(h,h+n).join(' '))||!boundary(h+n))continue
 let a=h
 while(a>0&&h-a<75&&ws[h].a-ws[a-1].a<900&&(a===h||ws[a].a-ws[a-1].b<55))a--
 const later=' '+norm.slice(h+n,h+n+85).join(' ')+' '
 const repeated=[]
 for(let z=a;z+4<=h;z++){
 const phrase=norm.slice(z,z+4).join(' ')
 if(phrase.length>12&&later.includes(' '+phrase+' ')){repeated.push(z);z+=3}
 }
 if(repeated.length>=2&&repeated[0]-a<=24&&boundary(a))add('retake',a,h+n,'Rejected attempt followed by another delivery',h+n)
 }
 }
 const index=new Map(),matches=[]
 for(let j=0;j<N;j++){
 if(blocked[j]||!norm[j])continue
 const prev=index.get(norm[j])||[]
 for(let z=prev.length-1;z>=0&&z>=prev.length-16;z--){
 const i=prev[z],gap=j-i
 if(gap>95||ws[j].a-ws[i].a>30*40)break
 if(gap<2)continue
 let same=0
 while(same<gap&&j+same<N&&norm[i+same]===norm[j+same]&&!blocked[i+same]&&!blocked[j+same])same++
 if(same<3&&!(gap===2&&same===2))continue
 const exact=same===gap
 // A short stutter at the start of the last take can break an otherwise long match.
 let stutter=0
 if(!exact&&same===3&&j+6<N&&gap>=8&&norm.slice(j,j+3).every((v,k)=>v===norm[j+3+k]&&!blocked[j+3+k])){
 stutter=3
 while(same<gap&&j+same+3<N&&!blocked[i+same]&&!blocked[j+same+3]&&norm[i+same]===norm[j+same+3])same++
 }
 const pause=ws[j].a-ws[j-1].b
 const tail=gap-same
 const begins=k=>boundary(k)||k>0&&/^(are|so|or|well|and|but)$/.test(t[k-1])&&boundary(k-1)
 const lexical=t.slice(i,i+same).filter(w=>w.length>3&&!/^(need|this|that|were|have|will|what|they|your|been|just|from|with|would|could|should)$/.test(w))
 if(!exact&&(!lexical.length||!begins(i)&&same<5))continue
 let score=0,why=''
 const shortSentence=exact&&gap<4&&boundary(i)&&boundary(j)&&(/[.!?…]$/.test(ws[j-1].t)||pause>=14)
 if(exact&&gap<4&&!shortSentence)continue
 if(exact&&(gap>=4||shortSentence)){score=90;why='Repeated phrase'}
 else if(same>=3&&tail<=3&&(same>=5||tail<=1)&&(boundary(i)||boundary(j)||same>=5)&&
 !(tail===1&&/^(not|never|no|more|less|today|tomorrow|yesterday|\d+)$/.test(t[j-1]))){
 score=74;why='Restart with a changed ending'
 }else if(same>=4&&gap<=60&&begins(i)&&(begins(j)||pause>=7)){
 const later=new Set(norm.slice(j,Math.min(N,j+gap+12)))
 const content=new Set(norm.slice(i,j).filter(s=>s.length>=4&&!/^(this|that|with|have|from|they|your|what|been|will|there|then|just|were)$/.test(s)))
 const shared=[...content].filter(s=>later.has(s)).length
 if(shared>=3&&shared>=content.size*.32&&same>=5){score=61;why='Similar take · check both versions'}
 }
 if(!score)continue
 if(!exact&&tail===1&&j+gap<=N&&boundary(j)&&boundary(j+gap)&&norm[j-1]!==norm[j+gap-1])continue
 // A repeated opening with a distinct number or negation can be a contrast.
 if(!exact){
 const qualifiers=words=>words.filter(q=>/^(?:no|not|never|dont|wont|cant|cannot|\d+)$/.test(q)).join(' ')
 if(qualifiers(t.slice(i,j))!==qualifiers(t.slice(j,j+gap)))continue
 }
 let a=i,b=j
 if(!exact&&a>0&&lead.test(t[a-1])&&boundary(a-1))a--
 if(!exact&&tail>3&&/^(so|or|are|and|but)$/.test(t[j-1])&&boundary(j-1))b--
 if(!exact&&tail>3&&b>i+1&&/^(are|is|the|a|of|to|and|or)$/.test(t[b-1]))continue
 if(a<b)matches.push({i:a,j:b,next:j,stutter,why,score:score+Math.min(same,24)})
 }
 prev.push(j);index.set(norm[j],prev)
 }
 matches.sort((a,b)=>b.score-a.score||a.i-b.i||a.j-b.j)
 for(const m of matches){
 if(add('retake',m.i,m.j,m.why,m.next)&&m.stutter)add('retake',m.next,m.next+3,'Restarted opening',m.next+3)
 }
 // Short retries with contractions, corrections and abandoned endings.
 for(let i=0;i<N-3;i++){
 if(blocked[i]||!boundary(i)&&!lead.test(t[i]))continue
 for(let j=i+4;j<Math.min(i+22,N-2);j++){
 if(blocked[j]||!boundary(j)||ws[j].a-ws[i].a>360)continue
 const terms=(a,b)=>norm.slice(a,b).filter(s=>!lead.test(s)&&!/^(are|is|the|a|an|to|it|that|you|i|we|they|on|of|for|in|be|with|my|your|our|was|have)$/.test(s))
 const left=terms(i,j),right=terms(j,j+Math.min(17,j-i+3))
 if(left.length<3||left[0]!==right[0]||new Set(left.filter(s=>right.includes(s))).size<3)continue
 if(lead.test(t[i])&&t[i]===t[j]&&left.filter(s=>right.includes(s)).length>=left.length*.55){
 add('retake',i,j,'Rephrased restart',j);break
 }
 }
 }
 for(let i=0;i<N;i++){
 if(blocked[i])continue
 for(let n=3;n>=1;n--){
 if(i+2*n>N||ws[i+n].a-ws[i+n-1].b>38||!t[i])continue
 if(n===1&&/^(very|really|no|yes|so|that|had|bye|go|more|much|never|great|long)$/.test(t[i]))continue
 if(t.slice(i,i+n).every((w,k)=>w===t[i+n+k]&&!blocked[i+n+k])){
 add('repeat',i,i+n,'Immediate repeat',i+n);break
 }
 }
 }
 const notes=/^(?:no thats not it|thats not it|let me start over|lets start over|let me try again|one more time|start again|sorry let me|nice okay|cut that|take two|take three|try again)$/
 for(let i=0;i<N;i++){
 if(blocked[i])continue
 if(direct.test(t[i])){add('filler',i,i+1,'Vocal hesitation');continue}
 for(let n=Math.min(5,N-i);n>=2;n--){
 const phrase=t.slice(i,i+n).join(' ')
 if(notes.test(phrase)&&(boundary(i)||i+n===N||boundary(i+n))){add('note',i,i+n,'Possible recording direction');break}
 if(/^(you know|i mean|kind of|sort of|i guess|you see|to be honest|how do i say|what do you call it)$/.test(phrase)){
 add('context',i,i+n,'Check in context');break
 }
 }
 if(!blocked[i]&&!/[’']/.test(ws[i].t)&&(ws[i].flag||context.test(t[i])))add('context',i,i+1,'Check in context')
 }
 return rows.sort((a,b)=>a.i-b.i)
}

// Only measured quiet audio is eligible for gap cuts.
function earlierTakes(ws,scenes=[]){
 const candidates=speechCandidates(ws,scenes).filter(r=>r.key==='retake')
 const removed=new Uint8Array(ws.length)
 const keepers=[]
 // Work backwards, following a chain of restarts all the way to its last version.
 for(let k=candidates.length-1;k>=0;k--){
 const r=candidates[k]
 let final=r.next
 while(final<ws.length&&removed[final])final++
 if(final<r.j||final>=ws.length||ws[final].cut)continue
 removed.fill(1,r.i,r.j)
 keepers.push({...r,final})
 }
 return keepers.reverse()
}
function undoSpeech(w){
 w.cut=false;w.flag=!!w.reviewBefore
 delete w.auto;delete w.group;delete w.reviewBefore
}
function markContext(ws){
 if(ws.length>2&&ws.at(-2).b-ws.at(-2).a<45&&ws.at(-2).a-ws.at(-3).b>20&&/^(nice|okay|cut|thanks|terima|bagus|oke)/i.test(ws.at(-2).t))
 for(const w of ws.slice(-2))if(!w.kept&&!w.cut)w.flag=true
 for(const r of speechCandidates(ws))if(r.key==='context')
 for(let i=r.i;i<r.j;i++)if(!ws[i].kept&&!ws[i].cut)ws[i].flag=true
}
function cutEarlierTakes(ws,takes){
 for(const r of takes)for(let k=r.i;k<r.j;k++){
 const w=ws[k]
 Object.assign(w,{cut:true,auto:'retake',group:r.i,reviewBefore:!!w.flag,flag:false})
 }
}
function measureSilence(audio,project){
 const rms=[]
 for(let i=0;i+16000/30<=audio.length;i+=16000/30){
 let power=0
 for(let j=Math.floor(i);j<Math.floor(i+16000/30);j++)power+=audio[j]*audio[j]
 rms.push(Math.sqrt(power/533))
 }
 return quietLevels(rms,project)
}
function quietLevels(rms,project){
 const ranked=rms.slice().sort((a,b)=>a-b)
 const limit=Math.min(.003,(ranked[Math.floor(rms.length*.90)]||0)*.035)
 const pauses=[]
 if(project)project.edgeQuiet=[]
 let start=0
 for(let i=0;i<=rms.length;i++)if(i===rms.length||rms[i]>limit){
 if(project&&i-start>=7)project.edgeQuiet.push([start,i])
 if(i-start>18)pauses.push([start+4,i-5])
 start=i+1
 }
 return pauses
}
function quietRanges(x){
 let k=0
 return x.silences.filter(([a,b])=>{
 while(k<x.words.length&&x.words[k].a<a)k++
 for(let j=k;j<x.words.length&&x.words[j].a<b;j++)if(!x.words[j].cut&&x.words[j].b<=b)return false
 return true
 })
}
// Keep audio annotations outside the word array. Scene ranges are word indices.
// Bulk cleanup never restores a deleted take. Only an explicit pause edit may reopen measured silence.
function gapPlan(x,base){
 const plans=[]
 if(!x.silences?.length)return plans
 let k=0,wi=0
 const spoken=x.words.filter(w=>!w.cut)
 for(const [a,b] of quietRanges(x)){
 const start=Math.max(0,a-4),end=Math.min(x.frames,b+5),id=a+'-'+b
 while(k<base.length&&base[k][1]<=start)k++
 const parts=[]
 let max=0,automatic=0
 for(let j=k;j<base.length&&base[j][0]<end;j++){
 const lo=Math.max(start,base[j][0]),hi=Math.min(end,base[j][1])
 parts.push([lo,hi]);max+=hi-lo
 automatic+=Math.max(0,Math.min(b,hi)-Math.max(a,lo))
 }
 const value=x.gapKeeps?.[id],manual=Number.isFinite(value)&&value>=0
 // Individual decisions override the bulk target, including explicit zero.
 const bulk=x.gaps&&automatic>0&&Number.isFinite(x.gapTargetFrames)&&x.gapTargetFrames>=0
 const limit=end-start
 const restore=manual&&x.gapRestores?.[id]===true&&value>max
 let keep=manual?Math.min(restore?limit:max,value):bulk?Math.min(max,x.gapTargetFrames):x.gaps?max-automatic:max
 const cuts=[],reopen=[]
 // A pause at the edge of a clip must remain attached to the surviving side.
 // Otherwise splitting the retained frames in half creates a second splice.
 const leftClip=base[k-1],rightClip=base[k+parts.length]
 const bridge=(lo,hi)=>hi>=lo&&hi-lo<=4&&!x.words.some(w=>w.cut&&w.a<hi&&w.b>lo)
 const nearLeft=leftClip&&bridge(leftClip[1],start)
 const nearRight=rightClip&&bridge(end,rightClip[0])
 const head=parts.length===1&&parts[0][0]===base[k][0]&&parts[0][1]<base[k][1]
 const tail=parts.length===1&&parts[0][1]===base[k][1]&&parts[0][0]>base[k][0]
 if(restore){
 if(!parts.length&&nearLeft){
 // Restore the short speech handle between the word and the quiet interval.
 reopen.push([leftClip[1],start+keep])
 }else if(!parts.length&&nearRight){
 reopen.push([end-keep,rightClip[0]])
 }else{
 let cursor=start,needed=keep-max
 for(const [lo,hi] of [...parts,[end,end]]){
 if(lo>cursor&&needed>0){
 const n=Math.min(needed,lo-cursor)
 const from=cursor===start&&lo<end?lo-n:cursor
 reopen.push([from,from+n])
 needed-=n
 }
 cursor=hi
 }
 }
 }
 const interior=parts.length===1&&!head&&!tail
 // Avoid automatic micro-cuts inside a continuous shot. Manual durations win.
 if(!manual&&interior&&max-keep<4)keep=max
 if(keep<max){
 let cursor=0
 const split=manual?x.gapOffsets?.[id]:bulk&&x.joinPlan?.[id]?.keep===keep?x.joinPlan[id].left:null
 const left=tail?keep:head?0:Number.isInteger(split)&&split>=0&&split<=keep?split:keep<1?keep/2:Math.floor(keep/2)
 const right=max-keep+left
 if(!manual&&!bulk&&!head&&!tail)cuts.push([a,b])
 else for(const [lo,hi] of parts){
 const from=Math.max(lo,lo+left-cursor),to=Math.min(hi,lo+right-cursor)
 if(to>from)cuts.push([from,to])
 cursor+=hi-lo
 }
 }
 // Limit each pause cut to measured quiet outside all retained words.
 while(wi<spoken.length&&spoken[wi].b<=start)wi++
 if(cuts.length&&spoken[wi]?.a<end){
  const safe=[]
  for(const [lo,hi] of cuts){
   let at=lo
   for(let j=wi;j<spoken.length&&spoken[j].a<hi;j++){
    const w=spoken[j]
    if(w.b<=at)continue
    if(w.a>at)safe.push([at,w.a])
    at=Math.max(at,w.b)
   }
   if(at<hi)safe.push([at,hi])
  }
  cuts.splice(0,cuts.length,...safe)
  keep=Math.round((max-safe.reduce((n,[l,h])=>n+h-l,0))*1600)/1600
 }
 plans.push({a,b,id,start,end,max,limit,keep,manual,automatic,interior,cuts,reopen,cut:keep<limit})
 }
 return plans
}
function transcriptDetails(x){
 const before=new Map(),labels=new Map(),speech=new Set()
 const gaps=gapPlan(x,keptParts(x,wordCuts(x)).kept)
 let k=0,available=0,removed=0
 for(const gap of gaps){
 const middle=(gap.a+gap.b)/2
 while(k<x.words.length&&(x.words[k].a+x.words[k].b)/2<middle)k++
 if(gap.cut)removed++
 if(!gap.manual&&gap.automatic&&!x.gaps)available++
 if(!before.has(k))before.set(k,[])
 before.get(k).push(gap)
 }
 let lastRepeat=-1
 for(const row of speechCandidates(x.words,x.scenes,true)){
 const end=row.key==='repeat'?2*row.j-row.i:row.j
 for(let i=row.i;i<end;i++)speech.add(i)
 if(row.key==='repeat'){
 if(row.i!==lastRepeat)labels.set(row.i,'repeat')
 lastRepeat=row.j
 }else labels.set(row.i,'filler')
 }
 x.words.forEach((w,i)=>{
 if(w.auto==='repeat'||w.auto==='filler')speech.add(i)
 if(w.cut&&w.auto==='repeat'&&!labels.has(i)&&(!x.words[i-1]?.cut||x.words[i-1].auto!=='repeat'))labels.set(i,'repeat')
 })
 return {before,labels,speech,gaps,available,removed}
}
function timeline(x){
 const removed=wordCuts(x)
 if(x.silences?.length&&(x.gaps||Object.keys(x.gapKeeps||{}).length)){
 const base=keptParts(x,removed)
 const reopen=[]
 for(const gap of gapPlan(x,base.kept)){
 removed.push(...gap.cuts)
 reopen.push(...gap.reopen)
 }
 if(reopen.length){
 // Insert the requested quiet ranges into the final edit, then rebuild cut offsets.
 const spans=keptParts(x,removed).kept.concat(reopen).sort((a,b)=>a[0]-b[0])
 const merged=[]
 let cursor=0
 for(const [a,b] of spans){
 const prev=merged.at(-1)
 if(prev&&a<=prev[1]){
 cursor+=Math.max(0,b-prev[1]);prev[1]=Math.max(prev[1],b)
 }else{merged.push([a,b,cursor]);cursor+=b-a}
 }
 return Object.assign(x,{kept:merged,editedFrames:cursor})
 }
 }
 return Object.assign(x,keptParts(x,removed))
}
function wordCuts(x){
 const removed=[]

 // A continuous selection is one edit, even when it mixes automatic and manual cuts.
 const ws=x.words
 for(let i=0;i<ws.length;i++){
 if(!ws[i].cut)continue
 const first=i
 while(ws[i+1]?.cut)i++
 const prev=ws[first-1],next=ws[i+1]
 const start=!prev?0:next?ws[first].a:Math.min(ws[first].a,prev.b+2)
 let end=!next?x.frames:prev?ws[i].b:Math.max(ws[i].b,next.a-2)
 // A recognizer may include a pause and the preceding take's tail in the first word.
 if(next&&end>=next.a-2&&next.b-next.a>=8){
 const pause=x.edgeQuiet?.find(([a,b])=>a>=next.a-2&&a<=next.a+4&&b<next.b&&b>=next.a+7)
 if(pause)end=Math.max(end,pause[1]-2)
 }
 removed.push([start,end])
 }
 return removed
}
function keptParts(x,removed){
 removed.sort((a,b)=>a[0]-b[0])
 let cursor=0,start=0
 const kept=[]
 for(const [a,b] of removed){
 if(!(a>=0&&a<b&&b<=x.frames))continue
 if(a>start){kept.push([start,a,cursor]);cursor+=a-start}
 start=Math.max(start,b)
 }
 if(start<x.frames){kept.push([start,x.frames,cursor]);cursor+=x.frames-start}
 return {kept,editedFrames:cursor}
}
async function refreshTimeline(x){
 const blob=files.get(previewSource(x))
 if(!x.silences&&!x.edgeQuiet&&blob&&blob.size<128*1024*1024&&x.frames<=30*600&&x.words.some((w,i)=>w.cut&&x.words[i+1]?.cut===false&&x.words[i+1].b-x.words[i+1].a>=8)){
 try{
 const raw=await audioBuffer(blob,16000)
 const samples=new Float32Array(raw.length)
 for(let k=0;k<raw.numberOfChannels;k++){
 const ch=raw.getChannelData(k)
 for(let j=0;j<samples.length;j++)samples[j]=Math.max(samples[j],Math.abs(ch[j]))
 }
 const measured=measureSilence(samples,x)
 x.silences??=measured
 }catch(error){console.warn('Using transcript boundaries',error)}
 }
 const old=JSON.stringify(x.kept)
 timeline(x)
 if(old!==JSON.stringify(x.kept)){x.output='';x.reviewDraft=''}
}
async function checkQuiet(background=false){
 const sourceProject=p
 if(p.silences)return
 if(!background)wait('Checking the original audio…')
 const measured={}
 await scanRecording(files.get(p.source),measured)
 if(p!==sourceProject)return
 Object.assign(p,measured)
 if(background)return
 const saved=await storeOp('projects','get',p.id);if(saved.version!==p.version)throw Error('Reload the changed project.');await guardedWrite({...saved,edgeQuiet:p.edgeQuiet,silences:p.silences,gaps:p.gaps,kept:p.kept,editedFrames:p.editedFrames,output:p.output},p.version)
}
function bulkGapDialog(mutate){
 const gaps=gapPlan(p,keptParts(p,wordCuts(p)).kept)
 const eligible=gaps.filter(g=>!g.manual&&g.automatic)
 const manual=gaps.filter(g=>g.manual).length
 const longest=eligible.reduce((n,g)=>Math.max(n,g.max),0)
 const initial=p.gapTargetFrames??(p.gaps?9:defaultGapFrames)
 const limit=Math.max(30,longest,initial)
 const dialog=sheet('Clean gaps',`
 <p>Shorten pauses over 0.6s to the length you choose. Shorter pauses stay unchanged. Extra time stays wherever a word overlaps a pause. Automatic edits skip trims under 0.13s within a shot.</p>
 <div class="bulkPause">
 <div class="bulkHeading"><label for="bulkSeconds">Pause to leave</label>
 <div><input id="bulkSeconds" type="number" inputmode="decimal" min="0" step="any" aria-describedby="gapSummary"> s</div></div>
 <input id="bulkRange" type="range" min="0" step="0.1" aria-label="Pause to leave in seconds">
 <div id="bulkPresets" class="row"></div>
 </div>
 <p id="gapSummary" aria-live="polite"></p>
 <p id="manualSummary"></p>
 <div class="row bulkActions"><button type="button" id="restoreBulk">Restore gaps</button><button type="button" id="cancelBulk">Cancel</button><button type="button" class="primary" id="applyBulk">Apply</button></div>`)
 dialog.classList.add('bulkDialog')
 const slider=dialog.querySelector('#bulkRange'),seconds=dialog.querySelector('#bulkSeconds')
 const summary=dialog.querySelector('#gapSummary'),apply=dialog.querySelector('#applyBulk')
 const restore=dialog.querySelector('#restoreBulk'),presets=dialog.querySelector('#bulkPresets')
 slider.max=limit
 seconds.max=(limit/30).toFixed(2)
 restore.hidden=!p.gaps
 dialog.querySelector('#manualSummary').textContent=manual
 ?manual+' manual '+(manual===1?'choice stays':'choices stay')+' unchanged, even when you restore gaps.'
 :'Individual gap edits always take priority.'
 const fmt=n=>(n/30).toFixed(2)
 function preview(frames,typing=false){
 slider.value=frames
 if(!typing)seconds.value=fmt(frames)
 slider.setAttribute('aria-valuetext',fmt(frames)+' seconds')
 let changed=0,saved=0
 const planned=new Map(gapPlan({...p,gaps:true,gapTargetFrames:frames,joinPlan:{}},keptParts(p,wordCuts(p)).kept).map(g=>[g.id,g]))
 for(const g of eligible){
 const keep=planned.get(g.id).keep
 if(keep!==g.keep)changed++
 saved+=g.keep-keep
 }
 for(const b of presets.children)b.setAttribute('aria-pressed',String(Number(b.value)===frames))
 summary.textContent=changed?changed+(changed===1?' gap':' gaps')+' will change · '+fmt(Math.abs(saved))+'s '+(saved<0?'longer':'shorter'):'No gaps would change.'
 apply.disabled=!changed||p.editedFrames-saved<=0
 }
 for(const n of [0,defaultGapFrames,3,6,9,15,30]){
 const b=el('button',n===defaultGapFrames?fmt(n)+'s':Number(fmt(n))+'s')
 b.type='button';b.value=n;b.onclick=()=>preview(n);presets.append(b)
 }
 slider.oninput=()=>preview(Number(slider.value))
 seconds.oninput=()=>{
 if(!seconds.value||!seconds.validity.valid){
 apply.disabled=true;summary.textContent='Enter a duration from 0 to '+seconds.max+' seconds.';return
 }
 preview(Math.round(seconds.valueAsNumber*300)/10,true)
 }
 seconds.onchange=()=>{if(!apply.disabled)seconds.value=fmt(Number(slider.value))}
 seconds.onkeydown=e=>{if(e.key==='Enter'&&!apply.disabled)apply.click()}
 dialog.querySelector('#cancelBulk').onclick=()=>dialog.close()
 const optimize=el('label'),safe=el('input')
 safe.type='checkbox';safe.checked=eligible.length<=12
 optimize.append(safe,' Compare nearby frames to reduce jumps · extra processing')
 summary.after(optimize)
 function commitPause(enabled){
 const frames=Number(slider.value)
 dialog.close();sel=null
 mutate(async d=>{
 d.gaps=enabled;d.gapTargetFrames=enabled?frames:null;d.joinPlan={}
 if(enabled&&safe.checked&&frames>=2){
 for(const g of eligible.filter(g=>g.interior&&g.max-frames>=4)){
 wait('Checking join at '+time(g.start/30))
 const left=await lowMotion(g,frames).catch(()=>null)
 if(Number.isInteger(left))d.joinPlan[g.id]={left,keep:frames}
 }
 }
 })
 }
 restore.onclick=()=>commitPause(false)
 apply.onclick=()=>commitPause(true)
 preview(initial)
}

function cleanupDialog(mutate){
 const rows=cleanupRows(p)
 const dialog=sheet('Clean up transcript','<p>Check the earlier takes against the next attempt. Only checked items will be cut.</p><div id="choices"></div><p id="estimate" aria-live="polite"></p><div class="row"><button class="primary" id="applyClean">Apply cuts</button><button id="closeClean">Cancel</button></div>')
 dialog.classList.add('cleanupPanel')
 const root=$('choices'),estimate=$('estimate'),applyButton=$('applyClean')
 const v=$('player'),original=sourceTime(v)
 v.pause()
 let listening=null,frame=0
 function stop(){
 cancelAnimationFrame(frame)
 if(listening){v.pause();listening.textContent='Listen';listening=null}
 }
 dialog.addEventListener('close',()=>{stop();if(v.isConnected)seekSource(original)})
 function audition(row,button){
 const playing=listening===button
 stop();if(playing)return
 if(!v.readyState||v.error&&!v.software){estimate.textContent='Prepare the video preview first to listen.';return}
 const end=p.words[Math.min(p.words.length-1,row.next!=null?row.next+6:row.j+2)].b/30
 seekSource(Math.max(0,p.words[row.i].a/30-.35))
 listening=button;button.textContent='Stop'
 v.tryPlay()
 function tick(){
 if(!dialog.open||!listening||v.ended||!v.seeking&&sourceTime(v)>=end+.15){stop();return}
 frame=requestAnimationFrame(tick)
 }
 frame=requestAnimationFrame(tick)
 }
 function choice(parent,text,checked=false){
 const label=el('label'),box=el('input')
 box.type='checkbox';box.checked=checked
 label.append(box,el('span',text));parent.append(label);return box
 }
 const quiet=choice(root,'Quiet pauses over 0.6s',false)
 quiet.id='opt-quiet'
 function pauses(){
 if(!dialog.open)return
 const count=transcriptDetails(p).available
 quiet.nextElementSibling.textContent=p.gaps?'Gap settings applied · Adjust in Clean gaps':'Gaps over 0.6s → '+((p.gapTargetFrames??defaultGapFrames)/30).toFixed(2)+'s · '+count
 quiet.disabled=p.gaps||!count;quiet.checked=!quiet.disabled&&(p.cleanupPauses??false);update()
 }
 const sections=[['filler','Vocal fillers'],['context','Possible fillers · review'],['repeat','Immediate repeats'],['retake','Earlier takes · keep last'],['note','Recording comments']]
 for(const [key,title] of sections){
 const items=rows.filter(r=>r.key===key)
 if(!items.length)continue
 const block=el('div',null,'reviewBlock'),all=choice(block,title+' · '+items.length,key==='filler'||key==='repeat'||key==='retake')
 all.id='opt-'+key
 const list=el('details'),summary=el('summary','Review '+items.length+(items.length===1?' match':' matches'))
 list.open=key==='retake'&&items.length<=6
 list.append(summary)
 for(const row of items){
 const item=el('article'),excerpt=(i,j)=>p.words.slice(i,j).map(w=>w.t).join(' ')
 row.input=choice(item,time(p.words[row.i].a/30)+'  '+excerpt(row.i,row.j),all.checked)
 const reason=el('div',row.reason,'why')
 if(row.next!=null)reason.append(el('div','Next  “'+excerpt(row.next,row.next+9)+'…”'))
 else reason.append(el('div','“'+excerpt(Math.max(0,row.i-3),row.j+4)+'”'))
 const listen=el('button','Listen')
 listen.type='button';listen.onclick=()=>audition(row,listen)
 item.append(reason,listen)
 if(row.next!=null){
 const next=el('button','Play next take');next.type='button'
 next.onclick=()=>audition({i:row.next,j:Math.min(p.words.length,row.next+Math.max(4,row.j-row.i))},next)
 item.append(next)
 }
 list.append(item)
 row.input.onchange=()=>{
 const count=items.filter(x=>x.input.checked).length
 all.indeterminate=count>0&&count<items.length;all.checked=count===items.length
 }
 }
 all.onchange=()=>items.forEach(x=>x.input.checked=all.checked)
 block.append(list);root.append(block)
 }
 const chosen=()=>rows.filter(r=>r.input.checked)
 function apply(d){applyPlan(d,chosen(),quiet.checked)}
 const summary=el('p');summary.id='byCategory';estimate.before(summary)
 function update(){
 const draft={...p,words:p.words.map(w=>({...w}))}
 let frames=p.editedFrames
 const lines=[]
 for(const [key,title] of [...sections,['quiet','Pauses']]){
 const matches=chosen().filter(r=>r.key===key),pause=key==='quiet'&&quiet.checked
 if(!matches.length&&!pause)continue
 applyPlan(draft,matches,pause)
 const next=timeline(draft).editedFrames
 lines.push(title+' '+((frames-next)/30).toFixed(2)+'s')
 frames=next
 }
 summary.textContent=lines.join(' · ')
 estimate.textContent=((p.editedFrames-frames)/30).toFixed(2)+'s shorter · '+time(frames/30)+' remaining'
 applyButton.disabled=frames===p.editedFrames||!frames
 }
 dialog.onchange=update;update()
 $('closeClean').onclick=()=>dialog.close()
 applyButton.onclick=()=>{stop();seekSource(original);mutate(apply);dialog.close()}
 if(p.silences)pauses()
 else{
 quiet.disabled=true;quiet.nextElementSibling.textContent='Measuring quiet pauses…'
 const current=p
 checkQuiet(true).then(()=>{if(p===current&&dialog.open)pauses()}).catch(()=>{quiet.nextElementSibling.textContent='Audio analysis unavailable. Word edits still work.'})
 }
}
async function guardedWrite(x,expected,media,requireExisting=true,history){
 const tx=(await db).transaction(['projects','files'],'readwrite')
 const projects=tx.objectStore('projects')
 let conflict=false
 return new Promise((ok,no)=>{
 tx.oncomplete=()=>ok()
 tx.onabort=()=>no(Error(conflict?'Another tab saved changes. Reload before editing.':'Could not save. Check device storage.'))
 const current=projects.get(x.id)
 current.onsuccess=()=>{
 if((!current.result&&requireExisting)||current.result&&current.result.version!==expected){conflict=true;tx.abort();return}
 if(media instanceof Map){for(const [key,b] of media)tx.objectStore("files").put(b,x.id+"/"+key)}
 else if(media)tx.objectStore('files').put(media,x.id+'/'+x.output+'.mp4')
 // History belongs to the local project row only. Unrelated writes retain it.
 const row={...x,editHistory:history??current.result?.editHistory}
 projects.put(row,x.id)
 }
 })
}
async function commit(x,media,requireExisting=false,history){
 x.version++;x.updated=Date.now();timeline(x)
 await guardedWrite(x,x.version-1,media,requireExisting,history);window.dispatchEvent(new CustomEvent("cutroomSaved",{detail:x.id}));resultId=x.id
 return x
}
function makeCanvas(width,height){return Object.assign(document.createElement('canvas'),{width,height})}
async function createProject(file,uncut=false){
 const choice=uncut?{}:await options(file)
 if(!choice){resultId=p?.id;return {}}
 try{await requireSpace(file.size)}catch(e){choice.closeImport?.();throw e}
 wait('Reading video…')
 const v=document.createElement('video');v.muted=true;v.playsInline=true
 const link=URL.createObjectURL(file)
 try{
 let proxy,list
 const analysis={}
 if(choice.preview){
 const cancel=el('button','Cancel import'),controller=new AbortController()
 const signal=controller.signal
 $('importProgress').after(cancel)
 cancel.onclick=()=>{controller.abort();choice.closeImport()}
 const status=['Checking preview…',choice.sub?'Reading subtitles…':'Reading original audio…']
 function update(i,text){if(!signal.aborted){status[i]=text;wait(status.join('\n'))}}
 try{
 const playback=choice.preview.ready(t=>update(0,t)).then(r=>{
 update(0,r.blob?'Proxy ready':r.software?'Software preview':'Original ready')
 return r
 })
 const transcript=choice.sub?choice.sub.text().then(subtitles):speech(file,choice.language,analysis,t=>update(1,t),signal)
 ;[proxy,list]=await Promise.all([playback,transcript.then(words=>{update(1,'Transcript ready');return words})])
 signal.throwIfAborted()
 }catch(e){
 controller.abort()
 if(e.name==='AbortError'){resultId=p?.id;return {}}
 throw e
 }finally{cancel.remove()}
 }else if(uncut&&p.proxy)proxy={blob:files.get(p.proxy),software:p.softwareSource}
 let width,height,seconds
 try{
 const input=new Mediabunny.Input({source:new Mediabunny.BlobSource(file),formats:Mediabunny.ALL_FORMATS})
 try{
 const track=await input.getPrimaryVideoTrack()
 if(track){width=track.displayWidth;height=track.displayHeight;seconds=await input.computeDuration()}
 }finally{input.dispose()}
 }catch{}
 if(!width||!height||!Number.isFinite(seconds)){
 await new Promise((ok,no)=>{v.onloadedmetadata=ok;v.onerror=()=>no(Error('Use a browser-compatible H.264 MP4.'));v.src=link})
 width=v.videoWidth;height=v.videoHeight;seconds=v.duration
 }
 const thumbVideo=$('instantPreview')||v
 const scale=Math.min(1,3840/Math.max(width,height)),frames=Math.round(seconds*30)
 if(!Number.isFinite(frames)||!frames)throw Error('Cannot determine video duration.')
 const c=makeCanvas(160,90);if(thumbVideo.readyState>=2&&thumbVideo.videoWidth)c.getContext('2d').drawImage(thumbVideo,0,0,160,90)
 const x={id:uid(),version:0,title:uncut?p.title+' · uncut':file.name?.replace(/\.[^.]+$/,'')||p?.title||'Video',source:'source.'+(file.name?.split('.').pop().toLowerCase().replace(/\W/g,'')||'mp4'),thumb:c.toDataURL('image/jpeg'),w:Math.round(width*scale/2)*2,h:Math.round(height*scale/2)*2,frames,words:[],scenes:[],comments:[],review:[],library:[],music:'',track:'',output:'',volume:12,gaps:false,done:false,retakes:[]}
 if(proxy?.blob)x.proxy='edit-proxy.mp4'
 if(proxy?.software)x.softwareSource=true
 Object.assign(x,analysis)
 if(uncut)list=p.words.map(({t,a,b})=>({t,a,b}))
 let last=0
 for(const w of list){
 if(!w.t||!Number.isFinite(w.a)||!Number.isFinite(w.b)||w.a>=frames||last>=frames)continue
 w.a=Math.max(last,w.a);last=w.b=Math.min(frames,Math.max(w.a+1,w.b));x.words.push(w)
 }
 if(!x.words.length){if(choice.sub)throw Error('No matching subtitle cues. Check timestamps.');x.words=[{t:'[Video]',a:0,b:frames}]}
 for(const w of x.words){w.cut=false;w.flag=false}
 if(!uncut)for(const w of x.words)w.flag=!/[’']/.test(w.t)&&/^(like|actually|basically|literally|right|so|well|just|really|jadi|kayak|gitu|sih|kan)$/i.test(w.t.replace(/[^a-z]/gi,''))
 if(!uncut){
 x.cleanupPauses=!!choice.pauses
 markContext(x.words)
 for(const [k,w] of x.words.entries()){
 const prev=x.words[k-1]?.b||0
 if((w.flag&&k>=x.words.length-2)||w.a-prev>16&&!(x.edgeQuiet||[]).some(([a,b])=>a<prev+6&&b>w.a-6))w.checkSpeech=true
 }
 if(choice.pauses&&!x.silences)await scanRecording(file,x)
 applyPlan(x,cleanupRows(x).filter(r=>({retake:choice.keepLast,filler:choice.fillers,repeat:choice.repeats})[r.key]),choice.pauses)
 if(x.words.every(w=>w.cut))x.words.forEach(undoSpeech)
 }
 const media=[[x.source,file]]
 if(x.proxy)media.push([x.proxy,proxy.blob])
 await newProjectWrite(x,media)
 return x
 }finally{choice.closeImport?.();URL.revokeObjectURL(link)}
}
async function commons({mode,q}){
 const args=new URLSearchParams({origin:'*',action:'query',format:'json',generator:'search',gsrnamespace:'6',gsrlimit:'16',gsrsearch:q+' filetype:'+(mode==='video'?'video':'bitmap'),prop:'imageinfo',iiprop:'url|extmetadata',iiurlwidth:'360'})
 const data=await (await fetch('https://commons.wikimedia.org/w/api.php?'+args)).json()
 return Object.values(data.query?.pages||{}).flatMap(page=>{
 const a=page.imageinfo?.[0];if(!a||!a.url.startsWith('https://upload.wikimedia.org/'))return []
 const item={title:page.title.slice(5),url:a.url,source:a.descriptionurl,thumb:a.thumburl,artist:a.extmetadata?.Artist?.value?.replace(/<[^>]+>/g,''),licenseURL:a.extmetadata?.LicenseUrl?.value,license:a.extmetadata?.LicenseShortName?.value||'Check terms',kind:mode==='video'?'Video':'Image',id:uid()}
 found.set(item.id,item);return [item]
 })
}
async function combineScene(s){
 const {visual:v,type:t}=s.layers
 s.stale=false
 s.kind=(v||t)?.kind||'Highlight';s.file=(v||t)?.file||'';s.credit=v?.credit
 if(t&&(!v||v.file)&&(!t.file||v)){
 const paired=v?.recipe?.style===505&&t.kind===listStyle
 const blob=await renderRange(s.i,s.j,paired?{speaker:v.recipe,title:t}:{base:v?.file,title:t})
 s.file=await saveFile(blob,'scene-'+uid()+'.mp4')
 }
}
async function browserRequest(op,d,file,history){
 const [key,id,ext]=op.split('/')
 const pins=JSON.parse(localStorage.getItem('cutroom3-pins')||'[]')
 if(key==='status')return {result:resultId,busy:false}
 if(key==='upload')return id==='new'?createProject(file):{file:await saveFile(file,'upload-'+uid()+'.'+ext.replace(/\W/g,''))}
 if(key==='projects'||key==='trash')return (await storeOp('projects','getAll')).filter(x=>!!x.trash===(key==='trash')).sort((a,b)=>b.updated-a.updated).map(({editHistory,...x})=>({...x,duration:x.frames/30,scenes:x.scenes.length}))
 if(key==='state'){
 const x=await readProjectMedia(id)
 if(files.has('edit-proxy.mp4'))x.proxy='edit-proxy.mp4'
 if(!x.silences&&x.gaps){x.gaps=false;timeline(x);x.output=''}
 await Promise.all([readSourceFormat(x),refreshTimeline(x)])
 x.pins=pins;bindFile('transcript.txt',new Blob([x.words.filter(w=>!w.cut).map(w=>w.t).join(' ')]))
 return x
 }
 if(key==='pin-card'){
 const next=pins.filter(k=>k!==d.key);if(d.pinned)next.unshift(d.key)
 localStorage.setItem('cutroom3-pins',JSON.stringify(next));return {pins:next}
 }
 if(key==='storyblocks.json')return (await fetch(op+'?v=380')).json()
 if(key==='search')return commons(d)
 if(key.startsWith('delete-')||key==='restore-video'){
 const x=await storeOp('projects','get',d.id)
 if(key==='restore-video'){x.trash=false;return commit(x,null,true)}
 if(key!=='delete-start'&&(deleteTicket?.token!==d.token||deleteTicket.id!==x.id||deleteTicket.next!==key||x.version!==d.version))throw Error('Reopen the video list and confirm again.')
 if(key==='delete-finish'){deleteTicket=null;x.trash=true;return commit(x,null,true)}
 return deleteTicket={id:x.id,token:uid(),next:key==='delete-start'?'delete-confirm':'delete-finish'}
 }
 if(key==='uncut-copy'||key==='transcript-copy')return createProject(files.get(p.source),key==='uncut-copy')
 if(key==='pair-preview'){
 const blob=await renderRange(d.i,d.j,{base:d.visual?.file||undefined,speaker:d.speaker,title:d.title})
 const url=URL.createObjectURL(blob);urls.set(uid(),url);return {file:url}
 }
 if(key.endsWith('-preview'))return previewFrames(key,d)
 if(key==='speaker')return {file:await saveFile(await renderRange(d.i,d.j,{speaker:d}),'scene-'+uid()+'.mp4')}
 historyFor(p)
 const x=structuredClone(p),s=x.scenes.find(r=>r.i===d.i)
 if(key!=='edit'&&(await storeOp('projects','get',x.id)).version!==x.version)throw Error('Project changed in another tab. Reload it first.')
 let movie
 switch(key){
 case 'generate':movie=await generateCut(x,d.size,d.fps);break
 case 'restorePoint':x.restorePoint=d;break
 case 'checkpoint':Object.assign(x,d);timeline(x);break
 case 'shots':x.shots=d.shots;break
 case 'ownerCounts':x.draftCount=d.draftCount;x.renderCount=d.renderCount;break
 case 'reviewMix':Object.assign(x,{fades:d.fades,duck:!!d.duck,color:d.color,subtitles:d.subtitles,volume:d.volume});break
 case 'subtitles':x.subtitles=d.subtitles;break
 case 'color':x.color=d.color;break
 case 'review':{const r=x.renders.find(v=>v.name===d.target);if(!r)throw Error('Render unavailable');r.notes=d.review;break}
 case 'accept-review':{
 const r=x.renders.find(v=>v.name===d.version)
 if(!r)throw Error('Missing review version.')
 r.decisions=d.base
 x.words=d.words;x.done=false
 await refreshTimeline(x);await alignScenes(x);break
 }
 case 'edit':Object.assign(x,d);await refreshTimeline(x);await alignScenes(x);break
 case 'music':Object.assign(x,{fades:d.fades||x.fades,duck:!!d.duck,music:d.file,musicRange:d.musicRange||null,loopSeconds:d.loopSeconds,track:d.track,volume:Number(d.volume)});break
 case 'library':x.library.push(d);break
 case 'resize-highlight':{
  const target=x.scenes.find(r=>r.i===d.from.i&&r.j===d.from.j)
  if(!target||!Number.isInteger(d.i)||!Number.isInteger(d.j)||d.i<0||d.j>=x.words.length||
     d.i>d.j||!words(d.i,d.j)||x.scenes.some(r=>r!==target&&r.i<=d.j&&r.j>=d.i))
   throw Error('Choose spoken words within the neighboring highlights.')
  target.i=d.i;target.j=d.j;target.note=d.note
  await alignScenes(x,target)
  if(target.stale)throw Error('This older scene cannot be retimed automatically. The original highlight is unchanged.')
  break
 }
 case 'remove':x.scenes=x.scenes.filter(r=>r.i!==d.i);break
 case 'history-jump':
 Object.assign(x,d.fields)
 if(d.fields.words||'gaps' in d.fields||d.fields.joinPlan||d.fields.gapKeeps||'gapTargetFrames' in d.fields)await refreshTimeline(x)
 if(d.legacy)await alignScenes(x)
 break
 case 'restore-highlights':[x.scenes,x.previousHighlights]=[x.previousHighlights,x.scenes];break
 case 'auto-highlights':
 if(d.fresh){x.previousHighlights=x.scenes;x.scenes=[]}
 for(const e of d.entries){
 const a={i:e.i,j:e.j,automatic:true,layers:{visual:e.visual,type:e.title},note:''}
 await combineScene(a);x.scenes.push(a)
 }break
 case 'framing':s.framing=d.framing;break
 case 'asset':
 if(d.file){delete s.framing;s.layers.visual={kind:s.kind,file:d.file};await combineScene(s)}
 if('stock' in d)s.stock=d.stock
 s.note=d.note;break
 case 'detach':delete s.layers[d.slot];s.note=d.note;await combineScene(s);break
 case 'scene':{
 if(x.scenes.some(r=>r.i<=d.j&&r.j>=d.i&&(r.i!==d.i||r.j!==d.j)))throw Error('Remove the overlapping highlight first.')
 const a=s||{i:d.i,j:d.j,layers:{}}
 if(!s)x.scenes.push(a)
 a.note=d.note||''
 const item={kind:d.kind,file:d.file||''}
 if(d.result){
 const ref=found.get(d.result),r=await fetch(ref.url)
 if(!r.ok||Number(r.headers.get('content-length'))>1e8)throw Error('Download the asset from its source and import it.')
 const blob=await r.blob()
 if(blob.size>1e8)throw Error('Asset exceeds 100 MB.')
 item.file=await saveFile(blob,'upload-'+uid()+'.'+ref.url.split('.').pop().replace(/\W/g,''));item.credit=ref
 }
 if(d.slot==='type'||d.kind==='Typography')a.layers.type={...item,art:d.art||d.file,sequence:d.sequence,custom:d.custom??'',back:d.back,level:d.level}
 else if(!d.marker){delete a.framing;a.reviewRoll=!!d.reviewRoll;a.layers.visual=(d.art||d.recipe)?{...item,art:d.art,recipe:d.recipe}:item}
 await combineScene(a);break
 }
 default:throw Error('Unsupported action '+key)
 }
 x.scenes.sort((a,b)=>a.i-b.i)
 if(!movie&&editSignature(x)!==editSignature(p)){x.output='';x.reviewDraft=''}
 if(history?.record)captureProjectEdit(history,p,x,key)
 await commit(x,movie,true,history)
 if(movie)bindFile(x.output+'.mp4',movie)
 if(key==='edit'||key==='checkpoint'||key==='accept-review'||key==='history-jump')bindFile('transcript.txt',new Blob([x.words.filter(w=>!w.cut).map(w=>w.t).join(' ')]))
 return x
}
