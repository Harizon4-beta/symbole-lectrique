"""Petites primitives 3D (repere GIANTS : Y haut, +Z avant, +X gauche, triangles CCW)."""
import math
import numpy as np


class Mesh:
    """Accumule des triangles, ranges par materiau."""

    def __init__(self):
        self.parts = {}

    def _add(self, mat, v, n, uv, tri):
        p = self.parts.setdefault(mat, {"v": [], "n": [], "uv": [], "t": []})
        o = len(p["v"])
        p["v"] += [tuple(map(float, a)) for a in v]
        p["n"] += [tuple(map(float, a)) for a in n]
        p["uv"] += [tuple(map(float, a)) for a in uv]
        p["t"] += [(a + o, b + o, c + o) for a, b, c in tri]

    def poly(self, mat, pts, uv=None):
        """Polygone convexe plan, sens CCW vu de l'exterieur."""
        pts = [np.array(p, float) for p in pts]
        n = np.zeros(3)
        for i in range(len(pts)):
            n += np.cross(pts[i], pts[(i + 1) % len(pts)])
        n /= np.linalg.norm(n)
        if uv is None:
            a = int(np.argmax(np.abs(n)))
            u, w = [(2, 1), (0, 2), (0, 1)][a]
            uv = [(p[u], p[w]) for p in pts]
        self._add(mat, pts, [n] * len(pts), uv, [(0, i, i + 1) for i in range(1, len(pts) - 1)])

    def loft(self, mat, a, b):
        """Solide entre deux contours convexes de meme taille (CCW vu depuis b)."""
        a = [np.array(p, float) for p in a]
        b = [np.array(p, float) for p in b]
        c = sum(a + b) / (2 * len(a))
        faces = [a[::-1], b] + [[a[i], a[(i + 1) % len(a)], b[(i + 1) % len(a)], b[i]] for i in range(len(a))]
        for f in faces:
            nn = np.zeros(3)
            for i in range(len(f)):
                nn += np.cross(f[i], f[(i + 1) % len(f)])
            if np.linalg.norm(nn) < 1e-10:
                continue
            if np.dot(nn, sum(f) / len(f) - c) < 0:
                f = f[::-1]
            self.poly(mat, f)

    def box(self, mat, x0, x1, y0, y1, z0, z1, ch=0.0):
        """Boite alignee ; ch = chanfrein des aretes le long de l'axe le plus long."""
        lo, hi = np.array([x0, y0, z0], float), np.array([x1, y1, z1], float)
        ax = int(np.argmax(hi - lo))
        i, j = [k for k in range(3) if k != ax]
        r = [(lo[i], lo[j]), (hi[i], lo[j]), (hi[i], hi[j]), (lo[i], hi[j])]
        if ch > 0:
            r = [(lo[i] + ch, lo[j]), (hi[i] - ch, lo[j]), (hi[i], lo[j] + ch), (hi[i], hi[j] - ch),
                 (hi[i] - ch, hi[j]), (lo[i] + ch, hi[j]), (lo[i], hi[j] - ch), (lo[i], lo[j] + ch)]

        def at(v):
            out = []
            for p in r:
                q = np.zeros(3)
                q[ax], q[i], q[j] = v, p[0], p[1]
                out.append(q)
            return out
        self.loft(mat, at(lo[ax]), at(hi[ax]))

    def plate_x(self, mat, x0, x1, yz):
        """Tole d'epaisseur x0..x1, contour convexe (y, z)."""
        self.loft(mat, [(x0, y, z) for y, z in yz], [(x1, y, z) for y, z in yz])

    def plate_z(self, mat, z0, z1, xy):
        self.loft(mat, [(x, y, z0) for x, y in xy], [(x, y, z1) for x, y in xy])

    def beam(self, mat, p, q, w, h, up=(0, 1, 0)):
        """Barre rectangulaire de p a q (w lateral, h vers 'up')."""
        p, q, up = (np.array(t, float) for t in (p, q, up))
        d = q - p
        d /= np.linalg.norm(d)
        s = np.cross(up, d)
        s /= np.linalg.norm(s)
        u = np.cross(d, s)
        c = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        self.loft(mat, [p + s * a * w / 2 + u * b * h / 2 for a, b in c], [q + s * a * w / 2 + u * b * h / 2 for a, b in c])

    def cyl(self, mat, p, q, r0, r1=None, n=14, caps=True):
        """Cylindre ou cone de p a q, normales lisses."""
        r1 = r0 if r1 is None else r1
        p, q = np.array(p, float), np.array(q, float)
        d = q - p
        L = np.linalg.norm(d)
        d /= L
        s = np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0))
        s /= np.linalg.norm(s)
        u = np.cross(d, s)
        v, nn, uv, t = [], [], [], []
        for i in range(n + 1):
            a = 2 * math.pi * i / n
            e = s * math.cos(a) + u * math.sin(a)
            m = e + d * (r0 - r1) / L
            m /= np.linalg.norm(m)
            v += [p + e * r0, q + e * r1]
            nn += [m, m]
            uv += [(a * max(r0, r1), 0), (a * max(r0, r1), L)]
        for i in range(n):
            k = 2 * i
            t += [(k, k + 2, k + 3), (k, k + 3, k + 1)]
        self._add(mat, v, nn, uv, t)
        if caps:
            ring = [s * math.cos(2 * math.pi * i / n) + u * math.sin(2 * math.pi * i / n) for i in range(n)]
            if r1 > 1e-6:
                self.poly(mat, [q + e * r1 for e in ring])
            if r0 > 1e-6:
                self.poly(mat, [p + e * r0 for e in ring][::-1])

    def mirrored(self):
        """Symetrie gauche/droite (x -> -x)."""
        m = Mesh()
        for k, p in self.parts.items():
            m.parts[k] = {"v": [(-a, b, c) for a, b, c in p["v"]], "n": [(-a, b, c) for a, b, c in p["n"]],
                          "uv": list(p["uv"]), "t": [(a, c, b) for a, b, c in p["t"]]}
        return m

    def moved(self, dx, dy, dz):
        m = Mesh()
        for k, p in self.parts.items():
            m.parts[k] = {**p, "v": [(a + dx, b + dy, c + dz) for a, b, c in p["v"]]}
        return m

    def merge(self, o):
        for k, p in o.parts.items():
            self._add(k, p["v"], p["n"], p["uv"], p["t"])
        return self
