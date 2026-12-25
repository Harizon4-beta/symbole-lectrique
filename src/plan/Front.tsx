import { Fragment, memo } from 'react';
import { measure } from '../render/measure';
import { FONT } from '../render/SymbolG';
import { fr } from './catalog';
import type { Cabinet, Duct, Item, Plan } from './layout';
import type { Scene } from './scene';
import { shapeOf, type Prim } from './shapes';

/** Hauteur des textes, en mm réels, d'une vue de hauteur `h` lue à l'écran. */
export const textOf = (h: number) => Math.max(8, Math.min(26, h / 45));
/** Mélange deux teintes « #rrggbb ». */
export const mix = (a: string, b: string, t: number) => { const p = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16); return `#${[1, 3, 5].map((i) => Math.round(p(a, i) * (1 - t) + p(b, i) * t).toString(16).padStart(2, '0')).join('')}`; };
const long = (c: string) => (c.length === 4 ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c);
const top = (p: Prim) => (p.k === 'b' ? p.z + p.d : p.k === 'c' ? (p.ax === 'z' ? p.z + p.l : p.z + p.r) : p.k === 'p' ? Math.max(...p.pts.map((q) => q[1])) : p.z + 0.05);
const n1 = (x: number) => Math.round(x * 100) / 100;

/** Une forme vue de face. */
function Flat({ p }: { p: Prim }) {
  if (p.k === 't') { const w = p.s.length * p.fs * 0.56, k = p.max && w > p.max ? p.max / w : 1, fs = n1(p.fs * k); return p.s ? <text x={n1(p.x)} y={n1(p.y + fs * 0.36)} textAnchor="middle" fontFamily={FONT} fontSize={fs} fontWeight={p.bold ? 700 : 500} fill={p.c}>{p.s}</text> : null; }
  const c = long(p.c), line = { stroke: mix(c, '#000000', 0.38), strokeWidth: 0.35, ...(p.a ? { fillOpacity: p.a } : {}) };
  if (p.k === 'b') return <rect x={n1(p.x)} y={n1(p.y)} width={n1(p.w)} height={n1(p.h)} fill={c} {...line} />;
  if (p.k === 'p') { const y = p.pts.map((q) => q[0]), y0 = Math.min(...y); return <rect x={n1(p.x)} y={n1(y0)} width={n1(p.w)} height={n1(Math.max(...y) - y0)} fill={c} {...line} />; }
  const r2 = p.r2 ?? p.r;
  if (p.ax === 'z') return <><circle cx={n1(p.x)} cy={n1(p.y)} r={n1(p.r)} fill={r2 < p.r ? mix(c, '#000000', 0.12) : c} {...line} />{r2 !== p.r && <circle cx={n1(p.x)} cy={n1(p.y)} r={n1(r2)} fill={c} {...line} />}</>;
  // Cylindre couché ou debout : bandes d'ombre de part et d'autre d'un reflet.
  const band = (t: number) => (p.ax === 'x' ? `${n1(p.x)},${n1(p.y - p.r * t)} ${n1(p.x + p.l)},${n1(p.y - r2 * t)} ${n1(p.x + p.l)},${n1(p.y + r2 * t)} ${n1(p.x)},${n1(p.y + p.r * t)}` : `${n1(p.x - p.r * t)},${n1(p.y)} ${n1(p.x + p.r * t)},${n1(p.y)} ${n1(p.x + r2 * t)},${n1(p.y + p.l)} ${n1(p.x - r2 * t)},${n1(p.y + p.l)}`);
  return <><polygon points={band(1)} fill={mix(c, '#000000', 0.16)} {...line} /><polygon points={band(0.68)} fill={c} fillOpacity={p.a ?? 1} /><polygon points={band(0.24)} fill={mix(c, '#ffffff', 0.35)} fillOpacity={(p.a ?? 1) * 0.8} /></>;
}
/** Appareil vu de face, dans son repère. En façade, ce qui est derrière la porte reste caché. */
export const ItemFace = memo(function ItemFace({ i }: { i: Item }) { return <>{shapeOf(i).map((p, k) => [top(p), k, p] as const).filter(([z]) => i.on !== 'door' || z > 0.01).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, k, p]) => <Flat key={k} p={p} />)}</>; });

/** Goulotte ajourée. */
function DuctFace({ d }: { d: Duct }) {
  const L = d.v ? d.h : d.w, n = Math.floor(L / 12.5), slot = Math.min(12, (d.v ? d.w : d.h) * 0.24);
  const path = Array.from({ length: n }, (_, i) => { const a = (i + 0.5) * (L / n); return d.v ? `M${n1(d.x)} ${n1(d.y + a)}h${n1(slot)}M${n1(d.x + d.w)} ${n1(d.y + a)}h${n1(-slot)}` : `M${n1(d.x + a)} ${n1(d.y)}v${n1(slot)}M${n1(d.x + a)} ${n1(d.y + d.h)}v${n1(-slot)}`; }).join('');
  return <g><rect x={n1(d.x)} y={n1(d.y)} width={n1(d.w)} height={n1(d.h)} fill="#dfe3e8" stroke="#8b939d" strokeWidth={0.6} /><path d={path} stroke="#a9b1ba" strokeWidth={2.4} fill="none" /></g>;
}
/** Cote : ligne, traits de rappel, flèches et valeur. `x1,y1 → x2,y2` sur l'objet ; `off` éloigne la ligne. */
export function Dim({ x1, y1, x2, y2, off, s, fs = 11 }: { x1: number; y1: number; x2: number; y2: number; off: number; s?: string; fs?: number }) {
  const v = x1 === x2, L = v ? Math.abs(y2 - y1) : Math.abs(x2 - x1), a = v ? [x1 + off, Math.min(y1, y2)] : [Math.min(x1, x2), y1 + off], b = v ? [x1 + off, Math.max(y1, y2)] : [Math.max(x1, x2), y1 + off], h = Math.min(fs * 0.55, L / 3), t = s ?? fr(Math.round(L)), out = L < t.length * fs * 0.6 + 6;
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], sg = Math.sign(off), over = sg * fs * 0.2;
  return (
    <g stroke="#3d4a63" fill="none" strokeWidth={fs * 0.055}>
      <path d={v ? `M${x1 + sg * 3} ${a[1]}H${a[0] + sg * 3}M${x2 + sg * 3} ${b[1]}H${b[0] + sg * 3}M${a[0]} ${a[1]}V${b[1]}` : `M${a[0]} ${y1 + sg * 3}V${a[1] + sg * 3}M${b[0]} ${y2 + sg * 3}V${b[1] + sg * 3}M${a[0]} ${a[1]}H${b[0]}`} />
      <path fill="#3d4a63" stroke="none" d={v ? `M${a[0]} ${a[1]}l${-h * 0.32} ${h}h${h * 0.64}zM${b[0]} ${b[1]}l${-h * 0.32} ${-h}h${h * 0.64}z` : `M${a[0]} ${a[1]}l${h} ${-h * 0.32}v${h * 0.64}zM${b[0]} ${b[1]}l${-h} ${-h * 0.32}v${h * 0.64}z`} />
      <text stroke="none" fill="#26324a" fontFamily={FONT} fontWeight={600} fontSize={fs} textAnchor="middle" transform={v ? `translate(${m[0] + (sg < 0 ? -fs * 0.28 : fs * 1)} ${m[1]}) rotate(-90)` : `translate(${m[0]} ${m[1] + (sg < 0 ? -fs * 0.28 : fs * 1)})`} x={v ? 0 : 0} y={out && !v ? over : 0}>{t}</text>
    </g>
  );
}

const inside = (i: Item) => i.on === 'rail' || i.on === 'plate';
/** Repères des appareils : sur l'appareil s'il est assez large, sinon debout au-dessus de lui ; en façade, sous le bouton. */
function Tags({ list, fs, door }: { list: Item[]; fs: number; door?: boolean }) {
  const plate = (id: string, x: number, y: number, s: string, f: number, stand: boolean) => { const w = measure(s, f, true) + f * 0.4; return <g key={id} transform={`translate(${n1(x)} ${n1(y)})${stand ? ' rotate(-90)' : ''}`}><rect x={n1(-w / 2)} y={n1(-f * 0.62)} width={n1(w)} height={n1(f * 1.24)} rx={n1(f * 0.12)} fill="#ffffff" stroke="#26324a" strokeWidth={n1(f * 0.04)} /><text y={n1(f * 0.36)} textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize={n1(f)} fill="#1b2a44">{s}</text></g>; };
  return <>{list.filter((i) => i.look !== 'term' && i.tag && !i.mini && !i.id.endsWith('|poignée')).map((i) => {
    const s = i.tag, x = i.x + i.w / 2, W = (f: number) => measure(s, f, true) + f * 0.4; if (door) { const f = Math.min(fs, 14); return plate(i.id, x, i.y + i.h + f * 0.75, s, f, false); }
    if (i.look === 'hpu') return plate(i.id, x, i.y + i.h - (i.n ?? 200) * 0.75, s, fs, false);
    if (W(fs) <= i.w || !inside(i)) return plate(i.id, x, i.y + fs * 0.2, s, fs, false); const f = Math.min(fs, Math.max(i.w, 7) / 1.24); return plate(i.id, x, i.y - W(f) / 2 - 0.5, s, f, true);
  })}</>;
}
/** Noms des borniers, à gauche de la première borne de chaque groupe. */
function Strips({ c }: { c: Cabinet }) {
  const m = new Map<string, Item>(); for (const i of c.items) if (i.look === 'term') { const k = `${i.tag}|${i.y}`, o = m.get(k); if (!o || i.x < o.x) m.set(k, i); }
  return <>{[...m.values()].map((i) => <g key={i.id}><rect x={i.x - 1} y={i.y - 13} width={i.tag.length * 6 + 6} height={11} rx={1.5} fill="#ffffff" stroke="#26324a" strokeWidth={0.4} /><text x={i.x + 2} y={i.y - 4.4} fontFamily={FONT} fontWeight={700} fontSize={9} fill="#1b2a44">{i.tag}</text></g>)}</>;
}
/** Centre d'un appareil de façade : son perçage rond, sinon le milieu de sa découpe. */
export const holeOf = (i: Item): { x: number; y: number; round: boolean } => { const c = shapeOf(i).find((p) => p.k === 'c' && p.ax === 'z'), r = !!c && !/^(hmi|meter|display)$/.test(i.look); return r && c && c.k === 'c' ? { x: i.x + c.x, y: i.y + c.y, round: true } : { x: i.x + i.w / 2, y: i.y + i.h / 2, round: false }; };
/** Axes des perçages, cotés depuis le coin haut gauche de la porte. */
function Drill({ list, fs, x0 }: { list: Item[]; fs: number; x0: number }) {
  const holes = list.map(holeOf), axis = (l: number[]) => { let at = -Infinity; return [...new Set(l.map(Math.round))].sort((a, b) => a - b).map((v) => { at = Math.max(v, at + fs * 1.12); return [v, at]; }); }, off = fs * 0.8;
  return (
    <g stroke="#3d4a63" fill="none" strokeWidth={fs * 0.05}>
      {axis(holes.map((h) => h.x)).map(([v, at]) => { const low = Math.max(...holes.filter((h) => Math.round(h.x) === v).map((h) => h.y)); return <g key={`x${v}`}><path strokeDasharray={`${fs * 0.7} ${fs * 0.2} ${fs * 0.15} ${fs * 0.2}`} d={`M${v} ${low + 14}V${-off * 0.3}`} /><path d={`M${v} ${-off * 0.3}L${at} ${-off}V${-off * 1.5}`} /><text stroke="none" fill="#26324a" fontFamily={FONT} fontWeight={600} fontSize={fs * 0.85} transform={`translate(${at + fs * 0.3} ${-off * 1.7}) rotate(-90)`}>{fr(v - x0)}</text></g>; })}
      {axis(holes.map((h) => h.y)).map(([v, at]) => { const far = Math.max(...holes.filter((h) => Math.round(h.y) === v).map((h) => h.x)); return <g key={`y${v}`}><path strokeDasharray={`${fs * 0.7} ${fs * 0.2} ${fs * 0.15} ${fs * 0.2}`} d={`M${far + 14} ${v}H${x0 - off * 0.3}`} /><path d={`M${x0 - off * 0.3} ${v}L${x0 - off} ${at}H${x0 - off * 1.5}`} /><text stroke="none" fill="#26324a" fontFamily={FONT} fontWeight={600} fontSize={fs * 0.85} textAnchor="end" x={x0 - off * 1.7} y={at + fs * 0.3}>{fr(v)}</text></g>; })}
    </g>
  );
}
/** Perçage d'un appareil de façade : trou Ø 22 des boutons (CEI 60947-5-1), découpe DIN 43700 des appareils de mesure, sinon la notice. */
export function cutOf(i: Item): string {
  if (/^(push|mush|sel|key|lamp|dial|manual)$/.test(i.look)) return 'Ø 22,5'; if (i.look === 'panel') return ({ 48: '45 × 45', 72: '68 × 68', 96: '92 × 92', 144: '138 × 138' } as Record<number, string>)[i.w] ?? 'Selon la notice';
  return /^6AV2 ?123-2GB/.test(i.ref) ? '197 × 141' : 'Selon la notice';
}
/** Contour dessiné : le coffret, ou le seul dessus d'un pupitre vu en façade. */
export const outline = (c: Cabinet, door: boolean, whole = false) => (door && !whole && c.enc?.kind === 'desk' ? { x: 30, y: 0, w: c.w - 60, h: 400 } : { x: 0, y: 0, w: c.w, h: c.h });
export interface FrontProps { c: Cabinet; /** façade, porte fermée */ door?: boolean; /** pupitre entier, et non son seul dessus */ whole?: boolean; dims?: boolean; tags?: boolean; /** hauteur des textes, en mm réels */ fs?: number; pick?: string | null; onPick?: (i: Item | null) => void }
/** Coffret vu de face, porte retirée ou fermée, coté en millimètres. L'origine est le coin haut gauche de l'enveloppe. */
export const Front = memo(function Front({ c, door, whole, dims = true, tags = true, fs: size, pick, onPick }: FrontProps) {
  const e = c.enc, open = !door, soil = c.kind === 'terrain', unit = !e && !soil, list = c.items.filter((i) => (soil || unit ? true : i.on === 'top' || (open ? inside(i) : i.on === 'door'))).sort((a, b) => a.z + a.d - b.z - b.d || a.y - b.y), o = outline(c, !!door, whole), fs = size ?? textOf(o.h), ox = e ? (e.w - e.pw) / 2 : 0, desk = e?.kind === 'desk';
  const rows = [...new Set(c.rails.map((r) => r.y))].sort((a, b) => a - b), left = -fs * 1.6, mod = e?.kind === 'mod';
  return (
    <g>
      {soil && <><rect x={0} y={0} width={c.w} height={c.h} fill="#f4f6f9" /><rect x={-20} y={c.h} width={c.w + 40} height={14} fill="#b9c1cc" /></>}
      {e && !desk && <rect x={0} y={0} width={c.w} height={c.h} rx={4} fill={open ? '#eceff2' : '#e6e9ed'} stroke="#59616c" strokeWidth={1.4} />}
      {desk && <>{o.h === c.h && <rect x={20} y={360} width={c.w - 40} height={c.h - 360} fill="#e6e9ed" stroke="#59616c" strokeWidth={1.4} />}{door ? <rect x={30} y={0} width={c.w - 60} height={400} rx={4} fill="#eef1f4" stroke="#59616c" strokeWidth={1.4} /> : <><path d={`M30 60L${c.w - 30} 60L${c.w} 330H0Z`} fill="#eef1f4" stroke="#59616c" strokeWidth={1.4} /><rect x={0} y={330} width={c.w} height={34} fill="#d5dae0" stroke="#59616c" strokeWidth={1.4} /></>}</>}
      {e && open && !mod && e.kind !== 'buttons' && <rect x={ox} y={desk ? c.h - 540 : (e.h - e.ph) / 2} width={e.pw} height={desk ? 520 : e.ph} fill="#f8f9fa" stroke="#9aa3ae" strokeWidth={0.9} />}
      {open && c.rails.map((r, k) => <g key={k}><rect x={r.x} y={r.y - 17.5} width={r.w} height={35} fill="#ccd2d9" stroke="#8b939d" strokeWidth={0.5} /><path d={`M${r.x} ${r.y - 12.5}h${r.w}M${r.x} ${r.y + 12.5}h${r.w}`} stroke="#9aa3ae" strokeWidth={0.5} />{r.spare && <text x={r.x + r.w / 2} y={r.y + fs * 0.3} textAnchor="middle" fontFamily={FONT} fontSize={fs * 0.9} fill="#5b6675">Réserve</text>}</g>)}
      {open && c.ducts.map((d, k) => <DuctFace key={k} d={d} />)}
      {list.map((i) => <g key={i.id} data-item={i.id} transform={`translate(${n1(i.x)} ${n1(i.y)})`} {...(onPick ? { onClick: (ev) => { ev.stopPropagation(); onPick(i); }, style: { cursor: 'pointer' } } : {})}><ItemFace i={i} />{pick === i.id && <rect x={-2} y={-2} width={i.w + 4} height={i.h + 4} rx={2} fill="none" stroke="#7c2de8" strokeWidth={Math.max(1.5, fs * 0.16)} />}</g>)}
      {tags && open && <><Tags list={list} fs={fs} /><Strips c={c} /></>}{tags && !open && <Tags list={list} fs={fs} door />}
      {!soil && open && c.enc && [...c.glands].sort((a, b) => a.z - b.z).map((g, k) => <rect key={k} x={g.x - g.nut / 2} y={g.up ? -10 : c.h} width={g.nut} height={10} rx={1.5} fill="#4a5057" stroke="#23282d" strokeWidth={0.4} />)}
      {dims && !soil && <Fragment>
        <Dim x1={o.x} y1={o.h} x2={o.x + o.w} y2={o.h} off={fs * 2.6} fs={fs} />
        <Dim x1={o.x + o.w} y1={0} x2={o.x + o.w} y2={o.h} off={fs * 1.6} fs={fs} />
        {door && e && e.kind !== 'buttons' && list.length > 0 && <Drill list={list} fs={fs} x0={o.x} />}
        {open && !unit && rows.map((y, k) => <Dim key={y} x1={0} y1={k ? rows[k - 1] : 0} x2={0} y2={y} off={left} fs={fs * 0.8} />)}
        {open && !unit && rows.length > 0 && <Dim x1={0} y1={rows[rows.length - 1]} x2={0} y2={c.h} off={left} fs={fs * 0.8} />}
      </Fragment>}
    </g>
  );
});
/** Tous les coffrets vus de face, à leur hauteur au-dessus du sol. `fs` : textes d'un tracé sur papier, limités aux repères et aux cotes. */
export const Elevation = memo(function Elevation({ o, scene, dims, tags, pick, fs }: { o: Plan; scene: Scene; dims: boolean; tags: boolean; pick?: string; fs?: number }) {
  const l = scene.cabs, x0 = (l[0]?.box.min[0] ?? 0) - 130, x1 = (l[l.length - 1]?.box.max[0] ?? 1000) + 130, t = fs ?? 24;
  return (
    <g>
      <rect x={x0} y={0} width={x1 - x0} height={16} fill="#b9c1cc" /><path d={`M${x0} 0H${x1}`} stroke="#59616c" strokeWidth={2} />
      {l.map((q) => { const c = q.c, y = -(c.base + c.h), name = c.kind === 'terrain' ? c.title : fs ? c.tag : `${c.tag} ${c.title}`, size = fs ?? Math.max(20, Math.min(34, (c.w * 1.25) / (name.length * 0.52))), at = c.w + t * 1.5; return (
        <g key={q.key} data-cab={q.key} transform={`translate(${q.m[3]} ${y})`}>
          {c.enc?.kind === 'floor' && <rect x={0} y={c.h} width={c.w} height={c.base} fill="#4d5359" />}
          <Front c={c} whole door={c.enc?.kind === 'desk' || c.enc?.kind === 'buttons'} dims={false} tags={tags} pick={pick} />
          <text x={c.w / 2} y={-size * 0.7 + Math.min(0, ...c.items.map((i) => i.y))} textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize={size} fill="#26324a">{name}</text>
          {dims && c.enc && <><g stroke="#3d4a63" strokeWidth={t * 0.05} fill="none"><path d={`M${c.w + t * 1.1} 0H${at + t * 0.4}M${c.w + t * 0.4} ${c.h}H${at + t * 0.4}M${at} 0V${c.h + c.base}`} />{[0, c.h, c.h + c.base].map((v) => <path key={v} d={`M${at - t * 0.25} ${v + t * 0.25}l${t * 0.5} ${-t * 0.5}`} strokeWidth={t * 0.085} />)}</g>{[[c.h / 2, c.h], ...(c.base > 60 ? [[c.h + c.base / 2, c.base]] : [])].map(([v, s]) => <text key={v} transform={`translate(${at - t * 0.25} ${v}) rotate(-90)`} textAnchor="middle" fontFamily={FONT} fontWeight={600} fontSize={t} fill="#26324a">{fr(Math.round(s))}</text>)}</>}
        </g>); })}
      {o.cabs.length === 0 && <text x={500} y={-700} textAnchor="middle" fontFamily={FONT} fontSize={40} fill="#5b6675">Aucun appareil à placer</text>}
    </g>
  );
});
