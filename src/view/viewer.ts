import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { dot, sub, toWorld } from '../core/math';
import type { Frame, MeshData, V2, V3 } from '../core/types';

export interface PlaneItem { id: string; name: string; frame: Frame; half: number }
export type Hit =
  | { k: 'face'; i: number; p: V3 } | { k: 'edge'; i: number; p: V3 } | { k: 'vertex'; i: number; p: V3 } | { k: 'plane'; id: string; p: V3 };
export type PickFilter = Partial<Record<'face' | 'edge' | 'vertex' | 'plane', boolean>>;
export type Style = 'edges' | 'shaded' | 'wire';

const C = { sel: 0x2f7fe6, hover: 0xf29a2e, tool: 0xf5d33a, cut: 0xf2a08c, edge: 0x16191d, plane: 0x6d9bd1 };
const q0 = new THREE.Quaternion();
/** Orientation d'une vue : axe z vers l'observateur, y vers le haut. */
export function viewQuat(z: V3, y: V3): THREE.Quaternion {
  const Z = new THREE.Vector3(...z).normalize(), X = new THREE.Vector3(...y).cross(Z).normalize(), Y = Z.clone().cross(X); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}
export const VIEWS: Record<string, { label: string; q: THREE.Quaternion }> = {
  front: { label: 'Face', q: viewQuat([0, 0, 1], [0, 1, 0]) }, back: { label: 'Arrière', q: viewQuat([0, 0, -1], [0, 1, 0]) }, left: { label: 'Gauche', q: viewQuat([-1, 0, 0], [0, 1, 0]) }, right: { label: 'Droite', q: viewQuat([1, 0, 0], [0, 1, 0]) },
  top: { label: 'Dessus', q: viewQuat([0, 1, 0], [0, 0, -1]) }, bottom: { label: 'Dessous', q: viewQuat([0, -1, 0], [0, 0, 1]) }, iso: { label: 'Isométrique', q: viewQuat([1, 1, 1], [0, 1, 0]) },
};

export class Viewer {
  readonly gl = document.createElement('canvas'); readonly ov = document.createElement('canvas'); readonly ctx: CanvasRenderingContext2D;
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); private light = new THREE.Group();
  target = new THREE.Vector3(); quat = VIEWS.iso.q.clone(); /** pixels CSS par mm */ zoom = 4; w = 1; h = 1; dpr = 1;
  mesh: MeshData | null = null; private body = new THREE.Group(); private tool = new THREE.Group(); private marks = new THREE.Group(); private planesG = new THREE.Group(); private capG = new THREE.Group();
  planes: PlaneItem[] = []; planeSel = new Set<string>(); planeHover = ''; private style: Style = 'edges'; private color = '#b9c0c8'; ghost = false;
  private clip: THREE.Plane | null = null; private anim = 0; private dirty = false; /** dessin 2D par-dessus la vue */ overlay: ((c: CanvasRenderingContext2D) => void) | null = null; onView: (() => void) | null = null;
  private size = 100;

  constructor(host: HTMLElement) {
    this.gl.className = 'gl'; this.ov.className = 'ov'; host.append(this.gl, this.ov); this.ctx = this.ov.getContext('2d')!;
    this.r = new THREE.WebGLRenderer({ canvas: this.gl, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' }); this.r.setClearColor(0, 0); this.r.localClippingEnabled = true;
    const a = new THREE.DirectionalLight(0xffffff, 1.9); a.position.set(-0.6, 0.9, 1); const b = new THREE.DirectionalLight(0xffffff, 0.7); b.position.set(1, -0.2, 0.7); this.light.add(a, a.target, b, b.target);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa4b0, 1.15), this.light, this.body, this.tool, this.marks, this.planesG, this.capG);
    new ResizeObserver(() => this.resize(host)).observe(host); this.resize(host);
    this.gl.addEventListener('webglcontextrestored', () => this.draw());
  }
  private resize(host: HTMLElement) {
    this.w = Math.max(1, host.clientWidth); this.h = Math.max(1, host.clientHeight); this.dpr = Math.min(2.5, devicePixelRatio || 1); this.r.setPixelRatio(this.dpr); this.r.setSize(this.w, this.h, false);
    for (const c of [this.gl, this.ov]) { c.style.width = this.w + 'px'; c.style.height = this.h + 'px'; } this.ov.width = Math.round(this.w * this.dpr); this.ov.height = Math.round(this.h * this.dpr); this.render();
  }
  draw() { if (!this.dirty) { this.dirty = true; requestAnimationFrame(() => { this.dirty = false; this.render(); }); } }
  private sync() {
    const D = Math.max(this.size, (this.w + this.h) / this.zoom) * 6; const z = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quat); const c = this.cam; c.position.copy(this.target).addScaledVector(z, D / 2); c.quaternion.copy(this.quat);
    const x = this.w / this.zoom / 2, y = this.h / this.zoom / 2; c.left = -x; c.right = x; c.top = y; c.bottom = -y; c.near = 0; c.far = D; c.updateProjectionMatrix(); c.updateMatrixWorld(); this.light.quaternion.copy(this.quat);
  }
  private render() {
    this.sync(); this.r.render(this.scene, this.cam); const c = this.ctx; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.w, this.h); this.planeLabels(c); this.overlay?.(c); this.triad(c); this.onView?.();
  }

  // ---- projections
  private bx = new THREE.Vector3(); private by = new THREE.Vector3(); private bz = new THREE.Vector3();
  private basis() { this.bx.set(1, 0, 0).applyQuaternion(this.quat); this.by.set(0, 1, 0).applyQuaternion(this.quat); this.bz.set(0, 0, 1).applyQuaternion(this.quat); }
  /** monde → pixels CSS (z : vers l'observateur) */
  project(p: V3): V3 {
    this.basis(); const x = p[0] - this.target.x, y = p[1] - this.target.y, z = p[2] - this.target.z, { bx, by, bz } = this;
    return [this.w / 2 + (x * bx.x + y * bx.y + z * bx.z) * this.zoom, this.h / 2 - (x * by.x + y * by.y + z * by.z) * this.zoom, x * bz.x + y * bz.y + z * bz.z];
  }
  ray(sx: number, sy: number): { o: V3; d: V3 } {
    this.basis(); const u = (sx - this.w / 2) / this.zoom, v = -(sy - this.h / 2) / this.zoom, D = this.size * 20 + 1e4 / this.zoom, { bx, by, bz, target: t } = this;
    return { o: [t.x + bx.x * u + by.x * v + bz.x * D, t.y + bx.y * u + by.y * v + bz.y * D, t.z + bx.z * u + by.z * v + bz.z * D], d: [-bz.x, -bz.y, -bz.z] };
  }
  /** pixels → coordonnées dans un plan d'esquisse (null si le plan est vu par la tranche) */
  onPlane(f: Frame, sx: number, sy: number): V2 | null {
    const { o, d } = this.ray(sx, sy), n = dot(d, f.z); if (Math.abs(n) < 0.02) return null; const t = dot(sub(f.o, o), f.z) / n; const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], q = sub(p, f.o); return [dot(q, f.x), dot(q, f.y)];
  }

  // ---- navigation
  pan(dx: number, dy: number) { this.halt(); this.basis(); this.target.addScaledVector(this.bx, -dx / this.zoom).addScaledVector(this.by, dy / this.zoom); this.draw(); }
  zoomAt(k: number, sx: number, sy: number) { this.halt();
    const z = Math.min(4000, Math.max(0.02, this.zoom * k)); k = z / this.zoom; this.basis(); const u = (sx - this.w / 2) / this.zoom, v = -(sy - this.h / 2) / this.zoom; this.target.addScaledVector(this.bx, u * (1 - 1 / k)).addScaledVector(this.by, v * (1 - 1 / k)); this.zoom = z; this.draw();
  }
  private pivot = new THREE.Vector3();
  startRotate(sx: number, sy: number) { const h = this.pick(sx, sy, { face: true }, 0); if (h) this.pivot.set(...h.p); else if (this.mesh?.solids) this.pivot.set(...[0, 1, 2].map(i => (this.mesh!.min[i] + this.mesh!.max[i]) / 2) as V3); else this.pivot.set(0, 0, 0); }
  rotate(dx: number, dy: number) {
    this.halt(); this.basis(); const k = 0.0085; const q = q0.setFromAxisAngle(this.by, -dx * k).clone().multiply(new THREE.Quaternion().setFromAxisAngle(this.bx, -dy * k)); this.target.sub(this.pivot).applyQuaternion(q).add(this.pivot); this.quat.premultiply(q).normalize(); this.draw();
  }
  roll(a: number, sx: number, sy: number) { this.halt(); this.basis(); const u = (sx - this.w / 2) / this.zoom, v = -(sy - this.h / 2) / this.zoom; const c = this.target.clone().addScaledVector(this.bx, u).addScaledVector(this.by, v), q = new THREE.Quaternion().setFromAxisAngle(this.bz, a); this.target.sub(c).applyQuaternion(q).add(c); this.quat.premultiply(q).normalize(); this.draw(); }

  /** points supplémentaires à garder visibles (esquisses) */ extra: (() => V3[]) | null = null;
  bounds(extra: V3[] = []): V3[] { const m = this.mesh, o = [...extra, ...(this.extra?.() ?? [])]; if (m?.solids) for (const x of [m.min[0], m.max[0]]) for (const y of [m.min[1], m.max[1]]) for (const z of [m.min[2], m.max[2]]) o.push([x, y, z]); if (!o.length) for (const p of this.planes) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.push(toWorld(p.frame, a * p.half, b * p.half)); return o; }
  /** orientation visée pendant une animation */
  private goal: THREE.Quaternion | null = null;
  private halt() { cancelAnimationFrame(this.anim); this.goal = null; }
  /** Oriente et cadre la vue. `pts` : points à cadrer (défaut : toute la pièce). */
  goTo(q: THREE.Quaternion | null, pts?: V3[] | null, ms = 350) {
    const Q = (q ?? this.goal ?? this.quat).clone(); if (Q.dot(this.quat) < 0) Q.set(-Q.x, -Q.y, -Q.z, -Q.w); const P = pts === null ? null : (pts ?? this.bounds()); let T = this.target.clone(), Z = this.zoom;
    if (P?.length) {
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(Q), y = new THREE.Vector3(0, 1, 0).applyQuaternion(Q); let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; const m = new THREE.Vector3(); for (const p of P) { const v = new THREE.Vector3(...p); m.add(v); a = Math.min(a, v.dot(x)); b = Math.max(b, v.dot(x)); c = Math.min(c, v.dot(y)); d = Math.max(d, v.dot(y)); } m.divideScalar(P.length);
      T = m.clone().addScaledVector(x, (a + b) / 2 - m.dot(x)).addScaledVector(y, (c + d) / 2 - m.dot(y)); Z = Math.min(this.w * 0.74 / Math.max(b - a, 1e-3), this.h * 0.7 / Math.max(d - c, 1e-3), 60);
    }
    cancelAnimationFrame(this.anim); if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 0; const t0 = performance.now(), q1 = this.quat.clone(), z1 = this.zoom, a1 = this.target.clone();
    this.goal = Q; const step = () => { const u = ms ? Math.min(1, (performance.now() - t0) / ms) : 1, e = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2; this.quat.slerpQuaternions(q1, Q, e); this.target.lerpVectors(a1, T, e); this.zoom = z1 * (Z / z1) ** e; this.draw(); if (u < 1) this.anim = requestAnimationFrame(step); else this.goal = null; }; step();
  }
  /** Vue normale à un plan, du côté le plus proche de l'orientation courante si `keep`. */
  normalTo(f: Frame, pts?: V3[] | null) { this.goTo(viewQuat(f.z, f.y), pts); }

  // ---- modèle
  private free(g: THREE.Object3D) { g.traverse((o: any) => { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: any) => m?.dispose?.()); }); g.clear(); }
  private geo(m: MeshData, faces?: number[]) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3));
    if (!faces) g.setIndex(new THREE.BufferAttribute(m.idx, 1)); else { let n = 0; for (const i of faces) n += m.groups[i * 2 + 1]; const x = new Uint32Array(n); let o = 0; for (const i of faces) { const s = m.groups[i * 2], c = m.groups[i * 2 + 1]; x.set(m.idx.subarray(s, s + c), o); o += c; } g.setIndex(new THREE.BufferAttribute(x, 1)); } return g;
  }
  private lines(m: MeshData, edges: number[], color: number, width: number, opts: Partial<{ depthTest: boolean; opacity: number }> = {}) {
    let n = 0; for (const i of edges) n += Math.max(0, m.egroups[i * 2 + 1] - 1); const p = new Float32Array(n * 6); let o = 0; for (const i of edges) { const s = m.egroups[i * 2], c = m.egroups[i * 2 + 1]; for (let k = s; k < s + c - 1; k++) { p.set(m.epos.subarray(k * 3, k * 3 + 6), o); o += 6; } }
    const g = new LineSegmentsGeometry(); g.setPositions(p); const mt = new LineMaterial({ color, linewidth: width * this.dpr, transparent: (opts.opacity ?? 1) < 1, opacity: opts.opacity ?? 1, depthTest: opts.depthTest ?? true, clippingPlanes: this.clip ? [this.clip] : null }); return new LineSegments2(g, mt);
  }
  setMesh(m: MeshData | null) { this.mesh = m; if (m?.solids) this.size = m.size; this.rebuildBody(); }
  setLook(style: Style, color: string) { this.style = style; this.color = color; this.rebuildBody(); }
  setClip(p: { n: V3; d: number } | null) { this.clip = p ? new THREE.Plane(new THREE.Vector3(...p.n), -p.d) : null; this.rebuildBody(); }
  private rebuildBody() {
    this.free(this.body); this.free(this.capG); const m = this.mesh; if (m?.solids) {
      const cp = this.clip ? [this.clip] : [];
      if (this.style !== 'wire') { const mt = new THREE.MeshPhongMaterial({ color: this.color, specular: 0x30343a, shininess: 38, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, clippingPlanes: cp, transparent: this.ghost, opacity: this.ghost ? 0.55 : 1 }); this.body.add(new THREE.Mesh(this.geo(m), mt)); }
      if (this.style !== 'shaded') { const sharp: number[] = [], soft: number[] = []; m.edges.forEach((e, i) => (e.smooth ? soft : sharp).push(i)); this.body.add(this.lines(m, sharp, C.edge, 1.5), this.lines(m, soft, 0x6b737c, 0.9)); }
      if (this.clip && this.style !== 'wire') this.caps(m);
    }
    this.draw();
  }
  /** Remplissage de la coupe par tampon stencil. */
  private caps(m: MeshData) {
    const g = this.geo(m); const base = { depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, clippingPlanes: [this.clip!] };
    const mk = (side: THREE.Side, op: THREE.StencilOp) => { const x = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...base, side, stencilFail: op, stencilZFail: op, stencilZPass: op })); x.renderOrder = 1; return x; };
    const S = m.size * 4, cap = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshPhongMaterial({ color: 0xd9674a, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp }));
    const c = new THREE.Vector3(...[0, 1, 2].map(i => (m.min[i] + m.max[i]) / 2) as V3); this.clip!.projectPoint(c, cap.position); cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.clip!.normal); cap.renderOrder = 2; cap.onAfterRender = r => r.clearStencil();
    this.capG.add(mk(THREE.BackSide, THREE.IncrementWrapStencilOp), mk(THREE.FrontSide, THREE.DecrementWrapStencilOp), cap);
  }
  /** Volume d'aperçu (jaune : ajout, rouge clair : enlèvement) ou faces nouvelles d'un maillage résultat. */
  /** Décale l'aperçu sans recalcul, pendant un glisser. */
  shiftTool(v: V3) { this.tool.position.set(...v); this.draw(); }
  get hasTool() { return this.tool.children.length > 0; }
  /** `top` : aperçu toujours visible, même sous la surface (texte gravé). */
  setTool(t: { mesh: MeshData; cut?: boolean; faces?: number[]; top?: boolean } | null) {
    this.free(this.tool); this.tool.position.set(0, 0, 0); if (t) { const c = t.cut ? C.cut : C.tool; const x = new THREE.Mesh(this.geo(t.mesh, t.faces), new THREE.MeshPhongMaterial({ color: c, transparent: true, opacity: 0.55, side: t.top ? THREE.FrontSide : THREE.DoubleSide, depthTest: !t.top, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })); x.renderOrder = 3; this.tool.add(x);
      if (!t.faces) { const l = this.lines(t.mesh, t.mesh.edges.map((_, i) => i), t.cut ? 0xb5452a : 0x9a7a00, 1.2, t.cut ? { depthTest: false, opacity: 0.6 } : {}); l.renderOrder = 4; this.tool.add(l); } } this.draw();
  }
  setMarks(s: { faces: number[]; edges: number[]; verts: number[]; color?: number; opacity?: number }[], hover?: { faces: number[]; edges: number[]; verts: number[] } | null) {
    this.free(this.marks); const m = this.mesh; if (!m) { this.draw(); return; }
    const put = (g: { faces: number[]; edges: number[]; verts: number[] }, c: number, o: number) => {
      const F = g.faces.filter(i => i >= 0), E = g.edges.filter(i => i >= 0), V = g.verts.filter(i => i >= 0);
      if (F.length) { const x = new THREE.Mesh(this.geo(m, F), new THREE.MeshPhongMaterial({ color: c, transparent: true, opacity: o, side: THREE.DoubleSide, clippingPlanes: this.clip ? [this.clip] : [] })); x.renderOrder = 5; this.marks.add(x); }
      if (E.length) { const l = this.lines(m, E, c, 4); l.renderOrder = 6; this.marks.add(l); }
      if (V.length) { const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(V.flatMap(i => m.verts[i].m), 3)); const x = new THREE.Points(g2, new THREE.PointsMaterial({ color: c, size: 11 * this.dpr, sizeAttenuation: false, depthTest: false })); x.renderOrder = 7; this.marks.add(x); }
    };
    if (hover) put(hover, C.hover, 0.45); for (const g of s) put(g, g.color ?? C.sel, g.opacity ?? 0.75); this.draw();
  }
  setPlanes(p: PlaneItem[], sel: string[] = [], hover = '') {
    this.planes = p; this.planeSel = new Set(sel); this.planeHover = hover; this.free(this.planesG);
    for (const it of p) {
      const on = this.planeSel.has(it.id), c = on ? C.sel : it.id === hover ? C.hover : C.plane; const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => toWorld(it.frame, a * it.half, b * it.half)); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const x = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: on || it.id === hover ? 0.3 : 0.1, side: THREE.DoubleSide, depthWrite: false })); x.renderOrder = 2; const l = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3)), new THREE.LineBasicMaterial({ color: c })); this.planesG.add(x, l);
    } this.draw();
  }
  private planeLabels(c: CanvasRenderingContext2D) {
    c.font = '500 12px system-ui, sans-serif'; c.textBaseline = 'top'; c.textAlign = 'left'; this.basis();
    for (const p of this.planes) { const n = Math.abs(p.frame.z[0] * this.bz.x + p.frame.z[1] * this.bz.y + p.frame.z[2] * this.bz.z); if (n < 0.08) continue; const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => this.project(toWorld(p.frame, a * p.half, b * p.half))).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0]; c.fillStyle = this.planeSel.has(p.id) ? '#1c62bd' : '#4a6f99'; c.fillText(p.name, q[0] + 8, q[1] + 6); }
  }
  /** Trièdre de référence en bas à gauche. */
  private triad(c: CanvasRenderingContext2D) {
    this.basis(); const x = 46, y = this.h - 46, L = 30; const ax = [['X', '#d23b2f', this.bx.x, this.by.x, this.bz.x], ['Y', '#2c9a45', this.bx.y, this.by.y, this.bz.y], ['Z', '#2b62d6', this.bx.z, this.by.z, this.bz.z]] as [string, string, number, number, number][];
    c.lineWidth = 2.5; c.lineCap = 'round'; c.font = '700 12px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [n, col, u, v] of ax.sort((a, b) => a[4] - b[4])) { c.strokeStyle = c.fillStyle = col; c.beginPath(); c.moveTo(x, y); c.lineTo(x + u * L, y - v * L); c.stroke(); if (Math.hypot(u, v) > 0.25) c.fillText(n, x + u * (L + 11), y - v * (L + 11)); }
  }

  // ---- sélection
  /** Lancer de rayon sur le maillage : distance et indice de triangle. */
  private cast(sx: number, sy: number): { t: number; tri: number; o: V3; d: V3 } | null {
    const m = this.mesh; const { o, d } = this.ray(sx, sy); if (!m?.solids) return null; const { pos: P, idx: I } = m; let best = Infinity, tri = -1; const [ox, oy, oz] = o, [dx, dy, dz] = d; const cl = this.clip;
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x; const det = e1x * px + e1y * py + e1z * pz; if (det > -1e-14 && det < 1e-14) continue; const inv = 1 / det, tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2]; const u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x; const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue; const t = (e2x * qx + e2y * qy + e2z * qz) * inv; if (t < best && t > 0) { if (cl && cl.normal.x * (ox + dx * t) + cl.normal.y * (oy + dy * t) + cl.normal.z * (oz + dz * t) + cl.constant < 0) continue; best = t; tri = i; }
    }
    return tri < 0 ? null : { t: best, tri, o, d };
  }
  pick(sx: number, sy: number, f: PickFilter, tol: number): Hit | null {
    const m = this.mesh, hit = this.cast(sx, sy); const { o, d } = hit ?? this.ray(sx, sy); const at = (t: number): V3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; const surf = hit ? -(dot(sub(at(hit.t), [this.target.x, this.target.y, this.target.z]), d)) : -Infinity; const slack = Math.max(this.size * 0.004, tol / this.zoom * 1.2);
    const seen = (p: V3) => !(this.clip && this.clip.distanceToPoint(new THREE.Vector3(...p)) < -1e-6);
    if (m?.solids && f.vertex) { let b = tol * 1.1, r: Hit | null = null; m.verts.forEach((v, i) => { const q = this.project(v.m), e = Math.hypot(q[0] - sx, q[1] - sy); if (e < b && q[2] > surf - slack && seen(v.m)) { b = e; r = { k: 'vertex', i, p: v.m }; } }); if (r) return r; }
    if (m?.solids && f.edge) {
      let b = tol, r: Hit | null = null; const E = m.epos;
      m.edges.forEach((_, i) => { const s = m.egroups[i * 2], n = m.egroups[i * 2 + 1]; let A = this.project([E[s * 3], E[s * 3 + 1], E[s * 3 + 2]]); for (let k = s + 1; k < s + n; k++) { const B = this.project([E[k * 3], E[k * 3 + 1], E[k * 3 + 2]]); const ux = B[0] - A[0], uy = B[1] - A[1], l = ux * ux + uy * uy; const t = l ? Math.max(0, Math.min(1, ((sx - A[0]) * ux + (sy - A[1]) * uy) / l)) : 0; const e = Math.hypot(A[0] + ux * t - sx, A[1] + uy * t - sy), z = A[2] + (B[2] - A[2]) * t; if (e < b && z > surf - slack) { const j = k * 3, p: V3 = [0, 1, 2].map(c => E[j - 3 + c] + (E[j + c] - E[j - 3 + c]) * t) as V3; if (seen(p)) { b = e; r = { k: 'edge', i, p }; } } A = B; } });
      if (r) return r;
    }
    if (f.face && hit && m) { let i = 0; while (i < m.faces.length && !(hit.tri >= m.groups[i * 2] && hit.tri < m.groups[i * 2] + m.groups[i * 2 + 1])) i++; if (i < m.faces.length) return { k: 'face', i, p: at(hit.t) }; }
    if (f.plane) {
      let b = Infinity, r: Hit | null = null;
      for (const p of this.planes) { const n = dot(d, p.frame.z); if (Math.abs(n) < 0.03) continue; const t = dot(sub(p.frame.o, o), p.frame.z) / n, w = at(t), q = sub(w, p.frame.o), x = dot(q, p.frame.x), y = dot(q, p.frame.y); if (Math.abs(x) > p.half || Math.abs(y) > p.half) continue; const edge = Math.min(p.half - Math.abs(x), p.half - Math.abs(y)) * this.zoom < tol; const s = t - (edge ? 1e6 : 0); if (s < b) { b = s; r = { k: 'plane', id: p.id, p: w }; } }
      if (r) return r;
    }
    return null;
  }
  thumb(): string { this.sync(); this.r.render(this.scene, this.cam); const s = document.createElement('canvas'); s.width = 320; s.height = 200; const k = Math.min(this.gl.width / 320, this.gl.height / 200); s.getContext('2d')!.drawImage(this.gl, (this.gl.width - 320 * k) / 2, (this.gl.height - 200 * k) / 2, 320 * k, 200 * k, 0, 0, 320, 200); try { return s.toDataURL('image/png'); } catch { return ''; } }
}
