import { useEffect, useRef, useState } from 'react';
import type { Project } from '../model/types';
import { EMPTY_FRAME, Engine, type SimFrame } from '../sim/engine';

/** Fait tourner la simulation tant que `active` est vrai. */
export function useSim(project: Project | null, active: boolean) {
  const eng = useRef<Engine | null>(null);
  const [frame, setFrame] = useState<SimFrame>(EMPTY_FRAME);
  const t0 = useRef(0);
  useEffect(() => {
    if (!active || !project) { eng.current = null; setFrame(EMPTY_FRAME); return; }
    const e = new Engine(project);
    eng.current = e;
    t0.current = performance.now();
    setFrame(e.frame);
    const id = setInterval(() => setFrame(e.step(performance.now() - t0.current)), 50);
    return () => clearInterval(id);
  }, [active, project]);
  const act = (fn: (e: Engine) => void) => {
    const e = eng.current;
    if (!e) return;
    e.now = performance.now() - t0.current;
    fn(e);
    setFrame(e.frame);
  };
  return {
    frame,
    usable: (id: string) => eng.current?.usable(id) ?? false,
    press: (id: string, ch = 0) => act((e) => e.press(id, ch)),
    release: (id: string) => act((e) => e.release(id)),
    reset: () => act((e) => e.reset()),
  };
}
export type Sim = ReturnType<typeof useSim>;
