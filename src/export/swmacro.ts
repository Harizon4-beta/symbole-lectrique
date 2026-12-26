// Macro SolidWorks (VBA) qui refait la pièce avec ses esquisses et ses fonctions, à partir de la recette vérifiée par le moteur.
import { fmt } from '../core/expr';
import { dot, mul, sub, toLocal, unit } from '../core/math';
import { at as onCurve, curveOf } from '../core/regions';
import { ptsOf } from '../core/sketchops';
import type { AxisSel, PlaneSel, RawCurve, Recipe, Step } from '../core/recipe';
import type { Con, LineE, Sketch, V2, V3 } from '../core/types';
import toolbox from './swmacro.bas?raw';

/** Lignes de tracé au plus par procédure : VBA refuse les procédures de plus de 64 Ko. */
const CHUNK = 300;
const STD = { front: 1, top: 2, right: 3 } as const;

const n = (v: number) => { const s = (Math.abs(v) < 5e-10 ? 0 : v).toFixed(9).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const v3 = (p: V3) => p.map(n).join(', ');
const flag = (b: boolean) => b ? 'True' : 'False';
/** Texte VBA en ASCII : les accents passent en {code}, décodés par la fonction U. */
const str = (s: string) => `"${[...s].map(c => c === '"' ? '""' : c === '{' || c > '~' || c < ' ' ? [...Array(c.length).keys()].map(i => `{${c.charCodeAt(i).toString(16).toUpperCase()}}`).join('') : c).join('')}"`;
/** Nom de fonction : SolidWorks refuse @ et / */
const named = (s: string) => str(s.replace(/[@/\\]/g, '-').slice(0, 80));
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").replace(/[^\x20-\x7e]/g, ' ');

const DECL = `Dim swApp As Object, Part As Object, SkM As Object, FM As Object, SelM As Object, MU As Object, Sk As Object
Dim Pref1 As Boolean, Pref2 As Boolean, Pref3 As Boolean, Taille As Double
Dim NomOrigine As String, PlanBase(1 To 3) As String, NomAvant As String, Alertes As String, Remarques As String
Dim NbBon As Long, NbTotal As Long, NF As Long, NV As Long, NG As Long, NP As Long, NS As Long, NM As Long, NA As Long
Dim Cle() As String, NomF() As String, Gr() As String, MeAxe() As String, MeSeg() As String, MeEsq() As String, AxId() As String, AxV() As Double
Dim Vx() As Double, Vy() As Double, Vz() As Double, Px() As Double, Py() As Double, Ra() As Double, Vu() As Boolean, Sg() As Object, Pts As Variant
Dim V0 As Double, X0 As Double, Y0 As Double, Z0 As Double, AttV As Double, AttX As Double, AttY As Double, AttZ As Double, AttTol As Double
Dim Essai As Long, Mieux As Long, MieuxEcart As Double, Force As Boolean, AvecRel As Boolean, Sens As Long
Dim NQ As Long, NT As Long, Qp() As Long, Tx() As Double, Ty() As Double, Tz() As Double, AttTout As Boolean, AttCorps As Long
Dim wOx As Double, wOy As Double, wOz As Double, wXx As Double, wXy As Double, wXz As Double, wYx As Double, wYy As Double, wYz As Double
Dim sOx As Double, sOy As Double, sXx As Double, sXy As Double, sYx As Double, sYy As Double`;

const planeArgs = (p: PlaneSel) => p.k === 'std' ? `${STD[p.p]}, "", 0, 0, 0` : p.k === 'feat' ? `4, ${str(p.id)}, 0, 0, 0` : `5, "", ${v3(p.at)}`;

/** Esquisse avec relations et cotes. */
function sketchLines(sk: Sketch, frame: Step & { k: 'sketch' }, memo: { axis: string; ent: string }[]): string[] {
  const out: string[] = [], pi = new Map<string, number>(), ei = new Map<string, number>(); const extra = new Map<string, { x: number; y: number }>(); const P = (id: string) => sk.pts[id] ?? extra.get(id);
  const pt = (id: string) => { let i = pi.get(id); if (!i) { i = pi.size + 1; pi.set(id, i); out.push(`Po ${i}, ${n(P(id).x)}, ${n(P(id).y)}`); } return i; };
  const useful = sk.cons.filter(c => !c.driven); const ents = new Map(sk.ents.map(e => [e.id, e])); const refs = new Set(sk.ents.flatMap(e => ptsOf(e)));
  const origin = refs.has('O') || useful.some(c => c.e.includes('O')); if (origin) pt('O');
  for (const e of sk.ents) {
    if (e.t === 'point') { if (!e.c) out.push(`Pt ${pt(e.p)}`); else pt(e.p); continue; } const i = ei.size + 1;
    if (e.t === 'line') { const a = pt(e.a), b = pt(e.b); out.push(`Lg ${i}, ${a}, ${b}, ${flag(!!e.c)}`); }
    else if (e.t === 'circle') { const o = pt(e.o); out.push(`Ce ${i}, ${o}, ${n(e.r)}, ${flag(!!e.c)}`); }
    else if (e.t === 'ellipse') { // SolidWorks demande le grand rayon en premier
      const d = (id: string) => Math.hypot(P(id).x - P(e.o).x, P(id).y - P(e.o).y), [g, s] = d(e.a) >= d(e.b) ? [e.a, e.b] : [e.b, e.a], o = pt(e.o), a = pt(g), b = pt(s); out.push(e.p && e.q ? `Ea ${i}, ${o}, ${a}, ${b}, ${pt(e.p)}, ${pt(e.q)}, ${flag(!!e.c)}` : `El ${i}, ${o}, ${a}, ${b}, ${flag(!!e.c)}`);
    } else if (e.t === 'spline') {
      const cut = !!e.a || !!e.b, k = curveOf(sk, e)!; const mid = (id: string, u: number) => { const q = onCurve(k, u); extra.set(id, { x: q[0], y: q[1] }); out.push(`Su ${pt(id)}`); };
      if (cut) { const N = Math.min(60, Math.max(12, e.p.length * 6)); for (let j = 0; j <= N; j++) { const id = j === 0 && e.a ? e.a : j === N && e.b ? e.b : `${e.id}/${j}`; if (sk.pts[id]) { const q = pt(id); out.push(`Su ${q}`); } else mid(id, j / N); } }
      // des points intermédiaires entre ceux de la tablette gardent la même forme
      else { const kn = (k.g as { s: { kn: number[] } }).s.kn, m = e.closed ? 3 : 2; for (let j = 0; j + 1 < kn.length; j++) { const q = pt(e.p[j]); out.push(`Su ${q}`); for (let h = 1; h < m; h++) mid(`${e.id}/${j}.${h}`, kn[j] + (kn[j + 1] - kn[j]) * h / m); } if (!e.closed) { const q = pt(e.p[e.p.length - 1]); out.push(`Su ${q}`); } }
      out.push(`Sp ${i}, ${flag(!!e.closed && !cut)}, ${flag(!!e.c)}`);
    } else { const o = pt(e.o), a = pt(e.a), b = pt(e.b); out.push(`Ar ${i}, ${o}, ${a}, ${b}, ${flag(!!e.c)}`); }
    ei.set(e.id, i);
  }
  out.push('Fusion');
  // l'origine du plan de la tablette est la projection de celle de la pièce, sauf pour certains plans inclinés
  if (origin) { const o = toLocal(frame.frame, [0, 0, 0]); out.push(Math.hypot(o[0], o[1]) < 1e-6 ? `Origine ${pi.get('O')}` : `Rel 17, -${pi.get('O')}`); }
  /** opérande : segment (positif) ou point (négatif) ; `centre` ramène un cercle à son centre */
  const op = (id: string, centre = false): number => { if (pi.has(id)) return -pi.get(id)!; const e = ents.get(id); if (!e) return 0; if (e.t === 'point') return -(pi.get(e.p) ?? 0); if (centre && e.t !== 'line') return e.t === 'spline' ? 0 : -(pi.get(e.o) ?? 0); return ei.get(id) ?? 0; };
  const at = (id: string): V2 => { const p = P(id); if (p) return [p.x, p.y]; const e = ents.get(id)!; if (e.t === 'line') return [(P(e.a).x + P(e.b).x) / 2, (P(e.a).y + P(e.b).y) / 2]; const c = P(e.t === 'point' ? e.p : e.t === 'spline' ? e.p[0] : e.o); return [c.x, c.y]; };
  const REL: Partial<Record<Con['k'], number>> = { par: 7, per: 8, col: 27, tan: 6, equ: 14, mid: 12, on: 9, sym: 11 };
  const rel = (t: number, ...o: number[]) => { if (o.every(x => x)) out.push(`Rel ${[t, ...o].join(', ')}`); };
  for (const c of useful) {
    if (c.k === 'fix') c.e.forEach(id => rel(17, op(id)));
    else if (c.k === 'hor' || c.k === 'ver') { const t = c.k === 'hor' ? 4 : 5; if (c.e.length === 1) rel(t, op(c.e[0])); else rel(t + 21, op(c.e[0], true), op(c.e[1], true)); }
    else if (REL[c.k]) rel(REL[c.k]!, ...c.e.map(id => op(id)));
    // 'coi' : les points confondus sont déjà fusionnés
  }
  for (const c of useful) {
    const v = c.v; if (v === undefined || !['dis', 'rad', 'dia', 'ang'].includes(c.k) || c.e.some(id => !op(id))) continue; const q = c.e.map(at), m: V2 = [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length], [x, y] = c.pos ?? [m[0] + 8, m[1] + 8];
    if (c.k === 'ang') { const g = apex(sk, ents.get(c.e[0]) as LineE, ents.get(c.e[1]) as LineE, c.q ?? [1, 1]); if (g) out.push(`Cote 3, ${op(c.e[0])}, ${op(c.e[1])}, ${n(v)}, ${n(g.t[0])}, ${n(g.t[1])}, ${n(g.o[0])}, ${n(g.o[1])}`); }
    else if (c.k === 'dis') { if (Math.abs(v) > 1e-9) out.push(`Cote ${c.ax === 'h' ? 1 : c.ax === 'v' ? 2 : 0}, ${op(c.e[0], true)}, ${c.e[1] ? op(c.e[1], true) : 0}, ${n(Math.abs(v))}, ${n(x)}, ${n(y)}`); }
    else out.push(`Cote ${c.k === 'rad' ? 4 : 5}, ${op(c.e[0])}, 0, ${n(v)}, ${n(x)}, ${n(y)}`);
  }
  for (const m of memo) if (ei.has(m.ent)) out.push(`Memo ${str(m.axis)}, ${ei.get(m.ent)}`);
  return out;
}
/** Sommet d'une cote angulaire, et place du texte dans le bon secteur. */
function apex(sk: Sketch, a: LineE, b: LineE, q: V2): { o: V2; t: V2 } | null {
  const P = (id: string): V2 => [sk.pts[id].x, sk.pts[id].y], p = P(a.a), r = P(b.a), u = [P(a.b)[0] - p[0], P(a.b)[1] - p[1]], w = [P(b.b)[0] - r[0], P(b.b)[1] - r[1]], d = u[0] * w[1] - u[1] * w[0], lu = Math.hypot(u[0], u[1]), lw = Math.hypot(w[0], w[1]); if (Math.abs(d) < 1e-9 * lu * lw) return null;
  const k = ((r[0] - p[0]) * w[1] - (r[1] - p[1]) * w[0]) / d, o: V2 = [p[0] + u[0] * k, p[1] + u[1] * k]; const s: V2 = [u[0] / lu * q[0] + w[0] / lw * q[1], u[1] / lu * q[0] + w[1] / lw * q[1]], l = Math.hypot(s[0], s[1]) || 1, R = Math.min(lu, lw) * 0.6; return { o, t: [o[0] + s[0] / l * R, o[1] + s[1] / l * R] };
}
function rawLine(c: RawCurve): string {
  if (c.length === 2) return `Dr ${c.flat().map(n).join(', ')}`; const [a, b, m] = c;
  const D = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])), A = a[0] ** 2 + a[1] ** 2, M = m[0] ** 2 + m[1] ** 2, B = b[0] ** 2 + b[1] ** 2; const x = (A * (m[1] - b[1]) + M * (b[1] - a[1]) + B * (a[1] - m[1])) / D, y = (A * (b[0] - m[0]) + M * (a[0] - b[0]) + B * (m[0] - a[0])) / D;
  return `Cb ${[x, y, ...a, ...b].map(n).join(', ')}, ${(m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0]) > 0 ? 1 : -1}`;
}

/** Angles (degrés) autour de X, Y et Z d'une rotation d'axe `d` : X d'abord ou Z d'abord, selon l'ordre retenu. */
function euler(d: V3, angle: number): [V3, V3] {
  const a = angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), [x, y, z] = unit(d), t = 1 - c, D = 180 / Math.PI; const R = [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
  const i = [x, y, z].findIndex(v => Math.abs(Math.abs(v) - 1) < 1e-9); if (i >= 0) { const v: V3 = [0, 0, 0]; v[i] = angle * Math.sign([x, y, z][i]); return [v, v]; }
  const as = (v: number) => Math.asin(Math.max(-1, Math.min(1, v))) * D; return [[Math.atan2(R[2][1], R[2][2]) * D, as(-R[2][0]), Math.atan2(R[1][0], R[0][0]) * D], [Math.atan2(-R[1][2], R[2][2]) * D, as(R[0][2]), Math.atan2(-R[0][1], R[0][0]) * D]];
}

/** Texte de la macro, en ASCII. */
export function macroText(name: string, r: Recipe): string {
  const subs: string[] = [], calls: string[] = []; let axes = 0; const add = (lines: string[]) => { const id = `Etape_${subs.length + 1}`; subs.push(`Private Sub ${id}()\n    On Error Resume Next\n${lines.map(l => `    ${l}`).join('\n')}\nEnd Sub`); return id; };
  const memo = new Map<string, { axis: string; ent: string }[]>(); const axisOf = new Map<AxisSel, string>(); const KIND = { x: 1, y: 2, z: 3 } as const;
  for (const s of r.steps) for (const a of s.k === 'revolve' || s.k === 'circular' ? [s.axis] : s.k === 'linear' ? [s.a, ...(s.b ? [s.b] : [])] : []) { if (a.k === 'feat') { axisOf.set(a, a.id); continue; } const id = `A${++axes}`; axisOf.set(a, id); if (a.k === 'line') memo.set(a.sketch, [...memo.get(a.sketch) ?? [], { axis: id, ent: a.ent }]); }
  const axisLine = (a: AxisSel) => { if (a.k === 'feat') return `' axe de reference : ${plain(r.steps.find(s => s.id === a.id)?.name ?? '')}`; const d = unit(a.d), o = a.k === 'line' ? a.at : sub(a.o, mul(d, dot(a.o, d))); return `Axe ${str(axisOf.get(a)!)}, ${a.k === 'std' ? KIND[a.p] : a.k === 'edge' ? 4 : a.k === 'face' ? 5 : 6}, ${v3(a.k === 'std' ? [0, 0, 0] : a.at)}, ${v3(o)}, ${v3(d)}`; };
  let vol = 0, com: V3 = [0, 0, 0], loose = false; const extraNotes: string[] = [];
  r.steps.forEach((s, i) => {
    const id = str(s.id), nm = named(s.name), dv = s.vol - vol; const g: V3 = Math.abs(dv) > 1e-9 ? [0, 1, 2].map(k => (s.vol * s.com[k] - vol * com[k]) / dv) as V3 : s.com; const expect = `Attendre ${n(dv)}, ${v3(g)}, ${s.soft ? '0.03' : '0.005'}`; const aim = (l: V3[]) => l.map(p => `Viser ${v3(p)}`), rep = (l: string[]) => l.map(x => `Repeter ${str(x)}`); let L: string[]; vol = s.vol; com = s.com;
    // corps déplacés ou partagés : le volume ne suffit pas, on compare l'état complet et des points témoins
    const state = `Bilan ${n(dv)}, ${v3(s.com)}, ${loose ? '0.02' : '0.0005'}, ${s.solids}`, wit = (s.wit ?? []).map(p => `Temoin ${v3(p)}`); if (s.soft) loose = true;
    switch (s.k) {
      case 'sketch': {
        if (s.sk?.cons.some(c => c.k === 'vec' || c.k === 'rot' || c.k === 'ofs')) extraNotes.push(`${s.name} : les décalages et les copies d’esquisse gardent leur forme exacte, mais pas leur lien avec l’original.`);
        const args = `${planeArgs(s.plane)}, ${v3(s.frame.o)}, ${v3(s.frame.x)}, ${v3(s.frame.y)}`;
        if (s.raw) { // les longs tracés sont répartis sur plusieurs procédures
          const parts: string[] = []; for (let j = 0; j < s.raw.length; j += CHUNK) parts.push(add(s.raw.slice(j, j + CHUNK).map(rawLine)));
          calls.push(add([`If Not EsqDebut(2, ${args}) Then`, `    Alerte U(${nm}), "plan d'esquisse introuvable."`, '    Exit Sub', 'End If', ...parts, `EsqLettres ${id}, ${nm}`])); return;
        }
        const body = sketchLines(s.sk!, s, memo.get(s.id) ?? []), parts: string[] = []; // tracé et relations peuvent aussi être longs
        if (body.length > CHUNK) for (let j = 0; j < body.length; j += CHUNK) parts.push(add(body.slice(j, j + CHUNK)));
        L = ['Dim t As Long', 'For t = 1 To 2', `    If Not EsqDebut(t, ${args}) Then`, `        Alerte U(${nm}), "plan d'esquisse introuvable."`, '        Exit Sub', '    End If', ...(parts.length ? parts : body).map(l => `    ${l}`), `    If EsqFin(${id}, ${nm}, t) Then Exit Sub`, 'Next']; break;
      }
      case 'plane': L = [`Plan ${id}, ${nm}, ${planeArgs(s.base)}, ${n(s.offset)}, ${flag(s.flat)}, ${v3(s.frame.o)}, ${v3(s.frame.x)}, ${v3(s.frame.y)}`]; break;
      case 'extrude': L = [expect, ...aim(s.upto ? [s.upto] : []), `Extrusion ${id}, ${nm}, ${str(s.sketch)}, ${flag(s.op === 'cut')}, "${{ blind: 'borgne', mid: 'milieu', through: 'tout', both: 'deux', upto: 'surface' }[s.end]}", ${n(s.d1)}, ${n(s.d2)}, ${n(s.draft)}, ${flag(s.draftOut)}, ${n(s.from)}, ${flag(s.merge)}`]; break;
      case 'revolve': L = [axisLine(s.axis), expect, `Revolution ${id}, ${nm}, ${str(s.sketch)}, ${flag(s.op === 'cut')}, ${str(axisOf.get(s.axis)!)}, ${n(s.angle)}, ${flag(s.mid)}, ${flag(s.merge)}`]; break;
      case 'sweep': L = [expect, `Balayage ${id}, ${nm}, ${str(s.sketch)}, ${str(s.path)}, ${flag(s.op === 'cut')}, ${flag(s.merge)}, ${n(s.dia ?? 0)}`]; break;
      case 'loft': L = [expect, ...rep(s.sketches), `Lissage ${id}, ${nm}, ${flag(s.op === 'cut')}, ${flag(s.merge)}`]; break;
      case 'fillet': L = [expect, ...aim(s.edges), `Conge ${id}, ${nm}, ${n(s.r)}`]; break;
      case 'chamfer': L = [expect, ...aim(s.edges), `Chanfrein ${id}, ${nm}, ${flag(s.mode === 'dd')}, ${n(s.d1)}, ${n(s.mode === 'dd' ? s.d2 : 0)}, ${n(s.mode === 'da' ? s.angle : 45)}`]; break;
      case 'shell': L = [expect, ...aim(s.faces), `Coque ${id}, ${nm}, ${n(s.t)}, ${flag(s.outward)}`]; break;
      case 'linear': L = [axisLine(s.a), ...(s.b ? [axisLine(s.b)] : []), expect, ...rep(s.seeds), `RepetLin ${id}, ${nm}, ${flag(s.bodies)}, ${str(axisOf.get(s.a)!)}, ${s.n}, ${n(s.s)}, ${s.b ? str(axisOf.get(s.b)!) : '""'}, ${s.n2}, ${n(s.s2)}`]; break;
      case 'circular': L = [axisLine(s.axis), expect, ...rep(s.seeds), `RepetCirc ${id}, ${nm}, ${flag(s.bodies)}, ${str(axisOf.get(s.axis)!)}, ${s.n}, ${n(s.angle)}`]; break;
      case 'mirror': L = [expect, ...rep(s.seeds), `Symetrie ${id}, ${nm}, ${flag(s.bodies)}, ${planeArgs(s.plane)}`]; break;
      case 'axis': {
        if (s.from === 'planes') L = [`Axe ${id}, 6, ${v3(s.o)}, ${v3(sub(s.o, mul(unit(s.d), dot(s.o, unit(s.d)))))}, ${v3(unit(s.d))}`, `AxePlans ${id}, ${planeArgs(s.a!)}, ${planeArgs(s.b!)}`, `AxeRef ${id}, ${nm}`];
        else L = [`Axe ${id}, ${s.from === 'std' ? KIND[s.p!] : s.from === 'edge' ? 4 : s.from === 'face' ? 5 : 6}, ${v3(s.at ?? s.u ?? [0, 0, 0])}, ${v3(sub(s.o, mul(unit(s.d), dot(s.o, unit(s.d)))))}, ${v3(unit(s.d))}`, `AxeRef ${id}, ${nm}`]; break;
      }
      case 'helix': L = [...s.marks.map(p => `Temoin ${v3(p)}`), `Helice ${id}, ${nm}, ${str(s.sketch)}, ${n(s.pitch)}, ${n(s.turns)}, ${n(s.height)}, ${n(s.start)}, ${flag(s.cw)}, ${flag(s.reverse)}, ${n(s.taper)}, ${flag(s.taperOut)}`]; break;
      case 'draft': L = [expect, ...aim(s.faces), `Depouille ${id}, ${nm}, ${planeArgs(s.neutral)}, ${n(s.angle)}, ${flag(s.reverse)}`]; break;
      case 'scale': L = [expect, `Echelle ${id}, ${nm}, ${s.about === 'origin' ? 1 : 0}, ${n(s.f)}`]; break;
      case 'combine': L = [expect, ...aim([...(s.main ? [s.main] : []), ...s.bodies]), `Combiner ${id}, ${nm}, ${{ add: 15903, sub: 15902, common: 15901 }[s.mode]}`]; break;
      case 'move': { const [a, b] = euler(s.d, s.angle); L = [state, ...wit, ...aim(s.bodies), `Deplacer ${id}, ${nm}, ${v3(s.t)}, ${v3(s.o)}, ${v3(a)}, ${v3(b)}, ${flag(s.copy)}`]; break; }
      case 'delbody': L = [expect, ...aim(s.bodies), `OterCorps ${id}, ${nm}, ${flag(s.keep)}`]; break;
      case 'split': L = [s.drop ? expect : state, ...(s.drop ? [] : wit), `Fractionner ${id}, ${nm}, ${planeArgs(s.plane)}, ${flag(s.drop)}`]; break;
      case 'skpat': L = [expect, ...rep(s.seeds), `RepetEsq ${id}, ${nm}, ${str(s.sketch)}, ${flag(!s.origin)}`]; break;
      case 'thread': L = [expect, ...aim([s.edge]), `Filetage ${id}, ${nm}, ${n(s.dia)}, ${n(s.len)}, ${str(s.label)}`]; break;
    }
    void i; calls.push(add(L));
  });
  const head = [`' Piece : ${plain(name)}`, `' Macro SolidWorks creee par Atelier CAO : elle refait la piece avec ses esquisses et ses fonctions.`, `' Mode d'emploi : dans SolidWorks, Outils > Macro > Nouvelle ; enregistrer ; effacer le contenu,`, `' coller tout ce texte a la place, puis appuyer sur F5 (si une liste apparait, choisir main).`, 'Option Explicit'];
  // `main` est la dernière procédure : après le collage, le curseur s'y trouve et F5 la lance directement
  const main = ['Private Sub Lancer()', '    On Error Resume Next', `    Taille = ${n(Math.max(1, r.size))}`, '    If Not Demarrer() Then Exit Sub', ...calls.map(c => `    ${c}`), ...[...r.notes, ...extraNotes].map(t => `    Remarque ${str(t)}`), `    Terminer ${n(vol)}`, 'End Sub', '', 'Sub main()', '    Set swApp = Application.SldWorks', '    Lancer', 'End Sub'];
  return [...head, '', DECL, '', ...subs.flatMap(s => [s, '']), toolbox.trim(), '', ...main].join('\n').replace(/\n/g, '\r\n');
}
export const macroNote = (r: Recipe) => `${fmt(r.steps.filter(s => s.k !== 'sketch').length)} fonctions et ${fmt(r.steps.filter(s => s.k === 'sketch').length)} esquisses`;
