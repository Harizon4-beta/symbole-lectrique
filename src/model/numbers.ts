import type { Project } from './types';
import { buildNetlist, nameNets, type Netlist } from './netlist';
import { numberSpot } from '../render/FolioSvg';

/** Un seul numéro affiché par équipotentielle et par folio, sur son fil le plus long. */
export function wireNumbers(p: Project, net: Netlist = buildNetlist(p)): Map<string, string> {
  const names = nameNets(p, net), out = new Map<string, string>();
  for (const f of p.folios) {
    const best = new Map<number, { id: string; len: number }>();
    for (const w of f.wires) {
      const r = net.uf.find(net.wires.get(w.id)!), len = numberSpot(w).len, b = best.get(r);
      if (!b || len > b.len) best.set(r, { id: w.id, len });
    }
    for (const [r, b] of best) if (names.get(r)) out.set(b.id, names.get(r)!);
  }
  return out;
}
