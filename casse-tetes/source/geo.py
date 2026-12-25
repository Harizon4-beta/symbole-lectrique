"""Géométrie des 5 casse-têtes (mm). Source unique : tout le reste (3MF, STL, guide, contrôles) part d'ici."""
import numpy as np, itertools, math, random
import manifold3d as m3
from manifold3d import Manifold, CrossSection
M=Manifold
def hull_pts(p): return M.hull_points(np.asarray(p,dtype=np.float64))
def octa_box(lo,hi,c):
    """boîte aux arêtes chanfreinées c×45° ; lo/hi = dimensions finales"""
    lo=np.array(lo,float);hi=np.array(hi,float);P=[]
    for s in itertools.product((0,1),repeat=3):
        for a in range(3):
            q=[ (hi[k] if s[k] else lo[k]) if k==a else (hi[k]-c if s[k] else lo[k]+c) for k in range(3)]; P.append(q)
    return hull_pts(P)
def voxel_solid(cells,u,gap,c):
    """union de voxels, faces en retrait de `gap`, arêtes sortantes chanfreinées ; exact, sans facettes parasites"""
    S=set(map(tuple,cells)); out=[]
    mx=[max(v[k] for v in S) for k in range(3)]; mn=[min(v[k] for v in S) for k in range(3)]
    boxes=set()
    for v in S:                               # toutes les boîtes maximales issues de v
        for e in itertools.product(*[range(1,mx[k]-v[k]+2) for k in range(3)]):
            B=list(itertools.product(*[range(v[k],v[k]+e[k]) for k in range(3)]))
            if all(b in S for b in B): boxes.add((v,e))
    def inside(a,b): return a!=b and all(b[0][k]<=a[0][k] and a[0][k]+a[1][k]<=b[0][k]+b[1][k] for k in range(3))
    boxes=[b for b in boxes if not any(inside(b,o) for o in boxes)]
    for v,e in boxes:
        lo=[v[k]*u+gap for k in range(3)];hi=[(v[k]+e[k])*u-gap for k in range(3)]
        out.append(octa_box(lo,hi,c))
    return M.batch_boolean(out,m3.OpType.Add)
# ---------- orientation d'impression d'une pièce en voxels ----------
ROT=[]
for p in itertools.permutations(range(3)):
    for s in itertools.product((1,-1),repeat=3):
        R=np.zeros((3,3),int)
        for i in range(3):R[i,p[i]]=s[i]
        if round(np.linalg.det(R))==1: ROT.append(R)
def overhang_free(c):
    S=set(map(tuple,c)); z0=min(v[2] for v in S)
    return all(v[2]==z0 or (v[0],v[1],v[2]-1) in S for v in S)
def best_rot(cells,prefer_long_x=True):
    best=None
    for R in ROT:
        c=(R@np.array(cells).T).T
        if not overhang_free(c):continue
        base=sum(1 for v in c if v[2]==c[:,2].min()); h=np.ptp(c[:,2])+1; w=np.ptp(c[:,0])+1; d=np.ptp(c[:,1])+1
        k=(-base,h,-w if prefer_long_x else w,tuple(R.flatten()))
        if best is None or k<best[0]:best=(k,R)
    assert best,"pièce non imprimable sans support"
    return best[1]
def T(R=np.eye(3),t=(0,0,0)): return np.hstack([np.asarray(R,float),np.array(t,float).reshape(3,1)])
def onbed(m):
    b=m.bounding_box(); return (-(b[0]+b[3])/2,-(b[1]+b[4])/2,-b[2])
# ---------- 1. L'Impossible ----------
def impossible():
    a=44.;H=44.;zi=18.;hr=9.;s0=a/(2*math.sqrt(2));wn=4.6;t=math.tan(math.radians(20));cl=0.25
    L=100
    def rails(o):   # o = jeu normal ajouté tout autour
        dn=o/math.cos(math.radians(20)); wb=wn-1.0*t+dn; wt=wn+(hr+o)*t+dn
        poly=[[-wb,-1.0],[wb,-1.0],[wt,hr+o],[-wt,hr+o]]
        r=[]
        for s in (-s0,s0):
            cs=CrossSection([[[p[0]+s,p[1]] for p in poly]])
            m=M.extrude(cs,L)                          # section (s,z) extrudée
            # (s,z,e) -> repère monde : s=(x-y)/√2 , e=(x+y)/√2
            q=1/math.sqrt(2)
            R=np.array([[q,0,q],[-q,0,q],[0,1,0]])
            if np.linalg.det(R)<0: R=np.array([[q,0,-q],[-q,0,-q],[0,1,0]])
            m=m.translate((0,0,-L/2)).transform(T(R,(0,0,zi)))
            r.append(m)
        return r[0]+r[1]
    cube=octa_box([-a/2,-a/2,0],[a/2,a/2,H],1.2)
    big=200
    low=cube^M.cube((big,big,zi),True).translate((0,0,zi/2))
    bas=low+(cube^rails(0.))
    haut=(cube^M.cube((big,big,H),True).translate((0,0,zi+cl+H/2)))-rails(cl)
    dl,du,rh,rp,Lp=8.,16.,3.7,3.2,14.
    def cyl(r,z0,z1,c=0.):
        return M.cylinder(z1-z0,r,r,48).translate((0,0,z0)) if not c else hull_pts([[rr*math.cos(x),rr*math.sin(x),zz] for zz,rr in ((z0,r-c),(z0+c,r),(z1-c,r),(z1,r-c)) for x in np.linspace(0,2*math.pi,48,endpoint=False)])
    fun=lambda z,s: M.cylinder(0.8,rh+(0.8 if s>0 else 0),rh+(0 if s>0 else 0.8),48).translate((0,0,z))
    bas=bas-cyl(rh,zi-dl,zi+1)-fun(zi-0.8,-1)
    haut=haut-cyl(rh,zi,zi+cl+du)-fun(zi+cl,1)
    gou=cyl(rp,zi-dl,zi-dl+Lp,0.6)
    return dict(bas=bas,haut=haut,goupille=gou),dict(zi=zi,dl=dl,du=du,Lp=Lp,H=H,a=a,cl=cl)
# ---------- 2. Le Cube ----------
CUBE=[0x0d03000,0x6024000,0x12c8000,0x0010192,0x0000c24,0x0000249]
CUBE_U,CUBE_G,CUBE_C=16.,0.15,0.9
def cube_cells(): return [[(i//9,i//3%3,i%3) for i in range(27) if m>>i&1] for m in CUBE]
# ---------- 5. Le Noeud ----------
BURR=[0xf711df,0xfaa2af,0xff4c5f,0xfafcaf,0xf5135f,0xfb11ff]
BURR_U,BURR_G,BURR_C=10.,0.15,0.8
def burr_cells():
    out=[]
    for k,sh in enumerate(BURR):
        ax=k//2;s=k%2;B=(ax+1)%3;C=(ax+2)%3;c=[]
        for i in range(24):
            if sh>>i&1:
                r=[0,0,0];r[ax]=i>>2;r[B]=2+(i>>1&1);r[C]=(3 if s else 1)+(i&1);c.append(tuple(r))
        out.append(c)
    return out
# ---------- 4. Le Plateau ----------
TRAY=[(0,0,16,6),(16,0,10,12),(0,6,10,8),(10,6,6,6),(10,12,16,5),(0,14,5,12),(5,14,5,8),(10,17,10,5),(20,17,6,9),(5,22,15,4)]
TU,TN,TG,TH=4.,26,0.15,8.
def tray_pieces(): return [octa_box([x*TU+TG,y*TU+TG,0],[(x+w)*TU-TG,(y+h)*TU-TG,TH],0.8) for x,y,w,h in TRAY]
def tray_box():
    I=TN*TU+0.4;wall=3.6;fl=2.0;O=I+2*wall;Ht=fl+TH
    def rr(s,r,z0,z1,c0=0,c1=0):
        P=[]
        for z,d in ((z0,c0),(z0+c0,0),(z1-c1,0),(z1,c1)):
            for sx,sy,a0 in ((1,1,0),(-1,1,90),(-1,-1,180),(1,-1,270)):
                for a in np.linspace(a0,a0+90,9):
                    P.append([sx*(s/2-r)+(r-d)*math.cos(math.radians(a)),sy*(s/2-r)+(r-d)*math.sin(math.radians(a)),z])
        return hull_pts(P)
    b=rr(O,5.0,0,Ht,0.8,0.8)
    cav=M.cube((I,I,TH+5),True).translate((0,0,fl+(TH+5)/2))
    # évasement d'entrée
    e=hull_pts([[sx*(I/2+d),sy*(I/2+d),z] for z,d in ((Ht-0.8,0),(Ht+0.2,1.0)) for sx in (1,-1) for sy in (1,-1)])
    b=b-cav-e
    for x,y in ((-26,-26),(26,26)): b=b-M.cylinder(10,10,10,64).translate((x,y,-1))   # trous pour pousser les pièces
    return b.translate((TN*TU/2,TN*TU/2,-fl)),dict(I=I,O=O,Ht=Ht,fl=fl)
# ---------- 3. Le Cylindre ----------
RI,DEP,G1=20.,2.2,1.35          # rayon du tube, profondeur et demi-fond de rainure
NC,NR,PZ=13,7,9.                # colonnes, rangées, pas vertical
ZF,Z0=11.,5.2                   # hauteur du socle, premier rang au-dessus
TOP=ZF+Z0+(NR-1)*PZ+5.2
RC=15.4                         # rayon du compartiment
CLR=0.30; RS=RI+CLR             # alésage du fourreau
TIPR,TIPW=RI-DEP+0.35,1.20      # ergot
def maze(seed):
    r=random.Random(seed);N={(c,k):set() for c in range(NC) for k in range(NR)}
    st=[(0,0)];seen={(0,0)}
    while st:
        c,k=st[-1];o=[((c+1)%NC,k),((c-1)%NC,k),(c,k+1),(c,k-1)];o=[q for q in o if q in N and q not in seen]
        if not o:st.pop() if r.random()<.75 or len(st)<3 else st.insert(0,st.pop());continue
        q=r.choice(o);N[(c,k)].add(q);N[q].add((c,k));seen.add(q);st.append(q)
    D={(0,0):None};Q=[(0,0)]
    for q in Q:
        for w in N[q]:
            if w not in D:D[w]=q;Q.append(w)
    best=None
    for c in range(NC):
        p=[(c,NR-1)]
        while D[p[-1]]:p.append(D[p[-1]])
        if sum(1 for q in p if q[1]==NR-1)>4:continue
        turns=sum(1 for a,b,d in zip(p,p[1:],p[2:]) if (a[0]==b[0])!=(b[0]==d[0]))
        downs=sum(1 for a,b in zip(p[::-1],p[::-1][1:]) if b[1]<a[1])
        k=(len(p)+turns+4*downs)
        if best is None or k>best[0]:best=(k,p[::-1],turns,downs)
    return best and (best[0],N,best[1],best[2],best[3])
def best_maze():
    b=None
    for s in range(400):
        m=maze(s)
        if m and 34<=len(m[2])<=46 and (b is None or m[0]>b[1][0]):b=(s,m)
    return b
def frus(th,z,extra=1.2,n=16,r0=None,w0=None,r1=None):
    """cône tronqué radial (fraise de la rainure) ; élargi à 45° vers l'extérieur"""
    r0=RI-DEP if r0 is None else r0;w0=G1 if w0 is None else w0;r1=RI+extra if r1 is None else r1
    P=[]
    e=np.array([math.cos(th),math.sin(th),0]);f=np.array([-math.sin(th),math.cos(th),0]);k=np.array([0,0,1.])
    for r,w in ((r0,w0),(r1,w0+r1-r0)):
        for a in np.linspace(0,2*math.pi,n,endpoint=False)+math.pi/n: P.append(e*r+f*w*math.cos(a)/math.cos(math.pi/n)+k*(z+w*math.sin(a)/math.cos(math.pi/n)))
    return np.array(P)
def cell_pos(c,k): return 2*math.pi*c/NC, ZF+Z0+k*PZ
def flutes(z,phase=0.,shrink=0.):
    t=np.linspace(0,2*math.pi,288,endpoint=False);tw=math.radians(30)*z/78
    r=24.7+0.75*np.cos(12*(t))-shrink
    return np.c_[r*np.cos(t+tw+phase),r*np.sin(t+tw+phase),np.full_like(t,z)]
def loft(zs,sh):
    n=288;V=np.vstack([flutes(z,0,s) for z,s in zip(zs,sh)]);F=[]
    for i in range(len(zs)-1):
        a=np.arange(n);b=(a+1)%n
        F+= [np.c_[i*n+a,i*n+b,(i+1)*n+b],np.c_[i*n+a,(i+1)*n+b,(i+1)*n+a]]
    k=len(V);V=np.vstack([V,[0,0,zs[0]],[0,0,zs[-1]]]);a=np.arange(n);b=(a+1)%n
    F+=[np.c_[b,a,np.full(n,k)],np.c_[(len(zs)-1)*n+a,(len(zs)-1)*n+b,np.full(n,k+1)]]
    m=M(m3.Mesh(vert_properties=V.astype(np.float32),tri_verts=np.vstack(F).astype(np.uint32)));assert m.status()==m3.Error.NoError,m.status();return m
ZT=TOP+0.6+2.4                  # dessus du fourreau
def cylindre():
    seed,(sc,N,path,turns,downs)=best_maze()
    seg=160
    ch=0.9
    base=loft([0,ch]+list(np.linspace(ch,ZF-0.6,6))[1:]+[ZF],[ch]+[0]*6+[0.6])
    tube=M.cylinder(TOP-0.8-ZF+1,RI,RI,seg).translate((0,0,ZF-1))+M.cylinder(0.8,RI,RI-0.8,seg).translate((0,0,TOP-0.8))
    inner=base+tube
    cut=[]
    for q,ws in N.items():
        t,z=cell_pos(*q)
        for w in ws:
            t2,z2=cell_pos(*w)
            if w[0]==q[0]:
                if z2>z: cut.append(hull_pts(np.vstack([frus(t,z),frus(t2,z2)])))
            elif (q[0]+1)%NC==w[0]:
                ts=np.linspace(t,t+2*math.pi/NC,7)
                for a,b in zip(ts,ts[1:]):cut.append(hull_pts(np.vstack([frus(a,z),frus(b,z)])))
    t,z=cell_pos(*path[-1]);cut.append(hull_pts(np.vstack([frus(t,z),frus(t,TOP+6)])))
    inner=inner-M.batch_boolean(cut,m3.OpType.Add)
    cav=M.cylinder(TOP,RC,RC,96).translate((0,0,2.4))
    inner=inner-cav-M.cylinder(1.0,RC,RC+1.0,96).translate((0,0,TOP-1.0+1e-3))
    zb=ZF+0.3                                     # bouche du fourreau (0,3 au-dessus du socle)
    zs=[zb,zb+0.6]+list(np.linspace(zb+0.6,ZT-ch,28))[1:]+[ZT]
    sl=loft(zs,[0.6]+[0]*28+[ch])
    bore=M.cylinder(ZT-2.4-(zb-1),RS,RS,seg).translate((0,0,zb-1))
    sl=sl-bore-M.cylinder(0.8,RS+0.8,RS,seg).translate((0,0,zb-1e-3))
    t,z=cell_pos(0,0)
    bump=hull_pts(frus(t,z,n=32,r0=TIPR,w0=TIPW,r1=RS+1.0))
    sl=sl+bump
    for r,gaps in ((6.5,(40,)),(11.5,(160,280)),(16.5,(75,215,330))):      # motif gravé sur le dessus (0,4 mm)
        for j,g in enumerate(gaps):
            a0=g+18;a1=(gaps[(j+1)%len(gaps)]-18-a0)%360 or 324
            t=np.linspace(math.radians(a0),math.radians(a0+a1),40)
            pts=np.r_[np.c_[(r+.7)*np.cos(t),(r+.7)*np.sin(t)],np.c_[(r-.7)*np.cos(t[::-1]),(r-.7)*np.sin(t[::-1])]]
            sl=sl-M.extrude(CrossSection([pts]),2).translate((0,0,ZT-0.4))
    return dict(interieur=inner,fourreau=sl),dict(seed=seed,N=N,path=path,turns=turns,downs=downs,zb=zb)
def all_parts():
    """liste (casse-tête, nom, solide assemblé, rotation d'impression)"""
    X180=np.diag([1,-1,-1]); I=np.eye(3)
    P=[]
    d,mi=impossible(); P+= [("impossible","bas",d["bas"],I),("impossible","haut",d["haut"],X180),("impossible","goupille",d["goupille"],I)]
    for i,c in enumerate(cube_cells()): P.append(("cube",f"piece_{i+1}",voxel_solid(c,CUBE_U,CUBE_G,CUBE_C),best_rot(c)))
    d,mc=cylindre(); P+=[("cylindre","interieur",d["interieur"],I),("cylindre","fourreau",d["fourreau"],X180)]
    b,mt=tray_box(); P.append(("plateau","cadre",b,I))
    for i,p in enumerate(tray_pieces()):P.append(("plateau",f"piece_{i+1}",p,I))
    for i,c in enumerate(burr_cells()):P.append(("noeud",f"barre_{i+1}",voxel_solid(c,BURR_U,BURR_G,BURR_C),best_rot(c)))
    return P,dict(impossible=mi,cylindre=mc,plateau=mt)
if __name__=="__main__":
    P,meta=all_parts()
    for z,n,m,R in P:
        q=m.transform(T(R));b=q.bounding_box();print(f"{z:11s}{n:10s} statut {m.status().name} morceaux {len(m.decompose())} genre {m.genus()} vol {m.volume()/1000:7.2f} cm3  imprimé {b[3]-b[0]:.1f}x{b[4]-b[1]:.1f}x{b[5]-b[2]:.1f} tri {m.num_tri()}")
    c=meta["cylindre"];print("labyrinthe",c["seed"],"longueur",len(c["path"]),"virages",c["turns"],"descentes",c["downs"],c["path"])
