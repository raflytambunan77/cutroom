const chunk=8*1024*1024, token=()=>crypto.randomUUID().replaceAll('-','')
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}
function send(data,status=200){return Response.json(data,{status,headers})}
function check(value,message='Invalid review request',status=400){if(!value)throw Object.assign(new Error(message),{status})}
function str(x,len){return typeof x==='string'&&x.length<=len&&x.trim().length}
async function json(req){
 check(+req.headers.get('content-length')<=5000000)
 return req.json().catch(()=>check(false))
}
function decide(s,d){
 check(Array.isArray(d.items)&&d.items.length&&d.items.length<=s.words.length*2)
 check(['accept','reject'].includes(d.choice))
 const accept=d.choice==='accept',affected=new Set()
 for(const [i,field] of d.items){
 check(Number.isInteger(i)&&s.words[i]&&(field==='cut'||field==='t'))
 const w=s.words[i],base=field==='cut'?'baseCut':'baseText'
 const original=w[base]??(field==='cut'?false:w.original)
 check(w[field]!==original,'Suggestion changed. Refresh and retry.',409)
 if(accept)w[base]=w[field]
 else w[field]=original
 delete w[field+'Edit']
 affected.add(i)
 }
 check(s.words.some(w=>!w.cut)&&s.words.some(w=>!w.baseCut),'Keep some speech in the edit.')
 s.undo=s.undo.map(row=>row.filter(([i])=>!affected.has(i))).filter(row=>row.length)
 s.log.unshift({name:'Editor',date:Date.now(),label:(accept?'Accepted':'Rejected')+' · '+(d.items.some(item=>item[1]==='cut')?'Script edits':'Corrections')+' · '+s.words.slice(d.items[0][0],d.items[0][0]+Math.min(6,affected.size)).map(w=>w.t).join(' ')})
 s.log.length=Math.min(150,s.log.length)
 s.rev++
}
// Undo only the caller's most recent operation that has not been superseded.
function ownUndo(s,actor){
 if(!/^[a-f0-9]{32}$/.test(actor||''))return -1
 const blocked=new Set()
 for(let k=s.undo.length-1;k>=0;k--){
 const row=s.undo[k]
 if(row.length&&row[0][5]===actor&&row.every(([i])=>!blocked.has(i)))return k
 for(const [i] of row)blocked.add(i)
 }
 return -1
}
function change(s,d,actor){
 const type=d.type, name=str(d.name,48)?d.name:'Reviewer'
 const date=Date.now(),id=token()
 let label
 if(type==='note'){
 check(str(d.text,3000)&&Number.isFinite(d.at)&&d.at>=0&&d.at<=s.length+1&&s.notes.length<1500)
 s.notes.push({name,text:d.text,at:d.at,done:false,id,date})
 label='Commented'
 }else if(type==='resolve'){
 const n=s.notes.find(v=>v.id===d.id);check(n)
 n.done=!n.done;label=n.done?'Resolved comment':'Reopened comment'
 }else{
 const {a,b}=d
 if(type==='undo'){
 const at=ownUndo(s,actor);check(at>=0,'No unchanged suggestions of yours to undo.')
 for(const [i,cut,t,cutEdit,tEdit] of s.undo.splice(at,1)[0])Object.assign(s.words[i],{cut,t,cutEdit,tEdit})
 label='Undid the last script edit'
 }else{
 const all=type==='reset'
 check(all||(['cut','keep','correct'].includes(type)&&Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b>=a&&b<s.words.length))
 if(type==='correct')check(a===b&&str(d.text,150))
 const prev=[]
 for(let i=all?0:a;i<=(all?s.words.length-1:b);i++){
 const w=s.words[i]
 const t=all?(w.baseText??w.original):type==='correct'?d.text:w.t,cut=all?!!w.baseCut:type==='cut'||type==='correct'&&w.cut
 if(w.cut!==cut||w.t!==t){prev.push([i,w.cut,w.t,w.cutEdit,w.tEdit,actor])
 if(w.cut!==cut)w.cutEdit=cut!==!!w.baseCut?{id,name}:null
 if(w.t!==t)w.tEdit=t!==(w.baseText??w.original)?{id,name}:null
 Object.assign(w,{cut,t})}
 }
 check(prev.length,'Nothing changed')
 check(s.words.some(w=>!w.cut),'Keep at least one word')
 s.undo.push(prev)
 while(s.undo.length>1&&(s.undo.length>30||s.undo.reduce((n,r)=>n+r.length,0)>30000))s.undo.shift()
 label=all?'Restored the original script':type==='correct'?'Corrected “'+prev[0][2]+'” to “'+d.text+'”':(type==='cut'?'Cut ':'Restored ')+prev.length+(prev.length===1?' word · ':' words · ')+s.words.slice(a,Math.min(b+1,a+6)).map(w=>w.t).join(' ')
 }
 }
 s.log.unshift({name,date,label});s.log.length=Math.min(s.log.length,150);s.rev++
}
function versions(key,s){
 return [{key,version:s.version,created:s.created},...(s.versions||[])]
}
async function appendVersion(bucket,root,proof,key,state){
 check(/^[a-f0-9]{32}$/.test(root)&&root!==key&&str(proof,100))
 const path='reviews/'+root+'/review.json'
 for(let attempt=0;attempt<4;attempt++){
 const file=await bucket.get(path)
 check(file&&file.customMetadata.owner===proof,'The original review is unavailable. Choose a separate link.',403)
 const parent=await file.json()
 check(!parent.root,'Choose the original review link.')
 const list=versions(root,parent)
 if(list.some(v=>v.key===key))return
 check(list.length<400,'This link has reached 400 versions. Start a separate link.')
 check(!list.some(v=>v.version===state.version),'This version is already shared.',409)
 parent.versions=[...list.slice(1),{key,version:state.version,created:state.created}]
 parent.rev++
 const saved=await bucket.put(path,JSON.stringify(parent),{onlyIf:{etagMatches:file.etag},customMetadata:{...file.customMetadata,revision:String(parent.rev),count:String(list.length+1)}})
 if(saved)return
 }
 check(false,'Feedback arrived during upload. Retry publishing.',409)
}
async function channel(req,bucket,action){
 const code=req.headers.get('x-owner')
 const valid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
 if(action==='pair'){
   const reader=token(),writer=token()
   await bucket.put('channels/'+writer,reader)
   return send({reader,writer})
 }
 check(valid(code),'Invalid pairing',403)
 const input=await json(req)
 if(action==='check'||action==='add'){
   const channel=await bucket.get('channels/'+code)
   check(channel,'Pair again from Links.',403)
   if(action==='check')return send({ok:true})
   check(valid(input.id))
   const meta=await bucket.head('reviews/'+input.id+'/review.json')
   check(meta&&valid(input.proof)&&meta.customMetadata.owner===input.proof,'Review unavailable',403)
   await bucket.put('events/'+await channel.text()+'/'+input.id,'1')
   return send({ok:true})
 }
 const prefix='events/'+code+'/'
 if(action==='ack'){
   check(valid(input.id))
   await bucket.delete(prefix+input.id)
   return send({ok:true})
 }
 check(action==='read')
 const events=[]
 for(const obj of (await bucket.list({prefix,limit:10})).objects){
   const id=obj.key.slice(prefix.length)
   const file=await bucket.get('reviews/'+id+'/review.json')
   if(!file){await bucket.delete(obj.key);continue}
   const {title,root}=await file.json()
   events.push({id,title,link:root||id})
 }
 return send({events})
}
async function serve(req,bucket,url){
 const [, ,id,action,part]=url.pathname.split('/')
 const write=req.method==='POST'
 if(write)check(req.headers.get('x-cutroom')==='review'&&(!req.headers.get('origin')||req.headers.get('origin')===url.origin),'Use Cutroom to send edits',403)
 if(id==='channel'&&write)return channel(req,bucket,action)
 if(id==='new'&&write){
 const {title,version,size,length,words,rolls,summary,access}=await json(req)
 check(str(title,300)&&/^[VD]\d+$/.test(version)&&Number.isSafeInteger(size)&&size>0&&size<=chunk*9999&&length>0&&Number.isFinite(length))
 check(Array.isArray(words)&&words.length>0&&words.length<=40000,'Share up to 40,000 words per review.')
 const script=words.map(({t,a,b},i)=>{
 check(str(t,600)&&a>=0&&Number.isFinite(a)&&Number.isFinite(b)&&a<b&&b<=length+1&&(!i||a>=words[i-1].a),'Review timing unavailable. Render a new version.')
 const index=words[i].index
 return {t,original:t,a,b,cut:false,index:Number.isSafeInteger(index)?index:undefined}
 })
 const key=token(),owner=token(),base='reviews/'+key+'/'
 if(rolls!==undefined)check(Array.isArray(rolls)&&rolls.length<=40000)
 const shots=rolls?.map(({asset,i,j,start,end,kind})=>{
 check(typeof asset==='string'&&/^[a-f0-9]{32}$/.test(asset)&&Number.isSafeInteger(i)&&Number.isSafeInteger(j)&&i>=0&&j>=i&&Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start&&end<=length+1&&str(kind,60))
 return {asset,i,j,start,end,kind}
 })
 const upload=await bucket.createMultipartUpload(base+'video',{httpMetadata:{contentType:'video/mp4'}})
 const settings=summary&&typeof summary==='object'&&JSON.stringify(summary).length<=1500?summary:undefined
 const state={summary:settings,access:['view','comment'].includes(access)?access:'suggest',title,version,size,length,words:script,rolls:shots,notes:[],log:[],undo:[],rev:0,created:Date.now()}
 await bucket.put(base+'draft',JSON.stringify({state,uploadId:upload.uploadId,owner}))
 return send({key,owner,chunk})
 }
 check(/^[a-f0-9]{32}$/.test(id),'Review unavailable',404)
 const base='reviews/'+id+'/',video=base+'video',file=base+'review.json'
 if(write&&['part','finish','abort'].includes(action)){
 const published=await bucket.head(file)
 if(published){
 check(published.customMetadata.owner===req.headers.get('x-owner'),'Owner required',403)
 check(action==='finish','Already published',409)
 return send({ok:true})
 }
 const draft=await bucket.get(base+'draft')
 check(draft,'Upload expired',404)
 const {owner,state,uploadId}=await draft.json()
 check(owner===req.headers.get('x-owner'),'Owner required',403)
 const upload=bucket.resumeMultipartUpload(video,uploadId)
 if(action==='abort'){await upload.abort().catch(()=>{});await bucket.delete([base+'draft',video]);return send({ok:true})}
 const count=Math.ceil(state.size/chunk)
 if(action==='part'){
 check(+part>=1&&+part<=count&&Number.isInteger(+part)&&Number(req.headers.get('content-length'))===Math.min(chunk,state.size-(part-1)*chunk),'Upload size mismatch')
 return send(await upload.uploadPart(+part,req.body))
 }
 const payload=await json(req)
 const parts=Array.isArray(payload)?payload:payload.parts
 if(payload.root)state.root=payload.root
 check(Array.isArray(parts)&&parts.length===count&&parts.every((p,i)=>p.partNumber===i+1))
 await upload.complete(parts)
 const stored=await bucket.put(file,JSON.stringify(state),{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{owner,revision:'0',count:'1'}})
 check(stored,'Already published',409)
 if(state.root){
 try{await appendVersion(bucket,state.root,payload.proof,id,state)}
 catch(e){await bucket.delete([video,file,base+'draft']);throw e}
 }
 await bucket.delete(base+'draft')
 return send({ok:true})
 }
 if(!write&&action==='versions'){
 const meta=await bucket.head(file)
 check(meta,'This link is no longer available.',404)
 if(url.searchParams.get('count')===(meta.customMetadata.count||'1'))return send({same:true})
 const row=await bucket.get(file)
 check(row,'Review unavailable',404)
 const data=await row.json()
 return send({versions:versions(id,data)})
 }
 if(!write&&action==='movie'){
 const meta=await bucket.head(file);check(meta,'This link has been revoked.',404)
 const head=await bucket.head(video);check(head,'Missing video',404)
 const size=head.size,r=req.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/)
 let start=r?(r[1]?+r[1]:Math.max(0,size-Number(r[2]))):0,end=r?.[1]&&r[2]?Math.min(size-1,+r[2]):size-1
 if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
 const result=await bucket.get(video,{range:{offset:start,length:end-start+1}})
 return new Response(req.method==='HEAD'?null:result.body,{status:r?206:200,headers:{...headers,'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':String(end-start+1),...(r?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})}})
 }
 const rev=url.searchParams.get('rev')
 if(!write&&rev!==null){
 const head=await bucket.head(file)
 if(head?.customMetadata?.revision===rev)return send({same:true})
 }
 const object=await bucket.get(file)
 check(object,'Review unavailable or link revoked.',404)
 if(write&&action==='revoke'){
 check(object.customMetadata.owner===req.headers.get('x-owner'),'Owner required',403)
 const current=await object.json()
 check(!current.root,'Revoke the original review link instead.',409)
 const keys=versions(id,current).flatMap(v=>['reviews/'+v.key+'/review.json','reviews/'+v.key+'/video'])
 for(const v of versions(id,current)){
  const attachments=await bucket.list({prefix:'reviews/'+v.key+'/roll/'})
  for(const o of attachments.objects)keys.push(o.key)
 }
 for(let i=0;i<keys.length;i+=500)await bucket.delete(keys.slice(i,i+500))
 return send({ok:true})
 }
 const s=await object.json()
 const actor=req.headers.get('x-reviewer')||''
 const owner=object.customMetadata.owner===req.headers.get('x-owner')
 if(action==='roll'){
 const allowed={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'}
 if(!write){
 const asset=s.notes.find(n=>n.asset&&n.asset.key===part)?.asset
 check(asset,'Attachment unavailable',404)
 const obj=await bucket.get(base+'roll/'+asset.key)
 check(obj,'Attachment unavailable',404)
 return new Response(obj.body,{headers:{...headers,'Content-Type':asset.type,'Content-Security-Policy':"default-src 'none'; sandbox"}})
 }
 check(owner||s.access==='suggest','Editing access required.',403)
 const type=req.headers.get('content-type'),size=Number(req.headers.get('content-length'))
 check(Object.hasOwn(allowed,type)&&size>0&&size<=32*1024**2,'Choose a JPG, PNG, WebP, MP4, MOV or WebM up to 32 MB.')
 check(s.notes.filter(n=>n.asset).length<80&&s.notes.reduce((m,n)=>m+(n.asset?.size||0),0)+size<=512*1024**2,'Attachment limit reached for this draft.')
 const a=Number(url.searchParams.get('a')),b=Number(url.searchParams.get('b'))
 check(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b>=a&&b<s.words.length)
 check(url.searchParams.get('rev')===String(s.rev),'New edits arrived. Select the words and retry.',409)
 const key=token()
 change(s,{type:'note',at:s.words[a].a,text:'B-roll · '+s.words.slice(a,Math.min(b+1,a+10)).map(w=>w.t).join(' ').slice(0,250),name:'Reviewer'},actor)
 s.notes.at(-1).asset={key,type,ext:allowed[type],size,a,b}
 await bucket.put(base+'roll/'+key,req.body)
 const saved=await bucket.put(file,JSON.stringify(s),{onlyIf:{etagMatches:object.etag},customMetadata:{...object.customMetadata,revision:String(s.rev)}})
 if(!saved){await bucket.delete(base+'roll/'+key);check(false,'New edits arrived. Retry.',409)}
 return send({ok:true})
 }
 if(write&&action==='verify'){check(owner,'Owner required',403);return send({version:s.version,root:s.root||id})}
 if(write){
 const d=await json(req)
 check(d.rev===s.rev,'A newer edit arrived. Review it and retry.',409)
 if(action==='decide'){
 check(object.customMetadata.owner===req.headers.get('x-owner'),'Owner required',403)
 decide(s,d)
 }else{
 check(owner||d.type!=='reset','Only the editor can reset all suggestions.',403)
 check(owner||s.access!=='view'&&(s.access!=='comment'||d.type==='note'),'This version has limited review access.',403)
 change(s,d,/^[a-f0-9]{32}$/.test(actor)?actor:'')
 }
 const saved=await bucket.put(file,JSON.stringify(s),{onlyIf:{etagMatches:object.etag},customMetadata:{...object.customMetadata,revision:String(s.rev)}})
 check(saved,'Another reviewer just edited this script. Retry.',409)
 }else if(url.searchParams.get('rev')===String(s.rev))return send({same:true})
 s.canUndo=ownUndo(s,actor)>=0;delete s.undo;delete s.versions
 return send(s)
}
import {devices} from './devices.js'
export default {async fetch(req,env){
 const url=new URL(req.url)
 if(url.pathname.startsWith('/reviews/devices/'))return devices(req,env.BUCKET,url).catch(()=>new Response(null,{status:503}))
 if(!url.pathname.startsWith('/reviews/'))return env.ASSETS?env.ASSETS.fetch(req):new Response('Missing asset',{status:404})
 try{return await serve(req,env.BUCKET,url)}catch(e){return send({error:e.status?e.message:'Could not complete review request. Please retry.'},e.status||500)}
}}
