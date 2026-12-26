import type { Viewer } from './viewer';

export interface PInfo { x: number; y: number; type: 'touch' | 'pen' | 'mouse'; tol: number; add: boolean }
export interface Handler {
  /** vrai si l'outil prend le geste en charge ; sinon navigation */
  down(p: PInfo): boolean; move(p: PInfo): void; up(p: PInfo, moved: boolean): void; cancel(): void;
  tap(p: PInfo, double: boolean): void; hover(p: PInfo | null): void; long(p: PInfo): void;
  nav(): 'rotate' | 'pan';
}

/** Un doigt : outil ou rotation ; deux doigts : déplacer/zoomer ; stylet : outil ; souris façon SolidWorks. */
export function bindGestures(el: HTMLElement, v: Viewer, h: Handler) {
  const touches = new Map<number, { x: number; y: number }>(); let main: number | null = null, mode: 'tool' | 'nav' | 'pinch' | null = null, navKind: 'rotate' | 'pan' = 'rotate'; let sx = 0, sy = 0, lx = 0, ly = 0, moved = false, timer = 0, lastTap = 0, tapX = 0, tapY = 0, longed = false;
  const info = (e: PointerEvent): PInfo => { const r = el.getBoundingClientRect(); const type = e.pointerType === 'pen' ? 'pen' : e.pointerType === 'mouse' ? 'mouse' : 'touch'; return { x: e.clientX - r.left, y: e.clientY - r.top, type, tol: type === 'touch' ? 20 : type === 'pen' ? 12 : 8, add: e.ctrlKey || e.shiftKey || e.metaKey }; };
  const stop = () => clearTimeout(timer);
  el.addEventListener('pointerdown', e => {
    const p = info(e); el.setPointerCapture(e.pointerId); stop(); h.hover(null); const act = document.activeElement; if (act instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(act.tagName)) act.blur();
    if (p.type === 'touch') { touches.set(e.pointerId, { x: p.x, y: p.y }); if (touches.size === 2) { if (mode === 'tool') h.cancel(); mode = 'pinch'; main = null; return; } if (touches.size > 2 || mode === 'pinch') return; }
    if (main !== null) return; main = e.pointerId; [sx, sy, lx, ly] = [p.x, p.y, p.x, p.y]; moved = longed = false;
    const middle = e.button === 1, right = e.button === 2 || e.button === 5; if (p.type !== 'touch' && (middle || right)) { mode = 'nav'; navKind = (middle && (e.ctrlKey || e.shiftKey)) || (right && p.type === 'mouse') ? 'pan' : 'rotate'; moved = right && p.type === 'mouse' ? false : true; if (navKind === 'rotate') v.startRotate(p.x, p.y); return; }
    if (h.down(p)) mode = 'tool'; else { mode = 'nav'; navKind = h.nav(); if (navKind === 'rotate') v.startRotate(p.x, p.y); }
    timer = window.setTimeout(() => { if (!moved && main !== null) { longed = true; if (mode === 'tool') h.cancel(); h.long(p); navigator.vibrate?.(12); } }, 520);
  });
  el.addEventListener('pointermove', e => {
    const p = info(e);
    if (p.type === 'touch' && touches.has(e.pointerId)) {
      if (mode === 'pinch' && touches.size >= 2) { const [a, b] = [...touches.values()]; const d0 = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; touches.set(e.pointerId, { x: p.x, y: p.y }); const [c, d] = [...touches.values()]; const d1 = Math.hypot(c.x - d.x, c.y - d.y), nx = (c.x + d.x) / 2, ny = (c.y + d.y) / 2; v.pan(nx - cx, ny - cy); if (d0 > 10) v.zoomAt(d1 / d0, nx, ny); return; }
      touches.set(e.pointerId, { x: p.x, y: p.y });
    }
    if (main === null && e.buttons === 0 && p.type !== 'touch') { h.hover(p); return; } if (e.pointerId !== main || longed) return;
    if (!moved && Math.hypot(p.x - sx, p.y - sy) > (p.type === 'touch' ? 9 : 4)) { moved = true; stop(); }
    if (mode === 'tool') h.move(p); else if (mode === 'nav' && moved) { if (navKind === 'pan') v.pan(p.x - lx, p.y - ly); else v.rotate(p.x - lx, p.y - ly); } [lx, ly] = [p.x, p.y];
  });
  const end = (e: PointerEvent, ok: boolean) => {
    const p = info(e); touches.delete(e.pointerId); stop(); if (mode === 'pinch') { if (!touches.size) mode = null; return; } if (e.pointerId !== main) return; main = null; const m = mode; mode = null; if (longed) return;
    if (!ok) { if (m === 'tool') h.cancel(); return; } if (m === 'tool') h.up(p, moved);
    if (!moved && e.button === 2) { h.long(p); return; }
    if (!moved && e.button !== 1) { const now = performance.now(), dbl = now - lastTap < 320 && Math.hypot(p.x - tapX, p.y - tapY) < 24; lastTap = dbl ? 0 : now; tapX = p.x; tapY = p.y; h.tap(p, dbl); }
  };
  el.addEventListener('pointerup', e => end(e, true)); el.addEventListener('pointercancel', e => end(e, false)); el.addEventListener('pointerleave', e => { if (main === null && e.pointerType !== 'touch') h.hover(null); });
  el.addEventListener('wheel', e => { e.preventDefault(); const r = el.getBoundingClientRect(); v.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0014)), e.clientX - r.left, e.clientY - r.top); }, { passive: false }); el.addEventListener('contextmenu', e => e.preventDefault());
  // sans cela, un « clic fantôme » tomberait sur le panneau ouvert par le geste
  el.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}
