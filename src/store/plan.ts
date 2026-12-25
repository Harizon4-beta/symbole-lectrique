import { planOf } from '../plan/layout';
import { recolor } from '../plan/rules';
import { commit, settle, toast, useApp } from './app';

const get = useApp.getState, set = useApp.setState;
/** Affiche l'implantation. `at` : coffret, vide pour l'ensemble ; `pick` : appareil ou symbole mis en valeur. */
export function openPlan(at = '', pick?: string) {
  settle();
  set((s) => ({ plan: { at, ...(s.plan?.flat ? { flat: true } : {}), ...(pick ? { pick } : {}) }, view: null, split: false, cur: null, tune: null, sel: [], rename: null, inspector: false, tool: 'select', dialog: null, panel: null }));
}
export const closePlan = () => set((s) => ({ plan: null, fit: s.fit + 1 }));
export const setPlan = (patch: Partial<NonNullable<ReturnType<typeof get>['plan']>>) => set((s) => (s.plan ? { plan: { ...s.plan, ...patch } } : {}));
/** Impose la taille d'une enveloppe ; sans `id`, l'application la choisit. */
export function setSize(key: string, id?: string) {
  const p = get().project!, { [key]: _, ...rest } = p.plan?.size ?? {}, size = id ? { ...rest, [key]: id } : rest;
  commit({ ...p, plan: { ...p.plan, size } });
}
/** Donne à chaque fil la couleur de son rôle ; une seule étape d'annulation. */
export function colorWires() {
  const p = get().project!, { p: q, n } = recolor(p, planOf(p));
  if (!n) { toast('Les couleurs suivent déjà le code usuel'); return; }
  commit(q); toast(`${n} fil${n > 1 ? 's' : ''} recoloré${n > 1 ? 's' : ''}`, true);
}
