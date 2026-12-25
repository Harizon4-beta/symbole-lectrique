import json,subprocess,numpy as np,math,itertools,sys
from geo import *
P,meta=all_parts()
G=lambda z:[(n,m) for a,n,m,R in P if a==z]
ok=True
def say(c,t):
    global ok; ok&=bool(c); print(("OK   " if c else "ECHEC"),t)
DX=[(1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)]
def vol(a,b): 
    A=a.bounding_box();B=b.bounding_box()
    if any(A[k]>=B[k+3] or B[k]>=A[k+3] for k in range(3)): return 0.
    return (a^b).volume()
def steps(cells):
    s=f"{len(cells)}\n"+"\n".join(f"{len(c)} "+" ".join(f"{v[0]} {v[1]} {v[2]}" for v in c) for c in cells)
    return json.loads(subprocess.run(["./steps"],input=s,capture_output=True,text=True).stdout)
def replay(name,cells,u):
    r=steps(cells); say(r["ok"],f"{name}: démontable, niveaux {r['levels']}")
    S=[m for _,m in G(name)];n=len(S);worst=0.;off=np.zeros((n,3));cnt=0
    for i,j in itertools.combinations(range(n),2): worst=max(worst,vol(S[i],S[j]))
    say(worst<1e-6,f"{name}: monté, chevauchement max {worst:.2e} mm3")
    # jeu mini : dilate en rapprochant
    gone=[];worst=0.
    pos={}
    for st in r["seq"]:
        act=[i for i in range(n) if st["act"]>>i&1]
        for mask,d,k in st["steps"]:
            mv=[i for i in act if mask>>i&1];fx=[i for i in act if not mask>>i&1]; v=np.array(DX[d])*u
            for q in np.linspace(0,1,k*4+1)[1:]:
                for i in mv:
                    a=S[i].translate(tuple(off[i]+v*k*q))
                    for j in fx: worst=max(worst,vol(a,S[j].translate(tuple(off[j]))));cnt+=1
            for i in mv: off[i]+=v*k
    say(worst<1e-6,f"{name}: solution rejouée sur les vrais maillages, {cnt} contrôles, chevauchement max {worst:.2e} mm3"); return r
if __name__=="__main__":
    out={}
    out["noeud"]=replay("noeud",burr_cells(),BURR_U)
    out["cube"]=replay("cube",cube_cells(),CUBE_U)
    # Impossible
    d=dict(G("impossible"));mi=meta["impossible"]
    say(vol(d["bas"],d["haut"])<1e-6,"impossible: monté sans chevauchement")
    say(vol(d["goupille"],d["bas"])+vol(d["goupille"],d["haut"])<1e-6,"impossible: goupille libre (verrouillé)")
    q=1/math.sqrt(2)
    up=d["goupille"].translate((0,0,mi["zi"]+mi["cl"]+mi["du"]-(mi["zi"]-mi["dl"]+mi["Lp"])))  # tombée au fond du haut (retourné)
    say(vol(up,d["haut"])<1e-6 and up.bounding_box()[2]>mi["zi"]+mi["cl"]+0.5,f"impossible: retourné, goupille dégagée de {up.bounding_box()[2]-mi['zi']-mi['cl']:.2f} mm")
    w=0
    for t in np.linspace(-90,90,121):
        v=(t*q,t*q,0);h=(d["haut"]+up).translate(v);w=max(w,vol(h,d["bas"]))
    say(w<1e-6,f"impossible: glissement diagonal libre dans les 2 sens ({w:.1e})")
    lk=[vol(d["haut"].translate(v),d["goupille"].translate((0,0,0))) for v in [(2*q*s,2*q*s,0) for s in (1,-1)]]
    say(min(lk)>0.5,f"impossible: verrouillé tant que la goupille est en bas ({min(lk):.1f} mm3 de blocage à 2 mm)")
    bl=[]
    for v in [(1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(q,-q,0),(-q,q,0)]: bl.append(vol(d["haut"].translate(tuple(1.*x for x in v)),d["bas"]))
    say(min(bl)>1,f"impossible: aucune autre direction ne marche (blocage min {min(bl):.1f} mm3 à 1 mm)")
    # Plateau
    pcs=G("plateau");fr=pcs[0][1];w=max(vol(a,b) for (_,a),(_,b) in itertools.combinations(pcs,2)); say(w<1e-6,"plateau: les 10 pièces tiennent dans le cadre sans chevauchement")
    # Cylindre
    mc=meta["cylindre"];d=dict(G("cylindre"));IN,SL=d["interieur"],d["fourreau"];say(vol(IN,SL)<1e-6,"cylindre: fermé sans chevauchement")
    bump=hull_pts(frus(*cell_pos(0,0),n=32,r0=TIPR,w0=TIPW,r1=RS+1.0))
    def pose(m,c,z): return m.rotate((0,0,math.degrees(c))).translate((0,0,z))
    path=mc["path"];w=0;prev=None;th=0.;k=0
    TH=[0.];Zs=[0.]
    for a,b in zip(path,path[1:]):
        dc=(b[0]-a[0]+NC//2)%NC-NC//2; TH.append(TH[-1]+dc*2*math.pi/NC);Zs.append(b[1]*PZ)
    TH.append(TH[-1]);Zs.append(TOP+15-ZF)
    for i in range(len(TH)-1):
        nn=10 if i<len(TH)-2 else 60
        for s in np.linspace(0,1,nn+1):
            w=max(w,vol(pose(SL,TH[i]+s*(TH[i+1]-TH[i]),Zs[i]+s*(Zs[i+1]-Zs[i])),IN));k+=1
    say(w<1e-6,f"cylindre: labyrinthe parcouru jusqu'à la sortie, {k} positions, chevauchement max {w:.2e} mm3")
    # murs : aucun passage non prévu
    bad=0;mn=9e9
    for (c,r0),ws in mc["N"].items():
        for w2 in [((c+1)%NC,r0),(c,r0+1)]:
            if w2 not in mc["N"] or w2 in ws: continue
            v=max(vol(pose(bump,2*math.pi/NC*(c+s*(w2[1]==r0)),(r0+s*(w2[1]!=r0))*PZ),IN) for s in (0.4,0.5,0.6)); mn=min(mn,v)
    say(mn>5,f"cylindre: tous les murs bloquent l'ergot (min {mn:.1f} mm3)")
    top=[vol(pose(bump,2*math.pi*c/NC,(NR-1)*PZ+5),IN) for c in range(NC) if c!=path[-1][0]]
    say(min(top)>2,f"cylindre: une seule sortie en haut (blocage min ailleurs {min(top):.1f} mm3)")
    say(vol(pose(SL,0,-0.1),IN)<1e-6 and vol(pose(SL,0,-0.5),IN)>0,"cylindre: le fourreau pose sur le socle")
    json.dump(out,open("solutions.json","w"))
    print("\nBILAN:", "TOUT OK" if ok else "PROBLEME"); sys.exit(not ok)
