const listStyle='Numbered strips'
function stripRows(copy){
 return copy.split(/\n+/).map(line=>line.trim().replace(/^\d+[.)]\s+/,'')).filter(Boolean)
}
function paintStrips(c,copy,level=.035){
 const g=c.getContext('2d'),w=c.width,h=c.height
 g.clearRect(0,0,w,h)
 const rows=stripRows(copy).map((s,i)=>(i+1)+'. '+s)
 if(!rows.length)return
 const font=n=>'italic 700 '+n+'px Georgia, "Times New Roman", serif'
 g.font=font(100)
 const longest=Math.max(...rows.map(s=>g.measureText(s).width))/100
 const size=Math.min(w*.094,h*.05,w*.87/(longest+.5),h*.47/(rows.length*1.29))
 const width=(longest+.42)*size,height=size*1.12
 const x=(w-width)/2,y=level*h
 g.font=font(size);g.textBaseline='alphabetic'
 rows.forEach((line,i)=>{
  const top=y+i*size*1.28
  g.fillStyle='#71232c';g.fillRect(x,top,width,height)
  g.strokeStyle='#361116';g.lineWidth=Math.max(1,size*.018);g.strokeRect(x,top,width,height)
  g.fillStyle='#fffaf4';g.fillText(line,x+size*.17,top+size*.87)
 })
}
function depthImages(c,images,flip,layout='both',size=38,height=27){
 const w=c.width,h=c.height,g=c.getContext('2d'),edge=.028*w
 const border=Math.max(1,Math.min(w,h)*.003)
 g.clearRect(0,0,w,h)
 for(let n=0;n<2;n++){
  if(layout!=='both'&&n!==(layout==='left'?0:1))continue
  const image=images[flip?1-n:n]
  const z=Math.min(w*size/100/image.width,h*.53/image.height)
  const a=image.width*z,b=image.height*z
  const x=n?w-edge-a:edge,y=Math.min(h-b-edge,h*height/100+(n?0:h*.011))
  g.save();g.shadowColor='#140d0b48';g.shadowBlur=border*5;g.shadowOffsetY=border*2
  g.fillStyle='#fffdf7';g.fillRect(x-border,y-border,a+2*border,b+2*border)
  g.shadowColor='transparent';g.imageSmoothingQuality='high';g.drawImage(image,x,y,a,b);g.restore()
 }
 return [0,0,w,h]
}
// Refine only the matte. The original image stays sharp, including the background.
function refineSpeaker(frame,mask,state){
 const scale=Math.min(1,1080/Math.max(frame.width,frame.height))
 const w=Math.round(frame.width*scale),h=Math.round(frame.height*scale)
 if(!state.buf)state.buf=makeCanvas(w,h)
 const g=state.buf.getContext('2d',{willReadFrequently:true})
 g.clearRect(0,0,w,h);g.drawImage(mask,0,0,w,h)
 const m=g.getImageData(0,0,w,h),pixels=m.data
 if(state.detail){
  const y0=Math.round(state.detailY*scale)
  g.clearRect(0,0,w,h);g.drawImage(state.detail,0,y0,w,w)
  const extra=g.getImageData(0,0,w,h).data
  for(let y=y0;y<y0+w;y++){
   const fade=Math.min(1,Math.min(y-y0,y0+w-y)*12/w)
   for(let x=0;x<w;x++){
    const k=4*(y*w+x)+3
    pixels[k]=Math.max(pixels[k],extra[k]*fade)
   }
  }
 }
 g.drawImage(frame,0,0,w,h)
 const ref=g.getImageData(0,0,w,h).data
 const old=state.prev,prevRGB=state.rgb,alpha=new Uint8ClampedArray(w*h)
 const step=Math.max(1,Math.round(Math.max(w,h)/460))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,k=i*4
  const raw=pixels[k+3]
  if(raw<5||raw>250){alpha[i]=raw<5?0:255;continue}
  let total=0,sum=0
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
   const u=x+dx*step,v=y+dy*step
   if(u<0||u>=w||v<0||v>=h)continue
   const j=(v*w+u)*4
   const d=(ref[k]-ref[j])**2+(ref[k+1]-ref[j+1])**2+(ref[k+2]-ref[j+2])**2
   const weight=1/((1+.18*(dx*dx+dy*dy))*(1+d/780))
   total+=weight;sum+=weight*pixels[j+3]
  }
  const a=Math.max(0,Math.min(1,(sum/total-12)/187))
  let value=255*a*a*(3-2*a)
  if(old&&Math.abs(value-old[i])<50&&Math.abs(ref[k]-prevRGB[k])+Math.abs(ref[k+1]-prevRGB[k+1])+Math.abs(ref[k+2]-prevRGB[k+2])<26)value=.68*value+.32*old[i]
  alpha[i]=value
 }
 for(let i=0;i<alpha.length;i++)pixels[4*i+3]=alpha[i]
 g.putImageData(m,0,0);state.prev=alpha;state.rgb=ref
 return state.buf
}
function stripDialog(){
 const {i,j}=sel,d=el('dialog'),v=$('player')
 v.pause();d.className='typeDialog'
 d.innerHTML='<h2>Numbered strips</h2><canvas></canvas><label>List items · one per line<textarea rows="4" maxlength="240"></textarea></label><label>Vertical position <input id="stripTop" type="range" min="0" max="52"></label><p role="status">Masking speaker…</p><div class="row"><button class="primary" id="renderType" disabled>Render scene</button><button id="cancelType">Cancel</button></div>'
 document.body.append(d)
 const c=d.querySelector('canvas'),g=c.getContext('2d'),layer=makeCanvas(p.w,p.h),area=d.querySelector('textarea'),top=$('stripTop'),status=d.querySelector('p')
 const old=p.scenes.find(s=>s.i===i&&s.j===j)?.layers?.type
 const scale=Math.min(1,800/Math.max(p.w,p.h))
 c.width=p.w*scale;c.height=p.h*scale
 area.value=old?.kind===listStyle?old.custom:words(i,j).replace(/[,;]+\s*/g,'\n')
 top.value=old?.kind===listStyle?(old.level??.035)*100:2
 let still,person
 function draw(){
  if(!d.open||!person)return
  const rows=stripRows(area.value)
  const valid=rows.length>0&&rows.length<=5&&rows.every(t=>t.length<=38)
  $('renderType').disabled=!valid
  status.textContent=valid?'First frame · The mask tracks the speaker during playback.':'Use 1–5 lines, up to 38 characters each.'
  paintStrips(layer,area.value,top.value/100)
  for(const img of [still,layer,person])g.drawImage(img,0,0,c.width,c.height)
 }
 area.oninput=top.oninput=draw
 $('cancelType').onclick=()=>d.close()
 d.onclose=()=>d.remove()
 $('renderType').onclick=()=>task(async()=>{
  const custom=area.value,level=top.value/100,note=$('note').value
  d.close();wait('Masking the speaker and rendering the list…')
  const t=await titleLayer({i,j},listStyle,custom,'',level)
  await save('scene',{i,j,kind:listStyle,note,slot:'type',art:t.art,custom,sequence:t.sequence,level})
 })
 d.showModal()
 ;(async()=>{
  const r=await reader(previewSource(p))
  try{
   still=makeCanvas(p.w,p.h)
   still.getContext('2d').drawImage(await r.frame(p.words[i].a/30),0,0,p.w,p.h)
   if(!d.open)return
   const foreground=await portraitOf(still,{})
   person=foreground.cut
   if(old?.kind!==listStyle&&foreground.top<.2)top.value=1
   draw()
  }finally{r.close()}
 })().catch(e=>status.textContent=e.message)
}

// One fixed upper region. Only the column boundaries depend on the media count.
function panelMotion(n,count,fps){
 if(count<3)return {shift:0,opacity:1}
 const radius=Math.min(Math.round(.34*fps),Math.floor((count-1)/2))
 const phase=Math.min(1,n/radius,(count-1-n)/radius)
 const smooth=t=>t*t*(3-2*t)
 return {shift:smooth(phase)*Math.min(1,radius/(.21*fps)),opacity:smooth(Math.max(0,(phase-.22)/.78))}
}
function panelFrame(canvas,source,items,pan=.19,opacity=1){
 const w=canvas.width,h=canvas.height,g=canvas.getContext('2d')
 const top=Math.round(.155*h),height=Math.round(.202*h)
 const width=Math.round(Math.min(.81*w,height*2.65)),inset=Math.round((w-width)/2)
 function fill(img,x,top,width,height,focus){
  const iw=img.videoWidth||img.naturalWidth||img.width,ih=img.videoHeight||img.naturalHeight||img.height
  const z=Math.max(width/iw,height/ih)
  if(!Number.isFinite(z))return
  g.drawImage(img,(iw-width/z)/2,(ih-height/z)*focus,width/z,height/z,x,top,width,height)
 }
 g.clearRect(0,0,w,h)
 if(source){
  // Extend only the background above the speaker. Keep the speaker at the original scale.
  const shift=Math.round(h*Math.min(.32,Math.max(0,pan)))
  g.drawImage(source,0,shift,w,h)
  if(shift){
   const band=Math.round(h*.12)
   g.drawImage(source,0,0,source.width,source.height*band/h,0,0,w,shift+band)
  }
  g.save();g.globalAlpha=opacity
  const shade=g.createLinearGradient(0,0,0,top+height)
  shade.addColorStop(0,'rgba(20,32,43,.87)');shade.addColorStop(.58,'rgba(20,32,43,.12)');shade.addColorStop(1,'rgba(12,23,34,0)')
  g.fillStyle=shade;g.fillRect(0,0,w,top+height);g.restore()
 }
 g.save();g.globalAlpha=opacity
 items.forEach((item,i)=>{
  const left=inset+Math.round(i*width/items.length),right=inset+Math.round((i+1)*width/items.length)
  fill(item,left,top,right-left-(i===items.length-1?0:Math.max(1,Math.round(w*.007))),height,.5)
 })
 g.restore()
}
function panelRenderer(recipe,count,fps=30){
 let sources=[],copy
 const draw=async(c,n)=>{
  const motion=panelMotion(n,count,fps)
  if(!motion.opacity&&!motion.shift)return
  if(!copy){
   copy=makeCanvas(c.width,c.height)
   for(const key of recipe.panels)sources.push(await reader(key))
  }
  copy.getContext('2d').drawImage(c,0,0)
  const frames=[]
  try{
   for(const r of sources){
    const time=n/fps
    const repeat=count>Math.round(r.duration*fps)+1
    frames.push(await r.frame(r.still?0:repeat?time%r.duration:Math.min(time,Math.max(0,r.duration-.5/fps))))
   }
   panelFrame(c,copy,frames,(recipe.pan??.19)*motion.shift,motion.opacity)
  }finally{frames.forEach((f,i)=>{if(!sources[i].still)f.close?.()})}
 }
 draw.dispose=()=>sources.forEach(r=>r.close())
 return draw
}
function panelDialog(style){
 const {i,j}=sel,project=p.id
 const existing=p.scenes.find(s=>s.i===i&&s.j===j)?.layers?.visual?.recipe
 $('player').pause()
 const d=el('dialog');d.className='typeDialog'
 d.innerHTML='<h2>Screen above speaker</h2><canvas></canvas><p role="status">Loading speaker…</p><label>Speaker position <input type="range" min="0" max="32" id="speakerPan"></label><p>Choose 1–4 photos or videos. The panel stays centered above the speaker. Videos loop silently.</p><input type="file" multiple accept="image/png,image/webp,image/jpeg,video/mp4,video/webm,video/quicktime" id="panelFiles" style="width:100%"><div id="panelList"></div><div class="row" style="margin-top:12px"><button class="primary" id="makeFormat" disabled>Render scene</button><button id="closeFormat">Cancel</button></div>'
 document.body.append(d)
 const c=d.querySelector('canvas'),status=d.querySelector('p'),pan=$('speakerPan'),pick=$('panelFiles'),list=$('panelList'),make=$('makeFormat')
 const items=[],scale=Math.min(1,760/Math.max(p.w,p.h))
 c.width=Math.round(p.w*scale);c.height=Math.round(p.h*scale)
 pan.value=(existing?.inset?existing.pan:.19)*100
 let source,frame,loading=false
 function paint(){
  if(!d.open)return
  panelFrame(c,source,items.map(it=>it.img),pan.value/100)
  cancelAnimationFrame(frame)
  if(items.some(it=>it.img.tagName==='VIDEO'&&!it.img.paused))frame=requestAnimationFrame(paint)
 }
 function release(img){
  if(img.tagName==='VIDEO'){img.pause();URL.revokeObjectURL(img.src);img.removeAttribute('src');img.load()}
  else img.close()
 }
 function update(){
  if(!d.open)return
  list.replaceChildren()
  items.forEach((item,n)=>{
   const row=el('div',null,'row'),left=el('button','←'),remove=el('button','Remove')
   const label=el('span',(n+1)+'. '+(item.file.name||'Saved media'))
   label.style.cssText='flex:1;min-width:80px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
   left.disabled=!n||loading;left.title='Move left';remove.disabled=loading
   left.onclick=()=>{items.splice(n-1,0,items.splice(n,1)[0]);update()}
   remove.onclick=()=>{release(items.splice(n,1)[0].img);update()}
   row.append(label,left,remove);list.append(row)
  })
  pick.disabled=loading||items.length>=4
  make.disabled=loading||!source||!items.length
  status.textContent=loading?'Loading media…':items.length+' of 4 · First speaker frame'
  paint()
 }
 async function add(entries){
  loading=true;update()
  let error
  try{
   if(entries.length+items.length>4)throw Error('Choose up to four items in total.')
   for(const {file,key} of entries){
    if(!file)throw Error('Reattach the missing media.')
    let img
    if(file.type.startsWith('video/')||/\.(mov|webm|mp4)$/i.test(file.name||key)){
     img=el('video');img.muted=img.loop=img.playsInline=true
     try{
      await new Promise((ok,no)=>{
       img.onloadeddata=ok;img.onerror=()=>no(Error('Use a browser-playable video such as H.264 MP4.'))
       img.src=URL.createObjectURL(file)
      })
     }catch(e){release(img);throw e}
     img.play().catch(()=>{})
    }else img=await createImageBitmap(file)
    if(!d.open){release(img);return}
    items.push({img,key,file})
   }
  }catch(e){error=e.message}finally{loading=false;update();if(error)status.textContent=error}
 }
 pick.onchange=()=>{const entries=Array.from(pick.files,file=>({file}));pick.value='';add(entries)}
 pan.oninput=paint
 $('closeFormat').onclick=()=>d.close()
 d.onclose=()=>{cancelAnimationFrame(frame);items.forEach(it=>release(it.img));d.remove()}
 make.onclick=()=>task(async()=>{
  if(!source||!items.length||project!==p.id)return
  const note=$('note').value,panValue=pan.value/100
  d.close()
  const panels=[]
  for(const it of items)panels.push(it.key||await upload(it.file))
  const recipe={style:506,panels,pan:panValue,inset:true}
  wait('Rendering screen above speaker…')
  const result=await request('speaker',{i,j,...recipe})
  await save('scene',{i,j,kind:style.name,file:result.file,recipe,note})
 })
 d.showModal()
 ;(async()=>{
  const r=await reader(previewSource(p))
  try{
   const image=await r.frame(p.words[i].a/30)
   source=makeCanvas(c.width,c.height)
   source.getContext('2d').drawImage(image,0,0,c.width,c.height)
   update()
  }finally{r.close()}
 })().catch(e=>status.textContent=e.message)
 if(existing?.panels)add(existing.panels.map(key=>({key,file:files.get(key)})))
}
