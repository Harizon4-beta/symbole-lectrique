"""Controles du mod construit.  Usage : python3 verifier.py [dossier docs/script du LUADOC FS25]"""
import glob
import math
import os
import re
import struct
import sys
import xml.etree.ElementTree as ET
import zipfile
import numpy as np
import modele

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MOD = os.path.join(R, "FS25_HerseRotative6m")
bad = 0


def ok(c, t):
    global bad
    bad += not c
    print(("OK    " if c else "ECHEC ") + t)


i3d = ET.parse(os.path.join(MOD, "herseRotative6m.i3d")).getroot()
veh = ET.parse(os.path.join(MOD, "herseRotative6m.xml")).getroot()
desc = ET.parse(os.path.join(MOD, "modDesc.xml")).getroot()
fl = lambda s: [float(x) for x in s.split()]

# --- formes
shapes, e = {}, []
for s in i3d.find("Shapes"):
    P = np.array([fl(v.get("p")) for v in s.iter("v")])
    N = np.array([fl(v.get("n")) for v in s.iter("v")])
    T = np.array([[int(k) for k in t.get("vi").split()] for t in s.iter("t")])
    shapes[s.get("shapeId")] = P
    if int(s.find("Vertices").get("count")) != len(P) or int(s.find("Triangles").get("count")) != len(T) or T.max() >= len(P):
        e.append(s.get("name") + " compte")
    c = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    if (np.linalg.norm(c, axis=1) < 1e-9).any() or ((c * N[T[:, 0]]).sum(1) <= 0).any():
        e.append(s.get("name") + " normales")
    if sum(int(q.get("numIndices")) for q in s.iter("Subset")) != 3 * len(T):
        e.append(s.get("name") + " subsets")
ok(not e, f"{len(shapes)} formes : comptes, sens des faces, sous-ensembles {e}")

# --- noeuds
scene = i3d.find("Scene")


def resolve(p):
    root, rest = p.split(">")
    n = list(scene)[int(root)]
    for k in [k for k in rest.split("|") if k]:
        n = list(n)[int(k)]
    return n


maps = {m.get("id"): m.get("node") for m in veh.find("i3dMappings")}
ok(all(resolve(v).get("name") == k for k, v in maps.items()), f"{len(maps)} i3dMappings pointent sur le bon noeud")
names = {n.get("name") for n in scene.iter()}
refs = {t for el in veh.iter() if el.tag != "i3dMapping" for k, v in el.attrib.items() if re.search("node$|nodes$|repr$|point$|frame$", k, re.I) for t in v.split()}
ok(refs <= set(maps), f"{len(refs)} noeuds cites dans le XML sont declares {refs - set(maps)}")
nshape = sum(1 for n in scene.iter("Shape") if len(n.get("materialIds").split(",")) != len(list(i3d.find(f"Shapes/*[@shapeId='{n.get('shapeId')}']").iter("Subset"))))
ok(nshape == 0, "un materiau par sous-ensemble")


# --- cinematique
def rot(r):
    x, y, z = np.radians(r)
    X = np.array([[1, 0, 0], [0, math.cos(x), -math.sin(x)], [0, math.sin(x), math.cos(x)]])
    Y = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    Z = np.array([[math.cos(z), -math.sin(z), 0], [math.sin(z), math.cos(z), 0], [0, 0, 1]])
    return Z @ Y @ X


def monde(pose, trans={}):
    out = {}

    def go(n, M, t):
        nm = n.get("name")
        t2 = M @ np.array(trans.get(nm, fl(n.get("translation", "0 0 0")))) + t
        M2 = M @ rot(pose.get(nm, fl(n.get("rotation", "0 0 0"))))
        out[nm] = (M2, t2, shapes[n.get("shapeId")] @ M2.T + t2 if n.get("shapeId") and not n.get("nonRenderable") else None)
        for k in n:
            go(k, M2, t2)
    for c in scene:
        go(c, np.eye(3), np.zeros(3))
    return out


pli = lambda a: {"aileGauche_component2": (0, 0, a), "aileDroite_component3": (0, 0, -a)}
dep, rep = monde({}), monde(pli(90))
aile = lambda w: np.vstack([v[2] for k, v in w.items() if v[2] is not None and re.search("aileVis|rotor|rouleau", k)])
A, B = aile(dep), aile(rep)
ok(5.95 <= np.ptp(A[:, 0]) <= 6.1, f"largeur depliee {np.ptp(A[:, 0]):.2f} m")
ok(np.ptp(B[:, 0]) <= 3.12, f"largeur repliee {np.ptp(B[:, 0]):.2f} m, hauteur au sol {B[:, 1].max():.2f} m, garde sous les ailes {B[:, 1].min():.2f} m")
roul = np.vstack([v[2] for k, v in dep.items() if v[2] is not None and "rouleau" in k])
ok(abs(roul[:, 1].min()) < .01, f"rouleau pose au sol ({roul[:, 1].min():.3f} m), pointes des dents {A[:, 1].min():.3f} m")
for a, y in ((modele.ANG_BAS, modele.Y_BAS), (modele.ANG_HAUT, modele.Y_HAUT)):
    w = monde({"relevageBras": (a, 0, 0), "relevageCrochets": (-a, 0, 0)})
    h, d = w["attacherJointBack"], np.linalg.norm(w["relevageBrasHaut"][1] - w["relevageBrasHautRef"][1])
    ok(abs(h[1][1] - y) < .002 and np.allclose(h[0][:, 0], [0, 0, -1], atol=1e-3) and abs(d - modele.BRAS) < .002,
       f"relevage a {a:.1f} deg : crochets a {h[1][1]:.2f} m, axe de l'attelage vers l'arriere, bras haut {d:.2f} m")
ok(np.allclose(dep["attacherJoint"][0][:, 0], [0, 0, -1], atol=1e-6), "attelage avant oriente vers l'arriere")
ok(np.allclose(dep["ptoInput"][0][:, 2], [0, 0, 1]), "prise de force orientee vers le tracteur")


CUBE = .02


def cle(p):
    q = np.round(p / CUBE).astype(np.int64) + 500
    return q[:, 0] * 10 ** 6 + q[:, 1] * 1000 + q[:, 2]


# --- jeu entre les ailes et le reste (triangles echantillonnes)
def nuage(w, motif, ecart=.012):
    pts = []
    for n in scene.iter("Shape"):
        nm = n.get("name")
        if n.get("nonRenderable") or not re.search(motif, nm):
            continue
        s = i3d.find(f"Shapes/*[@shapeId='{n.get('shapeId')}']")
        T, V = np.array([[int(k) for k in t.get("vi").split()] for t in s.iter("t")]), w[nm][2]
        for a, b, c in V[T]:
            k = int(max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / ecart) + 1
            u, v = np.meshgrid(np.arange(k + 1) / k, np.arange(k + 1) / k)
            m = u + v <= 1 + 1e-9
            pts.append(a + (b - a) * u[m][:, None] + (c - a) * v[m][:, None])
    return np.unique(cle(np.vstack(pts)))


def contact(p, q):
    """Cubes de 2 cm occupes par les deux parties, hors zone des charnieres."""
    c = np.intersect1d(p, q)
    v = np.stack([c // 10 ** 6 - 500, c // 1000 % 1000 - 500, c % 1000 - 500], 1) * CUBE
    return v[np.hypot(np.abs(v[:, 0]) - modele.HX, v[:, 1] - modele.HY) > .20].round(2).tolist()


fixe = "chassis|bequille"
leve = {"relevageBras": (modele.ANG_HAUT, 0, 0), "relevageCrochets": (-modele.ANG_HAUT, 0, 0)}
haut_x = lambda a: {"relevageBrasHaut": (0, 180, 0), "relevageBrasHautVis": (-a, 180, 0)}
bas = {"relevageBras": (modele.ANG_BAS, 0, 0), "relevageCrochets": (-modele.ANG_BAS, 0, 0)}
ux, uy = modele.BEQ_AR
rentre = {"bequillesAvant": (0, modele.REMONTE, 0), "bequilleArGauche": (-ux, uy, 0), "bequilleArDroite": (ux, uy, 0)}
for nom, pose, tr in (("travail, relevage baisse", {**bas, **haut_x(modele.ANG_BAS)}, rentre), ("travail, relevage leve", {**leve, **haut_x(modele.ANG_HAUT)}, rentre),
                      ("replie, bequilles sorties", {**pli(90), **leve, **haut_x(modele.ANG_HAUT)}, {}), ("replie, relevage baisse", {**pli(90), **bas, **haut_x(modele.ANG_BAS)}, rentre),
                      ("a mi-repliage", {**pli(45), **leve, **haut_x(modele.ANG_HAUT)}, rentre), ("repliage 20 deg", {**pli(20), **leve, **haut_x(modele.ANG_HAUT)}, rentre)):
    w = monde(pose, tr)
    c = contact(nuage(w, "aileVis|rouleau"), nuage(w, fixe + "|relevage"))
    ok(len(c) == 0, f"pas de contact ailes/chassis : {nom} ({len(c)} points {sorted(c)[:4]})")

# --- fichiers et textes
fichiers = [desc.findtext("iconFilename"), veh.findtext("storeData/image"), veh.findtext("base/filename")] + [f.get("filename") for f in i3d.find("Files")] + [s.get("xmlFilename") for s in desc.find("storeItems")]
loc = [f for f in fichiers if not f.startswith("$")]
ok(all(os.path.exists(os.path.join(MOD, f)) for f in loc), f"fichiers du mod presents : {', '.join(loc)}")
for f in glob.glob(MOD + "/**/*.dds", recursive=True):
    b = open(f, "rb").read()
    h, wd, n = struct.unpack_from("<I", b, 12)[0], struct.unpack_from("<I", b, 16)[0], struct.unpack_from("<I", b, 28)[0]
    t = sum(max(1, (wd >> i) + 3 >> 2) * max(1, (h >> i) + 3 >> 2) * 16 for i in range(n))
    ok(b[84:88] == b"DXT5" and len(b) == 128 + t, f"{os.path.basename(f)} : DXT5 {wd}x{h}, {n} niveaux")
keys = {t.get("name") for t in desc.find("l10n")}
used = set(re.findall(r"\$l10n_(herse_\w+)", ET.tostring(veh, "unicode")))
ok(used == keys and all(t.findtext(l) for t in desc.find("l10n") for l in ("en", "de", "fr")), f"{len(used)} textes traduits en/de/fr")
ok(veh.get("type") in [t.get("name") for t in desc.find("vehicleTypes")], "type de vehicule declare")
z = zipfile.ZipFile(os.path.join(R, "FS25_HerseRotative6m.zip"))
ok("modDesc.xml" in z.namelist() and z.testzip() is None, f"zip sain, modDesc.xml a la racine ({len(z.namelist())} fichiers)")

# --- noms d'elements et d'attributs contre la source Lua publiee du jeu
if len(sys.argv) > 1:
    src = "\n".join(open(f, encoding="utf-8", errors="ignore").read() for f in glob.glob(sys.argv[1] + "/**/*.md", recursive=True))
    inconnus = set()
    for el in veh.iter():
        if el.tag in ("vehicle", "i3dMappings", "i3dMapping"):  # lus par le moteur I3DUtil
            continue
        if not re.search(rf'["\.]{el.tag}\b', src):
            inconnus.add("<" + el.tag + ">")
        for k in el.attrib:
            if not re.search(rf'#{k}\b', src):
                inconnus.add(f"{el.tag}#{k}")
    ok(not inconnus, f"balises et attributs connus du jeu {inconnus or ''}")
    for s in desc.iter("specialization"):
        n = s.get("name")
        ok(os.path.exists(f"{sys.argv[1]}/Specializations/{n[0].upper() + n[1:]}.md") or n == "aiImplement", f"specialisation {n}") if not os.path.exists(f"{sys.argv[1]}/Specializations/{n[0].upper() + n[1:]}.md") else None
print("\nRESULTAT :", "tout est bon" if not bad else f"{bad} echec(s)")
sys.exit(bool(bad))
