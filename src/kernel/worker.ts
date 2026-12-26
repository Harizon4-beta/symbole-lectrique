import init from 'replicad-opencascadejs';
import { CadError, errText } from './occ';
import { Engine } from './engine';
import type { MeshData } from '../core/types';

let engine: Engine | null = null;
const post = (msg: any, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, tr);
/** Les maillages en cache sont copiés, pas transférés. */
const copy = (m?: MeshData): MeshData | undefined => m && { ...m, pos: m.pos.slice(), nrm: m.nrm.slice(), idx: m.idx.slice(), groups: m.groups.slice(), epos: m.epos.slice(), egroups: m.egroups.slice() };
const bufs = (m?: MeshData | null) => m ? [m.pos.buffer, m.nrm.buffer, m.idx.buffer, m.groups.buffer, m.epos.buffer, m.egroups.buffer] as ArrayBuffer[] : [];

self.onmessage = async (ev: MessageEvent) => {
  const { id, m, a } = ev.data;
  try {
    if (m === 'init') { engine = new Engine(await init({ wasmBinary: a[0], print: () => {}, printErr: () => {} } as any)); post({ id, r: true }); return; }
    if (!engine) throw new CadError('Le moteur 3D n’est pas prêt.');
    if (m === 'rebuild') {
      await engine.prepare(a[0]);
      const r = engine.rebuild(a[0], a[1]); const mesh = copy(r.mesh), prevMesh = copy(r.prevMesh), tool = r.tool ? { op: r.tool.op, mesh: copy(r.tool.mesh)! } : r.tool;
      post({ id, r: { ...r, mesh, prevMesh, tool, heap: engine.heap() } }, [...new Set([...bufs(mesh), ...bufs(prevMesh), ...bufs(tool?.mesh)])]); return;
    }
    const r = (engine as any)[m](...a); post({ id, r });
  } catch (e) { post({ id, e: errText(e), user: e instanceof CadError }); }
};
