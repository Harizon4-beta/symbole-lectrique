"""Modele 3D de la herse rotative repliable 6 m et ecriture du fichier i3d."""
import math
from geometrie import Mesh

R, B, S, C, Y, D = "rouge", "noir", "acier", "chrome", "jaune", "decal"
MATS = [R, B, S, C, Y, D, "collision"]

HX, HY = 0.50, 0.95            # axe de repliage des ailes
AXE = 0.25                     # rayon du rouleau = hauteur de l'axe
ZR = -0.76                     # position du rouleau
PIV = (0.95, -0.45)            # pivot du relevage arriere (y, z)
BRAS = 1.10                    # longueur des bras du relevage
ROCK = 0.50                    # ecart bras du bas / bras du haut
Y_BAS, Y_HAUT = 0.55, 1.20     # hauteur des crochets baisse / leve
ANG_BAS = -math.degrees(math.asin((PIV[0] - Y_BAS) / BRAS))
ANG_HAUT = math.degrees(math.asin((Y_HAUT - PIV[0]) / BRAS))


def centre():
    m = Mesh()
    # caisson central ouvert autour du boitier
    m.box(R, -.40, .40, .70, .95, -.47, -.05, .02)
    for s in (-1, 1):
        a, b = sorted((s * .29, s * .40))
        m.box(R, a, b, .70, .93, -.05, .47, .015)
        # oreilles de charniere
        for z in (-.30, .27):
            m.plate_z(R, z, z + .03, [(s * .36, .72), (s * .54, .86), (s * .585, .95), (s * .54, 1.03), (s * .36, 1.03)][::s])
        m.cyl(S, (s * HX, HY, -.33), (s * HX, HY, .33), .028)
        # attelage avant : bras inferieurs, chapes, axes
        m.beam(R, (s * .345, .80, .42), (s * .43, .66, .92), .06, .16)
        for x in (.41, .54):
            m.plate_x(R, s * x - .012, s * x + .012, [(.54, .86), (.54, 1.0), (.66, 1.02), (.78, .92), (.78, .80)])
        m.cyl(S, (s * .39, .62, .95), (s * .57, .62, .95), .018)
        # tete d'attelage en A
        m.beam(R, (s * .37, .86, .44), (s * .07, 1.34, .76), .05, .12, (0, 0, 1))
        m.beam(R, (s * .07, 1.33, .74), (s * .30, 1.38, -.36), .05, .09)
        # tour arriere (porte le 3e point et le relevage)
        m.plate_x(R, s * .32 - .015, s * .32 + .015, [(.93, -.47), (1.50, -.50), (1.50, -.38), (.93, -.10)])
        # supports des verins de repliage
        for x in (.12, .22):
            m.plate_x(R, s * x - .01, s * x + .01, [(.93, -.24), (1.27, -.17), (1.32, -.12), (1.27, -.07), (.93, 0)])
        m.cyl(S, (s * .10, 1.25, -.12), (s * .24, 1.25, -.12), .02)
        # demi-arbre lateral jusqu'a l'articulation
        m.cyl(B, (s * .17, .95, .15), (s * .40, .95, .15), .055, .075)
        m.cyl(S, (s * .40, .95, .15), (s * .50, .95, .15), .032)
        # fourreaux des bequilles
        m.beam(R, (s * .30, .80, -.445), (s * .485, .45, -.445), .06, .07, (0, 0, 1))
        m.box(R, *sorted((s * .435, s * .505)), .36, .74, .695, .765)
        m.beam(R, (s * .40, .72, .60), (s * .47, .60, .73), .05, .08)
        # panneaux de signalisation arriere
        m.poly(D, [(s * .46 - .13, 1.12, -.515), (s * .46 - .13, 1.38, -.515), (s * .46 + .13, 1.38, -.515), (s * .46 + .13, 1.12, -.515)],
               [(.5, 0), (.5, .5), (1, .5), (1, 0)])
        m.plate_z(R, -.51, -.50, [(s * .46 - .135, 1.115), (s * .46 + .135, 1.115), (s * .46 + .135, 1.385), (s * .46 - .135, 1.385)])
    for x in (-.055, .055):
        m.plate_x(R, x - .012, x + .012, [(1.20, .66), (1.20, .80), (1.31, .86), (1.38, .82), (1.40, .68)])
    m.cyl(S, (-.09, 1.30, .80), (.09, 1.30, .80), .016)
    m.box(R, -.33, .33, 1.33, 1.42, -.47, -.38, .012)
    m.poly(D, [(.20, 1.34, -.4725), (-.20, 1.34, -.4725), (-.20, 1.41, -.4725), (.20, 1.41, -.4725)], TEXTE)
    # boitier central et entree de prise de force
    m.box(R, -.17, .17, .74, 1.08, .0, .42, .04)
    for i in range(6):
        m.box(R, -.13 + i * .048, -.115 + i * .048, 1.08, 1.115, .03, .39)
    m.cyl(R, (0, .90, .42), (0, .90, .50), .11, .095, 18)
    m.cyl(B, (0, .90, .50), (0, .90, .60), .10, .115, 18, caps=False)
    m.cyl(S, (0, .90, .48), (0, .90, .62), .022)
    # flexibles
    for i, x in enumerate((-.16, -.12, .12, .16)):
        pts = [(x, 1.05, .30), (x, 1.32, .34), (x * .8, 1.42, .55), (x * .6, 1.36, .84 + .02 * i)]
        for p, q in zip(pts, pts[1:]):
            m.cyl(B, p, q, .012, n=8)
        m.cyl(S, pts[-1], (x * .6, 1.30, .92 + .02 * i), .015, n=8)
    return m


def aile():
    """Aile gauche, coordonnees machine depliee."""
    m = Mesh()
    # caisson des rotors + capot
    m.box(R, .012, 2.96, .42, .60, -.24, .24, .03)
    m.box(R, .012, 2.96, .60, .625, -.20, .20)
    m.box(R, .62, 2.94, .625, .74, -.235, -.13, .012)
    for x in [.25 * i + .125 for i in range(12)]:
        m.cyl(R, (x, .40, 0), (x, .43, 0), .095, .11)
        if .45 < x and not .80 < x < 1.25:
            m.cyl(R, (x, .625, .03), (x, .64, .03), .06, n=12)
    for x in (.02, .74, 1.47, 2.2, 2.93):
        m.box(R, x - .008, x + .012, .44, .66, .24, .262)
    # barre avant + deflecteurs lateraux
    m.box(R, .02, 2.98, .30, .42, .262, .29)
    m.plate_x(R, 2.965, 2.985, [(.64, -.30), (.64, .22), (.54, .30), (.30, .30), (.30, -.30)])
    m.plate_x(R, 2.995, 3.01, [(.52, -.24), (.52, .30), (.44, .38), (.08, .38), (.04, .30), (.04, -.24)])
    for y, z in ((.46, -.12), (.46, .16)):
        m.cyl(S, (3.0, y, z), (3.022, y, z), .016, n=8)
    # charniere
    for z in (-.255, .235):
        m.plate_z(R, z, z + .022, [(.43, .60), (.90, .60), (.62, .97), (.52, 1.02), (.45, .97)])
    # boitier d'aile a ailettes
    m.box(R, .82, 1.16, .60, 1.02, -.02, .32, .04)
    for i in range(7):
        m.box(R, .85 + i * .045, .862 + i * .045, 1.02, 1.05, .01, .29)
    m.cyl(R, (.82, .95, .15), (.76, .95, .15), .085, .07)
    # cardan lateral : cloches noires, tube jaune
    m.cyl(S, (.50, .95, .15), (.57, .95, .15), .032)
    m.cyl(B, (.55, .95, .15), (.61, .95, .15), .062, .045)
    m.cyl(Y, (.61, .95, .15), (.71, .95, .15), .040)
    m.cyl(B, (.71, .95, .15), (.77, .95, .15), .045, .068)
    # chape du verin de repliage
    for z in (-.16, -.09):
        m.plate_z(R, z, z + .014, [(.94, .72), (1.20, .72), (1.09, .84), (1.01, .84)])
    m.cyl(S, (1.05, .80, -.17), (1.05, .80, -.07), .018)
    # planche niveleuse
    m.box(R, .03, 2.96, .14, .31, -.345, -.325)
    for x in (.62, 1.5, 2.4):
        m.beam(R, (x, .56, -.23), (x, .24, -.32), .05, .02, (0, 0, 1))
        m.cyl(S, (x + .06, .60, -.26), (x + .06, .28, -.33), .010, n=8)
    # bras et cadre du rouleau
    for x in (.70, 2.80):
        m.beam(R, (x, .665, -.20), (x, .60, -1.02), .06, .09)
        m.plate_x(R, x - .045, x - .033, [(.58, -.34), (.72, -.34), (.72, -.12), (.58, -.12)])
        m.plate_x(R, x + .033, x + .045, [(.58, -.34), (.72, -.34), (.72, -.12), (.58, -.12)])
        m.cyl(S, (x - .06, .66, -.18), (x + .06, .66, -.18), .02, n=10)
    m.box(R, .03, 2.965, .515, .605, -1.09, -1.00, .012)
    for x in (.026, 2.955):
        m.plate_x(R, x - .008, x + .008, [(.60, -1.09), (.60, -.96), (.36, -.66), (.16, -.68), (.16, -.84)])
        m.cyl(S, (x - .02, AXE, ZR), (x + .02, AXE, ZR), .05, n=12)
    # decrottoirs, avec leurs brides
    for i in range(23):
        x = .06 + .125 * (i + .5)
        m.beam(R, (x, .54, -1.10), (x, .225, -.990), .045, .010, (0, 0, 1))
        m.beam(S, (x, .235, -.993), (x, .20, -.955), .055, .008, (0, 0, 1))
        m.box(S, x - .032, x - .025, .505, .615, -1.105, -.99)
        m.box(S, x + .025, x + .032, .505, .615, -1.105, -.99)
    # autocollant entre deux nervures
    m.poly(D, [(1.53, .455, .2425), (2.13, .455, .2425), (2.13, .57, .2425), (1.53, .57, .2425)], TEXTE)
    return m


def symetrique(m):
    """Aile droite ; les textes des autocollants restent lisibles."""
    o = m.mirrored()
    if D in o.parts:
        p = o.parts[D]
        for q in range(0, len(p["uv"]), 4):
            us = [p["uv"][q + i][0] for i in range(4)]
            p["uv"][q:q + 4] = [(max(us) + min(us) - u, v) for u, v in p["uv"][q:q + 4]]
    return o


def rotor():
    m = Mesh()
    m.cyl(B, (0, .30, 0), (0, .405, 0), .07, .06, 12)
    m.box(B, -.155, .155, .255, .31, -.04, .04, .012)
    for s in (-1, 1):
        x = s * .135
        m.loft(S, [(x - .008, .30, -.032), (x + .008, .30, -.032), (x + .008, .30, .032), (x - .008, .30, .032)],
               [(x - .006, -.05, -.030), (x + .006, -.05, -.030), (x + .006, -.05, -.004), (x - .006, -.05, -.004)])
        m.cyl(S, (x, .245, 0), (x, .256, 0), .02, n=8)
    return m


def rouleau():
    """Demi-rouleau packer (1,46 m) centre sur son axe."""
    m = Mesh()
    L = 1.455
    m.cyl(B, (-L / 2, 0, 0), (L / 2, 0, 0), .185, n=22)
    m.cyl(S, (-.735, 0, 0), (.735, 0, 0), .03, n=10)
    for i in range(12):
        x = -L / 2 + .04 + i * .125
        dents = 14
        for k in range(dents):
            a = 2 * math.pi * (k + .5 * (i % 2)) / dents
            b, c = a + .02, a + .36
            pt = lambda ang, r: (r * math.cos(ang), r * math.sin(ang))
            poly = [pt(a - .04, .18), pt(b + .06, .25), pt(b + .14, .25), pt(c, .18)]
            m.plate_x(B, x - .009, x + .009, poly)
    return m


def bras_bas():
    m = Mesh()
    for s in (-1, 1):
        m.beam(R, (s * .40, 0, 0), (s * .44, 0, -BRAS + .02), .035, .10)
        m.cyl(S, (s * .37, 0, 0), (s * .435, 0, 0), .035)
    m.beam(R, (-.42, .0, -.42), (.42, .0, -.42), .07, .05)
    return m


def bras_haut():
    m = Mesh()
    for s in (-1, 1):
        m.beam(R, (s * .375, 0, .04), (s * .44, 0, -BRAS - .03), .05, .11)
        m.cyl(S, (s * .30, 0, 0), (s * .42, 0, 0), .03)
    m.beam(R, (-.41, 0, -.60), (.41, 0, -.60), .07, .07)
    return m


def crochets():
    """Bielles verticales + crochets d'attelage (origine = axe des crochets)."""
    m = Mesh()
    for s in (-1, 1):
        x = s * .4825
        for dx in (-.026, .026):
            m.beam(R, (x + dx, -.02, .015), (x + dx, ROCK + .03, .0), .014, .075, (0, 0, 1))
        m.cyl(S, (x - .05, ROCK, 0), (x + .05, ROCK, 0), .02, n=10)
        # crochet ouvert vers le haut
        m.plate_x(R, x - .018, x + .018, [(-.085, .05), (.03, .05), (.03, .03), (-.085, .03)])
        m.plate_x(R, x - .018, x + .018, [(-.085, .03), (-.032, .03), (-.032, .028), (-.085, .0)])
        m.plate_x(R, x - .018, x + .018, [(-.085, .01), (-.032, .028), (-.036, -.03), (-.085, -.05)])
        m.plate_x(R, x - .018, x + .018, [(-.085, -.05), (-.036, -.03), (-.04, -.08), (-.085, -.08)])
        m.plate_x(R, x - .018, x + .018, [(-.04, -.055), (.03, -.06), (.035, -.08), (-.04, -.08)])
    m.beam(R, (-.46, .22, .012), (.46, .22, .012), .045, .045)
    return m


def verin():
    m = Mesh()
    m.cyl(S, (-.03, 0, 0), (.03, 0, 0), .032, n=12)
    m.cyl(B, (0, 0, .02), (0, 0, .47), .036)
    m.cyl(S, (0, 0, .455), (0, 0, .475), .042)
    return m


def tige():
    """Tige : z=0 au point d'accrochage, vers l'arriere."""
    m = Mesh()
    m.cyl(C, (0, 0, -.52), (0, 0, -.02), .020)
    m.cyl(S, (-.03, 0, 0), (.03, 0, 0), .030, n=12)
    return m


UX, UY = .185 / math.hypot(.185, .35), .35 / math.hypot(.185, .35)
REMONTE = .26                  # course des bequilles
BEQ_AR = (REMONTE * UX, REMONTE * UY)


def bequille_ar(s):
    m = Mesh()
    fx = .485 + UX * (.45 - .075) / UY
    m.beam(S, (s * .32, .762, -.445), (s * fx, .075, -.445), .045, .05, (0, 0, 1))
    m.box(B, *sorted((s * fx - .09, s * fx + .09)), .06, .078, -.49, -.40)
    return m


def bequilles_av():
    m = Mesh()
    for s in (-1, 1):
        m.box(S, *sorted((s * .447, s * .493)), .075, .70, .707, .753)
        m.box(B, *sorted((s * .39, s * .55)), .06, .078, .65, .81)
    return m


def boite(*b):
    m = Mesh()
    m.box("collision", *b)
    return m


# ---------------------------------------------------------------- i3d
class I3D:
    def __init__(self, nom):
        self.nom, self.shapes, self.shape_ids, self.nid = nom, [], {}, 0
        self.map = {}

    def shape(self, name, mesh):
        if name not in self.shape_ids:
            self.shape_ids[name] = (len(self.shapes) + 1, [k for k in MATS if k in mesh.parts])
            self.shapes.append((name, mesh))
        return self.shape_ids[name]


def fmt(v):
    return " ".join(f"{x + 0:.5g}" for x in v)


class Node:
    def __init__(self, name, t=(0, 0, 0), r=(0, 0, 0), mesh=None, shape=None, col=None, vis=True, map_id=True):
        self.name, self.t, self.r, self.mesh, self.shape, self.col, self.vis, self.map_id = name, t, r, mesh, shape or name, col, vis, map_id
        self.kids = []

    def add(self, *k):
        self.kids += k
        return k[0]


TEXTE = [(0, .62), (1, .62), (1, 1), (0, 1)]      # zone du texte dans la texture
COL_DYN = 'collisionFilterGroup="0x10004" collisionFilterMask="0xfe3ffb83"'


def build():
    MC = "herse_main_component1"
    c1 = Node(MC, mesh=boite(-.40, .40, .70, 1.05, -.47, .47), col="root")
    c1.add(Node("colAttelage", mesh=boite(-.45, .45, .66, 1.36, .47, .90), col="child", map_id=False))
    for s, cote in ((1, "G"), (-1, "D")):
        c1.add(Node("colPiedAv" + cote, mesh=boite(*sorted((s * .38, s * .56)), .06, .66, .65, .81), col="child", map_id=False))
        c1.add(Node("colPiedAr" + cote, mesh=boite(*sorted((s * .55, s * .78)), .06, .20, -.49, -.40), col="child", map_id=False))
    vis1 = c1.add(Node("chassis", mesh=centre()))
    vis1.add(Node("bequillesAvant", mesh=bequilles_av()))
    vis1.add(Node("bequilleArGauche", mesh=bequille_ar(1)))
    vis1.add(Node("bequilleArDroite", mesh=bequille_ar(-1)))
    c1.add(Node("attacherJoint", (0, .62, .95), (0, 90, 0)))
    c1.add(Node("topReferenceNode", (0, 1.30, .80), (0, 90, 0)))
    c1.add(Node("ptoInput", (0, .90, .60)))
    c1.add(Node("aiMarkerLeft", (3, 0, .15)))
    c1.add(Node("aiMarkerRight", (-3, 0, .15)))
    c1.add(Node("aiMarkerBack", (3, 0, -.15)))
    # relevage arriere (option)
    rel = c1.add(Node("relevageArriere"))
    rot = rel.add(Node("relevageBras", (0, *PIV), mesh=bras_bas()))
    rot2 = rot.add(Node("relevageCrochets", (0, 0, -BRAS), mesh=crochets()))
    rot2.add(Node("attacherJointBack", (0, 0, 0), (0, 90, 0)))
    rot2.add(Node("relevageBrasHautRef", (0, ROCK, 0)))
    haut = rel.add(Node("relevageBrasHaut", (0, PIV[0] + ROCK, PIV[1]), (0, 180, 0)))
    haut.add(Node("relevageBrasHautVis", r=(0, 180, 0), mesh=bras_haut(), map_id=False))
    rel.add(Node("troisiemePoint", (0, 1.36, -.50)))
    comps = [c1]
    gauche, droite = aile(), symetrique(aile())
    for s, cote, n in ((1, "Gauche", 2), (-1, "Droite", 3)):
        j = c1.add(Node("charniere" + cote, (s * HX, HY, 0)))
        base = c1.add(Node("verinBase" + cote, (s * .17, 1.25, -.12), (0, s * 90, 0), map_id=False))
        v = base.add(Node("verin" + cote, r=(math.degrees(math.atan2(.45, .88)), 0, 0), mesh=verin(), shape="verin"))
        v.add(Node("tige" + cote, (0, 0, math.hypot(.45, .88)), mesh=tige(), shape="tige"))
        a = Node(f"aile{cote}_component{n}", (s * HX, HY, 0), mesh=boite(*sorted((s * (.02 - HX), s * (3.0 - HX))), .42 - HY, .74 - HY, -.24, .26), col="root")
        a.add(Node("colRouleau" + cote, mesh=boite(*sorted((s * (.03 - HX), s * (2.96 - HX))), .50 - HY, .61 - HY, -1.09, -.24), col="child", map_id=False))
        a.add(Node("aileVis" + cote, mesh=(gauche if s > 0 else droite).moved(-s * HX, -HY, 0)))
        a.add(Node("verinRef" + cote, (s * (1.05 - HX), .80 - HY, -.12)))
        a.add(Node("travail" + cote + "Debut", (s * (3 - HX), -HY, .15)))
        a.add(Node("travail" + cote + "Largeur", (-s * HX, -HY, .15)))
        a.add(Node("travail" + cote + "Hauteur", (s * (3 - HX), -HY, -.15)))
        a.add(Node("solRef" + cote, (s * (1.5 - HX), -HY, 0)))
        rs = a.add(Node("rotors" + cote, (-s * HX, -HY, 0), map_id=False))
        for i in range(12):
            rs.add(Node(f"rotor{cote}{i + 1:02d}", (s * (.125 + .25 * i), 0, 0), (0, 90 * (i % 2), 0), mesh=rotor(), shape="rotor"))
        for k in range(2):
            w = a.add(Node(f"roue{cote}{k + 1}", (s * (.765 + 1.465 * k - HX), AXE - HY, ZR)))
            w.add(Node(f"rouleau{cote}{k + 1}", mesh=rouleau(), shape="rouleau"))
        comps.append(a)
    return comps


TEX = [
    ("$data/shaders/vehicleShader.xml", 1), ("$data/shared/white_diffuse.dds", 2), ("$data/shared/default_normal.png", 3),
    ("$data/shared/default_vmask.dds", 4), ("$data/shared/detailLibrary/nonMetallic/metal/metalPainted_diffuse.png", 5),
    ("$data/shared/detailLibrary/nonMetallic/metal/metalPainted_specular.png", 6), ("$data/shared/detailLibrary/flat_normal.png", 7),
    ("$data/shared/detailLibrary/metallic/clear_diffuse.dds", 8), ("$data/shared/detailLibrary/metallic/clear_specular.dds", 9),
    ("textures/autocollants_diffuse.dds", 10)]
COULEUR = {R: "0.52 0.012 0.018", B: "0.018 0.018 0.02", S: "0.36 0.36 0.37", C: "0.75 0.75 0.77", Y: "0.80 0.42 0.02"}


def materiaux():
    o = []
    for i, k in enumerate(MATS, 1):
        if k == "collision":
            o.append(f'    <Material name="collision_mat" materialId="{i}" diffuseColor="1 0 1 1"/>')
            continue
        decal = k == D
        met = k in (S, C)
        o.append(f'    <Material name="{k}_mat" materialId="{i}" customShaderId="1"' + (' alphaBlending="true"' if decal else "") + ">")
        o.append(f'      <Texture fileId="{10 if decal else 2}"/>')
        o.append('      <Normalmap fileId="3"/>')
        o.append('      <Glossmap fileId="4"/>')
        o.append(f'      <Custommap name="detailDiffuse" fileId="{8 if met else 5}"/>')
        o.append('      <Custommap name="detailNormal" fileId="7"/>')
        o.append(f'      <Custommap name="detailSpecular" fileId="{9 if met else 6}"/>')
        if not decal:
            o.append(f'      <CustomParameter name="colorScale" value="{COULEUR[k]}"/>')
        o.append("    </Material>")
    return o


def ecrire(path):
    comps = build()
    doc = I3D("herseRotative6m")
    scene, nid = [], [0]

    def walk(n, d, path):
        nid[0] += 1
        at = f'name="{n.name}"'
        if any(n.t):
            at += f' translation="{fmt(n.t)}"'
        if any(n.r):
            at += f' rotation="{fmt(n.r)}"'
        if not n.vis:
            at += ' visibility="false"'
        tag = "TransformGroup"
        if n.mesh:
            tag = "Shape"
            sid, mats = doc.shape(n.shape, n.mesh)
            at += f' shapeId="{sid}"'
            if n.col == "root":
                at += f' dynamic="true" compound="true" {COL_DYN} linearDamping="0" angularDamping="0.01" solverIterationCount="20"'
            elif n.col == "child":
                at += f' compoundChild="true" {COL_DYN}'
            if n.col:
                at += ' nonRenderable="true"'
            else:
                at += ' castsShadows="true" receiveShadows="true"'
            at += ' clipDistance="300"' + f' nodeId="{nid[0]}" materialIds="{",".join(str(MATS.index(k) + 1) for k in mats)}"'
        else:
            at += f' nodeId="{nid[0]}"'
        if n.map_id:
            assert n.name not in doc.map, n.name
            doc.map[n.name] = path
        pad = "    " + "  " * d
        if n.kids:
            scene.append(f"{pad}<{tag} {at}>")
            for i, k in enumerate(n.kids):
                walk(k, d + 1, path + (str(i) if path.endswith(">") else f"|{i}"))
            scene.append(f"{pad}</{tag}>")
        else:
            scene.append(f"{pad}<{tag} {at}/>")
    for i, c in enumerate(comps):
        walk(c, 0, f"{i}>")

    out = ['<?xml version="1.0" encoding="iso-8859-1"?>',
           '<i3D name="herseRotative6m" version="1.6" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://i3d.giants.ch/schema/i3d-1.6.xsd">',
           "  <Asset>", "    <Export program=\"outils/modele.py\" version=\"1.0\"/>", "  </Asset>", "  <Files>"]
    out += [f'    <File fileId="{i}" filename="{f}"/>' for f, i in TEX]
    out += ["  </Files>", "  <Materials>", *materiaux(), "  </Materials>", "  <Shapes>"]
    stats = [0, 0]
    for i, (name, mesh) in enumerate(doc.shapes, 1):
        vs, ts, subs = [], [], []
        for k in [k for k in MATS if k in mesh.parts]:
            p, o = mesh.parts[k], len(vs)
            subs.append((o, len(p["v"]), 3 * len(ts), 3 * len(p["t"])))
            vs += list(zip(p["v"], p["n"], p["uv"]))
            ts += [(a + o, b + o, c + o) for a, b, c in p["t"]]
        stats[0] += len(vs)
        stats[1] += len(ts)
        P = [v[0] for v in vs]
        ctr = [(min(q[a] for q in P) + max(q[a] for q in P)) / 2 for a in range(3)]
        rad = max(math.dist(ctr, q) for q in P)
        out += [f'    <IndexedTriangleSet name="{name}" shapeId="{i}" bvCenter="{fmt(ctr)}" bvRadius="{rad:.5g}">',
                f'      <Vertices count="{len(vs)}" normal="true" uv0="true">']
        out += [f'        <v p="{fmt(p)}" n="{fmt(n)}" t0="{fmt(t)}"/>' for p, n, t in vs]
        out += ["      </Vertices>", f'      <Triangles count="{len(ts)}">']
        out += [f'        <t vi="{a} {b} {c}"/>' for a, b, c in ts]
        out += ["      </Triangles>", f'      <Subsets count="{len(subs)}">']
        out += [f'        <Subset firstVertex="{a}" numVertices="{b}" firstIndex="{c}" numIndices="{d}" uvDensity0="1"/>' for a, b, c, d in subs]
        out += ["      </Subsets>", "    </IndexedTriangleSet>"]
    out += ["  </Shapes>", "  <Scene>", *scene, "  </Scene>", "</i3D>", ""]
    with open(path, "w", encoding="iso-8859-1") as fh:
        fh.write("\n".join(out))
    return doc.map, stats
