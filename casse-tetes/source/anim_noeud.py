"""Chronologie de l'animation du Nœud, calculée depuis les vraies pièces, puis contrôlée image par image (chevauchements)."""
import json,sys,itertools,numpy as np,math
from geo import *
P,_=all_parts(); S={};RP={}
for z,n,m,R in P:
    if z=="noeud": i=int(n[-1]); S[i]=m; RP[i]=np.array(R)[:3,:3].round().astype(int)
U=BURR_U; CEN={}; M0={}
for i,m in S.items():
    b=np.array(m.bounding_box()); CEN[i]=(b[:3]+b[3:])/2; M0[i]=m.translate(tuple(-CEN[i]))
def rot(ax,deg):
    a=math.radians(deg);c,s=round(math.cos(a)),round(math.sin(a)); return np.array({"x":[[1,0,0],[0,c,-s],[0,s,c]],"y":[[c,0,s],[0,1,0],[-s,0,c]],"z":[[c,-s,0],[s,c,0],[0,0,1]]}[ax])
# --- rotations élémentaires : à plat (R) -> tourner sur la table (z) -> basculer (x ou y) -> place finale (I)
def plan(i):
    best=None
    for y0 in (0,180):
        F=rot("z",y0)@RP[i]                       # pose à plat, longueur suivant x
        for y in (0,90,-90,180):
            for ax,t in (("x",0),("x",90),("x",-90),("y",90),("y",-90),("x",180)):
                if (rot(ax,t)@rot("z",y)@F==np.eye(3,dtype=int)).all():
                    k=(abs(y)+1.0*abs(t),y0)
                    if best is None or k<best[0]: best=(k,F,y,ax,t)
    return best[1:]
PLAN={i:plan(i) for i in S}
for i,(F,y,ax,t) in PLAN.items(): print("barre",i,"tour à plat",y,"° puis bascule",ax,t,"°")
def q_of(ax,deg):
    a=math.radians(deg)/2; v={"x":(1,0,0),"y":(0,1,0),"z":(0,0,1)}[ax]; return [v[0]*math.sin(a),v[1]*math.sin(a),v[2]*math.sin(a),math.cos(a)]
def qm(a,b):
    x1,y1,z1,w1=a;x2,y2,z2,w2=b
    return [w1*x2+x1*w2+y1*z2-z1*y2,w1*y2-x1*z2+y1*w2+z1*x2,w1*z2+x1*y2-y1*x2+z1*w2,w1*w2-x1*x2-y1*y2-z1*z2]
def q_mat(q):
    x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
# --- états décalés de la fin du montage, calculés à rebours depuis le Nœud fermé
moves=json.load(open("moves.json")); st=[{i:np.zeros(3) for i in S}]
for ids,v in reversed(moves):
    p={i:x.copy() for i,x in st[0].items()}
    for i in ids: p[i]-=np.array(v)
    st.insert(0,p)
Z3=np.zeros(3); OUT=[]
A=lambda i,off=Z3:(CEN[i]+off,[0,0,0,1.])
def flat(i,xy):
    F=PLAN[i][0]; q=min(([a,b,c,d] for a in (0,1,-1,.5,-.5,.5**.5,-.5**.5) for b in (0,1,.5,-.5,.5**.5,-.5**.5) for c in (0,1,.5,-.5,.5**.5,-.5**.5) for d in (0,1,.5,.5**.5) if abs(a*a+b*b+c*c+d*d-1)<1e-9),key=lambda q:abs(q_mat(q)-F).sum()); assert abs(q_mat(q)-F).sum()<1e-6
    return (np.array([xy[0],xy[1],U-BURR_G]),q)
class Step:
    def __init__(s,show,hi=()): s.pose=dict(show); s.keys=[(0.,{i:p for i,p in show.items()})]; s.t=0.; s.hi=[]; s.arrows=[]; s.first=dict(show)
    def wait(s,d): s.t+=d; s.keys.append((s.t,dict(s.pose))); return s
    def go(s,d,new,hi=(),arrow=None):
        if arrow is not None: s.arrows.append([round(max(s.t-.75,0),3),round(s.t+d,3),list(hi),list(map(float,arrow))])
        s.hi.append([round(max(s.t-.75,0),3),round(s.t+d,3),list(hi)])
        s.pose.update(new); s.t+=d; s.keys.append((s.t,dict(s.pose))); return s
    def slide(s,ids,v,d=None):
        v=np.array(v,float); d=d or (0.9+np.linalg.norm(v)/70); return s.go(d,{i:(s.pose[i][0]+v,s.pose[i][1]) for i in ids},ids,v)
    def settle(s,i,target):      # soulever, tourner à plat, basculer, puis se placer devant l'entrée
        F,y,ax,t=PLAN[i]; p,q=s.pose[i]; h=np.array([p[0],p[1],38.])
        s.go(.45,{i:(h,q)},[i])
        if y: q=qm(q_of("z",y),q); s.go(.9,{i:(h,q)},[i]); s.wait(.15)
        if t: 
            for part in ([t] if abs(t)<180 else [t/2,t/2]): q=qm(q_of(ax,part),q); s.go(.9 if abs(t)<180 else .6,{i:(h,q)},[i])
            s.wait(.15)
        assert abs(q_mat(q)-np.eye(3)).sum()<1e-6
        s.go(.8,{i:(np.array(target,float),q)},[i]); return s
u=U; base=st[0]                                   # état juste avant les 6 derniers mouvements
g1={i:base[i].copy() for i in (1,2,3,5)}; g1[1]=g1[1]-np.array([u,0,0]); assert all((g1[i]==g1[2]).all() for i in g1)
b0=g1[2]
steps=[]
# 0 repérage
grid={1:(-38,62),2:(38,62),3:(-38,20),4:(38,20),5:(-38,-22),6:(38,-22)}
steps.append(Step({i:flat(i,xy) for i,xy in grid.items()}).wait(4))
D=62
# 1 : barre 1 dans la barre 5
s=Step({5:flat(5,(CEN[5][0]-10,CEN[5][1]-32)),1:flat(1,(CEN[1][0]+10,CEN[1][1]+72))}).wait(.8)
s.settle(5,CEN[5]+b0); s.wait(.2); s.settle(1,CEN[1]+b0+[0,D,0]); s.wait(.8); s.slide([1],(0,-D,0)); s.wait(1.2); steps.append(s)
# 2 : barre 2 sur la barre 3
s=Step({3:flat(3,(CEN[3][0],CEN[3][1]-38)),2:flat(2,(CEN[2][0]+10,CEN[2][1]+72))}).wait(.8)
s.settle(3,CEN[3]+b0); s.wait(.2); s.settle(2,CEN[2]+b0+[0,D,0]); s.wait(.8); s.slide([2],(0,-D,0)); s.wait(1.2); steps.append(s)
# 3 : paire 1-5 dans la paire 2-3
s=Step({**{i:A(i,b0) for i in (2,3)},**{i:A(i,b0+np.array([D,0,0])) for i in (1,5)}}).wait(1.2); s.slide([1,5],(-D,0,0)); s.wait(1.4); steps.append(s)
# 4 : barre 4 dans la barre 6
b4=base[4]; g=b4                                    # la paire 4-6 alignée
s=Step({6:flat(6,(CEN[6][0]-10,CEN[6][1]-2)),4:flat(4,(CEN[4][0]+72,CEN[4][1]+2))}).wait(.8)
s.settle(6,CEN[6]+g); s.wait(.2); s.settle(4,CEN[4]+g+[D,0,0]); s.wait(.8); s.slide([4],(-D,0,0)); s.wait(1.2); steps.append(s)
# 5 : décaler la barre 1
s=Step({i:A(i,g1[i]) for i in g1}).wait(1.2); s.slide([1],(u,0,0),1.2); s.wait(1.4); assert all(np.allclose(s.pose[i][0],CEN[i]+base[i]) for i in g1); steps.append(s)
# 6 : décaler la barre 6 (+y puis +x)
E_=np.array([0,70.,0]); d6=base[6]-base[4]; print("décalage barre 6 / barre 4 :",d6)
s=Step({i:A(i,g+E_) for i in (4,6)}).wait(1.2); s.slide([6],(0,d6[1],0),1.2); s.wait(.9); s.slide([6],(d6[0],0,0),1.2); s.wait(1.4); steps.append(s)
# 7 : pousser la paire 4-6
s=Step({**{i:A(i,base[i]) for i in g1},**{i:A(i,base[i]+E_) for i in (4,6)}}).wait(1.2); s.slide([4,6],-E_); s.wait(1.5); steps.append(s)
# 8..13
cur=base
for k,(ids,v) in enumerate(moves):
    s=Step({i:A(i,st[k][i]) for i in S}).wait(1.2); s.slide(ids,v,1.2); s.wait(1.4); steps.append(s)
    assert all(np.allclose(s.pose[i][0],CEN[i]+st[k+1][i]) for i in S)
steps.append(Step({i:A(i) for i in S}).wait(6))
# ---------- contrôle : mêmes interpolations que la page ----------
def ease(x): return x*x*(3-2*x)
def slerp(a,b,x):
    a,b=np.array(a,float),np.array(b,float); d=a@b
    if d<0:b=-b;d=-d
    if d>.99999: q=a+(b-a)*x
    else: t=math.acos(d); q=(math.sin((1-x)*t)*a+math.sin(x*t)*b)/math.sin(t)
    return q/np.linalg.norm(q)
def at(s,t):
    for (t0,a),(t1,b) in zip(s.keys,s.keys[1:]):
        if t<=t1+1e-9:
            x=ease((t-t0)/(t1-t0)); return {i:(a[i][0]+(b[i][0]-a[i][0])*x,slerp(a[i][1],b[i][1],x)) for i in a}
def body(i,p): return M0[i].transform(T(q_mat(p[1]),p[0]))
bad=0;nc=0;low=0
for n,s in enumerate(steps):
    w=0;wt=0
    for t in np.arange(0,s.t+1e-9,1/30):
        B={i:body(i,p) for i,p in at(s,t).items()}; bb={i:np.array(b.bounding_box()) for i,b in B.items()}
        low=min(low,min(b[2] for b in bb.values()))
        for i,j in itertools.combinations(B,2):
            if (bb[i][:3]<bb[j][3:]).all() and (bb[j][:3]<bb[i][3:]).all():
                nc+=1; v=(B[i]^B[j]).volume()
                if v>w: w,wt,pair=v,t,(i,j)
    if w>1e-6: bad+=1; print("ETAPE",n,"chevauchement",round(w,2),"mm3 à",round(wt,2),"s",pair)
print("contrôles",nc,"étapes en défaut",bad,"point le plus bas",round(low,2))
# butées : jusqu'où la pièce irait-elle au-delà du mouvement ?
def stop(ids,v,pos):
    n=np.array(v,float)/np.linalg.norm(v)
    for e in np.arange(0.05,12,.05):
        for i in ids:
            for j in pos:
                if j not in ids and (S[i].translate(tuple(pos[i]+n*e))^S[j].translate(tuple(pos[j]))).volume()>1e-6: return round(e,2)
    return None
print("butée 1 dans 5",stop([1],(0,-1,0),{1:b0,5:b0}),"| 2 sur 3",stop([2],(0,-1,0),{2:b0,3:b0}),"| 15 dans 23",stop([1,5],(-1,0,0),{i:b0 for i in (1,2,3,5)}),"| 4 dans 6",stop([4],(-1,0,0),{4:b0,6:b0}))
print("décaler 1",stop([1],(1,0,0),base and {i:base[i] for i in (1,2,3,5)}),"| 6 +y",stop([6],(0,1,0),{4:g,6:g+[0,10,0]}),"| 6 +x",stop([6],(1,0,0),{4:base[4],6:base[6]}),"| pousser 46",stop([4,6],(0,-1,0),base))
for k,(ids,v) in enumerate(moves): print("mouvement",k+2,ids,v,"butée après",stop(ids,v,st[k+1]))
# ---------- export ----------
mesh={}
for i,m in M0.items():
    q=m.to_mesh(); mesh[i]=dict(v=[round(float(x),2) for x in np.asarray(q.vert_properties)[:,:3].reshape(-1)],f=[int(x) for x in np.asarray(q.tri_verts).reshape(-1)])
r=lambda p:[round(float(x),3) for x in p[0]]+[round(float(x),5) for x in p[1]]
data=dict(mesh=mesh,steps=[dict(d=round(s.t,3),k=[[round(t,3),{i:r(p) for i,p in a.items()}] for t,a in s.keys],hi=s.hi,ar=s.arrows) for s in steps])
plan_={}
for i in S:
    c=np.array(burr_cells()[i-1]); F=PLAN[i][0]; q=(F@c.T).T; q=q-q.min(0); h=np.zeros((2,6),int)
    for x,y,z in q: h[1-y,x]=max(h[1-y,x],z+1)
    plan_[i]=["".join(map(str,l)) for l in h.tolist()]
data["plan"]=plan_; print(plan_)
json.dump(data,open(sys.argv[1],"w"),separators=(",",":")); print("octets",len(json.dumps(data,separators=(",",":"))),"durées",[round(s.t,1) for s in steps])
