// Opaque encrypted records. The browser retains the decryption key.
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Type':'application/octet-stream'}
export async function devices(req,bucket,url){
 const reply=(status,body=null,extra={})=>new Response(body,{status,headers:{...headers,...extra}})
 const auth=req.headers.get('X-Cutroom-Device')
 const name=url.pathname.slice('/reviews/devices/'.length)
 if(!/^[a-f0-9]{64}$/.test(auth||'')||! /^(head|[a-f0-9]{64}-\d{1,9})$/.test(name))return reply(403)
 const base='devices/'+auth+'/',key=base+name
 const head=name==='head'
 const existing=await bucket.head(base+'head')
 if(req.method==='DELETE'&&head){
  if(!existing)return reply(404)
  if(!existing.customMetadata?.deleted){
   if(existing.etag!==req.headers.get('X-Base'))return reply(409)
   if(!await bucket.put(key,'removed',{onlyIf:{etagMatches:existing.etag},customMetadata:{deleted:'1'}}))return reply(409)
  }
  for(let i=0;i<10;i++){
   const batch=await bucket.list({prefix:base,limit:500})
   const keys=batch.objects.map(o=>o.key).filter(k=>k!==key)
   if(!keys.length)return reply(204)
   await bucket.delete(keys)
  }
  return reply(202)
 }
 if(existing?.customMetadata?.deleted)return reply(410)
 if(req.method==='GET'||req.method==='HEAD'){
  const obj=req.method==='HEAD'?(head?existing:await bucket.head(key)):await bucket.get(key)
  return obj?reply(200,obj.body||null,{'X-Revision':obj.etag}):reply(404)
 }
 if(req.method!=='PUT')return reply(405)
 const size=Number(req.headers.get('content-length'))
 if(size<28||size>(head?16:4)*1048576+28)return reply(413)
 const expected=req.headers.get('X-Base')
 if(head&&(existing?.etag||'new')!==expected)return reply(409)
 const onlyIf=head&&existing?{etagMatches:expected}:{etagDoesNotMatch:'*'}
 const saved=await bucket.put(key,req.body,{onlyIf})
 if(!saved)return reply(409)
 return reply(201,null,{'X-Revision':saved.etag})
}
