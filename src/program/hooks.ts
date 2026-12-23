import { useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from 'react';
import { useApp } from '../store/app';

/** Largeur et hauteur intérieures d'un élément, tenues à jour. `key` change quand l'élément n'est plus le même. */
export function useSize(ref: RefObject<HTMLElement | null>, key?: unknown) {
  const [s, setS] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const e = ref.current!, fit = () => setS((q) => (q.w === e.clientWidth && q.h === e.clientHeight ? q : { w: e.clientWidth, h: e.clientHeight })), o = new ResizeObserver(fit);
    fit(); o.observe(e);
    return () => o.disconnect();
  }, [ref, key]);
  return s;
}
/** Redessine à intervalle régulier pendant la simulation. */
export function useTick(on: boolean, ms = 100) {
  const [n, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { if (!on) return; const id = setInterval(tick, ms); return () => clearInterval(id); }, [on, ms]);
  return n;
}
/** Garde le même objet tant que ce qu'il montre ne change pas : un élément mémorisé ne se redessine pas pour rien. */
export function useSteady<T>() {
  const seen = useRef(new Map<string, { sig: string; v: T }>());
  return (key: string, sig: string, v: T): T => { const o = seen.current.get(key); if (o?.sig === sig) return o.v; seen.current.set(key, { sig, v }); return v; };
}
/** Fonctions dont la référence ne change jamais, et qui appellent toujours la dernière version. */
export function useStable<T extends Record<string, (...a: never[]) => unknown>>(f: T): T {
  const now = useRef(f);
  now.current = f;
  const [out] = useState(() => Object.fromEntries(Object.keys(f).map((k) => [k, (...a: never[]) => now.current[k](...a)])) as T);
  return out;
}
export const ZOOM = { min: 0.5, max: 2.2 };
export const setZoom = (z: number) => useApp.setState({ progZoom: Math.max(ZOOM.min, Math.min(ZOOM.max, Math.round(z * 100) / 100)) });
/** Zoom à deux doigts, ou Ctrl et molette : le point entre les doigts ne bouge pas. */
export function usePinch(ref: RefObject<HTMLElement | null>, key?: unknown) {
  useEffect(() => {
    const e = ref.current!;
    let d0 = 0, z0 = 1;
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const to = (z: number, x: number, y: number) => {
      const r = e.getBoundingClientRect(), was = useApp.getState().progZoom, px = x - r.left, py = y - r.top, sx = e.scrollLeft + px, sy = e.scrollTop + py;
      setZoom(z);
      const k = useApp.getState().progZoom / was;
      requestAnimationFrame(() => { e.scrollLeft = sx * k - px; e.scrollTop = sy * k - py; });
    };
    const start = (t: TouchEvent) => { if (t.touches.length === 2) { d0 = gap(t.touches); z0 = useApp.getState().progZoom; } };
    const move = (t: TouchEvent) => { if (t.touches.length !== 2 || !d0) return; t.preventDefault(); to((z0 * gap(t.touches)) / d0, (t.touches[0].clientX + t.touches[1].clientX) / 2, (t.touches[0].clientY + t.touches[1].clientY) / 2); };
    const end = () => { d0 = 0; };
    const wheel = (w: WheelEvent) => { if (!w.ctrlKey) return; w.preventDefault(); to(useApp.getState().progZoom * Math.exp(-w.deltaY / 300), w.clientX, w.clientY); };
    e.addEventListener('touchstart', start, { passive: true }); e.addEventListener('touchmove', move, { passive: false }); e.addEventListener('touchend', end); e.addEventListener('wheel', wheel, { passive: false });
    return () => { e.removeEventListener('touchstart', start); e.removeEventListener('touchmove', move); e.removeEventListener('touchend', end); e.removeEventListener('wheel', wheel); };
  }, [ref, key]);
}
