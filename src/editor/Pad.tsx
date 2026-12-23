import { X } from 'lucide-react';
import { useState } from 'react';
import type { SymInst, SymbolDef } from '../model/types';
import type { Box } from '../model/geom';
import type { Sim } from './useSim';

/** Haut de la page occupé par l'état de la simulation. */
const TOP = 76;
/** Surface commune à deux rectangles. */
const common = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** Place libre la plus proche du symbole : elle laisse voir les écrans d'abord, le symbole ensuite, puis le reste du schéma. */
function place(w: number, h: number, at: Box, room: { w: number; h: number }, avoid: { b: Box; k: number }[]) {
  let best = { x: 8, y: TOP }, low = Infinity;
  for (let y = TOP; y === TOP || y + h <= room.h - 8; y += 16) for (let x = 8; x === 8 || x + w <= room.w - 8; x += 16) {
    const away = Math.hypot(x + w / 2 - at.x - at.w / 2, y + h / 2 - at.y - at.h / 2);
    const cost = avoid.reduce((a, q) => a + q.k * common(q.b, { x, y, w, h }), 6 * common(at, { x, y, w, h }) + away * 8);
    if (cost < low) { low = cost; best = { x, y }; }
  }
  return best;
}

/** Clavier, télécommande, codeur ou manette : ses touches, actives tant qu'on les tient. `at` : place du symbole à l'écran ; `room` : place disponible ; `avoid` : ce qu'il vaut mieux laisser visible, et son importance. */
export function Pad({ s, d, at, room, avoid, sim, onClose }: { s: SymInst; d: SymbolDef; at: Box; room: { w: number; h: number }; avoid: { b: Box; k: number }[]; sim: Sim; onClose: () => void }) {
  const rows = d.sim!.pad!, cols = Math.max(...rows.map((r) => r.length)), wide = Math.min(Math.max(...rows.flat().map((t) => t.length)) > 3 ? 72 : 56, (room.w - 34) / cols - 6);
  // Sur un petit écran, les touches se resserrent un peu : elles restent toutes visibles.
  const tall = Math.max(34, Math.min(48, (room.h - TOP - 60) / rows.length - 6)), w = cols * (wide + 6) + 18, h = rows.length * (tall + 6) + 52;
  const [pos, setPos] = useState(() => ({ ...place(w, h, at, room, avoid), room })), [down, setDown] = useState(0);
  if (pos.room.w !== room.w || pos.room.h !== room.h) setPos({ ...place(w, h, at, room, avoid), room });
  let n = 0;
  return (
    <div className="pad" data-testid="pad" style={{ left: pos.x, top: pos.y, width: w }} onPointerDown={(e) => e.stopPropagation()} role="group" aria-label={`Touches de ${s.tag}`}>
      <header><b>{s.tag}</b><button className="ico" aria-label="Fermer les touches" onClick={onClose}><X size={20} /></button></header>
      {rows.map((r, i) => (
        <div key={i} className="row">
          {r.map((t, j) => {
            const k = ++n;
            if (!t) return <i key={j} style={{ width: wide }} />;
            const up = () => { setDown(0); sim.release(s.id); };
            return (
              <button
                key={j} style={{ width: wide, height: tall }} className={down === k ? 'on' : ''}
                onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ } setDown(k); sim.press(s.id, k); }}
                onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}
              >{t}</button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
