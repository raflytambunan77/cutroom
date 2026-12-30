// The fallback never sends video frames to the native media pipeline.
let softwareClip=null,softwareAudio
async function softwareDecode(id,file,duration,report,signal){
 if(softwareClip?.id===id)return softwareClip
 softwareClip=null
 const worker=new Worker('software-worker.js?v=398')
 try{
 const data=await new Promise((resolve,reject)=>{
 signal?.addEventListener('abort',()=>{worker.terminate();reject(Error('Canceled'))},{once:true})
 worker.onerror=e=>reject(Error(e.message||'Unable to start the software decoder.'))
 worker.onmessage=({data})=>{
 if(data.percent!=null)report('Preparing software playback · '+data.percent+'%')
 else if(data.error)reject(Error(data.error))
 else resolve(data)
 }
 worker.postMessage({file,duration})
 })
 return softwareClip={id,...data}
 }finally{worker.terminate()}
}
function previewAudio(){
 const Engine=window.AudioContext||window.webkitAudioContext
 if(!Engine)return null
 try{
  if(!softwareAudio||softwareAudio.state==='closed')softwareAudio=new Engine()
  return softwareAudio
 }catch{return null}
}
// For browsers without Web Audio, feed the same cut samples to a WAV element.
function previewWave(samples,rate){
 const bytes=new ArrayBuffer(44+samples.length*2),v=new DataView(bytes)
 for(const [at,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])for(let i=0;i<text.length;i++)v.setUint8(at+i,text.charCodeAt(i))
 for(const [at,n] of [[4,bytes.byteLength-8],[16,16],[24,rate],[28,rate*2],[40,bytes.byteLength-44]])v.setUint32(at,n,true)
 for(const [at,n] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(at,n,true)
 for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true)
 return URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
}
function softwarePlayer(v,data,info){
 const timeline=v.timeline,rate=24000,duration=timeline.length/30
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
 const box=document.createElement('div')
 box.innerHTML='<div class="row" style="margin:6px 0"><button type="button">Play</button><input type="range" min="0" step="0.01" value="0" aria-label="Preview position" style="flex:1;min-width:40px"><button type="button">Mute</button></div>'
 const [toggle,seek,mute]=box.querySelectorAll('button,input')
 seek.max=duration
 canvas.width=Math.max(1,Math.round(640*p.w/Math.max(p.w,p.h)))
 canvas.height=Math.max(1,Math.round(640*p.h/Math.max(p.w,p.h)))
 canvas.style.cssText='display:block;object-fit:contain;width:100%;max-height:48vh;background:black;border-radius:16px;cursor:pointer'
 box.prepend(canvas);v.after(box)
 const audio=data.audio?previewAudio():null
 const length=Math.max(1,Math.round(timeline.length*800))
 let sound,gain,wave,waveURL
 if(data.audio){
  if(audio)try{
   sound=audio.createBuffer(1,length,rate)
   gain=audio.createGain();gain.connect(audio.destination)
  }catch{sound=null}
  const channel=sound?sound.getChannelData(0):new Float32Array(length),samples=new Float32Array(data.audio)
  for(const {a,b,at} of timeline.parts){
   const start=Math.round(a*800),out=Math.round(at*800)
   if(out<length)channel.set(samples.subarray(start,Math.min(Math.round(b*800),start+length-out)),out)
  }
  if(!sound){
   wave=new Audio()
   waveURL=previewWave(channel,rate)
   wave.onerror=()=>{wave=null;mute.disabled=true;info.textContent='Video only · Browser audio playback unavailable. Original audio retained.'}
   wave.src=waveURL
  }
 }
 let position=timeline.toCut(v.pendingTime??sourceTime(v)),speed=v.playbackRate||1,playing=false,start=0,node,raf,index=-1,painting=false
 if(position>=duration-.1)position=0
 const now=()=>sound?audio.currentTime:performance.now()/1000
 const clock=()=>Math.min(duration,position+(playing?(now()-start)*speed:0))
 const emit=type=>v.dispatchEvent(new Event(type))
 const frameAtPlayhead=()=>Math.min(data.frames.length-1,Math.floor(timeline.toSource(Math.min(clock(),Math.max(0,duration-.0001)))*data.fps))
 function paint(){
 seek.value=clock()
 const wanted=frameAtPlayhead()
 if(wanted===index||painting)return
 painting=true
 const frame=data.frames[wanted]
 async function bitmapForFrame(){
  try{return await createImageBitmap(frame)}catch{
   const image=new Image(),url=URL.createObjectURL(frame)
   try{image.src=url;await image.decode();return image}finally{URL.revokeObjectURL(url)}
  }
 }
 bitmapForFrame().then(bitmap=>{
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();index=wanted
 }).catch(()=>{info.textContent='Could not draw a preview frame.'}).finally(()=>{painting=false;if(v.isConnected&&!playing&&index===wanted&&frameAtPlayhead()!==wanted)paint()})
 }
 function stop(){
 position=clock();playing=false;cancelAnimationFrame(raf)
 if(node){node.stop();node.disconnect();node=null}
 wave?.pause();toggle.textContent='Play'
 }
 function tick(){
 if(!v.isConnected){stop();return}
 paint()
 if(clock()>=duration){stop();emit('pause');emit('ended');return}
 raf=requestAnimationFrame(tick)
 }
 function begin(){
 if(position>=duration)position=0
 start=now();playing=true
 if(wave){
  try{wave.currentTime=position;wave.playbackRate=speed}catch{info.textContent='Audio preparation delayed. Press Play to retry.'}
  wave.play().catch(e=>{if(playing&&e.name!=='AbortError')info.textContent='Video only · Tap Play again to retry audio.'})
 }
 if(sound){node=audio.createBufferSource();node.buffer=sound;node.playbackRate.value=speed;node.connect(gain);node.start(0,position)}
 toggle.textContent='Pause';tick()
 }
 function change(t,r){
 const resume=playing;stop();position=Math.max(0,Math.min(duration,t));speed=r
 if(resume&&position<duration)begin()
 else if(resume)emit('pause')
 paint();emit('seeked')
 }
 v.pause();v.onerror=null;v.removeAttribute('src');v.load();v.style.display='none'
 v.software=true;v.continuous=true;v.picture=canvas;v.resume=false;v.pendingTime=null
 Object.defineProperties(v,{
 currentTime:{get:clock,set:t=>change(t,speed)},duration:{get:()=>duration},
 paused:{get:()=>!playing},ended:{get:()=>clock()>=duration},readyState:{get:()=>4},
 playbackRate:{get:()=>speed,set:r=>change(clock(),r)}
 })
 v.pause=()=>{if(playing){stop();emit('pause')}}
 v.play=async()=>{
 if(playing)return
 if(sound&&audio.state!=='running'){
  await Promise.race([audio.resume(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Tap Play')),1500))])
  if(audio.state!=='running')throw Error('Tap Play')
 }
 if(!v.isConnected||playing)return
 v.playRequested=false;begin();emit('play')
 }
 v.tryPlay=()=>v.play().catch(()=>{info.textContent='Press Play to enable audio.'})
 toggle.onclick=canvas.onclick=()=>playing?v.pause():v.tryPlay()
 mute.onclick=()=>{v.muted=!v.muted;syncVolume()}
 function syncVolume(){if(gain)gain.gain.value=v.muted?0:v.volume;if(wave){wave.muted=v.muted;wave.volume=v.volume}mute.disabled=!gain&&!wave;mute.textContent=v.muted?'Unmute':'Mute'}
 syncVolume();v.addEventListener('volumechange',syncVolume)
 seek.oninput=()=>{v.currentTime=Number(seek.value)}
 const observer=new MutationObserver(()=>{if(!v.isConnected){stop();gain?.disconnect();if(waveURL)URL.revokeObjectURL(waveURL);observer.disconnect()}})
 observer.observe(document.getElementById('main'),{childList:true,subtree:true})
 paint();emit('loadedmetadata')
 info.textContent=(sound||wave)?'Software playback · Preview only. Original footage unchanged.':'Software playback · No audio decoded.'
}
