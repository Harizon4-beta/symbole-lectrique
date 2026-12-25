"""Relit le 3MF livré tel quel et contrôle son contenu, sans utiliser les objets en mémoire"""
import zipfile,re,sys,json,numpy as np,trimesh,xml.etree.ElementTree as ET
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
for n in z.namelist():
    if n.endswith((".model",".config",".rels",".xml")) and not n.endswith("project_settings.config"): ET.fromstring(z.read(n))
c=json.loads(z.read("Metadata/project_settings.config")); print(c["printer_settings_id"],"|",c["print_settings_id"],"|",c["filament_settings_id"],"| parois",c["wall_loops"],"| rempl.",c["sparse_infill_density"],"| supports",c["enable_support"])
m=z.read("3D/3dmodel.model").decode(); ob=dict(re.findall(r'<object id="(\d+)".*?p:path="(.*?)"',m,re.S)); it=re.findall(r'<item objectid="(\d+)".*?transform="(.*?)"',m)
cfg=ET.fromstring(z.read("Metadata/model_settings.config")); names={o.get("id"):o.find("metadata[@key='name']").get("value") for o in cfg.findall("object")}
pl=[[i.find("metadata[@key='object_id']").get("value") for i in p.findall("model_instance")] for p in cfg.findall("plate")]; T={a:np.array(b.split(),float).reshape(4,3) for a,b in it}
tot=0
for k,ids in enumerate(pl):
    for i in ids:
        x=z.read(ob[i][1:]).decode(); v=np.array(re.findall(r'x="(.*?)" y="(.*?)" z="(.*?)"',x),float); f=np.array(re.findall(r'v1="(\d+)" v2="(\d+)" v3="(\d+)"',x),int)
        t=trimesh.Trimesh(v,f,process=False); w=v@T[i][:3]+T[i][3]; w[:,0]-=k*307.2
        ok=t.is_watertight and t.is_winding_consistent and t.volume>0 and len(t.split(only_watertight=False))==1 and abs(w[:,2].min())<1e-4 and w[:,:2].min()>5 and w[:,:2].max()<251
        tot+=1
        if not ok: print("PROBLEME",names[i],t.is_watertight,t.volume,w.min(0),w.max(0))
        assert ok
print(tot,"objets étanches, posés sur la plaque, dans les limites ; plateaux :",[len(p) for p in pl])
