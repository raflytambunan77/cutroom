function songBounds(project,duration){
 const [a,b,mode]=project.musicRange||[]
 // A missing range is an untrimmed song. Keep explicit two-point trims from older projects.
 if(!project.musicRange||mode==='fit'){
  const length=Math.min(duration,project.editedFrames/30||duration)
  const start=Math.max(0,Math.min(a||0,duration-length))
  return [start,start+length]
 }
 return Number.isFinite(a)&&a>=0&&b>a&&a<duration?[a,Math.min(duration,b)]:[0,duration]
}
const waveformPeaks=new WeakMap()
function musicWave(box,audio){
 const file=p.music,duration=p.loopSeconds
 if(!duration)return
 let [a,b]=songBounds(p,duration)
 const cut=p.editedFrames/30
 const fitted=()=>!p.musicRange||p.musicRange[2]==='fit'
 let fit=fitted(),initialA,initialB
 const min=Math.min(.1,duration,cut||duration)
 const panel=el('div')
 panel.innerHTML='<canvas id="musicWave" width="1200" height="200" tabindex="0" aria-label="Drag the highlighted section or use arrow keys to move it. Drag edges to trim." style="display:block;width:100%;height:106px;background:#131316;border-radius:12px;touch-action:none;cursor:crosshair"></canvas><div class="row" style="margin:10px 0"><label>In (s) <input id="musicIn" type="number" min="0" step=".01" style="width:86px"></label><label>Out (s) <input id="musicOut" type="number" min="0" step=".01" style="width:86px"></label><button id="playRange">Play selection</button><button id="fitSong">Fit to cut</button><button id="wholeSong">Full song</button></div><output id="waveTime"></output><p id="waveStatus" role="status">Building waveform…</p>'
 box.insertBefore(panel,audio)
 const canvas=$('musicWave'),ctx=canvas.getContext('2d'),left=$('musicIn'),right=$('musicOut'),play=$('playRange'),info=$('waveStatus')
 const W=canvas.width,H=canvas.height,peaks=new Float32Array(300)
 let peak=0,drag='',anchor=0,frame=0,loop=false
 const x=t=>W*t/duration,clamp=(n,l,h)=>Math.max(l,Math.min(h,n))
 function paint(){
  ctx.clearRect(0,0,W,H)
  ctx.fillStyle='#ff69382b';ctx.fillRect(x(a),0,x(b)-x(a),H)
  for(let k=0;k<peaks.length;k++){
   const h=Math.max(2,peaks[k]*166/(peak||1))
   ctx.fillStyle=k*4>=x(a)&&k*4<x(b)?'#ff8654':'#67666b'
   ctx.fillRect(k*4,(H-h)/2,3,h)
  }
  for(const pos of [a,b]){
   const px=clamp(x(pos),5,W-5)
   ctx.fillStyle='#ff6938';ctx.fillRect(px-4,0,8,H)
   ctx.fillStyle='#ffe5d5';ctx.fillRect(px-5,76,10,48)
  }
  ctx.fillStyle='#fff';ctx.fillRect(x(audio.currentTime),0,3,H)
  $('waveTime').textContent=audio.currentTime.toFixed(2)+'s / '+duration.toFixed(2)+'s · '+(b-a).toFixed(2)+'s selected · '+cut.toFixed(2)+'s cut'
 }
 function redraw(){
  $('fitSong').setAttribute('aria-pressed',String(fit))
  $('fitSong').classList.toggle('primary',fit)
  left.value=a.toFixed(2);right.value=b.toFixed(2)
  left.max=b-min;right.min=a+min;right.max=duration
  paint()
 }
 function tick(){
  if(!panel.isConnected){audio.pause();return}
  if(loop&&(audio.currentTime>=b-.005||audio.currentTime<a-.01))audio.currentTime=a
  paint()
  if(!audio.paused)frame=requestAnimationFrame(tick)
 }
 audio.addEventListener('play',()=>{cancelAnimationFrame(frame);tick()})
 audio.onpause=()=>{cancelAnimationFrame(frame);if(!audio.ended)loop=false;play.textContent='Play selection'}
 audio.onended=()=>{if(loop&&panel.isConnected){audio.currentTime=a;audio.play().catch(()=>{})}}
 audio.onseeked=()=>{if(panel.isConnected)paint()}
 play.onclick=async()=>{
  if(!audio.paused){audio.pause();loop=false;return}
  loop=true;audio.currentTime=a
  try{await audio.play();play.textContent='Pause'}catch{info.textContent='This browser could not play this song.'}
 }
 function stop(){loop=false;audio.pause()}
 function hint(){
  return (b-a<cut-.001?'Selection loops to fill the cut. ':'')+(b-a>=duration-.001?'Drag an edge to shorten the selection.':'Drag the middle to move the selection. Drag an edge to trim.')
 }
 function resetRange(){fit=fitted();[a,b]=songBounds(p,duration);redraw()}
 function saveRange(){
  stop();audio.currentTime=a;redraw()
  if(busy||p.music!==file){resetRange();info.textContent='Busy. Try again.';return}
  task(async()=>{
   try{
    await save('music',{file,track:p.track,musicRange:fit?[a,b,"fit"]:[a,b],loopSeconds:duration,volume:p.volume,duck:p.duck,fades:p.fades},false,recordEdit())
    previewCache=null
    info.textContent='Saved · '+hint()
   }catch(e){resetRange();info.textContent=e.message}
  })
 }
 const time=e=>{const r=canvas.getBoundingClientRect();return clamp((e.clientX-r.left)/r.width*duration,0,duration)}
 canvas.onpointerdown=e=>{
  if(busy||drag||e.button)return
  stop();canvas.setPointerCapture(e.pointerId);anchor=time(e)
  initialA=a;initialB=b
  drag=hit(anchor)
  canvas.style.cursor=cursor(drag)
 }
 function hit(t){
  const l=Math.abs(t-a),r=Math.abs(t-b)
  const edge=Math.min((b-a)*.2,12*duration/canvas.clientWidth)
  if(Math.min(l,r)<=edge)return l<r?'left':'right'
  return t>=a&&t<=b?'move':'new'
 }
 function cursor(mode){
  return mode==='move'?(drag?'grabbing':'grab'):mode==='new'?'crosshair':'ew-resize'
 }
 function move(start,len){
  a=clamp(start,0,Math.max(0,duration-len))
  b=Math.min(duration,a+len)
 }
 canvas.onpointermove=e=>{
  if(!drag){canvas.style.cursor=cursor(hit(time(e)));return}
  if(!canvas.hasPointerCapture(e.pointerId))return
  const t=time(e)
  if(drag!=='move')fit=false
  if(drag==='move')move(initialA+t-anchor,initialB-initialA)
  else if(drag==='left')a=clamp(t,0,b-min)
  else if(drag==='right')b=clamp(t,a+min,duration)
  else {a=Math.min(t,anchor,duration-min);b=Math.max(t,anchor,a+min)}
  redraw()
 }
 canvas.onpointerup=e=>{
  if(!drag||!canvas.hasPointerCapture(e.pointerId))return
  if(Math.abs(time(e)-anchor)<duration/canvas.clientWidth){
   audio.currentTime=time(e);drag='';resetRange()
  }else{
   canvas.onpointermove(e);drag=''
   if(initialA!==a||initialB!==b)saveRange()
   else resetRange()
  }
  canvas.style.cursor=cursor(hit(time(e)))
 }
 canvas.onpointercancel=()=>{drag='';resetRange()}
 canvas.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key)||busy||drag)return
  e.preventDefault();e.stopPropagation()
  move(a+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?1:.1),b-a)
  saveRange()
 }
 $('fitSong').onclick=()=>{fit=true;move(a,Math.min(cut||duration,duration));saveRange()}
 left.onchange=()=>{fit=false;a=clamp(+left.value,0,b-min);saveRange()}
 right.onchange=()=>{fit=false;b=clamp(+right.value,a+min,duration);saveRange()}
 $('wholeSong').onclick=()=>{fit=false;a=0;b=duration;saveRange()}
 redraw()
 ;(async()=>{
  const blob=files.get(file),saved=waveformPeaks.get(blob)
  if(saved&&saved.duration===duration){
   peaks.set(saved.peaks);peak=saved.peak;paint();info.textContent=hint();return
  }
  const reader=await audioReader(file)
  try{
   for(let t=0;t<duration&&panel.isConnected;t+=6){
    const samples=await reader.read(t,Math.ceil(Math.min(6,duration-t)*48000))
    if(!panel.isConnected)return
    for(let i=0;i<samples[0].length;i+=4){
     const k=Math.min(299,Math.floor((t+i/48000)*300/duration))
     peaks[k]=Math.max(peaks[k],Math.abs(samples[0][i]),Math.abs(samples[1][i]))
     peak=Math.max(peak,peaks[k])
    }
    paint()
   }
   if(panel.isConnected&&blob)waveformPeaks.set(blob,{duration,peaks,peak})
   if(info.textContent==='Building waveform…')info.textContent=hint()
  }finally{reader?.close()}
 })().catch(()=>{info.textContent='Waveform unavailable. Use the In and Out fields.'})
}
