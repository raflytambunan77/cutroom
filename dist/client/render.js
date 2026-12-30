// Frame-accurate 30 fps composition and MP4 muxing via WebCodecs.
let segmenter,maskQueue=Promise.resolve()
function portraitOf(frame,depth){
 const run=async()=>{
 if(!segmenter){
 segmenter=new SelfieSegmentation({locateFile:name=>new URL(name,location.href).href})
 segmenter.setOptions({modelSelection:0,selfieMode:false})
 }
 const cut=makeCanvas(p.w,p.h),g=cut.getContext('2d')
 const tiny=makeCanvas(96,96),t=tiny.getContext('2d')
 let top=.2,cx=.5
 let detail=null
 segmenter.onResults(({segmentationMask:mask})=>{
 if(detail){
  detail.getContext('2d').drawImage(mask,0,0,detail.width,detail.height)
  return
 }
 g.imageSmoothingQuality="high"
 g.drawImage(depth?refineSpeaker(frame,mask,depth):mask,0,0,p.w,p.h)
 g.globalCompositeOperation='source-in';g.drawImage(frame,0,0,p.w,p.h)
 t.drawImage(mask,0,0,96,96)
 const pixels=t.getImageData(0,0,96,96).data
 for(let y=0;y<96;y++){
 let hits=0,sum=0
 for(let x=0;x<96;x++)if(pixels[(y*96+x)*4+3]>153){sum+=x;hits++}
 if(hits>4){top=y/96;cx=sum/hits/96;break}
 }
 })
 if(depth&&p.h>p.w*1.3){
  // A square upper-body view gives hands and hair more model pixels on tall footage.
  const size=Math.min(640,p.w),y=Math.round((p.h-p.w)*.23)
  const crop=depth.crop??=makeCanvas(size,size)
  const ctx=crop.getContext('2d')
  ctx.filter='contrast(135%) saturate(120%)'
  ctx.drawImage(frame,0,y,p.w,p.w,0,0,size,size)
  detail=depth.detail??=makeCanvas(size,size)
  detail.getContext('2d').clearRect(0,0,size,size)
  depth.detailY=y
  await segmenter.send({image:crop})
  detail=null
 }
 const sw=depth?Math.min(p.w,Math.round(960*p.w/Math.max(p.w,p.h))):320
 const input=makeCanvas(sw,Math.round(sw*p.h/p.w))
 input.getContext('2d').drawImage(frame,0,0,input.width,input.height)
 await segmenter.send({image:input})
 return {cut,top,cx}
 }
 return maskQueue=maskQueue.catch(()=>{}).then(run)
}
async function reader(file,fps=30){
 const M=Mediabunny,blob=files.get(file)
 if(!blob)throw Error('Missing media. Reattach the asset.')
 if(blob.type.startsWith('image/')||/\.(png|jpeg|jpg|webp|avif)$/i.test(file)){
 const bitmap=await createImageBitmap(blob)
 return {still:true,frame:async()=>bitmap,close:()=>bitmap.close()}
 }
 const input=new M.Input({source:new M.BlobSource(blob),formats:M.ALL_FORMATS})
 const track=await input.getPrimaryVideoTrack()
 if(!track||!await track.canDecode().catch(()=>false)||file===p.source&&p.softwareSource){
 const duration=await input.computeDuration().catch(()=>p.frames/30)
 input.dispose()
 return originalReader(blob,duration,fps)
 }
 const sink=new M.CanvasSink(track,{poolSize:2})
 const [duration,offset]=await Promise.all([input.computeDuration(),track.getFirstTimestamp()])
 const clampTime=t=>Math.min(Math.max(offset,t),Math.max(offset,duration-.04))
 return {duration,sequence:times=>sink.canvasesAtTimestamps(times.map(clampTime)),frame:async t=>{
 const f=await sink.getCanvas(clampTime(t))
 if(!f)throw Error('Cannot decode frame at '+t.toFixed(2)+'s.')
 return f.canvas
 },async *frames(times){
 let n=0
 try{
 for await(const frame of sink.canvasesAtTimestamps(times)){
 if(!frame?.canvas)break
 n++;yield frame
 }
 }catch(e){if(file!==p.source)throw e}
 if(n<times.length&&file===p.source){
 const fallback=originalReader(blob,duration,fps)
 try{yield* fallback.frames(times.slice(n))}finally{fallback.close()}
 }
 },close:()=>input.dispose()}
}
async function previewFrames(key,d){
 const r=await reader(previewSource(p))
 try{
 const c=makeCanvas(p.w,p.h),g=c.getContext('2d'),png=()=>c.toDataURL().split(',')[1]
 const a=p.words[d.i].a,b=p.words[d.j].b
 const take=async f=>{g.drawImage(await r.frame((a+(b-a)*f)/30),0,0,p.w,p.h);return png()}
 const background=await take(0),result={background,top:.2,cx:.5,stills:[]}
 if(key==='shadow-preview'){
 const {cut,top,cx}=await portraitOf(c)
 Object.assign(result,{png:cut.toDataURL().split(',')[1],top,cx})
 }
 if(d.stills)for(const f of [0,.38,.8])result.stills.push(await take(f))
 return result
 }finally{r.close()}
}
async function art(key){
 return createImageBitmap(files.get(key)||new Blob([Uint8Array.from(atob(key),c=>c.charCodeAt(0))],{type:'image/png'}))
}
async function effects({speaker:s,title},count){
 if(s?.zoom)return zoomRenderer(s,count)
 if(s?.style===506&&s.panels)return panelRenderer(s,count)
 const depth={}
 const layer=s?.layer?await art(s.layer):null
 const list=title||s?.style===302?(title?.sequence||s?.sequence||[{start:0,file:title?.art||s.layer}]):[]
 const cues=await Promise.all(list.map(async cue=>({...cue,image:await art(cue.file)})))
 return async(c,n)=>{
 const w=c.width,h=c.height,g=c.getContext('2d')
 if(s?.style===505||title?.kind===listStyle&&!s?.rect){
 const person=await portraitOf(c,depth)
 if(s?.style===505)g.drawImage(layer,0,0,w,h)
 if(title?.kind===listStyle)g.drawImage(cues[0].image,0,0,w,h)
 g.drawImage(person.cut,0,0,w,h)
 if(title?.kind===listStyle)return
 }else if(s?.rect){
 const copy=makeCanvas(w,h);copy.getContext('2d').drawImage(c,0,0)
 if(s.style===506){
  const motion=panelMotion(n,count,30)
  panelFrame(c,copy,[],.19*motion.shift,motion.opacity)
  g.save();g.globalAlpha=motion.opacity;g.drawImage(layer,0,0,w,h);g.restore()
 }
 else visualPreview(c,copy,layer,s.rect,s.px??.5,s.py??.19)
 }else if(s?.poses){
 const person=s.style===401?null:await portraitOf(c)
 const pose=s.poses[Math.min(n,s.poses.length-1)]
 pose.forEach(([x,y,size,deg,alpha],i)=>{
 g.save();g.translate(x*w,y*h);g.rotate(deg*Math.PI/180);g.globalAlpha=alpha
 g.drawImage(layer,0,i*640,640,640,-size/2,-size/2,size,size);g.restore()
 })
 if(person)g.drawImage(person.cut,0,0)
 }else if(layer&&s.style!==302)g.drawImage(layer,0,0,w,h)
 if(!cues.length)return
 const k=Math.max(0,cues.findLastIndex(q=>q.start<=n)),q=cues[k],img=q.image
 const at=n-q.start,len=(cues[k+1]?.start??count)-q.start
 if(img.height===2*h){
 const {cut,top,cx}=await portraitOf(c),level=title?.level??s?.level??.39,z=Math.max(1.025,Math.min(1.65,(1-level)/Math.max(.05,1-top)))
 const zoom=1+.045*(1-at/Math.max(1,len-1))
 g.drawImage(img,0,0,w,h,w*.5*(1-zoom),h*.34*(1-zoom),w*zoom,h*zoom)
 for(const [a,b,delay] of [[0,.305,0],[.305,.49,.14]]){
 const f=Math.min(1,Math.max(0,((at+1)/Math.max(1,Math.min(21,len*.62))-delay)/(1-delay)))
 g.globalAlpha=Math.min(1,f*2.4)
 g.drawImage(img,0,h+a*h,w,h*(b-a),0,h*a+h*.08*(1-f)**3,w,h*(b-a))
 }
 g.globalAlpha=1;g.drawImage(cut,Math.max(w-w*z,Math.min(0,w*(.5-cx*z))),Math.max(h*(1-z),h*(level-top*z)),w*z,h*z)
 }else{
 const a=Math.min(1,(at+1)/Math.min(6,len))
 g.save();g.globalAlpha=a;g.drawImage(img,0,h*.035*(1-a)**2,w,h);g.restore()
 }
 }
}
function sceneRange(i,j){
 const map=cutMap()
 const start=Math.round(map.toCut(p.words[i].a/30)*30)
 let end=Math.round(map.toCut(p.words[j].b/30)*30)
 // Carry the last visual over the audio handle to avoid a two-frame camera flash.
 if(end>start&&p.editedFrames-end<=2&&p.words.slice(j+1).every(w=>w.cut))end=Math.round(p.editedFrames)
 return [start,end]
}
// Only the original camera/import track defines the delivery format.
const exportProfiles=new Map()
async function readSourceFormat(x){
 const blob=files.get(x.source)
 if(!blob)return
 if(exportProfiles.has(x.id)){x.sourceFormat=exportProfiles.get(x.id);return}
 const M=Mediabunny,input=new M.Input({source:new M.BlobSource(blob),formats:M.ALL_FORMATS})
 try{
 const track=await input.getPrimaryVideoTrack()
 if(!track)throw Error('No source video track')
 const w=track.displayWidth,h=track.displayHeight
 if(!(w>0&&h>0))throw Error('Unknown frame size')
 const stats=await track.computePacketStats(180)
 let fps=stats.averagePacketRate
 if(!Number.isFinite(fps)||fps<=0||fps>1000)throw Error('Unknown frame rate')
 const standards=[12,15,20,24000/1001,24,25,30000/1001,30,48000/1001,48,50,60000/1001,60,100,120000/1001,120,240]
 const nearest=standards.reduce((a,b)=>Math.abs(a-fps)<Math.abs(b-fps)?a:b)
 if(Math.abs(nearest-fps)<.008)fps=nearest
 else fps=Math.round(fps*1000)/1000
 x.sourceFormat={w,h,fps,rotation:track.rotation}
 exportProfiles.set(x.id,x.sourceFormat)
 }catch(e){
 x.sourceFormat={w:x.w,h:x.h,fps:30,fallback:true}
 console.warn('Could not read original video settings',e.message)
 }finally{input.dispose()}
}
function exportFormat(x){
 return x.sourceFormat||{w:x.w,h:x.h,fps:30,fallback:true}
}
const exportRates=[24000/1001,24,25,30000/1001,30,48,50,60000/1001,60,120]
function rateText(fps){return Number(fps.toFixed(3))+' fps'}
// Round absolute edit positions, never individual durations, to avoid cumulative drift.
function exportFrame(frame,fps){return Math.round(frame*fps/30)}
function exportParts(x,fps){
 const length=Math.max(1,exportFrame(x.editedFrames,fps))
 return x.kept.map(([a,b,t])=>{
 const start=exportFrame(t,fps),end=t+b-a===x.editedFrames?length:exportFrame(t+b-a,fps)
 const offset=Math.min(exportFrame(a,fps),Math.max(0,exportFrame(x.frames,fps)-(end-start)))
 return {start,end,offset}
 }).filter(s=>s.end>s.start)
}

const defaultBrollFrame={fit:'fill',x:50,y:50}
function sceneFraming(scene){
 if(scene.layers?.type)return null
 return scene.framing||defaultBrollFrame
}
async function renderRange(i,j,fx,full=false){
 const [from,to]=full?[0,fx.testFrames?Math.min(fx.testFrames,p.editedFrames):fx.sample?Math.min(150,p.editedFrames):p.editedFrames]:fx.window||sceneRange(i,j)
 const fps=full?(fx.fps||exportFormat(p).fps):30
 const count=full&&to>0?Math.max(1,exportFrame(to,fps)):to-from
 if(count<=0)throw Error('Select at least one kept word.')
 const preview=!!fx.preview
 const temporary=fx.sample||fx.reviewMix
 const look=temporary?fx.look:p.color
 const grade=full&&look?colorTransform(look):null
 const shots=full?[...(p.shots||[])].reverse().map(s=>({...s,apply:colorTransform(s.look)})):[]
 const style=temporary?fx.captions:p.subtitles
 if(full&&style?.enabled&&style.font==='Inter')await document.fonts.load((style.bold?'700':'400')+' 24px Inter')
 const captions=full?subtitlePainter(style):null
 const scale=preview?Math.min(1,960/Math.max(p.w,p.h)):full&&fx.size?fx.size/Math.max(p.w,p.h):1
 const webm=preview&&!fx.reviewDraft&&!!document.createElement('video').canPlayType('video/webm; codecs="vp8,opus"')&&await Mediabunny.canEncodeVideo('vp8')&&await Mediabunny.canEncodeAudio('opus')
 const M=Mediabunny,c=makeCanvas(fx.dimensions?.w||Math.round(p.w*scale/2)*2,fx.dimensions?.h||Math.round(p.h*scale/2)*2),g=c.getContext('2d',{willReadFrequently:!!grade||!!shots.length})
 const target=fx.disk?new M.StreamTarget(fx.disk,{chunked:true}):new M.BufferTarget()
 const output=new M.Output({format:webm?new M.WebMOutputFormat():new M.Mp4OutputFormat(),target})
 const video=new M.CanvasSource(c,{codec:webm?'vp8':'avc',bitrate:preview?1800000:Math.max(6000000,Math.round(c.width*c.height*8)),keyFrameInterval:1})
 output.addVideoTrack(video,{frameRate:fps})
 const audio=await audioPlan(from,to,full,fx.volume,fx.duck,fx.fades)
 const sound=audio?new M.AudioBufferSource({codec:webm?'opus':'aac',bitrate:160000}):null
 if(sound)output.addAudioTrack(sound)
 const source=await reader(preview?previewSource(p):p.source,fps),draw=await effects(fx,count)
 const schedule=full?p.scenes.filter(s=>s.file).map(s=>{
  const recipe=s.layers?.visual?.recipe
  // Keep the camera on the original clock through the inset instead of splicing in a 30 fps copy.
  const panel=!s.layers?.type&&recipe?.style===506&&recipe.inset&&recipe.panels?.length&&recipe.panels.every(key=>files.has(key))?recipe:null
  return {file:s.file,panel,framing:sceneFraming(s),range:sceneRange(s.i,s.j).map(f=>exportFrame(f,fps))}
 }):[]
 const times=[]
 if(full){
 for(const {start,end,offset} of exportParts(p,fps)){
 for(let k=start;k<Math.min(count,end);k++)times.push((offset+k-start+.45)/fps)
 }
 }else for(const [a,b,t] of p.kept)for(let k=Math.max(from,Math.round(t));k<Math.min(to,Math.round(t+b-a));k++)times.push(Math.min(b-.001,Math.max(a,a+k-t+.45))/30)
 const base=fx.base?{file:fx.base,framing:defaultBrollFrame,range:[0,count]}:null
 // Only decode camera frames that will actually be drawn.
 const overlays=new Array(times.length)
 if(full)for(const shot of schedule){
  for(let k=Math.max(0,shot.range[0]);k<Math.min(times.length,shot.range[1]);k++)overlays[k]??=shot
 }
 const overlayAt=k=>full?overlays[k]:base
 const cameraTimes=base?[]:schedule.length?times.filter((_,k)=>!overlays[k]||overlays[k].panel):times
 let active,other,n=0,camera,sequence,panelDraw
 function clipTime(k){
  if(other.still)return 0
  const local=(k-active.range[0]+.45)/fps
  const start=Math.min(active.framing?.start||0,Math.max(0,other.duration-.04)),span=other.duration-start
  const loop=active.framing?.end!=='hold'&&active.range[1]-active.range[0]>span*fps+1
  return loop?start+local%span:Math.min(start+local,Math.max(0,other.duration-.5/fps))
 }
 try{
 await output.start()
 if(audio){for await(const part of audio.blocks()){fx.signal?.throwIfAborted();await sound.add(part)}sound.close()}
 camera=source.frames(cameraTimes)
 for(;n<times.length;){
 fx.signal?.throwIfAborted()
 const file=overlayAt(n)
 const f=file&&!file.panel?null:(await camera.next()).value
 if(file?.file!==active?.file||file?.range[0]!==active?.range[0]){
 await sequence?.return?.().catch(()=>{});sequence=null
 panelDraw?.dispose()
 panelDraw=file?.panel?panelRenderer(file.panel,file.range[1]-file.range[0],fps):null
 other?.close();other=file&&!panelDraw?await reader(file.file,fps):null;active=file
 if(other?.sequence){
  // Decode a run of B-roll together instead of seeking from a keyframe for every frame.
  const stamps=[]
  for(let k=n;k<times.length&&overlayAt(k)===active;k++)stamps.push(clipTime(k))
  sequence=other.sequence(stamps)
 }
 }
 let frame=f?.canvas
 if(other){
 if(sequence){
  try{frame=(await sequence.next()).value?.canvas}catch{sequence=null}
 }
 if(!frame)frame=await other.frame(clipTime(n))
 }
 if(!frame)throw Error('Unable to read the original frame. Check the source file.')
 if(frame){
 const framing=file?.framing,fill=framing?.fit==='fill'
 const z=(fill?Math.max:Math.min)(c.width/frame.width,c.height/frame.height)
 g.fillStyle='black';g.fillRect(0,0,c.width,c.height)
 g.drawImage(frame,(c.width-frame.width*z)*(fill?framing.x/100:.5),(c.height-frame.height*z)*(fill?framing.y/100:.5),frame.width*z,frame.height*z)
 }
 if(panelDraw)await panelDraw(c,n-active.range[0])
 if(!full)await draw(c,n)
 const shot=shots.find(s=>s.spans.some(([a,b])=>times[n]>=a&&times[n]<b))
 const transform=shot?shot.apply:grade
 if(transform&&!((shot?.look||look).cameraOnly&&other))g.putImageData(transform(g.getImageData(0,0,c.width,c.height)),0,0)
 captions?.(g,n/fps)
 await video.add(n/fps,1/fps)
 if(++n%15===0&&(busy||fx.report))(fx.report||wait)((fx.sample?'Processing preview · ':preview?'Preparing full cut · ':'Rendering · ')+Math.round(n/count*100)+'%')
 }
 if(n!==count)throw Error('Original recording could not be decoded completely. Check the source file.')
 video.close();await output.finalize()
 if(fx.disk)return null
 return new Blob([output.target.buffer],{type:webm?'video/webm':'video/mp4'})
 }finally{panelDraw?.dispose();draw.dispose?.();await sequence?.return?.().catch(()=>{});await camera?.return?.().catch(()=>{});audio?.close();source.close();other?.close();if(output.state==='started')await output.cancel()}
}
function editXML(x,original=exportFormat(x).fps,meta={},mixed=false){
 const {fps:sourceRate}=exportFormat(x)
 const {w,h}=x.xmlDimensions||exportFormat(x)
 const base=Math.max(1,Math.round(original)),ntsc=Math.abs(original-base*1000/1001)<.0001
 const fps=ntsc?base*1000/1001:base
 const duration=Math.max(1,exportFrame(x.editedFrames,fps))
 const musicRows=[]
 if(x.music){
 const [start,stop]=songBounds(x,meta[x.music]?.duration||x.loopSeconds)
 const seconds=stop-start
 const span=seconds>0?Math.max(1,Math.round(seconds*fps)):duration
 for(let at=0;at<duration;at+=span)musicRows.push([x.music,at,Math.min(duration,at+span),Math.round(start*fps)])
 }
 const rate='<rate><timebase>'+base+'</timebase><ntsc>'+(ntsc?'TRUE':'FALSE')+'</ntsc></rate>',format='<width>'+w+'</width><height>'+h+'</height><pixelaspectratio>square</pixelaspectratio>'
 function track(rows,audio=false){
 return '<track>'+rows.map(([file,start,end,offset],i)=>{
 const duration=end-start,raw=file===x.source
 const info=meta[file]||{}
 const fileFps=raw?sourceRate:info.fps>0?info.fps:file.startsWith('scene-')?30:fps,baseRate=Math.round(fileFps)
 const channels=info.channels??2
 const fileFormat='<width>'+(info.w||w)+'</width><height>'+(info.h||h)+'</height><pixelaspectratio>square</pixelaspectratio>'
 const soundInfo=channels?'<audio><channelcount>'+channels+'</channelcount><samplecharacteristics><samplerate>'+(info.rate||48000)+'</samplerate></samplecharacteristics></audio>':''
 const gain=file===x.music?'<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><value>'+x.volume/100+'</value></parameter></effect></filter>':''
 const mediaRate=fileFps!==fps?'<rate><timebase>'+baseRate+'</timebase><ntsc>'+(Math.abs(fileFps-baseRate*1000/1001)<.0001?'TRUE':'FALSE')+'</ntsc></rate>':rate
 const inFrame=Math.round(offset*fileFps/fps),outFrame=inFrame+Math.max(1,Math.round(duration*fileFps/fps))
 const src=Math.max(Math.round((info.duration||0)*fileFps),raw?exportFrame(x.frames,fileFps):0,outFrame)
 return '<clipitem id="'+(audio?'a':'v')+file+'-'+i+'"><name>'+esc(file)+'</name><duration>'+src+'</duration>'+mediaRate+'<start>'+start+'</start><end>'+end+'</end><in>'+inFrame+'</in><out>'+outFrame+'</out><file id="ref-'+file+'"><name>'+esc(file)+'</name><pathurl>file://localhost/'+encodeURIComponent(file)+'</pathurl>'+mediaRate+'<duration>'+src+'</duration><media>'+(file===x.music||file==='mix.wav'?'':'<video><samplecharacteristics>'+mediaRate+fileFormat+'</samplecharacteristics></video>')+soundInfo+'</media></file><sourcetrack><mediatype>'+(audio?'audio':'video')+'</mediatype><trackindex>1</trackindex></sourcetrack>'+gain+'</clipitem>'
 }).join('')+'</track>'
 }
 const source=exportParts(x,fps).map(({start,end,offset})=>[x.source,start,end,offset])
 const scenes=[]
 for(const s of x.scenes.filter(s=>s.file&&words(s.i,s.j))){
 const [start,end]=sceneRange(s.i,s.j).map(f=>exportFrame(f,fps))
 const offset=s.layers?.type?0:Math.round((s.framing?.start||0)*fps)
 const seconds=meta[s.file]?.duration-offset/fps
 const step=seconds>0&&end-start>seconds*fps+1?Math.max(1,Math.round(seconds*fps)):Math.max(1,end-start)
 for(let at=start;at<end;at+=step)scenes.push([s.file,at,Math.min(end,at+step),offset])
 }
 return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5"><sequence><name>'+esc(x.title)+'</name><duration>'+duration+'</duration>'+rate+'<media><video><format><samplecharacteristics>'+rate+format+'</samplecharacteristics></format>'+track(source)+track(scenes)+'</video><audio>'+(mixed?track([['mix.wav',0,duration,0]],true):(meta[x.source]?.channels===0?'':track(source,true))+(x.music?track(musicRows,true):''))+'</audio></media></sequence></xmeml>'
}
function videoSizes(x){
 const original=exportFormat(x),longest=Math.max(original.w,original.h)
 const sizes=new Set([longest,960,1280,1920,2560,3840])
 return [...sizes].sort((a,b)=>a-b).map(size=>{
 const even=n=>Math.max(2,Math.round(n*size/longest/2)*2)
 const w=even(original.w),h=even(original.h)
 const label=({960:'540p',1280:'720p',1920:'1080p',2560:'1440p',3840:'4K'})[size]||'Custom'
 return {w,h,size,label:label+' · '+w+' × '+h+(size===longest?(original.fallback?' · Project':' · Original'):'')}
 })
}
async function generateCut(x,size,fps=exportFormat(x).fps){
 const original=exportFormat(x)
 if(fps!==original.fps&&!exportRates.includes(fps))throw Error('Choose a supported frame rate.')
 const chosen=videoSizes(x).find(r=>r.size===(size||Math.max(original.w,original.h)))
 if(!chosen)throw Error('Choose a video resolution.')
 const predicted=Math.ceil(x.editedFrames/30*(Math.max(6000000,chosen.w*chosen.h*8)+160000)/8)
 if(predicted>350*1048576&&window.showSaveFilePicker&&!confirm('Estimated output '+mb(predicted)+'. Render directly to disk uses less memory. Continue with a browser copy?'))throw Error('Choose Render directly to disk for this export.')
 await requireSpace(predicted)
 wait('Rendering '+chosen.w+' × '+chosen.h+'…')
 const movie=await cancellableRender({size:chosen.size,dimensions:chosen,fps})
 x.reviewDraft=''
 x.output='V'+(x.renderCount=(x.renderCount||0)+1)
 x.movieFps=fps
 x.movieSize=chosen.w+' × '+chosen.h+' · '+rateText(fps)
 x.renders??=[]
 x.renders.push({name:x.output,summary:await changeSummary(x),rolls:await rollSnapshot(x),sceneFiles:x.scenes.map(s=>s.file),script:renderScript(x),length:x.editedFrames/30,date:Date.now(),size:x.movieSize,parts:x.kept,track:x.track,notes:[],settings:{color:x.color,shots:x.shots,fades:x.fades,subtitles:x.subtitles,volume:x.volume,fps}})
 return movie
}
function projectMedia(x){
 const keys=new Set([x.source])
 function add(layer){
 if(!layer)return
 if(layer.file)keys.add(layer.file)
 if(layer.art)keys.add(layer.art)
 for(const media of layer.recipe?.panels||[])keys.add(media)
 for(const cue of layer.sequence||[])if(cue.file)keys.add(cue.file)
 }
 for(const scene of x.scenes){
 add(scene)
 for(const layer of Object.values(scene.layers||{}))add(layer)
 }
 if(x.music)keys.add(x.music)
 return keys
}
function xmlEntries(x,fps=exportFormat(x).fps,meta={}){
 const media=projectMedia(x),entries=new Map()
 for(const key of media){
 if(!/^[a-z0-9_-]+[.][a-z0-9]+$/i.test(key)||!files.has(key))throw Error('Missing or invalid media. Reattach '+String(key).slice(0,90)+' before exporting.')
 entries.set(key,files.get(key))
 }
 entries.set('Cutroom.xml',new Blob([editXML(x,fps,meta)]))
 entries.set('captions.srt',new Blob([timedSubtitles(x)]))
 entries.set('media-info.json',new Blob([JSON.stringify(meta,null,2)]))
 entries.set('credits.json',new Blob([JSON.stringify(x.scenes.map(s=>s.credit||s.stock).filter(Boolean),null,2)]))
 entries.set('edit-notes.json',new Blob([JSON.stringify({title:x.title,source:x.source,music:x.music,musicRange:x.musicRange,track:x.track,volume:x.volume,exportFps:fps,subtitles:x.subtitles||null,shots:x.shots,fades:x.fades,color:x.color||null,scenes:x.scenes.map(({i,j,file,layers,note,framing})=>({i,j,file,layers,note,framing}))},null,2)]))
 return entries
}
// Stored ZIP entries. Extend only fields that outgrow classic ZIP records.
const zipLimit=0xffffffff
const zipCRC=Uint32Array.from({length:256},(_,n)=>{
 for(let k=0;k<8;k++)n=(n>>>1)^((n&1)?0xedb88320:0)
 return n>>>0
})
function zipRecord(...fields){
 // Numeric pairs are [byte width, unsigned value], all little endian.
 const bytes=new Uint8Array(fields.reduce((n,f)=>n+(Array.isArray(f)?f[0]:f.length),0))
 const v=new DataView(bytes.buffer)
 let pos=0
 for(const field of fields){
 if(!Array.isArray(field)){bytes.set(field,pos);pos+=field.length;continue}
 const [width,num]=field
 if(width===8)v.setBigUint64(pos,BigInt(num),true)
 else if(width===4)v.setUint32(pos,num,true)
 else v.setUint16(pos,num,true)
 pos+=width
 }
 return bytes
}
function zipMember(name,size,offset,crc,central){
 const filename=new TextEncoder().encode(name)
 if(filename.length>65535)throw Error('Media filename too long.')
 const large=size>=zipLimit,far=central&&offset>=zipLimit
 const fields=[]
 if(large)fields.push([8,size],[8,size])
 if(far)fields.push([8,offset])
 const extra=fields.length?zipRecord([2,1],[2,8*fields.length],...fields):new Uint8Array()
 const length=Math.min(size,zipLimit)
 return zipRecord(...(central?[[4,0x02014b50],[2,45]]:[[4,0x04034b50]]),
 [2,large||far?45:20],[2,0x0800],[2,0],[2,0],[2,33],[4,crc],[4,length],[4,length],
 [2,filename.length],[2,extra.length],
 ...(central?[[2,0],[2,0],[2,0],[4,0],[4,Math.min(offset,zipLimit)]]:[]),filename,extra)
}
function zipEnd(count,start,size,extended){
 const records=[]
 if(extended||count>=65535||start>=zipLimit||size>=zipLimit){
 records.push([4,0x06064b50],[8,44],[2,45],[2,45],[4,0],[4,0],[8,count],[8,count],[8,size],[8,start],
 [4,0x07064b50],[4,0],[8,start+size],[4,1])
 }
 return zipRecord(...records,[4,0x06054b50],[2,0],[2,0],[2,Math.min(count,65535)],[2,Math.min(count,65535)],
 [4,Math.min(size,zipLimit)],[4,Math.min(start,zipLimit)],[2,0])
}
async function writeArchive(entries,sink,progress){
 const parts=[],directory=[]
 let offset=0,processed=0,extended=false
 for(const [key,blob] of entries){
 const header=zipMember(key,blob.size,offset,0,false)
 if(sink)await sink.write(header)
 let crc=-1
 for(let pos=0;pos<blob.size;pos+=4194304){
 const bytes=new Uint8Array(await blob.slice(pos,pos+4194304).arrayBuffer())
 for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^zipCRC[(crc^bytes[i])&255]
 if(sink)await sink.write(bytes)
 processed+=bytes.length
 progress(processed)
 }
 crc=(crc^-1)>>>0
 const next=offset+header.length+blob.size
 if(sink){
 // Patch the checksum in place, then resume at the next entry.
 await sink.write({type:'write',position:offset+14,data:zipRecord([4,crc])})
 await sink.seek(next)
 }else{
 new DataView(header.buffer).setUint32(14,crc,true)
 parts.push(header,blob)
 }
 directory.push(zipMember(key,blob.size,offset,crc,true))
 extended ||= blob.size>=zipLimit||offset>=zipLimit
 offset=next
 }
 const length=directory.reduce((n,entry)=>n+entry.length,0)
 directory.push(zipEnd(entries.size,offset,length,extended))
 const footer=new Blob(directory)
 if(sink){await sink.write(footer);return}
 return new Blob([...parts,footer],{type:'application/zip'})
}
async function downloadXML(fps){
 const meta={}
 for(const file of new Set([p.source,p.music,...p.scenes.map(s=>s.file)].filter(Boolean)))meta[file]=await inspectMedia(file)
 const exportProject=$('xmlDimensions')?.checked?{...p,xmlDimensions:videoSizes(p).find(v=>v.size===+$('resolution').value)}:p
 const entries=xmlEntries(exportProject,fps,meta)
 if(($('refFile')?.checked||page===4)&&p.output&&files.has(p.output+'.mp4'))entries.set('reference.mp4',files.get(p.output+'.mp4'))
 if($('mixFile')?.checked||page===4){
 wait('Mixing soundtrack…')
 const mix=await mixWav()
 if(mix){
 entries.set('mix.wav',mix)
 entries.set('Cutroom-mixed.xml',new Blob([editXML({...exportProject,title:p.title+' · Final mix'},fps,{...meta,'mix.wav':{channels:2,rate:48000,duration:p.editedFrames/30}},true)]))
 }
 }
 const total=[...entries.values()].reduce((sum,b)=>sum+b.size,0)
 const name=p.title.replace(/[^a-zA-Z0-9_-]+/g,'-')+'-XML.zip'
 let handle,sink
 if(total>=512*1024*1024&&window.showSaveFilePicker){
 try{
 handle=await window.showSaveFilePicker({suggestedName:name,types:[{description:'XML and media',accept:{'application/zip':['.zip']}}]})
 }catch(e){
 if(e.name==='AbortError')return
 if(!['SecurityError','NotAllowedError','NotSupportedError'].includes(e.name))throw e
 }
 }
 if(!handle&&total>=512*1024*1024&&!confirm('This '+mb(total)+' package requires a browser download. Available memory and file size limits may interrupt it. Cancel to use a desktop browser with direct disk saving. Continue?'))return
 try{
 wait('Collecting project media…')
 if(handle)sink=await handle.createWritable()
 const zip=await writeArchive(entries,sink,n=>wait('Packaging XML and media · '+Math.floor(n/total*100)+'%'))
 if(sink)await sink.close()
 else downloadBlob(zip,name)
 }catch(e){
 if(sink)await sink.abort().catch(()=>{})
 throw e
 }
}

async function previewEditedCut(fps,missing){
 const reviewing=page===4
 const settings=page!==3?{look:p.color,captions:p.subtitles||{},duck:p.duck,fades:p.fades}:$('colorPanel').currentMix()
 const volume=page!==3?p.volume:Number($('level').value)
 const cancel=el('button','Cancel preview'),controller=new AbortController()
 cancel.id='cancelPreview'
 cancel.onclick=()=>{controller.abort();cancel.disabled=true;cancel.textContent='Stopping…'}
 $('progress').parentElement.append(cancel)
 wait('Preparing the full cut…')
 let movie
 try{
 const key=reviewMixKey(fps,settings,volume)
 const mp4=previewCache?.key!==key&&await Mediabunny.canEncodeVideo('avc')&&await Mediabunny.canEncodeAudio('aac')
 movie=previewCache?.key===key?previewCache.movie:await renderRange(0,0,{preview:true,reviewDraft:mp4,reviewMix:true,...settings,volume,fps,signal:controller.signal},true)
 if(!controller.signal.aborted)previewCache={key,movie}
 }catch(error){
 if(controller.signal.aborted)return
 throw error
 }finally{cancel.remove()}
 if(controller.signal.aborted)return
 const url=URL.createObjectURL(movie)
 const d=sheet('Full cut preview','<video id="fullCutMovie" playsinline controls></video><p id="cutSummary"></p><div class="row"><button id="closeCut">Back to editing</button></div>')
 d.id='cutPreviewDialog'
 const video=$('fullCutMovie')
 video.src=url
 $('cutSummary').textContent=['Preview quality',rateText(fps),settings.look||p.shots?.length?'Color corrected':'Original color',settings.captions.enabled?'Subtitles on':'Subtitles off',p.music?p.track+' · '+volume+'%':'No music',missing?missing+' pending scenes use the camera footage':''].filter(Boolean).join(' · ')
 if(reviewing&&!p.reviewDraft&&!p.output){
 const reshare=el('button','Share latest draft','primary')
 reshare.id='shareLatest'
 reshare.onclick=()=>{preferredReview=viewing;d.close();go(4);$('shareRender')?.click()}
 $('closeCut').before(reshare)
 }
 if(page===5&&!missing){
 const deliver=el('button','Export this preview','primary')
 deliver.id='exportPreview'
 deliver.onclick=()=>{d.close();$('generate').click()}
 $('closeCut').before(deliver)
 }
 if(page===3&&($('colorPanel').pending()||volume!==p.volume||settings.duck!==!!p.duck||JSON.stringify(settings.fades)!==JSON.stringify(p.fades||[.1,.25]))){
 const apply=el('button','Apply preview settings')
 apply.id='applyMix'
 apply.onclick=()=>{
 d.close()
 task(async()=>{await save('reviewMix',{color:settings.look,fades:settings.fades,subtitles:settings.captions,volume,duck:settings.duck},false);$('colorPanel').applied();msg('Preview settings applied')})
 }
 $('closeCut').before(apply)
 }
 $('closeCut').onclick=()=>d.close()
 d.addEventListener('close',()=>{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)},{once:true})
 video.play().catch(()=>{})
}

async function cancellableRender(options){
 const controller=new AbortController(),stop=el('button','Cancel export')
 stop.id='cancelExport'
 stop.onclick=()=>{stop.disabled=true;stop.textContent='Stopping…';controller.abort()}
 $('progress').parentElement.append(stop)
 try{return await renderRange(0,0,{...options,signal:controller.signal},true)}
 catch(e){if(controller.signal.aborted)throw Error('Export canceled. Your edit is unchanged.');throw e}
 finally{stop.remove()}
}
