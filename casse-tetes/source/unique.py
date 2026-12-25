"""Recomptage indépendant (autre langage, autre algorithme) du nombre de solutions des pièces finales"""
import itertools,numpy as np,json,subprocess
from geo import *
def orients(c):
    s=set()
    for R in ROT:
        q=(R@np.array(c).T).T;q=q-q.min(0);s.add(tuple(sorted(map(tuple,q.tolist()))))
    return s
# Cube : couverture exacte
def cube():
    pl=[]
    for c in cube_cells():
        L=set()
        for o in orients(c):
            m=np.max(o,0)
            for t in itertools.product(*[range(3-m[k]) for k in range(3)]): L.add(sum(1<<((v[0]+t[0])*9+(v[1]+t[1])*3+v[2]+t[2]) for v in o))
        pl.append(sorted(L))
    n=0
    def rec(u,left):
        nonlocal n
        if not left: n+=1;return
        i=next(i for i in range(27) if not u>>i&1)
        for p in left:
            for m in pl[p]:
                if m>>i&1 and not m&u: rec(u|m,[q for q in left if q!=p])
    rec(0,[0,1,2,3,4,5]); return n/24
def tray():
    N=TN;R=[(w,h) for _,_,w,h in TRAY];n=0;full=(1<<N)-1
    def rec(rows,left):
        nonlocal n
        if not left: n+=1;return
        y=next(i for i in range(N) if rows[i]!=full);x=(~rows[y]&-(~rows[y]));x=x.bit_length()-1
        for p in left:
            for w,h in {R[p],R[p][::-1]}:
                if x+w>N or y+h>N: continue
                m=((1<<w)-1)<<x
                if any(rows[y+j]&m for j in range(h)): continue
                r=rows[:]; 
                for j in range(h): r[y+j]|=m
                # élagage : trou à droite trop étroit
                rec(r,[q for q in left if q!=p])
    rec([0]*N,list(range(10))); return n/8
def burr():
    B=burr_cells();slots=[]
    for k in range(6):
        ax=k//2;b=(ax+1)%3;c=(ax+2)%3;lo=[0,0,0];lo[b]=2;lo[c]=3 if k%2 else 1;slots.append((ax,tuple(lo)))
    pl=[[[] for _ in range(6)] for _ in range(6)]; vid=lambda v:v[0]*36+v[1]*6+v[2]
    core=[None]*6
    for p in range(6):
        for o in orients_all(B[p]):
            ext=np.max(o,0)+1;ax=int(np.argmax(ext))
            for k,(a,lo) in enumerate(slots):
                if a==ax: pl[p][k].append((sum(1<<vid([v[i]+lo[i] for i in range(3)]) for v in o),tuple(tuple(v[i]+lo[i] for i in range(3)) for v in o)))
    for p in range(6):
        for k in range(6): pl[p][k]=list(dict(pl[p][k]).items())
    asm=[]
    def rec(p,u,us,cur):
        if p==6: asm.append(cur);return
        for k in range(6):
            if us>>k&1 or (p==0 and k): continue
            for m,c in pl[p][k]:
                if not m&u: rec(p+1,u|m,us|1<<k,cur+[c])
    rec(0,0,0,[]); ok=0
    for a in asm:
        s="6\n"+"\n".join(f"{len(c)} "+" ".join(f"{v[0]} {v[1]} {v[2]}" for v in c) for c in a)
        ok+=json.loads(subprocess.run(["./steps"],input=s,capture_output=True,text=True).stdout)["ok"]
    return len(asm)/2,ok/2
def orients_all(c):
    # une barre garde son encombrement 6x2x2 même entaillée : normaliser par la boîte de la barre, pas par les cellules
    out=set();A=np.array(c);mn=A.min(0);ext=A.max(0)-mn
    k=int(np.argmax(ext));lo=np.array([0 if i==k else mn[i] for i in range(3)]);size=np.array([6 if i==k else 2 for i in range(3)])
    assert (A.max(0)-A.min(0)+1==size).all()
    for R in ROT:
        q=(R@(A-lo).T).T;q=q-q.min(0);out.add(tuple(map(tuple,sorted(q.tolist()))))
    return out
print("cube    : solutions =",cube()); print("noeud   : assemblages théoriques, solutions démontables =",burr()); print("plateau : solutions =",tray())
