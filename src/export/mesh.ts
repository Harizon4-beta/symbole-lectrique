import { strToU8, zipSync } from 'fflate';
import type { MeshData } from '../core/types';

interface Tri { v: Float64Array; t: Uint32Array }

/** Soude les sommets par position : maillage étanche, un objet par corps. */
export function weld(m: MeshData, zUp: boolean): Tri[] {
  const n = Math.max(1, m.solids); const maps = Array.from({ length: n }, () => new Map<string, number>()), vs: number[][] = maps.map(() => []), ts: number[][] = maps.map(() => []);
  m.faces.forEach((f, i) => {
    const map = maps[f.solid], V = vs[f.solid], T = ts[f.solid]; const start = m.groups[i * 2], cnt = m.groups[i * 2 + 1];
    for (let k = start; k < start + cnt; k += 3) {
      const id = [0, 1, 2].map(j => {
        const p = m.idx[k + j] * 3, x = m.pos[p], y = m.pos[p + 1], z = m.pos[p + 2]; const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
        let q = map.get(key); if (q === undefined) { q = V.length / 3; map.set(key, q); V.push(x, zUp ? -z : y, zUp ? y : z); } return q;
      });
      if (id[0] !== id[1] && id[1] !== id[2] && id[0] !== id[2]) T.push(...id);
    }
  });
  return vs.map((v, i) => ({ v: new Float64Array(v), t: new Uint32Array(ts[i]) })).filter(x => x.t.length);
}

export function toSTL(m: MeshData, zUp: boolean): Uint8Array {
  const parts = weld(m, zUp); const n = parts.reduce((s, p) => s + p.t.length / 3, 0); const buf = new ArrayBuffer(84 + n * 50), d = new DataView(buf);
  new Uint8Array(buf).set(strToU8('Atelier CAO - STL binaire - mm')); d.setUint32(80, n, true); let o = 84;
  for (const { v, t } of parts) for (let i = 0; i < t.length; i += 3) {
    const p = [0, 1, 2].map(j => [v[t[i + j] * 3], v[t[i + j] * 3 + 1], v[t[i + j] * 3 + 2]]); const u = [0, 1, 2].map(k => p[1][k] - p[0][k]), w = [0, 1, 2].map(k => p[2][k] - p[0][k]);
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(c[0], c[1], c[2]) || 1;
    for (const x of [...c.map(x => x / l), ...p[0], ...p[1], ...p[2]]) { d.setFloat32(o, x, true); o += 4; } o += 2;
  }
  return new Uint8Array(buf);
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function to3MF(m: MeshData, name: string, color: string, zUp: boolean): Uint8Array {
  const f = (x: number) => String(+x.toFixed(5)); const parts = weld(m, zUp); const c = /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() + 'FF' : '#B9C0C8FF';
  const objs = parts.map(({ v, t }, i) => {
    const V: string[] = [], T: string[] = []; for (let k = 0; k < v.length; k += 3) V.push(`<vertex x="${f(v[k])}" y="${f(v[k + 1])}" z="${f(v[k + 2])}"/>`); for (let k = 0; k < t.length; k += 3) T.push(`<triangle v1="${t[k]}" v2="${t[k + 1]}" v3="${t[k + 2]}"/>`);
    return `<object id="${i + 2}" type="model" name="${esc(name)}${parts.length > 1 ? ' - corps ' + (i + 1) : ''}" pid="1" pindex="0"><mesh><vertices>${V.join('')}</vertices><triangles>${T.join('')}</triangles></mesh></object>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="fr-FR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(name)}</metadata><metadata name="Application">Atelier CAO</metadata><resources><basematerials id="1"><base name="Matière" displaycolor="${c}"/></basematerials>${objs.join('')}</resources><build>${parts.map((_, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  }, { level: 6 });
}
