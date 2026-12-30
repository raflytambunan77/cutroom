importScripts('ffmpeg-core.js')
onmessage=async({data:{file,duration}})=>{
 try{
 const parts=await Promise.all([0,1].map(async i=>{
 const r=await fetch('ffmpeg-part'+i+'.bin')
 if(!r.ok)throw Error('The software decoder could not load. Refresh the page.')
 return r.blob()
 }))
 const core=await createFFmpegCore({wasmBinary:await new Blob(parts).arrayBuffer(),locateFile:path=>path})
 const fs=core.FS
 // Mount the camera file read-only. Avoid duplicating a large 4K clip in WASM memory.
 fs.mkdir('/input')
 fs.mount(fs.filesystems.WORKERFS,{blobs:[{name:'source',data:file}]},'/input')
 const fps=duration>180?8:15
 const side=duration>180?384:640
 let error='',percent=-1
 core.setLogger(({message})=>{if(/error|failed|invalid/i.test(message))error=message.slice(0,150)})
 core.setProgress(({progress})=>{const n=Math.floor(progress*100);if(n>percent&&n<=100){percent=n;postMessage({percent})}})
 const args=['-threads','1','-i','/input/source','-map','0:v:0','-vf','fps='+fps+',scale='+side+':'+side+':force_original_aspect_ratio=decrease','-threads','1','-q:v','5','-c:v','mjpeg','%07d.jpg']
 if(core.exec(...args)!==0)throw Error(error||'Cannot decode the video stream.')
 const frames=[]
 for(const name of fs.readdir('.').filter(n=>n.endsWith('.jpg')).sort()){
 frames.push(new Blob([fs.readFile(name)],{type:'image/jpeg'}));fs.unlink(name)
 }
 if(!frames.length)throw Error('No frames were decoded.')
 core.reset()
 const result=core.exec('-threads','1','-i','/input/source','-vn','-ac','1','-ar','24000','-f','f32le','audio.raw')
 const audio=result===0?fs.readFile('audio.raw').buffer:null
 postMessage({frames,audio,fps},audio?[audio]:[])
 }catch(e){postMessage({error:e.message||'Software decoder unavailable.'})}
}
