"""Cuts the word meanings out of the mushaf page images, and proves nothing was lost.

    python scripts/extract-meanings.py            write public/quran-pages/meanings + src/lib/meanings.json
    python scripts/extract-meanings.py --check    run the checks only

Needs numpy, scipy and Pillow. No text is read or retyped: every card is made of the page's own pixels.
Each page must pass all checks or be listed in REVIEWED (looked at by a person); otherwise nothing is written.
"""
import json, os, sys
from collections import Counter
from multiprocessing import Pool
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.signal import fftconvolve

ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
PALE=30  # colour distance from bare paper; the paper itself never varies by more than a few
# Scan dust: specks whose total darkness is under 150. Over all pages dust ends near 120 and real dots start
# near 500-800 with almost nothing between, so this cannot swallow a dot.
DUST=150
D=os.path.join(ROOT,'public','quran-pages','')
PAGES=range(3,605)
# The side column: left of the frame on even pages, right of it on odd ones.
X=lambda n:(0,109) if n%2==0 else (661,776)
# Recitation notes printed across the page frame: page -> (top, bottom)
NOTES={26:(213,268),64:(576,631),77:(161,216),92:(272,327),251:(635,690),268:(273,327),344:(831,877)}
# Ornaments and boxed notes printed too differently to be recognised: page -> boxes in the side column
BOXES={270:[(62,316,104,404)],481:[(7,539,37,570)]}
# Flagged by a check, then compared with the page by eye: page -> why it is right
REVIEWED={**{n:'vowel signs of a word printed high above it' for n in (82,89,108,123,141,159,171,228,234,277,306,311,322,336,349,372,493,532,563,565,568,590)},
    469:'a surah tab parts two lines of one entry',593:'a surah tab parts two lines of one entry'}
def load(n):
    a=np.asarray(Image.open(D+f'{n:03}.png').convert('RGB')).astype(int); x0,x1=X(n); return a[:,x0:x1]
g=lambda s:255-s.max(2).astype(float)
g_=g
_t=None
def tip():  # the lace tip every juz/hizb/sajda ornament shares, taken from page 94
    global _t
    if _t is None: _t=g(load(94))[630:662,66:102]
    return _t
def ncc(a,t):
    t=t-t.mean(); o=np.ones(t.shape); f=lambda x,k:fftconvolve(x,k[::-1,::-1],'valid')
    m=f(a,o)/t.size; v=np.maximum(f(a*a,o)-t.size*m*m,1); return f(a,t)/np.sqrt(np.maximum(v,t.size)*(t**2).sum())
def peaks(a,t,th=.6):
    r=ncc(a,t); out=[]
    while r.max()>th:
        y,x=np.unravel_index(r.argmax(),r.shape); out.append((int(y),int(x),round(float(r[y,x]),2))); r[max(0,y-20):y+20,max(0,x-20):x+20]=0
    return sorted(out)
def find(n):
    a=g(load(n)); return n,peaks(a,tip()),peaks(a,tip()[::-1])
def bands(m): 
    l,k=ndi.label(m); return [(o[0].start,o[0].stop,o[1].start,o[1].stop) for o in ndi.find_objects(l)]
def rows(L,gap=5):  # split pieces of ink into groups parted by at least `gap` empty rows
    out=[]; end=None
    for c in sorted(L,key=lambda c:c[1]):
        if end is None or c[1]-end>=gap: out.append([])
        out[-1].append(c); end=max(end or 0,c[2])
    return out
def page(n):
    s=load(n); h,w=s.shape[:2]; pap=np.abs(s-[255,255,215]).sum(2); F=[]
    # 1. coloured surah tabs: solid bands. Their lettering and outline go with them.
    tb=[]; colour=(s.max(2)-s.min(2)>48)&(pap>90)
    for m,join,least in ((pap>45,7,(15,25)),(colour,7,(15,25)),(pap>45,5,(25,45))):   # the last parts a tab from text close to it
        sol=ndi.binary_opening(ndi.binary_closing(np.pad(m,12),np.ones((join,join)))[12:-12,12:-12],np.ones(least))
        for b in bands(sol):
            # trim to the solid edges: a letter close by can be caught up in the band
            b=list(b)
            while b[0]<b[1] and b[2]<b[3]:
                q=pap[b[0]:b[1],b[2]:b[3]]>45; e=[q[0].mean(),q[-1].mean(),q[:,0].mean(),q[:,-1].mean()]; k=int(np.argmin(e))
                if e[k]>.85: break
                b[k]+=1 if k in (0,2) else -1
            if b[1]-b[0]<12 or b[3]-b[2]<20: continue
            # a band of flat colour with hardly any bare paper in it; a word or an ornament has plenty
            reg=s[b[0]:b[1],b[2]:b[3]].reshape(-1,3); q=np.unique(reg//24,axis=0,return_counts=True)[1].max()/len(reg)
            bare=(np.abs(reg-[255,255,215]).sum(1)<40).mean()
            if bare<.12 and q>.25: tb.append(b)
    def solid_row(y): return max((b-a for a,b in (o[0].indices(w)[:2] for o in ndi.find_objects(ndi.label(pap[y]>45)[0]))),default=0)>=25
    e=0   # a tab cut off by the top of the page, or by its bottom; a line of text is not solid
    while e<40 and solid_row(e): e+=1
    if e: xs=np.where(pap[0]>45)[0]; tb.append((0,e,int(xs[0]),int(xs[-1])+1))
    e=h
    while e>h-40 and solid_row(e-1): e-=1
    if e<h: xs=np.where(pap[h-1]>45)[0]; tb.append((e,h,int(xs[0]),int(xs[-1])+1))
    tm=np.zeros((h,w),bool)
    for a,b,c,d in tb: tm[max(0,a-1):b+1,max(0,c-1):d+1]=True
    # Around a tab only its own outline and coloured fringe go with it: long thin lines, or not black. A letter
    # beside the tab stays a letter.
    rim,_=ndi.label((pap>PALE)&~tm,np.ones((3,3))); solid=tm.copy()
    for a,b,c,d in tb:
        for i in np.unique(rim[max(0,a-7):b+7,max(0,c-7):d+7]):
            if not i: continue
            ys,xs=np.where(rim==i)
            if ys.min()<a-7 or ys.max()>=b+7 or xs.min()<c-7 or xs.max()>=d+7: continue
            hh,ww=np.ptp(ys)+1,np.ptp(xs)+1; px=s[ys,xs]
            if (max(hh,ww)>=20 and min(hh,ww)<=3) or min(hh,ww)>=25 or (min(hh,ww)<=2 and ndi.binary_dilation(solid,iterations=2)[ys,xs].all()): tm[ys,xs]=True
            else:   # its coloured fringe, also where a letter or a square touches it
                sat=px.max(1)-px.min(1)
                if np.median(sat)>60: k=(sat>60)|ndi.binary_dilation(solid,iterations=2)[ys,xs]; tm[ys[k],xs[k]]=True
    took=[]; l,_=ndi.label(tm&~solid&(s.max(2)<150),np.ones((3,3)))
    for o in ndi.find_objects(l):
        if min(o[0].stop-o[0].start,o[1].stop-o[1].start)>3: took.append(f'letter-like ink removed beside a tab at row {o[0].start}')
    g=(s[...,1]-s[...,0]>40).mean(0)>.5
    ink=(s.max(2)<150)&~tm&~g[None]; lab,_=ndi.label(ink,np.ones((3,3))); C=[]
    for i,o in enumerate(ndi.find_objects(lab),1):
        m=lab[o]==i; C.append([i,o[0].start,o[0].stop,o[1].start,o[1].stop,int(m.sum()),np.where(m)[0].mean()+o[0].start])
    # 2. juz/hizb/sajda ornaments and boxed notes: grown out from the box, along its axis
    def boxy(c):  # a drawn frame or ring encloses nearly its whole outline box; a word never does
        hh,ww=c[2]-c[1],c[4]-c[3]
        if hh<15 or ww<20 or c[5]<100: return False
        m=np.pad(lab[c[1]:c[2],c[3]:c[4]]==c[0],1); return ndi.binary_fill_holes(m).sum()/(hh*ww)>(.35 if hh>60 else .68)
    core=[c for c in C if boxy(c)]
    O=[]; used=set()
    # a boxed recitation note lying across the page frame: found by the break in the frame's rule
    if n in NOTES:
        y0,y1=NOTES[n]; side=[c for c in C if y0-3<=(c[1]+c[2])/2<=y1+3 and c[2]-c[1]<=(y1-y0)+8 and ((c[3]+c[4])/2>=80 if n%2==0 else (c[3]+c[4])/2<=30)]
        for c in side: used.add(c[0])
        O.append([80 if n%2==0 else 0,y0-1,w if n%2==0 else 30,y1+1])
    _,tops,bots=find(n); seeds=[]
    if any(c[2]-c[1]<=60 and not any(abs(y+34-c[1])<40 and abs(x+18-(c[3]+c[4])/2)<12 for y,x,_s in tops) for c in core):
        tops+=[t for t in peaks(g_(s),tip(),.45) if any(-4<=c[1]-(t[0]+32)<=6 and abs(t[1]+18-(c[3]+c[4])/2)<8 for c in core) and not any(abs(t[0]-y)<20 for y,_x,_s in tops)]
    for y,x,_s in tops:
        e=[b for b in bots if 40<=b[0]-y<=75]
        seeds.append([x-2,y-11,x+38,(e[0][0]+43) if e else y+35])
    for q in core:
        if not any(z[0]-3<=(q[3]+q[4])/2<=z[2]+3 and z[1]-3<=q[1]<=z[3]+45 for z in seeds): seeds.append([q[3]-1,q[1]-1,q[4]+1,q[2]+1])
    art=np.zeros((h,w),bool); shape=ndi.binary_dilation(tip()>70); th,tw=shape.shape
    def lace(y,x,m,up):
        ya,xa=max(0,y),max(0,x); yb,xb=min(h,y+th),min(w,x+tw); art[ya:yb,xa:xb]|=m[ya-y:yb-y,xa-x:xb-x]
        # the spike on its end is a thin line of varying length, sometimes left out: follow it while it stays thin
        ax=x+17; step=-1 if up else 1; q=y+3 if up else y+th-4
        for _ in range(13):   # 7-9px long wherever it is printed
            if not 0<=q<h: break
            dark=np.where(pap[q,max(0,ax-6):ax+7]>150)[0]+max(0,ax-6); mid=dark[abs(dark-ax)<=2]; mid=mid[pap[q,mid]>260]
            if not len(mid): break
            if len(dark)<=4 or abs(q-(y if up else y+th-1))<=3: art[q,max(0,ax-1):ax+2]=True
            else: break
            q+=step
    for y,x,_s in tops: lace(y,x,shape,True)
    for y,x,_s in bots: lace(y,x,shape[::-1],False)
    for z in seeds:
        y0=next((y+th-4 for y,x,_s in tops if z[1]==y-11 and z[0]==x-2),z[1]); full=any(z[3]==b[0]+43 for b in bots)
        if full: art[y0:z[3]-39,max(0,z[0]-1):z[2]+1]=True
        go=True
        while go:   # the box or boxes hanging under the lace tip
            go=False
            for q in core:
                if q[2]>z[3] and q[1]<=z[3]+6 and z[0]-3<=(q[3]+q[4])/2<=z[2]+3: z[3]=q[2]+1; go=True
        for q in core:
            if z[1]-2<=q[1] and q[2]<=z[3]+2 and z[0]-3<=(q[3]+q[4])/2<=z[2]+3: art[max(0,q[1]-2):q[2]+2,max(0,q[3]-2):q[4]+2]=True
        z[0]=max(0,z[0]); z[1]=max(0,z[1]); z[2]=min(w,z[2]+1); O.append(z)
    for x0,y0,x1,y1 in BOXES.get(n,[]): art[y0:y1,x0:x1]=True; O[:]=[z for z in O if z[3]<y0 or z[1]>y1]+[[x0,y0,x1,y1]]
    if n in NOTES: art[NOTES[n][0]-2:NOTES[n][1]+2,(80 if n%2==0 else 0):(w if n%2==0 else 30)]=True
    # a letter that touches an ornament is parted from it
    body=[(z,z[1]+(20 if any(z[1]==y-11 and z[0]==x-2 for y,x,_s in tops) else 0),z[3]-(20 if any(z[3]==b[0]+43 for b in bots) else 0)) for z in O]
    wide=ndi.binary_dilation(art); top=int(lab.max()); more=[]
    for c in C:
        reg=(slice(c[1],c[2]),slice(c[3],c[4])); o=lab[reg]==c[0]
        if not (o&art[reg]).any(): continue
        l,k=ndi.label(o&~wide[reg],np.ones((3,3)))
        for j in range(1,k+1):
            m=l==j
            if m.sum()<3: continue
            big=ndi.binary_dilation(m,np.ones((3,3)))&o; ys,xs=np.where(m); a0,a1=c[1]+ys.min(),c[1]+ys.max(); b0,b1=c[3]+xs.min(),c[3]+xs.max()
            hh,ww=a1-a0+1,b1-b0+1; ring=hh>=15 and ww>=20 and ndi.binary_fill_holes(np.pad(m,1)).sum()/(hh*ww)>.68
            # the box or lace of the ornament itself, not a letter
            under=ww>=26 and hh>=12 and any(z[0]-3<=b0 and b1<=z[2]+3 and -8<=a0-z[3]<=4 for z in O)
            if ring or under or m.sum()>=250 or any(z[0]-2<=b0 and b1<=z[2]+2 and y0<=a0 and a1<=y1 for z,y0,y1 in body):
                art[reg]|=big
                if under or ring: art[a0-1:a1+2,b0-1:b1+2]=True
                z=min(O,key=lambda z:abs((z[0]+z[2])/2-(b0+b1)/2)+max(0,z[1]-a1,a0-z[3])); z[1]=min(z[1],int(a0)-2); z[3]=max(z[3],int(a1)+2); continue
            top+=1; m=ndi.binary_dilation(m,np.ones((3,3)),iterations=3,mask=o&~art[reg]); lab[reg][m]=top; ys,xs=np.where(m)
            more.append([top,c[1]+int(ys.min()),c[1]+int(ys.max())+1,c[3]+int(xs.min()),c[3]+int(xs.max())+1,len(ys),ys.mean()+c[1]])
        c[5]=int((lab[reg]==c[0]).sum())
    C=[c for c in C if c[5]]+more
    for c in C:
        o=lab[c[1]:c[2],c[3]:c[4]]==c[0]
        if (o&art[c[1]:c[2],c[3]:c[4]]).sum()>=.75*c[5] or any(z[0]-2<=c[3] and c[4]<=z[2]+2 and y0<=c[1] and c[2]<=y1 for z,y0,y1 in body): art[c[1]:c[2],c[3]:c[4]]|=o; used.add(c[0])
        else: used.discard(c[0])
    T=[c for c in C if c[0] not in used]
    # 3. the squares: solid, 4-8px, nothing to their right on the same line
    sq=[c for c in T if 4<=c[2]-c[1]<=9 and 4<=c[4]-c[3]<=9 and c[5]>=.66*(c[2]-c[1])*(c[4]-c[3]) and c[5]>=14]
    sq=[c for c in sq if not any(d[3]>=c[4] and d[5]>6 and d[1]<c[2]+3 and d[2]>c[1]-3 for d in T)]
    if sq:
        m=np.median([c[4] for c in sq]); sq=[c for c in sq if m-45<=c[4]<=m+12]
    sq.sort(key=lambda c:c[1]); ids={c[0] for c in sq}; T=[c for c in T if c[0] not in ids and c[5]>1]
    if not sq:
        if sum(c[5] for c in T)>12: F.append('ink but no squares')
        return n,dict(F=F,s=s,ink=ink,lab=lab,E=[],B=[],O=O,sq=[],T=tm,cuts=[],art=art,pap=pap,tb=tb,took=took,moved=[])
    # CHECK a: solid blob near the squares' column that was not taken as a square
    lo=min(c[3] for c in sq)-3
    odd=[c for c in T if (c[3]+c[4])/2>=lo and c[2]-c[1]>=4 and c[4]-c[3]>=4 and c[5]>=.7*(c[2]-c[1])*(c[4]-c[3])]
    if odd: F.append(f'possible missed square x{len(odd)}')
    # 4. cut where the fewest letters cross; a letter belongs whole to one entry
    row=np.zeros(h,int)
    for c in T: row[c[1]:c[2]]+=1
    cuts=[]
    for c in sq:
        r=range(max(0,int(c[6])-21),max(1,int(c[6])-6)); cuts.append(min(r,key=lambda y:(sum(d[1]<y<d[2] for d in T),row[y],abs(y-(c[6]-15)))))
    E=[[] for _ in sq]; orphan=[]
    for c in T:
        k=sum(y<=c[6] for y in cuts)-1; (E[k] if k>=0 else orphan).append(c)
    # CHECK b: every bit of ink has a card
    # the last loose marks of an entry, when a clear gap parts them from its text and they sit just over the
    # next word, are that word's own vowel signs
    moved=[]
    for k in range(-1,len(E)-1):
        L=orphan if k<0 else E[k]; last=rows(L)[-1] if L else None
        if last and max(c[2] for c in last)-min(c[1] for c in last)<=8 and sum(c[5] for c in last)<=40 and max(c[2] for c in last)>=cuts[k+1]-10 and (k<0 or len(rows(L))>1):
            moved.append((k+1,min(c[1] for c in last)))
            for c in last: L.remove(c); E[k+1].append(c)
    if sum(c[5] for c in orphan)>6: F.append(f'ink above the first entry ({sum(c[5] for c in orphan)})')
    B=[]
    for k,L in enumerate(E):
        if not L: F.append(f'empty entry {k+1}'); B.append(None); continue
        b=[min(c[3] for c in L),min(c[1] for c in L),max(c[4] for c in L),max(c[2] for c in L)]; B.append(b)
        # CHECK c: the word is level with its square, and lines follow without a hole
        q=sq[k]
        if not any(c[1]<=q[6]+6 and c[2]>=q[6]-9 for c in L): F.append(f'nothing level with square {k+1}')
        used_rows=np.zeros(h,bool)
        for c in L: used_rows[c[1]:c[2]]=True
        ys=np.where(used_rows)[0]; gap=int(np.diff(ys).max()) if len(ys)>1 else 0
        if gap>30 and not any(o[1]<ys[-1] and o[3]>ys[0] for o in O): F.append(f'hole of {gap}px in entry {k+1}')
        if b[3]-b[1]>190: F.append(f'very tall entry {k+1}')
    # CHECK: loose marks at a card's edge sit closer to their own text than to the neighbouring card
    for k,L in enumerate(E):
        q=rows(L)
        if len(q)<2: continue
        lo=lambda z:min(c[1] for c in z)
        hi=lambda z:max(c[2] for c in z)
        light=lambda z:sum(c[5] for c in z)<34
        if light(q[0]) and k and B[k-1] and lo(q[0])-B[k-1][3]<lo(q[1])-hi(q[0]): F.append(f'entry {k+1} may start with marks of the one before')
        if light(q[-1]) and k+1<len(B) and B[k+1] and B[k+1][1]-hi(q[-1])<min(6,lo(q[-1])-hi(q[-2])) and hi(q[-1])-lo(q[-1])<=8: F.append(f'entry {k+1} may end with marks of the next')
    return n,dict(F=F,s=s,ink=ink,lab=lab,E=[[c[0] for c in L] for L in E],B=B,O=O,sq=[c[0] for c in sq],T=tm,cuts=cuts,art=art,pap=pap,tb=tb,took=took,moved=moved)

def cards(n,owners=False):
    """The page's cards as images, top to bottom, and the problems found."""
    _,r=page(n); s,lab,F,cuts,pap=r['s'],r['lab'],r['F'],r['cuts'],r['pap']; h,w=lab.shape; out=[]
    frame=((s[...,1]-s[...,0]>40).mean(0)>.5)[None]|False
    edge=slice(w-3,w) if n%2==0 else slice(0,3); frame[0,edge]|=(pap[:,edge]>PALE).mean(0)>.25
    # Everything that is not bare paper, down to the faintest dot, gets exactly one owner:
    # an entry (1..), a square (-1) or an ornament or boxed note (-2).
    mark=(pap>PALE)&~r['T']&~frame; owner=np.zeros(int(lab.max())+1,int)
    for k,ids in enumerate(r['E'],1): owner[ids]=k
    owner[r['sq']]=-1
    for i in np.unique(lab[r['art']&(lab>0)]):
        if owner[i]==0: owner[i]=-2
    owner[0]=0; known=owner[lab]; _,(iy,ix)=ndi.distance_transform_edt(known==0,return_indices=True); near=known[iy,ix]
    _,(iy,ix)=ndi.distance_transform_edt(known<=0,return_indices=True); text=known[iy,ix]; by=ndi.binary_dilation(r['art'],np.ones((3,3)))
    whole,cnt=ndi.label(mark,np.ones((3,3))); mark&=ndi.sum(pap,whole,np.arange(cnt+1))[whole]>=DUST; whole[~mark]=0
    own=np.zeros((h,w),int); stray=0
    for i,o in enumerate(ndi.find_objects(whole),1):
        if o is None: continue
        m=whole[o]==i
        if known[o][m].any():          # touches known ink: goes with the nearest, and off an ornament's artwork that is a letter
            own[o][m]=np.where(~by[o][m]&(near[o][m]==-2),text[o][m],near[o][m]) if (known[o][m]>0).any() else near[o][m]
        elif r['art'][o][m].mean()>.5: own[o][m]=-2
        elif cuts:                                           # a dot on its own: goes with its line
            cy=np.where(m)[0].mean()+o[0].start; k=sum(y<=cy for y in cuts)
            if k<len(cuts) and cuts[k]-cy<=10 and not any(0<=cy-b[1]<=b[3]-b[1]+6 for b in [r['B'][k-1]] if k and b): k+=1
            if k: own[o][m]=k
    if owners: return own,r
    lost=int((mark&(own==0)).sum())
    rgb=s.astype('uint8'); grey=np.repeat(s.max(2)[...,None],3,2).astype('uint8'); shown=0
    for k in range(1,len(r['E'])+1):
        m=own==k
        if not m.any(): continue
        ys,xs=np.where(m); y0,y1,x0,x1=ys.min(),ys.max()+1,xs.min(),xs.max()+1; shown+=int(m.sum())
        c=np.full((y1-y0+4,x1-x0+4,3),255,'uint8'); c[2:-2,2:-2]=np.where(m[y0:y1,x0:x1,None],grey[y0:y1,x0:x1],255); out.append((int(y0),c))
        if y1-y0>190: F.append(f'very tall card {k}')
    full=np.asarray(Image.open(D+f'{n:03}.png').convert('RGB'))
    for x0,y0,x1,y1 in r['O']:
        note=n in NOTES and (y0,y1)==(NOTES[n][0]-1,NOTES[n][1]+1)
        if note: c=full[y0:y1,slice(82,126) if n%2==0 else slice(645,689)].copy(); c[np.abs(c.astype(int)-[255,255,215]).sum(2)<45]=255
        else:
            y0,y1,x0,x1=max(0,y0-5),y1+5,max(0,x0-5),x1+5; m=own[y0:y1,x0:x1]==-2; c=np.where(m[...,None],rgb[y0:y1,x0:x1],255).astype('uint8')
        out.append((y0,c))
    box=np.zeros((h,w),bool)
    for x0,y0,x1,y1 in r['O']: box[max(0,y0-5):y1+5,max(0,x0-5):x1+5]=True
    out_of=int(((own==-2)&~box).sum())
    if out_of: F.append(f'{out_of} ornament pixels outside its card')
    # THE PROOF: nothing on the page is left without a card
    if lost: F.append(f'{lost} pixels on no card')
    # and no ornament holds ink that is not its own artwork
    extra=int(((own==-2)&~ndi.binary_dilation(r['art'],iterations=1)&(s.max(2)<150)).sum())
    if extra: F.append(f'{extra} pixels in an ornament that are not its artwork')
    # nor is a letter removed together with a surah tab
    F+=r['took']
    # every page names its surah on a tab
    if not r['tb']: F.append('no surah tab found')
    F=[f for f in F if lost or not f.startswith('ink above')]
    out.sort(key=lambda c:c[0]); return n,[c for _,c in out],F,dict(ink=int(mark.sum()),entries=len(r['E']),orn=len(r['O']))
def frame_edge(n):
    """Pixels between the page's edge and its printed frame, on the side the column is on."""
    a=np.asarray(Image.open(D+f'{n:03}.png').convert('RGB')).astype(int); a=a if n%2==0 else a[:,::-1]
    inked=(np.abs(a-[255,255,215]).sum(2)>60)[20:940,90:130].mean(0)>.6; assert inked.any(),n; return 90+int(np.argmax(inked))
if __name__=='__main__':
    with Pool(4) as p: R=sorted(p.imap_unordered(cards,PAGES,8),key=lambda r:r[0])
    bad={n:F for n,_,F,_ in R if F}; todo={n:F for n,F in bad.items() if n not in REVIEWED}
    print(len(R),'pages,',sum(i['entries'] for *_,i in R),'entries,',sum(i['orn'] for *_,i in R),'ornaments and boxed notes,',sum(i['ink'] for *_,i in R),'inked pixels accounted for')
    print('passed every check:',len(R)-len(bad),' reviewed by eye:',len(bad)-len(todo),' unresolved:',len(todo)); print(dict(list(todo.items())[:60]))
    if todo: sys.exit(1)
    if '--check' in sys.argv: sys.exit()
    os.makedirs(D+'meanings',exist_ok=True); sizes={}
    for n,cs,_,_ in R:
        if not cs: continue
        a=np.full((sum(c.shape[0] for c in cs),max(c.shape[1] for c in cs),3),255,'uint8'); y=0
        for c in cs: a[y:y+c.shape[0],:c.shape[1]]=c; y+=c.shape[0]
        Image.fromarray(a).save(D+f'meanings/{n:03}.webp',lossless=True,quality=100,method=4); sizes[n]=[[c.shape[1],c.shape[0]] for c in cs]
    with Pool(4) as p: json.dump(p.map(frame_edge,PAGES,16),open(os.path.join(ROOT,'src','lib','pageFrames.json'),'w',newline='\n'),separators=(',',':'))
    json.dump(sizes,open(os.path.join(ROOT,'src','lib','meanings.json'),'w',newline='\n'),separators=(',',':'))
