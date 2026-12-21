"""Conservative first-pass rules shared by import and the transcript editor."""
import re
CLEAR=re.compile(r'(?:u+h+m*|u+m+|e+r+m+|e+h+m+|h+m+m+)')
REVIEW=('you know','i mean','kind of','sort of','you see','you know what i mean','like','basically','actually','right','so','literally','okay','ok','kinda','sorta','well','essentially','obviously','honestly','anyway','you know what','i guess')
PHRASES=sorted([s.split() for s in REVIEW],key=len,reverse=True)
def key(text):
    return re.sub(r"[^a-z0-9']",'',text.lower().replace('’',"'")).strip("'")
def groups(words,protected=()):
    """Yield group type and inclusive word indices. Never match across a manual deletion."""
    keys=[key(w['t']) for w in words]
    taken=set()
    excluded={i for i,w in enumerate(words) if w.get('cut') or not keys[i]}
    for i,k in enumerate(keys):
        if i not in excluded and i not in protected and CLEAR.fullmatch(k):
            taken.add(i)
            yield 'filler',i,i
    # Removing hesitation tokens first also catches "I think, um, I think".
    live=[i for i in range(len(words)) if i not in taken]
    vals=[keys[i] for i in live]
    pos=0
    while pos<len(live):
        for size in range(min(12,(len(live)-pos)//2),0,-1):
            if vals[pos:pos+size]!=vals[pos+size:pos+2*size]:continue
            a,b=live[pos],live[pos+size-1]
            c,d=live[pos+size],live[pos+2*size-1]
            if any(i in excluded or i in protected for i in range(a,d+1)):continue
            if any(words[k+1]['a']-words[k]['b']>30 for k in range(a,d)):continue
            if words[c]['a']-words[b]['b']>36:continue
            if any(re.search(r'[.!?][”"’]*$',words[k]['t']) for k in range(a,c)):continue
            if any(not v.isalpha() and "'" not in v for v in vals[pos:pos+size]):continue
            if size==1 and vals[pos] in ('had','that','can','is','was','will','do','no','yes','bye','very','really','so','more','less','too','much','long','far'):
                continue
            if words[b]['b']<=words[a]['a']:continue
            taken.update(range(a,b+1))
            yield 'repeat',a,b
            pos+=size
            break
        else:pos+=1
    i=0
    while i<len(words):
        if i in taken or i in excluded:
            i+=1;continue
        for phrase in PHRASES:
            n=len(phrase)
            if keys[i:i+n]!=phrase:continue
            if any(k in taken or k in excluded for k in range(i,i+n)):continue
            if any(words[k+1]['a']-words[k]['b']>15 or re.search(r'[.!?]$',words[k]['t']) for k in range(i,i+n-1)):continue
            yield 'review',i,i+n-1
            i+=n
            break
        else:
            if i+1<len(keys) and keys[i]==keys[i+1] and i+1 not in excluded and keys[i].isalpha():
                yield 'review',i,i+1
                i+=2
            else:i+=1

def apply_rules(p):
    if p.get('cleanupRules')==1:return p
    words=p['words']
    protected={i for s in p.get('scenes',[]) for i in range(s['i'],s['j']+1)}
    if not p.get('done') and not p.get('output'):clear_retakes(p)
    for kind,a,b in groups(words,protected):
        auto=kind!='review' and not p.get('output') and not p.get('done')
        for i in range(a,b+1):
            w=words[i]
            if w.get('cut'):continue
            if auto:
                w.update(cut=True,auto=kind,flag=False,group=a)
            else:w.update(flag=True,group=a)
    p['cleanupRules']=1
    return p

def retakes(words,scenes=()):
    protected={i for s in scenes for i in range(s['i'],s['j']+1)}
    keys=[key(w['t']) for w in words]
    n=len(words)
    def terminal(i):
        return bool(re.search(r'[.!?…]["”’]*$',words[i]['t']))
    def broken(i):
        return bool(re.search(r'(?:\.{2,}|…|[-—])["”’]*$',words[i]['t']))
    def stop(i):
        return i==n or terminal(i-1) or words[i]['a']-words[i-1]['b']>=22
    def safe(a,b):
        return all(k not in protected and (not words[k].get('cut') or words[k].get('auto')=='filler') for k in range(a,b))
    def plain(a,b):
        v=[keys[k] for k in range(a,b) if keys[k] and not CLEAR.fullmatch(keys[k])]
        if v and v[0] in ('so','okay','ok','well'):v=v[1:]
        return v
    edges=[0]+[i for i in range(1,n+1) if stop(i)]
    lines=[(a,b,plain(a,b)) for a,b in zip(edges,edges[1:])]
    result=[]
    for t,(a,b,x) in enumerate(lines[:-1]):
        if not x:continue
        _,c,y=lines[t+1]
        if not y or not safe(a,c) or words[b]['a']-words[b-1]['b']>120:continue
        common=0
        for left,right in zip(x,y):
            if left!=right:break
            common+=1
        if common>=3 and len(set(x))>=3 and (x==y or
                (broken(b-1) and common>=len(x)*.55 and len(y)>=common+1)):
            result.append((a,b))
        # A speaker explicitly rejects a run of takes, then restates the same material.
        if x in (['no',"that's",'not','it'],['let','me','start','over'],['scratch','that'],['let','me','try','again']):
            after=plain(b,min(n,b+75))
            if len(after)<5:continue
            matches={tuple(after[k:k+5]) for k in range(len(after)-4)}
            start=a
            for u,v,z in reversed(lines[max(0,t-6):t]):
                if words[b]['a']-words[u]['a']>600:break
                if any(tuple(z[k:k+5]) in matches for k in range(len(z)-4)):start=u
            if start<a:
                # Include unfinished lead-ins when the rejected take began with a restart.
                for k in range(t-1,0,-1):
                    u,v,z=lines[k]
                    if v==start and len(z)>=5 and z[:4]==lines[k-1][2][:4]:
                        start=lines[k-1][0]
                        if k==1 and start==0:break
                if start<=3 and 'sorry' in keys[:start]:start=0
                if safe(start,b):result.append((start,b))
        # A fully delivered take followed by a false start and a complete restart.
        for k in range(t+1,min(t+5,len(lines)-1)):
            restart,finish,partial=lines[k]
            _,end,z=lines[k+1]
            if not broken(finish-1) or len(partial)<5 or len(x)<10 or len(z)<10:continue
            if x[:10]!=z[:10] or x[:5]!=partial[:5] or words[finish]['a']-words[a]['a']>=750:continue
            if k>t+1:
                if k+2>=len(lines) or len(y)<4 or y[:3]!=lines[k+2][2][:3]:continue
                if len(set(plain(b,restart)) & set(plain(end,min(n,end+40))))<4:continue
            if safe(a,end):result.append((a,finish))
    # Whisper can omit punctuation between copies of a long sentence.
    for a in range(n):
        if not keys[a]:continue
        for length in range(6,min(100,(n-a)//2)+1):
            b=a+length
            if keys[a]!=keys[b] or keys[a:b]!=keys[b:b+length]:continue
            if len(set(keys[a:b]))<4 or not safe(a,b+length):continue
            if words[b]['a']-words[b-1]['b']>120:continue
            if not (terminal(b-1) or length>12):continue
            result.append((a,b));break
    merged=[]
    for a,b in sorted(result):
        if merged and a<merged[-1][1]:merged[-1]=(merged[-1][0],max(b,merged[-1][1]))
        else:merged.append((a,b))
    return merged

def clear_retakes(p):
    for a,b in retakes(p['words'],p.get('scenes',[])):
        for w in p['words'][a:b]:
            if not w.get('cut'):
                w.update(cut=True,auto='retake',group=a,reviewBefore=w.get('flag',False),flag=False)
    return p
