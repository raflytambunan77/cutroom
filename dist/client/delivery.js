const metadata=new WeakMap()
async function inspectMedia(key){
 const file=files.get(key)
 if(!file)throw Error('Reattach '+key)
 if(metadata.has(file))return metadata.get(file)
 let info={}
 if(file.type.startsWith('image/')||/\.(png|jpe?g|webp|avif)$/i.test(key)){
 const img=await createImageBitmap(file);info={w:img.width,h:img.height,still:true,channels:0};img.close()
 }else{
 const M=Mediabunny,input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS})
 try{
 const a=await input.getPrimaryAudioTrack(),v=await input.getPrimaryVideoTrack()
 info={duration:await input.computeDuration(),channels:a?.numberOfChannels||0,rate:a?.sampleRate,video:!!v}
 if(v)Object.assign(info,{w:v.displayWidth,h:v.displayHeight,encodedWidth:v.codedWidth,encodedHeight:v.codedHeight,rotation:v.rotation,fps:(await v.computePacketStats(180)).averagePacketRate})
 }finally{input.dispose()}
 }
 metadata.set(file,info);return info
}
async function audioReader(key){
 if(!key)return null
 const M=Mediabunny,file=files.get(key),input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS})
 const track=await input.getPrimaryAudioTrack()
 if(!track){input.dispose();return null}
 const duration=await input.computeDuration()
 if(!Number.isFinite(duration)||duration<=0){input.dispose();throw Error('Audio duration unavailable')}
 const stream=duration>90&&await track.canDecode().catch(()=>false)
 const sink=stream?new M.AudioBufferSink(track):null
 if(!stream)input.dispose()
 const raw=stream?null:await audioBuffer(file,48000)
 return {duration:raw?.duration||duration,close(){if(stream)input.dispose()},async read(start,n){
 const out=[new Float32Array(n),new Float32Array(n)]
 const copy=(b,t)=>{
 const from=Math.max(0,Math.round((t-start)*48000)),stop=Math.min(n,Math.round((t+b.duration-start)*48000))
 for(let c=0;c<2;c++){
 const src=b.getChannelData(c%b.numberOfChannels)
 for(let j=from;j<stop;j++){
 const pos=Math.max(0,((start-t)*48000+j)*b.sampleRate/48000),i=Math.floor(pos),f=pos-i
 out[c][j]=(src[i]||0)*(1-f)+(src[i+1]??src[i]??0)*f
 }
 }
 }
 if(raw)copy(raw,0)
 else for await(const b of sink.buffers(Math.max(0,start-.06),start+n/48000+.03))copy(b.buffer,b.timestamp)
 return out
 }}
}
async function audioPlan(from,to,full,volume=p.volume,duck=p.duck,fades=p.fades||[.1,.25]){
 const voice=await audioReader(p.source),music=full&&p.music?await audioReader(p.music):null
 if(!voice&&!music)return null
 const [musicIn,musicOut]=music?songBounds(p,music.duration):[0,0]
 let envelope=0
 return {close(){voice?.close();music?.close()},async *blocks(){
 for(let lo=from;lo<to;lo+=240){
 const hi=Math.min(to,lo+240),n=Math.round((hi-lo)*1600)
 if(!n)continue
 const block=new AudioBuffer({length:n,numberOfChannels:2,sampleRate:48000})
 if(voice)for(const [a,b,t] of p.kept){
 const first=Math.max(t,lo),last=Math.min(t+b-a,hi)
 if(last<=first)continue
 const offsetSamples=Math.round((first-lo)*1600),samples=Math.round((last-lo)*1600)-offsetSamples
 if(samples<=0)continue
 const slice=await voice.read((a+first-t)/30,samples)
 for(let c=0;c<2;c++){
 const chan=slice[c]
 for(let k=0;k<120;k++){
 if(first===Math.max(from,t))chan[k]*=k/120
 if(last===Math.min(to,t+b-a))chan[chan.length-k-1]*=k/120
 }
 block.copyToChannel(chan,c,offsetSamples)
 }
 }
 if(music){
 const len=Math.max(1,Math.round((musicOut-musicIn)*48000)),l=block.getChannelData(0),r=block.getChannelData(1)
 for(let i=0;i<n;){
 const offset=((lo-from)*1600+i)%len,count=Math.min(n-i,len-offset),song=await music.read(musicIn+offset/48000,count)
 for(let j=0;j<count;j++,i++){
 const peak=Math.max(Math.abs(l[i]),Math.abs(r[i]))
 envelope=Math.max(peak,envelope*.9998)
 const level=volume/100*(duck?1-.72*Math.min(1,envelope*12):1)*Math.min(1,fades[0]?((lo-from)*1600+i)/(48000*fades[0]):1,fades[1]?((to-lo)*1600-i)/(48000*fades[1]):1)
 const left=l[i]+song[0][j]*level,right=r[i]+song[1][j]*level
 const gain=Math.max(1,Math.abs(left),Math.abs(right))
 l[i]=left/gain;r[i]=right/gain
 }
 }
 }
 yield block
 }
 }}
}
async function mixWav(){
 const plan=await audioPlan(0,p.editedFrames,true)
 if(!plan)return null
 const bytes=Math.round(p.editedFrames*1600)*4
 if(bytes>4294967259){plan.close();throw Error('Mix too long for WAV. Turn off the optional mix.')}
 const header=new ArrayBuffer(44),v=new DataView(header)
 for(const [at,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])new Uint8Array(header,at,str.length).set(new TextEncoder().encode(str))
 for(const [at,num] of [[4,bytes+36],[16,16],[24,48000],[28,192000],[40,bytes]])v.setUint32(at,num,true)
 for(const [at,num] of [[20,1],[22,2],[32,4],[34,16]])v.setUint16(at,num,true)
 const parts=[header]
 try{for await(const block of plan.blocks()){
 const samples=new Int16Array(block.length*2)
 for(let c=0;c<2;c++){const a=block.getChannelData(c);for(let j=0;j<a.length;j++)samples[2*j+c]=Math.round(32767*Math.min(1,Math.max(-1,a[j])))}
 parts.push(new Blob([samples]))
 }}finally{plan.close()}
 return new Blob(parts,{type:'audio/wav'})
}
function timedSubtitles(x){
 const map=cutMap(),rows=[]
 for(const w of x.words){
 if(w.cut)continue
 const start=map.toCut(w.a/30),end=map.toCut(w.b/30)
 if(end<=start)continue
 let r=rows.at(-1)
 if(!r||r.words.length>=(x.subtitles?.count||5)||start-r.end>.42||/[.!?…]$/.test(r.words.at(-1)))rows.push(r={start,words:[]})
 r.end=end;r.words.push(x.subtitles?.upper?w.t.toUpperCase():w.t)
 }
 const stamp=n=>new Date(Math.round(n*1000)).toISOString().slice(11,23).replace('.',',')
 return rows.map((r,i)=>(i+1)+'\n'+stamp(r.start)+' --> '+stamp(r.end)+'\n'+r.words.join(' ')+'\n').join('\n')
}
async function exportCheck(){
 const label=$('encodeStatus'),M=Mediabunny
 if(!label)return
 try{
 const src=await inspectMedia(p.source),size=videoSizes(p).find(r=>r.size===+$('resolution').value),rate=$('exportFPS').value
 const video=await M.canEncodeVideo('avc',{width:size.w,height:size.h,bitrate:Math.max(6000000,size.w*size.h*8)})
 const audio=!(src.channels||p.music)||await M.canEncodeAudio('aac')
 if(!label.isConnected||+$('resolution').value!==size.size||$('exportFPS').value!==rate)return
 const estimate=size.w*size.h*8*p.editedFrames/30/8
 const advice=estimate>300*1024*1024?' · Large render. Prefer direct disk export.':''
 const text='Encoded source '+src.encodedWidth+' × '+src.encodedHeight+' · display '+src.w+' × '+src.h+' · '
 label.textContent=text+(video&&audio?'Encoder check passed':'Check encoder support · try a smaller size or XML')+advice
 }catch{label.textContent='Encoder support unknown · try a short preview first.'}
}
function archiveInfo(){
 const node=$('archiveStatus')
 if(!node)return
 const total=[...projectMedia(p)].reduce((n,k)=>n+(files.get(k)?.size||0),0)+($('mixFile').checked?p.editedFrames*6400:0)+($('refFile').checked?(files.get(p.output+'.mp4')?.size||0):0)
 node.textContent='About '+mb(total)+' · '+(total>=512*1024*1024&&window.showSaveFilePicker?'Save directly to disk':'Browser download · available memory may limit size')+'. XML uses editable media. Use the reference MP4 for exact graphics and Cutroom-mixed.xml for the finished soundtrack. Cutroom.xml retains separate editable tracks.'
}
