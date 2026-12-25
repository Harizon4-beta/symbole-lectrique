"""Écrit le projet 3MF Bambu Studio (2 plateaux), les STL séparés et un STL par plateau"""
import json,os,zipfile,uuid,sys,struct,itertools
import numpy as np
from geo import *
from presets import project
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=sys.argv[1]
BBL=os.environ["BBL"]  # dossier resources/profiles/BBL du dépôt bambulab/BambuStudio
NAMES={"impossible":"Impossible","cube":"Cube","cylindre":"Cylindre","plateau":"Plateau","noeud":"Noeud"}
NUM={"impossible":1,"cube":2,"cylindre":3,"plateau":4,"noeud":5}
P,meta=all_parts(); part={}
for z,n,m,R in P:
    q=m.transform(T(R)); q=q.translate(onbed(q)); part[(z,n)]=q
def lay(rows,cx=128,cy=128,gapy=10):
    """rows : liste de (gap, [(clé, quart de tour)])  -> positions, de l'arrière vers l'avant"""
    H=[max(dim(k,r)[1] for k,r in it) for g,it in rows]; y=cy+(sum(H)+gapy*(len(rows)-1))/2; out=[]
    for (g,it),h in zip(rows,H):
        w=sum(dim(k,r)[0] for k,r in it)+g*(len(it)-1); x=cx-w/2
        for k,r in it: d=dim(k,r); out.append((k,r,x+d[0]/2,y-h/2)); x+=d[0]+g
        y-=h+gapy
    return out
def dim(k,r):
    b=part[k].bounding_box(); w,d=b[3]-b[0],b[4]-b[1]; return (d,w) if r else (w,d)
c=lambda i:("cube",f"piece_{i}"); r=lambda i:("plateau",f"piece_{i}"); b=lambda i:("noeud",f"barre_{i}")
G=("impossible","goupille")
P1=lay([(10,[(("cylindre","interieur"),0),(("cylindre","fourreau"),0),(("impossible","bas"),0),(("impossible","haut"),0)]),
        (10,[(c(1),0),(c(2),0),(c(3),0),(c(4),0)]),(14,[(c(5),0),(c(6),0),(G,0),(G,0)])],gapy=12)
P2=[(("plateau","cadre"),0,66.,185.-4)]
x0=66+56+8
for i in range(4): P2.append((b(i+1),0,x0+30,181+56-10-i*28))
for i in range(2): P2.append((b(i+5),1,x0+60+8+10+i*28,181+56-30))
P2+=lay([(8,[(r(2),0),(r(6),0),(r(9),0),(r(3),0),(r(7),0),(r(4),0)]),(8,[(r(1),0),(r(5),0),(r(8),0)]),(8,[(r(10),0)])],cy=115-51,gapy=8)
PL=[("Plateau 1 - Intermediaire",P1),("Plateau 2 - Eleve",P2)]
def placed(k,rot,x,y):
    m=part[k]; m=m.rotate((0,0,90)) if rot else m; return m.translate((x,y,0))
# contrôle du placement
for nm,L in PL:
    bb=[placed(*q).bounding_box() for q in L]; g=1e9
    for A,B in itertools.combinations(bb,2): g=min(g,max(max(A[k]-B[k+3],B[k]-A[k+3]) for k in (0,1)))
    lo=[min(q[k] for q in bb) for k in (0,1)];hi=[max(q[k+3] for q in bb) for k in (0,1)]
    ex=min(max(q[0]-18,q[1]-28) for q in bb)
    print(f"{nm}: {len(L)} objets, x {lo[0]:.1f}..{hi[0]:.1f}, y {lo[1]:.1f}..{hi[1]:.1f}, écart mini {g:.1f} mm, zone interdite à {ex:.1f} mm")
    assert g>=7 and min(lo)>=8 and max(hi)<=248 and ex>5
def mesh(m):
    q=m.to_mesh(); v=np.round(np.asarray(q.vert_properties,dtype=np.float64)[:,:3],5); f=np.asarray(q.tri_verts)
    # refusion des sommets identiques + suppression des triangles dégénérés, puis contrôle d'étanchéité
    u,inv=np.unique(v,axis=0,return_inverse=True); f=inv.reshape(-1)[f]; f=f[(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2])]
    e=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]); s=set(map(tuple,e)); assert len(s)==len(e) and all((y,x) in s for x,y in s),"maillage non étanche"
    return u,f
def stl(path,items):
    T_=np.vstack([v[f] for v,f in items]).astype(np.float32); n=np.cross(T_[:,1]-T_[:,0],T_[:,2]-T_[:,0]); n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
    a=np.zeros(len(T_),dtype=[("n","<3f4"),("v","<9f4"),("a","<u2")]); a["n"]=n;a["v"]=T_.reshape(-1,9)
    open(path,"wb").write(b"casse-tete".ljust(80,b" ")+struct.pack("<I",len(T_))+a.tobytes())
os.makedirs(OUT+"/STL",exist_ok=True); M_={}
for k,m in part.items():
    M_[k]=mesh(m); stl(f"{OUT}/STL/{NUM[k[0]]}_{NAMES[k[0]]}_{k[1]}"+("_x2" if k==G else "")+".stl",[M_[k]])
# ---- 3MF ----
over={"wall_loops":"3","brim_type":"no_brim"}
cfg,diff=project(BBL,"Bambu Lab P1S 0.4 nozzle","0.20mm Standard @BBL X1C","Generic PLA",over,"#1F8A8C")
VER="02.00.00.00"; cfg["version"]=VER
json.dump(cfg,open(HERE+"/project_settings.json","w"),indent=1)
def uid(a,s): return f"{a:08x}-{s}"
objs=[];subs=[];ms=[];items=[];plates=[];asm=[];iid=0;oid=0
cnt={}
for pi,(nm,L) in enumerate(PL):
    ins=[]
    for k,rot,x,y in L:
        oid+=1; key=2*oid; sub=2*oid-1; v,f=M_[k]; cnt[k]=cnt.get(k,0)+1
        name=f"{NUM[k[0]]} {NAMES[k[0]]} - {k[1].replace('_',' ')}"+(f" ({cnt[k]})" if k==G else "")
        path=f"/3D/Objects/object_{oid}.model"
        subs.append((path,f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n  <object id="{sub}" p:UUID="{uid(oid*65536,"81cb-4c03-9d28-80fed5dfa1dc")}" type="model">\n   <mesh>\n    <vertices>\n'+"".join(f'     <vertex x="{a:.5f}" y="{b_:.5f}" z="{c_:.5f}"/>\n' for a,b_,c_ in v)+'    </vertices>\n    <triangles>\n'+"".join(f'     <triangle v1="{a}" v2="{b_}" v3="{c_}"/>\n' for a,b_,c_ in f)+'    </triangles>\n   </mesh>\n  </object>\n </resources>\n <build/>\n</model>\n'))
        objs.append(f'  <object id="{key}" p:UUID="{uid(oid,"61cb-4c03-9d28-80fed5dfa1dc")}" type="model">\n   <components>\n    <component p:path="{path}" objectid="{sub}" p:UUID="{uid(oid*65536,"b206-40ff-9872-83e8017abed1")}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n   </components>\n  </object>\n')
        R="0 1 0 -1 0 0 0 0 1" if rot else "1 0 0 0 1 0 0 0 1"; X=x+pi*256*1.2
        items.append(f'  <item objectid="{key}" p:UUID="{uid(key,"b1ec-4553-aec9-835e5b724bb4")}" transform="{R} {X:.4f} {y:.4f} 0" printable="1"/>\n')
        ex='    <metadata key="brim_type" value="outer_only"/>\n    <metadata key="brim_width" value="3"/>\n' if k==G else ""
        ms.append(f'  <object id="{key}">\n    <metadata key="name" value="{name}"/>\n    <metadata key="extruder" value="1"/>\n{ex}    <part id="{sub}" subtype="normal_part">\n      <metadata key="name" value="{name}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <mesh_stat edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n  </object>\n')
        ins.append(f'    <model_instance>\n      <metadata key="object_id" value="{key}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="{100+oid}"/>\n    </model_instance>\n')
        asm.append(f'   <assemble_item object_id="{key}" instance_id="0" transform="{R} {X:.4f} {y:.4f} 0" offset="0 0 0" />\n')
    plates.append(f'  <plate>\n    <metadata key="plater_id" value="{pi+1}"/>\n    <metadata key="plater_name" value="{nm}"/>\n    <metadata key="locked" value="false"/>\n    <metadata key="thumbnail_file" value="Metadata/plate_{pi+1}.png"/>\n{"".join(ins)}  </plate>\n')
main=f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">\n <metadata name="Application">BambuStudio-{VER}</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <metadata name="Title">5 casse-tetes</metadata>\n <resources>\n{"".join(objs)} </resources>\n <build p:UUID="2c7c17d8-22b5-4d84-8835-1976022ea369">\n{"".join(items)} </build>\n</model>\n'
rel=lambda L:'<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'+"".join(f' <Relationship Target="{t}" Id="{i}" Type="{y}"/>\n' for t,i,y in L)+'</Relationships>\n'
MT="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel";TH_="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"
f3=f"{OUT}/5_casse-tetes_P1S.3mf"
thumbs=[HERE+f"/plate_{i+1}.png" for i in range(2)]; has=all(map(os.path.exists,thumbs))
with zipfile.ZipFile(f3,"w",zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="gcode" ContentType="text/x.gcode"/>\n</Types>\n')
    z.writestr("_rels/.rels",rel([("/3D/3dmodel.model","rel-1",MT)]+([("/Metadata/plate_1.png","rel-2",TH_)] if has else [])))
    z.writestr("3D/3dmodel.model",main); z.writestr("3D/_rels/3dmodel.model.rels",rel([(p,f"rel-{i+1}",MT) for i,(p,_) in enumerate(subs)]))
    for p_,s in subs: z.writestr(p_[1:],s)
    z.writestr("Metadata/project_settings.config",json.dumps(cfg,indent=4,ensure_ascii=False))
    z.writestr("Metadata/model_settings.config",'<?xml version="1.0" encoding="UTF-8"?>\n<config>\n'+"".join(ms)+"".join(plates)+"  <assemble>\n"+"".join(asm)+"  </assemble>\n</config>\n")
    if has:
        for i,t in enumerate(thumbs): z.write(t,f"Metadata/plate_{i+1}.png")
for i,(nm,L) in enumerate(PL): stl(f"{OUT}/STL/plateau_complet_{i+1}.stl",[mesh(placed(*q)) for q in L])
import pickle; pickle.dump([(nm,[(k,rot,x,y) for k,rot,x,y in L]) for nm,L in PL],open(HERE+"/layout.pkl","wb"))
print("écrit",f3,os.path.getsize(f3)//1024,"Ko ; réglages modifiés :",diff)
