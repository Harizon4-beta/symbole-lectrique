import { useEffect, useRef, useState } from 'react';
import type { Project } from '../model/types';
import { EMPTY_FRAME, Engine, type SimFrame } from '../sim/engine';

/** Plus long saut du temps simulé, en ms : au retour d'une page masquée, la simulation reprend où elle en était. `WORK` : temps de calcul à chaque image ; un schéma trop lourd tourne au ralenti, sans bloquer l'écran. */
const LEAP = 500, WORK = 30;

/** Fait tourner la simulation tant que `active` est vrai. */
export function useSim(project: Project | null, active: boolean) {
  const eng = useRef<Engine | null>(null);
  const [frame, setFrame] = useState<SimFrame>(EMPTY_FRAME);
  const clock = useRef({ real: 0, sim: 0 });
  const go = (e: Engine) => {
    const c = clock.current, now = performance.now(), f = e.step(c.sim + Math.min(LEAP, now - c.real), WORK);
    c.sim = e.time;
    c.real = now;
    return f;
  };
  useEffect(() => {
    if (!active || !project) { eng.current = null; setFrame(EMPTY_FRAME); return; }
    const e = new Engine(project);
    eng.current = e;
    clock.current = { real: performance.now(), sim: 0 };
    setFrame(e.frame);
    const id = setInterval(() => setFrame(go(e)), 50);
    return () => clearInterval(id);
  }, [active, project]);
  const act = (fn: (e: Engine) => void) => {
    const e = eng.current;
    if (!e) return;
    go(e);
    fn(e);
    setFrame(e.frame);
  };
  return {
    frame,
    usable: (id: string) => eng.current?.usable(id) ?? false,
    press: (id: string, ch = 0) => act((e) => e.press(id, ch)),
    release: (id: string) => act((e) => e.release(id)),
    /** Organe à toucher pour changer une entrée d'un programme. */
    handle: (prog: string, a: string) => eng.current?.handle(prog, a),
    poke: (prog: string, a: string) => act((e) => e.poke(prog, a)),
    reset: () => act((e) => e.reset()),
  };
}
export type Sim = ReturnType<typeof useSim>;
