from speech_rules import retakes,clear_retakes
import storyblocks_live
import cutpreview
import os,sys,json,secrets,threading,webbrowser,datetime,re,mimetypes,shutil
from pathlib import Path
from http.server import ThreadingHTTPServer
from editor import *
import Storyboard as B
from SceneFinder import save
root=Path(__file__).resolve().parent
home=Path(os.environ.get('CUT_HOME',root/'Projects')).resolve()
home.mkdir(exist_ok=True)
lock=threading.RLock()
job={'busy':False,'message':'','error':''}
def directory(pid):
    if not re.fullmatch('[a-f0-9]{12}',pid):raise ValueError('Choose a project.')
    return home/pid
import time
confirmations={}
preview_slot=threading.Semaphore(1)
thumbnail_slots=threading.Semaphore(2)

def deleted(pid):
    return directory(pid)/'in-trash'
def load(pid):
    folder=directory(pid)
    if deleted(pid).exists() or not (folder/'state.json').is_file():
        raise ValueError('This video is unavailable. Check Trash or reopen the video list.')
    return align_edges(apply_rules(json.loads((folder/'state.json').read_text('utf8'))),folder)
pin_path=home/'library-pins.json'
def read_pins():
    if not pin_path.exists():return []
    return json.loads(pin_path.read_text('utf8'))
def pin_card(d):
    with lock:
        key=d['key']
        if not re.fullmatch(r'builtin:[0-9]{1,3}',key):
            project=load(d['id'])
            if not any(key==project['id']+':'+item['file'] for item in project['library']):
                raise ValueError('This reference is unavailable.')
        pins=[v for v in read_pins() if v!=key]
        if d['pinned']:pins.insert(0,key)
        tmp=pin_path.with_suffix('.tmp')
        tmp.write_text(json.dumps(pins),'utf8')
        tmp.replace(pin_path)
        return dict(pins=pins)

def client_state(p):
    try:kept,total=cuts(p)
    except ValueError:kept,total=[],0
    return dict(p,retakes=retakes(p['words'],p['scenes']),kept=kept,editedFrames=total,pins=read_pins())
def videos(trash=False):
    with lock:
        rows=[]
        for f in sorted(home.glob('*/state.json'),key=lambda x:x.stat().st_mtime,reverse=True):
            pid=f.parent.name
            if not re.fullmatch('[0-9a-f]{12}',pid) or deleted(pid).exists()!=trash:continue
            data=json.loads(f.read_text('utf8'))
            rows.append(dict(id=pid,title=data['title'],version=data['version'],duration=data['frames']/30,
                 scenes=len(data['scenes']),output=data['output'],done=data['done']))
        return rows
def manage(op,d):
    with lock:
        pid=d['id'];marker=deleted(pid)
        if job['busy']:raise ValueError('Wait for the current job to finish.')
        if op=='restore-video':
            if not marker.is_file():raise ValueError('This video is no longer in Trash.')
            marker.unlink()
            return dict(restored=True)
        p=load(pid)
        if p['version']!=d.get('version'):raise ValueError('This video changed. Reopen the menu to review it.')
        now=time.monotonic()
        for key in list(confirmations):
            if confirmations[key][3]<=now:confirmations.pop(key)
        if op=='delete-start':
            step=1
        else:
            pending=confirmations.pop(d.get('token',''),None)
            expected=1 if op=='delete-confirm' else 2
            if not pending or pending[:3]!=(pid,p['version'],expected):
                raise ValueError('Confirmation expired. Start again from the video list.')
            if expected==2:
                marker.write_text(datetime.datetime.now().isoformat(),'utf8')
                for key in list(confirmations):
                    if confirmations[key][0]==pid:confirmations.pop(key)
                return dict(deleted=True)
            step=2
        token=secrets.token_urlsafe(24)
        confirmations[token]=(pid,p['version'],step,now+300)
        return dict(token=token)
def thumbnail(pid):
    folder=directory(pid)
    thumb=folder/'menu-thumb.jpg'
    with thumbnail_slots:
        if thumb.is_file():return thumb.read_bytes()
        data=json.loads((folder/'state.json').read_text('utf8'))
        f=folder/'source.mp4'
        jpeg=ff('-ss',min(.7,data['frames']/90),'-threads',2,'-i',f,'-frames:v',1,
            '-vf','scale=224:150:force_original_aspect_ratio=decrease','-an','-f','image2pipe','-vcodec','mjpeg','-')
        if not jpeg:raise ValueError('No frame')
        tmp=folder/(secrets.token_hex(5)+'.jpg')
        tmp.write_bytes(jpeg);tmp.replace(thumb)
        return jpeg

def persist(p):
    with lock:
        f=directory(p['id'])/'state.json'
        p['version']+=1
        f.with_suffix('.tmp').write_text(json.dumps(p,ensure_ascii=False),'utf8');f.with_suffix('.tmp').replace(f)
def progress(t):job['message']=t
def process(fn):
    job.update(busy=True,message='Starting…',error='',result='')
    def worker():
        try:job['result']=fn()
        except Exception as e:job['error']=str(e) or 'Unsupported media. Please try another file.'
        finally:job['busy']=False
    threading.Thread(target=worker,daemon=True).start()
    return dict(job)
def new(f,title):
    p=ingest(f,progress)
    p.update(id=f.parent.name,title=title,library=[])
    persist(p);return p['id']
def transcript_copy(p):
    src=directory(p['id'])/p['source']
    audio=speech_audio(src)
    model,lang=speech_model(audio,progress)
    words=speech_words(model,audio,lang,p['frames'],'Transcribing a new copy',progress)
    folder=directory(secrets.token_hex(6))
    folder.mkdir()
    target=folder/'source.mp4'
    try:os.link(src,target)
    except OSError:shutil.copyfile(src,target)
    copy=dict(id=folder.name,title=p['title']+' · New transcript',library=[],source=target.name,
              words=words,language=lang,frames=p['frames'],w=p['w'],h=p['h'],gaps=p['gaps'],
              comments=[],scenes=[],music='',volume=12,review=[],version=0,output='',done=False)
    apply_rules(copy)
    (folder/'transcript.txt').write_text(' '.join(w['t'] for w in words if not w['cut']),'utf8')
    persist(copy)
    return copy['id']

def uncut_copy(p):
    src=directory(p['id'])/p['cleanup']['original']
    if not re.fullmatch(r'original[.][a-z0-9]+',src.name) or src.parent!=directory(p['id']):raise ValueError('Original unavailable.')
    folder=directory(secrets.token_hex(6))
    folder.mkdir()
    f=folder/('source'+src.suffix)
    progress('Copying original video')
    shutil.copyfile(src,f)
    copy=ingest(f,progress,uncut=True)
    copy.update(id=folder.name,title=p['title']+' · Uncut',library=[])
    persist(copy)
    return copy['id']
def create(p):
    p['output']='V'+str(len(list(directory(p['id']).glob('V*.xml')))+1)
    if p['review']:
        (directory(p['id'])/('feedback-'+str(p['version'])+'.json')).write_text(json.dumps(p['review']),'utf8')
    p['review']=[]
    render(p,directory(p['id']),progress)
    persist(p);return p['id']
def checkfile(folder,name):
    if not re.fullmatch(r'(?:upload|scene)-[a-f0-9]+\.[a-z0-9]{2,5}',name) or not (folder/name).is_file():raise ValueError('Missing upload.')
def speaker_clip(p,folder,d):
    i,j=d['i'],d['j']
    if not 0<=i<=j<len(p['words']):raise ValueError('Select spoken words.')
    layer=d.get('layer')
    if layer:checkfile(folder,layer)
    if layer and not layer.endswith('.png'):raise ValueError('Expected a transparent PNG.')
    k=int(d['style'])
    if k not in [*range(500,505),400,401,402,302,100,103,109,110,*range(200,212)]:raise ValueError('Unknown treatment.')
    first,last=p['words'][i]['a'],p['words'][j]['b']
    spans=[(max(first,a),min(last,b)) for a,b,_ in cuts(p)[0] if a<last and b>first]
    if not spans:raise ValueError('The selected words are cut.')
    if k==500 and not layer:
        import shadow_type
        return shadow_type.motion_stills(folder/p['source'],spans,d.get('stills',False),1920)
    if k==401 and not layer:
        import shadow_type
        return shadow_type.motion_stills(folder/p['source'],spans,False)
    if k in (400,401,402):
        import shadow_type
        if not layer:raise ValueError('Missing animation layers.')
        return shadow_type.render(folder/p['source'],spans,p['w'],p['h'],None,None,(folder/layer,k,d['poses']))
    if k==302:
        import shadow_type
        args=(folder/p['source'],spans,p['w'],p['h'])
        if not layer:
            info=shadow_type.preview(*args)
            if d.get('background'):info.update(shadow_type.motion_stills(args[0],spans,d.get('stills')))
            return info
        sequence=[]
        count=sum(b-a for a,b in spans)
        for cue in d.get('sequence',[dict(start=0,file=layer)]):
            start=cue['start'];name=cue['file']
            checkfile(folder,name)
            if not name.endswith('.png') or type(start)!=int or not 0<=start<count or (start<=sequence[-1][0] if sequence else start!=0):
                raise ValueError('Invalid title timing. Reopen Shadow type.')
            sequence.append((start,folder/name))
        if not sequence:raise ValueError('Enter a title.')
        return shadow_type.render(*args,sequence,max(.4,min(.64,float(d.get('level',.49)))))
    if not layer:raise ValueError('Missing layer.')
    base=spans[0][0];count=sum(b-a for a,b in spans)
    expr='+'.join(f'between(n,{a-base},{b-base-1})' for a,b in spans)
    w,h=p['w'],p['h']
    video=f"[0:v]fps=30,select='{expr}',setpts=N/(30*TB),scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1"
    if 500<=k<=504:
        x,y,rw,rh=map(int,d['rect'])
        if not (0<=x<w and 0<=y<h and 1<=rw<=w and 1<=rh<=h and x+rw<=w+1 and y+rh<=h+1):raise ValueError('Invalid layout bounds.')
        px,py=[max(0,min(1,float(d[field]))) for field in ('px','py')]
        if (rw,rh)!=(w,h):
            video+=f',format=yuv444p,scale={rw}:{rh}:force_original_aspect_ratio=increase,crop={rw}:{rh}:(iw-ow)*{px}:(ih-oh)*{py},pad={w}:{h}:{x}:{y},setsar=1'
    art=f'[1:v]scale={w}:{h},format=rgba'
    t=min(.38,max(.067,count/90))
    if k==209 and d.get('inset'):
        video+=f',scale={round(w*.2)*2}:{round(h*.2)*2},pad={w}:{h}:{int(w*.585)}:{int(h*.545)}'
    if k==110:
        video+=(f',crop=iw/2:ih:iw/4:0,pad={w}:{h}:ow-iw:0' if w>=h else f',crop=iw:ih/2:0:ih/4,pad={w}:{h}:0:oh-ih')
    if k==207:
        video+=f",zoompan=z='1+0.085*min(1,on/{max(1,count-1)})':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={w}x{h}:fps=30"
        art+=f',fade=t=out:st={count/60}:d={t}:alpha=1'
    y={202:f"-h*0.22*exp(-12*t)*cos(22*t)",206:f"h*0.55*pow(max(0,1-t/{t}),3)",211:f"h*0.06*max(0,1-t/{t})"}.get(k,'0')
    if k in (206,211):art+=f',fade=t=in:st=0:d={t}:alpha=1'
    graph=f"{video}[base];{art}[art];[base][art]overlay=0:'{y}':shortest=1,format=yuv420p[v]"
    name='scene-'+secrets.token_hex(8)+'.mp4'
    ff('-ss',base/30,'-t',(last-base+2)/30,'-i',folder/p['source'],'-loop','1','-framerate','30','-i',folder/layer,
       '-filter_complex',graph,'-map','[v]','-an','-frames:v',count,'-c:v','libx264','-preset','veryfast','-threads',4,'-crf',17,'-movflags','+faststart',folder/name)
    return dict(file=name)
TYPE_NAMES=('Italic accent','Video lettering','Shadow type','Focus list','Typography')
def split_layers(s,folder):
    if not s:return {}
    if 'layers' in s:return dict(s['layers'])
    item=dict(kind=s['kind'],file=s['file'])
    if s.get('credit'):item['credit']=s['credit']
    if s['kind'] not in TYPE_NAMES:return {'visual':item}
    if s['kind']=='Typography':item['art']=s['file']
    elif s['file']:
        # Older renders kept their original transparent title PNG next to the MP4.
        f=folder/s['file']
        if f.exists():
            stamp=f.stat().st_ctime
            options=[x for x in folder.glob('upload-*.png') if 0<=stamp-x.stat().st_mtime<8]
            if len(options)==1:item['art']=options[0].name
    return {'type':item}

def combine(p,folder,s,layers):
    s['layers']=layers
    base=layers.get('visual')
    title=layers.get('type')
    s.pop('credit',None)
    if base and base.get('credit'):s['credit']=base['credit']
    s['kind']=(base or title or {'kind':'Highlight'})['kind']
    s['file']=(base or title or {'file':''})['file']
    original=not base and title and not title.get('file') and title.get('art')
    if original and title['kind']=='Shadow type':
        title['file']=speaker_clip(p,folder,dict(i=s['i'],j=s['j'],style=302,layer=title['art'],sequence=title['sequence']))['file']
        s['file']=title['file']
        return
    if not original and (not base or not title or not base['file']):return
    if not title.get('art'):raise ValueError('This older title has no editable artwork. Reapply the typography first.')
    if base:checkfile(folder,base['file'])
    checkfile(folder,title['art'])
    keep,_=cuts(p)
    start=p['words'][s['i']]['a'];end=p['words'][s['j']]['b']
    frames=sum(max(0,min(b,end)-max(a,start)) for a,b,_ in keep)
    if not frames:raise ValueError('Select spoken words.')
    w,h=p['w'],p['h']
    visual=folder/(p['source'] if original else base['file'])
    loop=['-loop','1'] if visual.suffix.lower() in ('.png','.jpg','.jpeg','.webp','.bmp','.avif') else ['-stream_loop','-1']
    dst=folder/('scene-'+secrets.token_hex(8)+'.mp4')
    norm=f'fps=30,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1'
    args=[*loop,'-i',visual]
    graph=[f'[0:v]{norm}[v0]']
    if original:
        spans=[(max(a,start),min(b,end)) for a,b,_ in keep if a<end and b>start]
        first=spans[0][0]
        expr='+'.join(f'between(n,{a-first},{b-first-1})' for a,b in spans)
        args=['-ss',first/30,'-t',(end-first+2)/30,'-i',visual]
        graph=[f"[0:v]fps=30,select='{expr}',setpts=N/(30*TB),{norm}[v0]"]
    cues=title.get('sequence') or [dict(start=0,file=title['art'])]
    for idx,cue in enumerate(cues):
        checkfile(folder,cue['file'])
        first=cue['start']
        if type(first)!=int or first<0:raise ValueError('Invalid title timing.')
        if first>=frames:break
        last=min(frames,cues[idx+1]['start']) if idx+1<len(cues) else frames
        num=idx+1
        args.extend(['-loop','1','-framerate','30','-i',folder/cue['file']])
        if title.get('sequence') and title['kind']=='Shadow type':
            # Use the animated title portion of the Shadow atlas over the chosen visual.
            duration=max(.04,min(.36,(last-first)/75))
            graph.append(f'[{num}:v]format=rgba,crop={w}:{h}:0:{h},fade=in:st={first/30}:d={duration}:alpha=1[t{num}]')
            y=f'h*0.08*pow(max(0,1-(t-{first/30})/{duration}),3)'
            graph.append(f"[v{idx}]drawbox=x=0:y=ih*0.18:w=iw:h=ih*0.26:color=white@0.60:t=fill:enable='between(n,{first},{last-1})'[plate{num}]")
            basekey=f'plate{num}'
        else:
            effect=',colorchannelmixer=aa=.68' if title['kind'] in ('Focus list','Typography') else ''
            graph.append(f'[{num}:v]scale={w}:{h},format=rgba{effect}[t{num}]')
            basekey=f'v{idx}';y='0'
        graph.append(f"[{basekey}][t{num}]overlay=0:'{y}':enable='between(n,{first},{last-1})'[v{num}]")
    ff(*args,'-filter_complex',';'.join(graph),'-map',f'[v{num}]','-an','-frames:v',frames,'-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf',17,'-threads',4,'-movflags','+faststart',dst)
    s['file']=dst.name
    if original:title['file']=dst.name

def pair_preview(p,folder,d):
    # Render with the standard compositor
    import base64,tempfile
    i,j=d['i'],d['j']
    if not 0<=i<=j<len(p['words']):raise ValueError('Invalid selection.')
    start,end=p['words'][i]['a'],p['words'][j]['b']
    spans=[(max(a,start),min(b,end)) for a,b,_ in cuts(p)[0] if a<end and b>start]
    if not spans or sum(b-a for a,b in spans)>900:raise ValueError('Choose a shorter spoken phrase.')
    cache=folder/'preview-cache'
    cache.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=cache,prefix='draft-') as temp:
        work=Path(temp)
        source=work/'source.mp4'
        os.link(folder/p['source'],source)
        project=dict(p,source=source.name)
        def artwork(encoded):
            png=base64.b64decode(encoded,validate=True)
            if not png.startswith(b'\x89PNG\r\n\x1a\n'):raise ValueError('Invalid artwork.')
            name='upload-'+secrets.token_hex(6)+'.png'
            (work/name).write_bytes(png)
            return name
        title=d['title']
        if title['kind'] not in TYPE_NAMES:raise ValueError('Invalid style.')
        sequence=[dict(start=c['start'],file=artwork(c['file'])) for c in title['sequence']]
        if not sequence or sequence[0]['start']!=0:raise ValueError('Invalid title timing.')
        layers={'type':dict(kind=title['kind'],art=sequence[0]['file'],sequence=sequence,file='')}
        if d.get('speaker'):
            params=dict(d['speaker'],i=i,j=j,layer=artwork(d['speaker']['layer']))
            result=speaker_clip(project,work,params)
            layers['visual']=dict(kind=d['visual']['kind'],file=result['file'])
        scene=dict(i=i,j=j)
        combine(project,work,scene,layers)
        # Match the kept word intervals exactly, including interior cuts.
        first=spans[0][0]
        filters=[f'[1:a:0]atrim=start={(a-first)/30}:end={(b-first)/30},asetpts=PTS-STARTPTS[a{n}]'
                 for n,(a,b) in enumerate(spans)]
        filters.append(''.join(f'[a{n}]' for n in range(len(spans)))+f'concat=n={len(spans)}:v=0:a=1[voice]')
        out=work/'sound.mp4'
        ff('-i',work/scene['file'],'-ss',first/30,'-t',(end-first+1)/30,'-i',source,
           '-filter_complex',';'.join(filters),'-map','0:v','-map','[voice]','-c:v','copy',
           '-c:a','aac','-b:a','160k','-movflags','+faststart',out)
        name='da7afeed'+secrets.token_hex(8)+'.mp4'
        out.replace(cache/name)
        try:
            for old in sorted(cache.glob('da7afeed????????????????.mp4'),key=lambda x:x.stat().st_mtime,reverse=True)[24:]:
                if re.fullmatch(r'da7afeed[a-f0-9]{16}\.mp4',old.name):old.unlink()
        except OSError:pass
    return dict(file='preview/'+p['id']+'/'+name)

def action(op,d):
    if op=='pair-preview':
        with lock:
            p=load(d['id'])
            if p['version']!=d['version']:raise ValueError('Refresh the project and try again.')
        with preview_slot:return pair_preview(p,directory(p['id']),d)
    if op in ('stock-status','stock-search','stock-connect','stock-disconnect'):
        return storyblocks_live.action(op,d)
    if op=='pin-card':return pin_card(d)
    if op=='search':return B.api('search',d)
    if op in ('delete-start','delete-confirm','delete-finish','restore-video'):return manage(op,d)
    with lock:
        if job['busy']:raise ValueError('A job is already running.')
        p=load(d['id']);folder=directory(p['id'])
        if p['version']!=d['version']:raise ValueError('Project changed. Refresh to get the latest edits.')
        if op=='transcript-copy':return process(lambda:transcript_copy(p))
        if op=='uncut-copy' and p.get('cleanup'):return process(lambda:uncut_copy(p))
        if op=='layout-preview':return speaker_clip(p,folder,dict(i=d['i'],j=d['j'],style=500,stills=bool(d.get('stills'))))
        if op=='frame-preview':return speaker_clip(p,folder,dict(i=d['i'],j=d['j'],style=401))
        if op=='shadow-preview':return speaker_clip(p,folder,dict(i=d['i'],j=d['j'],style=302,background=d.get('background'),stills=d.get('stills')))
        if op=='speaker':return speaker_clip(p,folder,d)
        if op=='generate':return process(lambda:create(p))
        invalidate=op not in ['review','library']
        if op=='edit':
            if len(d['words'])!=len(p['words']):raise ValueError('Word count changed.')
            invalidate=p['gaps']!=d['gaps'] or any(w[k]!=v[k] for w,v in zip(p['words'],d['words']) for k in ('t','cut'))
            for w,v in zip(p['words'],d['words']):
                if w['t']!=v['t']:w.pop('confidence',None)
                w.update(t=str(v['t'])[:200],cut=bool(v['cut']),flag=bool(v['flag']))
            p.update(gaps=d['gaps'],done=d['done'],comments=d['comments'])
        elif op=='clear-retakes':
            clear_retakes(p)
            p['done']=False
        elif op=='review':p['review']=d['review']
        elif op=='library':
            checkfile(folder,d['file']);p['library'].append(dict(file=d['file'],category=d['category']))
        elif op=='music':
            if d['file']:checkfile(folder,d['file'])
            p.update(music=d['file'],volume=min(100,max(0,int(d['volume']))),track=d.get('track',''))
        elif op=='asset':
            s=next(s for s in p['scenes'] if s['i']==d['i'])
            if d.get('file'):
                checkfile(folder,d['file'])
                layers=split_layers(s,folder)
                layers['visual']=dict(kind=s['kind'],file=d['file'])
                combine(p,folder,s,layers)
            if 'stock' in d and s['kind']=='Storyblocks':
                choice=d['stock']
                if choice is None:s.pop('stock',None)
                elif choice.get('live'):s['stock']=storyblocks_live.selection(p['id'],choice)
                else:
                    catalog=json.loads((root/'storyblocks.json').read_text('utf8'))
                    clip=next(row for row in catalog['items'] if row[0]==choice['id'])
                    s['stock']=dict(id=clip[0],title=clip[1],url=clip[3],query=str(choice['query'])[:400])
            s['note']=d['note']
        elif op=='auto-highlights':
            entries=d['entries']
            if not isinstance(entries,list) or not 1<=len(entries)<=30:raise ValueError('Select up to 30 highlights.')
            if d.get('fresh') is True:
                if p['scenes']:p['previousHighlights']=p['scenes']
                p['scenes']=[]
            for entry in entries:
                i,j=entry['i'],entry['j']
                if not 0<=i<=j<len(p['words']) or any(x['i']<=j and x['j']>=i for x in p['scenes']):
                    raise ValueError('Highlight ranges overlap. Reopen Auto highlight.')
                kept=[w for w in p['words'][i:j+1] if not w['cut']]
                if not kept or any(w['flag'] for w in kept):raise ValueError('Review yellow words first.')
                visual,title=entry['visual'],entry['title']
                external=visual['kind'] in ('Internet scraper','Storyblocks','Midjourney still','AI video')
                if not external:checkfile(folder,visual['file'])
                elif visual['file']:raise ValueError('Unexpected source file.')
                if title['kind'] not in TYPE_NAMES or not title['sequence'] or title['sequence'][0]['start']!=0:
                    raise ValueError('Invalid typography.')
                last=-1
                for cue in title['sequence']:
                    checkfile(folder,cue['file'])
                    if not cue['file'].endswith('.png') or type(cue['start'])!=int or cue['start']<=last:raise ValueError('Invalid title cue.')
                    last=cue['start']
                title=dict(kind=title['kind'],file='',art=title['sequence'][0]['file'],sequence=title['sequence'])
                scene=dict(i=i,j=j,note='')
                combine(p,folder,scene,dict(visual=dict(kind=visual['kind'],file=visual['file']),type=title))
                p['scenes'].append(scene)
            p['scenes'].sort(key=lambda x:x['i'])
        elif op=='restore-highlights':
            if 'previousHighlights' not in p:raise ValueError('No previous highlights.')
            p['scenes'],p['previousHighlights']=p['previousHighlights'],p['scenes']
        elif op=='remove':p['scenes']=[s for s in p['scenes'] if s['i']!=d['i']]
        elif op=='detach':
            s=next(s for s in p['scenes'] if s['i']==d['i'])
            layers=split_layers(s,folder)
            layers.pop(d['slot'],None)
            s['note']=d['note']
            combine(p,folder,s,layers)
        elif op=='scene':
            i,j=d['i'],d['j']
            if not 0<=i<=j<len(p['words']):raise ValueError('Select script words.')
            for x in p['scenes']:
                if x['i']<=j and x['j']>=i and (i,j)!=(x['i'],x['j']):raise ValueError('Remove the overlapping assignment first.')
            s=dict(i=i,j=j,note=d['note'],kind=d['kind'],file=d.get('file',''))
            if s['file']:checkfile(folder,s['file'])
            if d.get('result'):
                item=B.RESULTS[d['result']]
                s['file']=save(item,folder,s);s['credit']=item
            old=next((v for v in p['scenes'] if v['i']==i and v['j']==j),None)
            layers=split_layers(old,folder)
            item=dict(kind=s['kind'],file=s['file'])
            if 'credit' in s:item['credit']=s['credit']
            if d.get('slot')=='type' or s['kind']=='Typography':
                item['art']=d.get('art') or item['file']
                checkfile(folder,item['art'])
                if d.get('sequence'):
                    item['sequence']=d['sequence']
                    for cue in item['sequence']:checkfile(folder,cue['file'])
                layers['type']=item
            elif not d.get('marker'):
                layers['visual']=item
            combine(p,folder,s,layers)
            if old and s['kind']=='Storyblocks' and old.get('stock'):s['stock']=old['stock']
            p['scenes']=[x for x in p['scenes'] if x['i']!=i]+[s];p['scenes'].sort(key=lambda x:x['i'])
        else:raise ValueError('Unknown action')
        if invalidate:p['output']=''
        p.pop('tails',None)
        persist(p);return client_state(align_edges(p,folder))
class Handler(B.Handler):
    def do_GET(self):
        op=self.route()
        if op=='':return self.send((root/'studio.html').read_bytes(),'text/html; charset=utf-8')
        if op in ('animation-0.png','animation-1.png','animation-2.png'):return self.send((root/op).read_bytes(),'image/png')
        if op=='storyblocks.json':return self.send(json.loads((root/'storyblocks.json').read_text('utf8')))
        if op=='status':return self.send(job)
        if op in ('projects','trash'):return self.send(videos(op=='trash'))
        if op and re.fullmatch('thumbnail/[a-f0-9]{12}',op):
            try:return self.send(thumbnail(op.split('/')[1]),'image/jpeg')
            except Exception:return self.send_error(404)
        if op and re.match('(?:state|prepare|preview)/[a-f0-9]{12}(?:/|$)',op) and deleted(op.split('/')[1]).exists():
            return self.send(dict(error='This project is in Trash.'),404)
        if op and re.fullmatch('state/[0-9a-f]{12}',op):return self.send(client_state(load(op[6:])))
        if op and re.fullmatch(r'prepare/[a-f0-9]{12}/[0-9]+',op):
            _,pid,version=op.split('/')
            project=load(pid)
            if project['version']!=int(version):return self.send(dict(error='Project changed. Refresh to see the latest edit.'),409)
            try:return self.send(cutpreview.prepare(project,directory(pid)))
            except ValueError as e:return self.send(dict(error=str(e)),400)
        f=None
        if op and re.fullmatch(r'preview/[a-f0-9]{12}/[a-f0-9]{24}\.mp4',op):
            _,pid,name=op.split('/')
            f=directory(pid)/'preview-cache'/name
        if op and re.fullmatch(r'[a-f0-9]{12}/(?:source|original|transcript|upload-[a-f0-9]+|scene-[a-f0-9]+|V[0-9]+)\.[a-z0-9]{2,5}',op):
            f=home/op
        if f is not None and deleted(f.parent.parent.name if f.parent.name=="preview-cache" else f.parent.name).exists():return self.send_error(404)
        if f is not None:
            if f.is_file():
                n=f.stat().st_size;start=0;end=n-1
                match=re.match(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
                if match:start=int(match[1]);end=min(end,int(match[2] or end))
                if start>end:return self.send_error(416)
                self.send_response(206 if match else 200)
                if match:self.send_header('Content-Range',f'bytes {start}-{end}/{n}')
                self.send_header('Content-Type',mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
                self.send_header('Content-Length',str(end-start+1));self.send_header('Accept-Ranges','bytes')
                self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Security-Policy',"sandbox; default-src 'none'")
                self.end_headers()
                try:
                    with f.open('rb') as stream:
                        stream.seek(start)
                        while start<=end:
                            chunk=stream.read(min(end-start+1,262144))
                            if not chunk:break
                            self.wfile.write(chunk);start+=len(chunk)
                except ConnectionError:pass
                return
        self.send_error(404)
    def do_POST(self):
        op=self.route()
        if not op or self.headers.get('Origin')!='http://'+self.server.host:return self.send_error(403)
        try:
            n=int(self.headers['Content-Length'])
            if op.startswith('upload/'):
                _,pid,ext=op.split('/')
                if ext not in 'mp4 mov webm m4v mkv ogv avi mp3 m4a wav aac ogg flac png jpg jpeg gif webp avif'.split() or not 0<n<=12*1024**3:raise ValueError('Unsupported file type or size.')
                with lock:
                    if job['busy']:raise ValueError('Wait for the current job.')
                    fresh=pid=='new'
                    if fresh:pid=secrets.token_hex(6)
                    else:load(pid)
                    folder=directory(pid);folder.mkdir(exist_ok=True)
                    f=folder/(('source' if fresh else 'upload-'+secrets.token_hex(6))+'.'+ext)
                    with f.open('xb') as out:
                        while n:
                            chunk=self.rfile.read(min(1024**2,n))
                            if not chunk:raise ValueError('Incomplete upload.')
                            out.write(chunk);n-=len(chunk)
                    if fresh:
                        from urllib.parse import unquote
                        title=datetime.date.today().isoformat()+' · '+unquote(self.headers.get('X-Title','New video'))[:90]
                        return self.send(process(lambda:new(f,title)))
                    return self.send(dict(file=f.name))
            if n>(80000000 if op=="pair-preview" else 16000000) or self.headers.get('Content-Type')!='application/json':raise ValueError('Invalid request')
            return self.send(action(op,json.loads(self.rfile.read(n))))
        except Exception as e:self.send(dict(error=str(e)),status=400)
if __name__=='__main__':
    if '--resume' in sys.argv:
        from urllib.parse import urlsplit
        prev=urlsplit(sys.argv[sys.argv.index('--resume')+1])
        if prev.hostname!='127.0.0.1' or not re.fullmatch('/[a-f0-9]{36}/',prev.path):raise ValueError('Invalid local URL')
        B.TOKEN=prev.path
        port=prev.port
    else:port=0
    server=ThreadingHTTPServer(('127.0.0.1',port),Handler)
    server.host='127.0.0.1:'+str(server.server_port)
    url='http://'+server.host+B.TOKEN
    print(url,flush=True)
    if '--test' not in sys.argv:webbrowser.open(url)
    print('Keep this window open. Ctrl+C stops the editor.')
    try:server.serve_forever()
    except KeyboardInterrupt:pass