// Check this origin only. No project identifiers or review links leave the tab.
(()=>{
 const local=document.querySelector('meta[name="cutroom-version"]')?.content
 if(!local||!/^https?:$/.test(location.protocol))return
 const byId=id=>document.getElementById(id)
 const editor=!byId('reviewApp')
 let checking=false,offered='',last=0
 const host=document.createElement('aside')
 host.id='cutroomUpdate'
 host.hidden=true
 const ui=host.attachShadow({mode:'open'})
 ui.innerHTML='<style>:host{position:fixed;z-index:9999;right:14px;bottom:14px;max-width:calc(100vw - 28px);font:14px/1.45 system-ui;color:#fafafa}section{padding:14px 16px;background:#212122;border:1px solid #494949;border-radius:20px;box-shadow:0 8px 32px #0006;max-width:320px}p{margin:5px 0 12px;color:#ccc;font-size:13px}button{font:600 13px system-ui;border:0;cursor:pointer;background:#ff613d;color:#161010;border-radius:20px;padding:9px 16px}button+button{color:white;background:#39393a;margin-left:7px}</style><section><strong></strong><p role="status"></p><button>Update</button><button>Later</button></section>'
 document.body.append(host)
 const [apply,later]=ui.querySelectorAll('button')
 const message=ui.querySelector('p')
 const script=()=>byId('ownerBoard')?.shadowRoot||document
 function blocked(){
  const note=script().getElementById('body')
  if(note?.reviewSaving?.()||document.querySelector('dialog[open]')||(editor&&(busy||byId('script')?.adjust||byId('player')?.repairing)))return 'Finish the current operation before updating.'
  if(note?.value.trim()||byId('comment')?.value.trim())return 'Send or clear your draft comment first.'
  if(editor&&p){
   const direction=byId('note')
   if(direction&&sel&&direction.value!==(p.scenes.find(s=>s.i===sel.i&&s.j===sel.j)?.note||''))return 'Save your scene note before updating.'
   if(page===3){
    const panel=byId('colorPanel'),mix=panel?.currentMix?.()
    if(!mix||panel.pending()||mixDrafts.get(p.id)?.dirty||+byId('level').value!==p.volume||mix.duck!==!!p.duck||JSON.stringify(mix.fades)!==JSON.stringify(p.fades||[.1,.25]))return 'Apply or discard your pending mix before updating.'
   }
  }
  return ''
 }
 async function check(){
  if(checking||document.hidden||Date.now()-last<2000)return
  checking=true;last=Date.now()
  try{
   const response=await fetch('version.json?check='+Math.floor(last/15000),{cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)})
   if(!response.ok)return
   const {version}=await response.json()
   if(!/^\d+\.\d+\.\d+$/.test(version)||version.localeCompare(local,'en',{numeric:true})<=0||version===offered)return
   offered=version
   ui.querySelector('strong').textContent='Cutroom '+version+' is ready'
   message.textContent='Update when ready. Saved edits stay in this browser.'
   host.hidden=false
  }catch{/* Offline editing continues; retry on the next visible check. */}
  finally{checking=false}
 }
 later.onclick=()=>{host.hidden=true;setTimeout(()=>{offered='';check()},900000)}
 apply.onclick=async()=>{
  if(blocked()){message.textContent=blocked();return}
  apply.disabled=true
  const url=new URL(location.href)
  url.searchParams.set('version',offered.replaceAll('.',''))
  url.searchParams.delete('build')
  url.searchParams.set('refresh',Date.now())
  try{
   const res=await fetch(url,{cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)})
   const html=await res.text()
   if(!res.ok||!html.includes('name="cutroom-version" content="'+offered+'"'))throw Error('Update still publishing. Try again shortly.')
   if(blocked()){message.textContent=blocked();return}
   if(editor&&p){
    const current=p,stored=await storeOp('projects','get',current.id)
    if(current!==p||!stored||stored.trash||stored.version!==p.version)throw Error('Project changed. Reopen it before updating.')
    if(blocked()){message.textContent=blocked();return}
    const resume={id:p.id,version:p.version,page,output:outputPrefs.get(p.id),view:byId('versions')?.value,range:sel?{i:sel.i,j:sel.j}:null,
     time:byId('player')?sourceTime():null,scroll:[...document.querySelectorAll('#main section')].map(s=>s.scrollTop),at:Date.now()}
    sessionStorage.setItem('cutroom:resume',JSON.stringify(resume))
   }
   location.replace(url.href)
  }catch(e){message.textContent=e.message||'Unable to update. Try again later.'}
  finally{apply.disabled=false}
 }
 window.addEventListener('focus',check)
 document.addEventListener('visibilitychange',check)
 window.addEventListener('online',check)
 setInterval(check,15000)
 check()
})()
