const cameraMoves=[
 ['Hook zoom',24,'Start wide and move in over the opening two seconds.'],
 ['Slow zoom in',15,'Move closer as the speaker reflects or builds a story.'],
 ['Zoom out',20,'Widen the frame as the speaker reaches a realization.']
].map(([name,amount,tip],i)=>({name,amount,tip,k:403+i,category:'Animation',motion:true,zoom:true,thumb:'zoom-'+i}))
function zoomRecipe(card){
 return {style:card.k,zoom:card.amount,focusX:.5,focusY:.32}
}
function zoomScale(recipe,t,seconds){
 const smooth=u=>u*u*(3-2*u)
 const phase=Math.max(0,Math.min(1,t))
 const travel=recipe.style===403?Math.min(1,phase*Math.max(1,seconds/2)):phase
 const progress=recipe.style===405?1-smooth(travel):smooth(travel)
 return 1+recipe.zoom/100*progress
}
function zoomFrame(dest,source,recipe,t,seconds){
 const g=dest.getContext('2d'),z=zoomScale(recipe,t,seconds)
 const w=source.width,h=source.height,sw=w/z,sh=h/z
 g.imageSmoothingQuality='high'
 g.drawImage(source,(w-sw)*recipe.focusX,(h-sh)*recipe.focusY,sw,sh,0,0,dest.width,dest.height)
}
function zoomRenderer(recipe,count){
 let copy
 return (c,n)=>{
  copy??=makeCanvas(c.width,c.height)
  copy.getContext('2d').drawImage(c,0,0)
  zoomFrame(c,copy,recipe,n/Math.max(1,count-1),count/30)
 }
}
function zoomThumbnail(card){
 const c=makeCanvas(270,480),g=c.getContext('2d')
 const grad=g.createLinearGradient(0,0,270,480)
 grad.addColorStop(0,'#4d3934');grad.addColorStop(1,'#131315');g.fillStyle=grad;g.fillRect(0,0,270,480)
 g.strokeStyle='#d4beb060';g.lineWidth=3;g.strokeRect(26,100,218,242)
 g.strokeStyle='#ff8154';g.lineWidth=5;g.strokeRect(82,163,106,116)
 for(const dx of [-1,1])for(const dy of [-1,1]){
  g.save();g.translate(135,221);g.scale(dx,dy)
  if(card.k!==405){g.translate(171,188);g.scale(-1,-1)}
  g.beginPath();g.moveTo(61,68);g.lineTo(104,114);g.lineTo(104,89);g.moveTo(104,114);g.lineTo(79,114);g.stroke();g.restore()
 }
 g.fillStyle='white';g.textAlign='center';g.font='bold 27px Arial';g.fillText(card.k===403?'2 s':card.k===405?'OUT':'IN',135,230)
 return c
}
function zoomDialog(card){
 const {i,j}=sel,[a,b]=sceneRange(i,j),duration=(b-a)/30
 if(duration<=0)return msg('Select a longer phrase.',true)
 $('player').pause()
 const previous=p.scenes.find(s=>s.i===i&&s.j===j)?.layers?.visual
 const old=previous?.recipe
 let recipe=old?.style===card.k?{...old}:zoomRecipe(card)
 const d=el('dialog');d.className='typeDialog'
 d.innerHTML='<h2>Camera movement</h2><canvas style="cursor:crosshair"></canvas><p id="zoomInfo" role="status">Preparing preview…</p><div class="row"><select id="zoomMode" aria-label="Zoom direction"></select><button id="zoomReplay">Replay</button></div><p id="zoomHint"></p><label>Strength <output id="zoomAmount"></output><input type="range" id="zoomStrength" min="5" max="50" style="width:100%"></label><p>Click the speaker to set the focus point. Motion preview uses the first frame.</p><div class="row"><button class="primary" id="makeZoom" disabled>Render scene</button><button id="closeZoom">Cancel</button></div>'
 document.body.append(d)
 const c=d.querySelector('canvas'),g=c.getContext('2d'),mode=$('zoomMode'),strength=$('zoomStrength'),info=$('zoomInfo'),make=$('makeZoom')
 const scale=Math.min(1,800/Math.max(p.w,p.h))
 c.width=Math.round(p.w*scale);c.height=Math.round(p.h*scale)
 for(const move of cameraMoves)mode.add(new Option(move.name,move.k))
 mode.value=card.k;strength.value=recipe.zoom
 let still,start,frame
 function paint(now){
  if(!d.open||!still)return
  const u=Math.min(1,(now-start)/(duration*1000))
  zoomFrame(c,still,recipe,u,duration)
  info.textContent=duration.toFixed(2)+'s · '+Math.round(100*zoomScale(recipe,u,duration))+'%'
  if(u<1)frame=requestAnimationFrame(paint)
 }
 function replay(){
  cancelAnimationFrame(frame);start=performance.now()
  $('zoomAmount').textContent=recipe.zoom+'%'
  $('zoomHint').textContent=card.tip
  paint(start)
 }
 mode.onchange=()=>{
  card=cameraMoves.find(m=>m.k===+mode.value)
  recipe.style=card.k;strength.value=recipe.zoom=card.amount;replay()
 }
 strength.oninput=()=>{recipe.zoom=+strength.value;replay()}
 c.onclick=e=>{
  const rect=c.getBoundingClientRect()
  recipe.focusX=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))
  recipe.focusY=Math.min(1,Math.max(0,(e.clientY-rect.top)/rect.height))
  replay()
 }
 $('zoomReplay').onclick=replay
 $('closeZoom').onclick=()=>d.close()
 d.onclose=()=>{cancelAnimationFrame(frame);d.remove()}
 make.onclick=()=>task(async()=>{
  if(previous&&!old?.zoom&&!confirm('Replace the visual on this highlight? Typography will stay.'))return
  const note=$('note').value
  d.close();wait('Rendering '+card.name+'…')
  const result=await request('speaker',{i,j,...recipe})
  await save('scene',{i,j,kind:card.name,file:result.file,note,recipe})
 })
 d.showModal();replay()
 ;(async()=>{
  const r=await reader(previewSource(p))
  try{
   const f=await r.frame(p.words[i].a/30)
   if(!d.open)return
   still=makeCanvas(c.width,c.height);still.getContext('2d').drawImage(f,0,0,c.width,c.height)
   make.disabled=false;replay()
  }finally{r.close()}
 })().catch(e=>info.textContent=e.message)
}
