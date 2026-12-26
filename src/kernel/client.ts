import type { Feature, MassProps, MeshData, ProjView, RebuildResult, V3, ViewName } from '../core/types';
import type { Recipe } from '../core/recipe';
import wasmUrl from 'replicad-opencascadejs/wasm?url';

type Pending = { ok: (v: any) => void; ko: (e: Error) => void };

/** Moteur 3D dans un fil séparé ; peut être interrompu et relancé. */
export class Kernel {
  private w!: Worker; private n = 0; private wait = new Map<number, Pending>(); private wasm: ArrayBuffer | null = null; private blobs = new Map<string, Uint8Array>(); private sent = new Set<string>();
  ready!: Promise<void>;

  start(progress?: (p: number) => void): Promise<void> { return this.ready = this.boot(progress); }
  private async boot(progress?: (p: number) => void) {
    if (!this.wasm) {
      const r = await fetch(wasmUrl); if (!r.ok) throw new Error('Moteur 3D introuvable'); const total = 22942327; const chunks: Uint8Array[] = []; let got = 0; const rd = r.body?.getReader();
      if (rd) { for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; progress?.(Math.min(0.95, got / total)); } const all = new Uint8Array(got); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; } this.wasm = all.buffer; } else this.wasm = await r.arrayBuffer();
    }
    this.w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); this.sent.clear();
    this.w.onmessage = ev => { const { id, r, e } = ev.data; const p = this.wait.get(id); if (!p) return; this.wait.delete(id); e !== undefined ? p.ko(new Error(e)) : p.ok(r); };
    this.w.onerror = ev => { for (const p of this.wait.values()) p.ko(new Error(ev.message || 'Le moteur 3D s’est arrêté.')); this.wait.clear(); };
    await this.raw('init', [this.wasm]); progress?.(1);
  }
  private raw(m: string, a: any[]): Promise<any> { return new Promise((ok, ko) => { const id = ++this.n; this.wait.set(id, { ok, ko }); this.w.postMessage({ id, m, a }); }); }
  private async call(m: string, ...a: any[]) { await this.ready; return this.raw(m, a); }

  /** Interrompt un calcul bloqué et relance le moteur. */
  async restart() { this.w.terminate(); for (const p of this.wait.values()) p.ko(new Error('Calcul interrompu.')); this.wait.clear(); this.ready = this.boot(); await this.ready; }

  setBlobs(b: Map<string, Uint8Array>) { this.blobs = b; this.sent.clear(); }
  async rebuild(features: Feature[], opt: { preview?: string; known?: string[]; draft?: boolean }): Promise<RebuildResult & { heap: number }> {
    await this.ready; for (const f of features) if (f.type === 'import' && !this.sent.has(f.blob)) { const d = this.blobs.get(f.blob); if (d) { await this.raw('setBlob', [f.blob, d]); this.sent.add(f.blob); } }
    return this.raw('rebuild', [features, opt]);
  }
  exportStep(name: string): Promise<Uint8Array> { return this.call('exportStep', name); }
  exportMesh(defl: number, ang: number): Promise<MeshData> { return this.call('exportMesh', defl, ang); }
  recipe(): Promise<Recipe> { return this.call('recipe'); }
  mass(): Promise<MassProps> { return this.call('mass'); }
  distance(a: any, b: any): Promise<{ d: number; p: V3; q: V3 }> { return this.call('distance', a, b); }
  project(v: ViewName[]): Promise<Partial<Record<ViewName, ProjView>>> { return this.call('project', v); }
}
