// Both the editor and the public link use the same review UI and revision stream.
function ownerReview(record){
 const share=$('shareRender'),key=share.reviewKey,video=$('player'),area=$('main')
 const versions=$('versions'),next=$('finishEdit'),notesPanel=$('notes'),status=$('sharedStatus')
 const toolbar=el('div'),more=el('details'),options=el('div'),board=el('div'),screen=el('div')
 const draftSummary=$('draftSummary')
 const privateDraft=!!record.pending
 const mixed=privateDraft&&p.editedFrames>0&&(!!p.music||p.scenes.some(s=>s.file&&words(s.i,s.j)))
 const tab=video.nextElementSibling,info=$('playbackInfo')
 const tools=[area.querySelector('[download]'),$('xmlReview'),$('feedback'),tab,info,$('projectTools')].filter(Boolean)
 const label=el('strong',key?'Published · '+record.name:privateDraft?'Working edit':'Local · '+record.name)
 const inspect=el('button','Review changes')
 inspect.id='inspectChanges';inspect.hidden=true
 toolbar.id='ownerToolbar';options.id='ownerMore';board.id='ownerBoard'
 screen.id='ownerScreen';screen.slot='screen'
 screen.append(video)
 board.append(screen)
 more.append(el('summary','More'),options)
 for(const item of tools)options.append(item)
 if(key){
 const privateNotes=el('button','Private notes')
 privateNotes.id='privateNotes'
 privateNotes.onclick=()=>{
 more.open=false;video.pause()
 const d=sheet('Private notes','<p>Only visible in this browser.</p><button id="closePrivate">Close</button>')
 $('closePrivate').before(notesPanel)
 $('closePrivate').onclick=()=>d.close()
 d.addEventListener('close',()=>storage.append(notesPanel),{once:true})
 }
 notesPanel.hidden=false
 options.append(privateNotes)
 const storage=el('div');storage.hidden=true;storage.append(notesPanel);options.append(storage)
 }else{
 notesPanel.slot='private';board.append(notesPanel)
 }
 const privateStatus=el('span',record.warning|| (privateDraft?'Working edit':'Private version'))
 privateStatus.id='privacyStatus'
 if(draftSummary){draftSummary.hidden=true;options.append(draftSummary)}
 const latest=el('button','Preview latest edit')
 latest.id='latestCut';latest.title='Preview the complete working edit with music, subtitles and color'
 latest.onclick=()=>task(async()=>{
 video.pause()
 if(p.scenes.some(s=>s.stale&&words(s.i,s.j)))throw Error('Refresh flagged scenes on Page 1 first.')
 await previewEditedCut(exportFormat(p).fps,p.scenes.filter(s=>s.kind!=='Highlight'&&!s.file&&words(s.i,s.j)).length)
 })
 next.textContent='Continue to Export'
 toolbar.append(label,versions,key?status:privateStatus,inspect,latest,share,next,more)
 area.replaceChildren(toolbar,board)
 const root=board.attachShadow({mode:'open'})
 root.innerHTML='<link rel="stylesheet" href="/review.css?v=3100"><style>:host{--line:var(--edge);--dim:var(--sub);--blue:#a8dcff;--green:var(--greenText,#67d69b);font:15px/1.5 var(--font);color:var(--ink)}[hidden]{display:none!important}main:not([hidden]){height:100%;padding:0;gap:14px}section{background:var(--surface);border-color:var(--edge)}.heading{padding:12px 15px}#center .heading{padding:6px 0}#history{max-height:12vh}@media(min-width:1041px) and (max-height:800px){#history{max-height:8vh}#comments .heading{gap:4px}#comments #name{width:76px}#comments h2{font-size:15px}}.legend{padding:8px 0}#notes{min-height:60px}footer{padding:12px}#name{width:96px;min-width:0}#filter{padding:6px}#sync{margin:0;max-width:none}#comments h2{font-size:17px}#comments .heading{flex-wrap:wrap}#screenSlot{height:100%}#stats{padding-top:8px}#rail{height:18px;margin:10px 0}.screen{min-height:130px}#body{min-height:66px}#version{max-width:50%}#script article{background:none;box-shadow:none}#player{height:100%}button,select,textarea,input{background:var(--fill);border-color:var(--edge)}#speed button.on,.now{background:#a8dcff;color:#101822}@media(max-width:1040px){main:not([hidden]){height:auto}.screen{height:42vh}section{height:70vh}}@media(min-width:1041px) and (max-width:1180px){main:not([hidden]){grid-template-columns:1fr 1.45fr 1fr;gap:8px}#speed button{padding:5px}}</style><div hidden><span id="title"></span></div>'+reviewMarkup()
 const slot=el('slot');slot.name='screen'
 root.getElementById('movie').replaceWith(slot)
 if(key)status.textContent='Connecting…'
 const sync=el('span','Connecting…');sync.id='sync'
 const name=el('input');name.maxLength=48;name.id='name';name.setAttribute('aria-label','Comment name')
 root.getElementById('comments').querySelector('.heading').append(name)
 root.getElementById('history').before(sync)
 if(!key)sync.hidden=true
 const script=record.script||(record.name===p.output?renderScript(p):[])
 if(!record.script&&script.length)record.script=script
 const snapshot={version:privateDraft?'Current edit':record.name,length:record.length||record.parts?.reduce((sum,[a,b])=>sum+(b-a)/30,0)||p.editedFrames/30,words:script.map(w=>({...w,original:w.t})),notes:[],created:record.date||p.updated||Date.now(),log:[]}
 if(privateDraft){
  const map=cutMap()
  snapshot.words=p.words.map((w,index)=>({index,t:w.t,original:w.t,cut:!!w.cut,baseCut:!!w.cut,a:map.toCut(w.a/30),b:map.toCut(w.b/30)}))
 }
 playback(!privateDraft||mixed)
 if(mixed){
  video.timeline=cutMap()
  video.continuous=true
  for(const id of ['repairPlayback','sourceClock','replayCut'])$(id).hidden=true
  installReviewMix(record,video,privateStatus,screen,latest)
 }
 mountReview(root,{
 id:key,proof:key?JSON.parse(localStorage.getItem('cutroom-link:'+p.id+':'+record.name)||'null')?.owner:null,video,snapshot,
 editWords:privateDraft?(a,b,cut)=>task(async()=>{
  if($('comment')?.value.trim())throw Error('Save your note before editing.')
  const d=structuredClone(payload())
  for(let i=a;i<=b;i++)Object.assign(d.words[i],{cut,kept:!cut,flag:false})
  if(!d.words.some(w=>!w.cut))throw Error('Keep at least one spoken word.')
  const scroll=root.getElementById('script').scrollTop
  video.pause()
  await save('edit',{...d,done:false},false,recordEdit())
  viewing='current';reviewScreen();seekSource(p.words[a].a/30)
  $('ownerBoard').shadowRoot.getElementById('script').scrollTop=scroll
 }):null,
 broll:(a,b,note,asset)=>{
  if(privateDraft){
   const first=script.findIndex(w=>w.index>=a),last=script.findLastIndex(w=>w.index<=b)
   if(first<0||last<first)return msg('Restore a word here before adding B-roll.',true)
   a=first;b=last
  }
  reviewBroll(record,a,b,note,asset)
 },
 time:()=>privateDraft?video.timeline.toCut(sourceTime(video)):video.currentTime,
 seek:t=>{if(privateDraft)seekSource(video.timeline.toSource(t));else video.currentTime=t},
 status:(text,error)=>{if(error||text==='Saving…')status.textContent=text;else if(status.dataset.stats)status.textContent=status.dataset.stats},
 change:s=>{
 const changed=proposals(s).length,unsynced=decisionPlan(record,s).changes.length
 const open=s.notes.filter(n=>!n.done).length
 status.textContent=status.dataset.stats=open+' open · '+changed+' pending'
 inspect.hidden=!changed&&!unsynced
 inspect.textContent=changed?'Review changes ('+changed+')':'Sync decisions'
 inspect.onclick=()=>reviewDecisions(record,s,result=>root.showDecision(result))
 share.showDecisions=inspect.onclick
 }
 })
 if(!mixed)installRollPreview(record,script,video,screen,toolbar)
 if(!key)root.getElementById('tip').textContent=privateDraft?'Select words to cut, restore or add B-roll.':'Choose Current edit to change the working transcript.'
 if(!script.length&&!key)root.getElementById('stats').textContent='No timed transcript for this version.'
}
