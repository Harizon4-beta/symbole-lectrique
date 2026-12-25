"""Aplati les profils officiels Bambu Studio (héritage + include) et fabrique project_settings.config"""
import json,os
def load(dirn,name):
    p=os.path.join(dirn,name+".json"); d=json.load(open(p,encoding="utf-8")); out={}
    if d.get("inherits"): out=load(dirn,d["inherits"])
    for inc in d.get("include",[]): out.update({k:v for k,v in load(dirn,inc).items() if k not in META})
    out.update({k:v for k,v in d.items() if k not in META}); return out
META={"type","name","inherits","from","instantiation","include","setting_id","description","filament_id","renamed_from","version","url","is_custom_defined"}
def project(BBL,machine,process,filament,over,color):
    m=load(BBL+"/machine",machine);p=load(BBL+"/process",process);f=load(BBL+"/filament",filament)
    fid=None;n=filament
    while fid is None and n: d=json.load(open(f"{BBL}/filament/{n}.json",encoding="utf-8"));fid=d.get("filament_id");n=d.get("inherits")
    diff=sorted(k for k,v in over.items() if p.get(k)!=v)
    c={};c.update(f);c.update(p);c.update(m);c.update(over)
    for k in ("compatible_printers","compatible_prints","compatible_printers_condition","compatible_prints_condition","upward_compatible_machine"):c.pop(k,None)
    c.update({"from":"project","name":"project_settings","printer_settings_id":machine,"print_settings_id":process,"filament_settings_id":[filament],"filament_ids":[fid or ""],
      "filament_colour":[color],"filament_colour_type":["1"],"inherits_group":["","",""],"different_settings_to_system":[";".join(diff),"",""],"print_compatible_printers":p.get("compatible_printers",[]),
      "curr_bed_type":"Textured PEI Plate","print_sequence":"by layer","flush_volumes_matrix":["0"],"flush_volumes_vector":["140","140"],"flush_multiplier":["1"]})
    return c,diff
