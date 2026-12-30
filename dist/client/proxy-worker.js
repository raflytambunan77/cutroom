importScripts('ffmpeg-core.js')
let core,fs,error
async function mount(file){
 const parts=await Promise.all([0,1].map(async i=>{
 const r=await fetch('ffmpeg-part'+i+'.bin')
 if(!r.ok)throw Error('Could not load the video decoder. Reload and try again.')
 return r.blob()
 }))
 core=await createFFmpegCore({wasmBinary:await new Blob(parts).arrayBuffer(),locateFile:n=>n})
 fs=core.FS
 fs.mkdir('/input')
 fs.mount(fs.filesystems.WORKERFS,{blobs:[{name:'source',data:file}]},'/input')
 core.setLogger(({message})=>{if(/invalid|error|failed|unknown encoder|not found/i.test(message))error=message})
}
function run(before,...args){
 core.reset();error=''
 if(core.exec('-threads','1',...before,'-i','/input/source',...args)!==0)throw Error(error||'Could not decode the original recording.')
}
function take(name,type){
 const blob=new Blob([fs.readFile(name)],{type})
 fs.unlink(name)
 return blob
}
onmessage=async({data})=>{
 try{
 if(!core)await mount(data.file)
 if(data.kind==='audio'){
 run([], '-vn','-ac',data.rate===48000?'2':'1','-ar',String(data.rate),'-c:a','pcm_s16le','sound.wav')
 postMessage({result:take('sound.wav','audio/wav')})
 }else if(data.kind==='join'){
 fs.mkdir('/parts')
 fs.mount(fs.filesystems.WORKERFS,{blobs:data.pieces.map((data,i)=>({name:i+'.mp4',data}))},'/parts')
 fs.writeFile('list.txt',data.pieces.map((_,i)=>'file /parts/'+i+'.mp4').join('\n')+'\n')
 run(['-f','concat','-safe','0','-i','list.txt'],'-map','0:v:0','-map','1:a:0?','-c:v','copy','-c:a','aac','-b:a','128k','-ac','2','-ar','48000','-movflags','+faststart','joined.mp4')
 postMessage({result:take('joined.mp4','video/mp4')})
 }else if(data.kind==='proxy'||data.kind==='piece'){
 const vf="scale=w='min(768,iw)':h='min(768,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear"
 if(!data.first){
 run([], '-map','0:v:0','-frames:v','1','-vf',vf,'-threads','1','cover.jpg')
 postMessage({poster:take('cover.jpg','image/jpeg')})
 }
 let last=0
 const piece=data.kind==='piece',fps=data.fps||30
 const rate=Math.abs(fps*1001-Math.round(fps*1001))<.00001&&!Number.isInteger(fps)?Math.round(fps*1001)+'/1001':String(fps)
 core.setProgress(({progress,time})=>{
 const n=Math.min(99,Math.floor(100*(piece?time/1000000*fps/data.count:progress)))
 if(n>last){last=n;postMessage({percent:n})}
 })
 const seek=data.first?['-ss',(Math.floor(data.first*1000/fps)/1000).toFixed(3)]:[]
 const sound=piece?['-an','-frames:v',String(data.count)]:['-map','0:a:0?','-c:a','aac','-b:a','128k','-ac','2','-ar','48000']
 const args=['-map','0:v:0',...sound,'-vf','fps='+rate+':start_time=0,'+vf+',format=yuv420p'+(piece?',tpad=stop_mode=clone:stop_duration=0.2':''),'-c:v','libx264','-threads','1','-preset','ultrafast','-crf','25','-g',String(Math.max(1,Math.round(fps/4))),...(piece?[]:['-movflags','+faststart']),'preview.mp4']
 run([...seek,'-skip_loop_filter','all'],...args)
 postMessage({percent:100})
 postMessage({result:take('preview.mp4','video/mp4')})
 }else{
 // Bound decoded storage to one short run even for multi-hour originals.
 // Seek slightly early and align the batch to the output grid. A rounded-up
 // seek can discard the first frame, then duplicate its successor.
 const fps=data.fps||30
 const rate=Math.abs(fps*1001-Math.round(fps*1001))<.00001&&!Number.isInteger(fps)?Math.round(fps*1001)+'/1001':String(fps)
 const aligned=Number.isInteger(data.first)
 const lead=aligned?Math.min(data.first,Math.ceil(fps*.1)):0
 const start=aligned?(data.first-lead)/fps:data.start
 const filter=aligned?'fps='+rate+':start_time=0:round=near,trim=start_frame='+lead+',setpts=PTS-STARTPTS':'null'
 run(['-ss',start.toFixed(6)],'-map','0:v:0','-frames:v',String(data.count),'-vf',filter,'-threads','1','-q:v','3','-c:v','mjpeg','frame%04d.jpg')
 const result=fs.readdir('.').filter(n=>/^frame.*jpg$/.test(n)).sort().map(n=>take(n,'image/jpeg'))
 if(!result.length)throw Error('No original frames could be read.')
 postMessage({result})
 }
 }catch(e){postMessage({error:String(e.message||e)})}
}
