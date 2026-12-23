import { LENT, type Built } from './check';
import { ADD, BACK, BIN, CALL, CMP, COPY, CST, CV, DUP, DivZero, GET, GETG, GETL, INC, INCL, INDEX, JMP, JNZ, JZ, LIT, LOC, MUL, NAT, ONCE, POP, PUT, PUTG, PUTK, PUTL, RET, RETV, SUB, SWITCH, UN, VIA, ZERO, bin, cmp, cv, un, wrap, type Val } from './ops';
import { I16, I32, isWide } from './types';

/** Fonction écrite en TypeScript. `s[i]` est sa première valeur, `n` leur nombre. Rend sa valeur, ou `AGAIN` pour être rappelée quand la carte aura avancé. */
export type Native = (m: Vm, s: any[], i: number, n: number) => Val | void | typeof AGAIN;
export const AGAIN = Symbol('again');
/** Arrêt du croquis, avec la raison à montrer. */
export class Halt extends Error { constructor(readonly msg: string) { super(msg); } }

/** Durée d'une instruction, en microsecondes. */
const STEP = 1;
const TAG = 0x53000000, INDEX_OF = 0xffffff;

/** Exécute un croquis traduit, par petites tranches de temps. `H` : ce que la carte offre aux fonctions internes. */
export class Vm<H = unknown> {
  readonly mem: Uint8Array;
  readonly view: DataView;
  /** Temps écoulé depuis la mise sous tension, et fin de l'attente en cours, en microsecondes. */
  us = 0;
  wake = 0;
  /** Le croquis s'est arrêté sur cette erreur. */
  fault?: { msg: string; line: number };
  /** Conseils donnés pendant l'exécution, une fois par ligne. */
  readonly hints = new Map<string, { msg: string; line: number }>();
  /** Une fonction interne demande que la carte se mette à jour avant de continuer. */
  sync = false;
  /** Interruptions en attente, avec la valeur à leur donner, et masquées par noInterrupts(). */
  private irq: { f: number; a?: Val }[] = [];
  masked = false;
  /** Instant où sonne la prochaine minuterie, et ce qu'elle fait alors. */
  bell = Infinity;
  strike: () => void = () => { this.bell = Infinity; };
  private s: Val[] = [];
  private sp = 0;
  private pc = 0;
  private fp = 0;
  private top = 0;
  private calls: number[] = [];
  private isr = -1;
  private slept = 0;

  constructor(readonly b: Built, private natives: Native[], readonly host: H) {
    this.mem = new Uint8Array(b.map.size);
    this.view = new DataView(this.mem.buffer);
    this.reset();
  }
  reset() {
    this.mem.fill(0);
    for (const [a, l] of this.b.image) this.mem.set(l, a);
    this.us = this.wake = this.sp = this.pc = this.slept = 0;
    this.fault = undefined; this.sync = this.masked = false; this.isr = -1;
    this.irq = []; this.calls = []; this.hints.clear(); this.bell = Infinity;
    this.fp = this.b.map.stack; this.top = this.fp + this.b.fns[0].frame;
    this.texts = [undefined]; this.free = []; this.limit = 512; this.ring = 0; this.blocks = [];
  }

  /* ── Mémoire ── */
  get(r: number, a: number): Val {
    const v = this.view;
    if (a < 64 || a >= this.mem.length) throw this.lost(a);
    switch (r) {
      case 1: return v.getInt8(a);
      case 3: return v.getInt16(a, true);
      case 4: return v.getUint16(a, true);
      case 5: return v.getInt32(a, true);
      case 6: return v.getUint32(a, true);
      case 7: return v.getBigInt64(a, true);
      case 8: return v.getBigUint64(a, true);
      case 9: return v.getFloat32(a, true);
      case 10: return v.getFloat64(a, true);
      default: return v.getUint8(a);
    }
  }
  put(r: number, a: number, x: Val) {
    const v = this.view;
    if (a < 64 || a >= this.mem.length) throw this.lost(a);
    switch (r) {
      case 3: case 4: v.setInt16(a, x as number, true); break;
      case 5: case 6: v.setInt32(a, x as number, true); break;
      case 7: case 8: v.setBigInt64(a, x as bigint, true); break;
      case 9: v.setFloat32(a, x as number, true); break;
      case 10: v.setFloat64(a, x as number, true); break;
      default: v.setUint8(a, x as number);
    }
  }
  private lost(a: number) { return new Halt(a < 64 ? 'Ce pointeur est vide (nul) : il ne désigne aucune variable' : 'Ce pointeur désigne un endroit hors de la mémoire'); }
  /** Vérifie que `n` octets existent à partir de `a`. */
  check(a: number, n: number) { if (n && (a < 64 || a + n > this.mem.length)) throw this.lost(a); }
  /** Texte terminé par un octet nul, un caractère par octet. */
  cstr(a: number, max = 0xffff): string { if (!a) return ''; if (a < 64) throw this.lost(a); let s = ''; for (let i = a; i < this.mem.length && this.mem[i] && s.length < max; i++) s += String.fromCharCode(this.mem[i]); return s; }
  /** Range un texte et son zéro final à partir de `a`. */
  setStr(a: number, s: string) { if (a < 64 || a + s.length >= this.mem.length) throw this.lost(a); for (let i = 0; i < s.length; i++) this.mem[a + i] = s.charCodeAt(i); this.mem[a + s.length] = 0; }

  /* Tas : new et malloc. */
  private blocks: { a: number; n: number }[] = [];
  malloc(n: number): number {
    const { heap, heapEnd } = this.b.map, l = this.blocks, size = Math.max(2, Math.ceil(n / 4) * 4);
    // La carte réelle garde de la place pour la pile.
    const end = this.b.target.esp ? heapEnd : heapEnd - 128;
    let at = heap, i = 0;
    for (; i < l.length && l[i].a - at < size; i++) at = l[i].a + l[i].n;
    if (at + size > end) return 0;
    l.splice(i, 0, { a: at, n: size });
    return at;
  }
  release(a: number) { if (!a) return; const i = this.blocks.findIndex((x) => x.a === a); if (i < 0) throw new Halt('Cette adresse n’a pas été donnée par new ou malloc, ou elle est déjà libérée'); this.blocks.splice(i, 1); }
  sizeOf(a: number) { return this.blocks.find((x) => x.a === a)?.n ?? 0; }
  freeBytes() { const { heap, heapEnd } = this.b.map; return heapEnd - heap - this.blocks.reduce((n, x) => n + x.n, 0); }

  /* Textes des String : la mémoire de la carte n'en contient que le numéro. Un texte ne change jamais, un nouveau le remplace. */
  private texts: (string | undefined)[] = [undefined];
  private free: number[] = [];
  private limit = 512;
  text(a: number): string { const h = this.view.getUint32(a, true); return h ? this.texts[h & INDEX_OF] ?? '' : ''; }
  setText(a: number, s: string) { this.view.setUint32(a, s ? this.keep(s) : 0, true); }
  private keep(s: string): number {
    if (!this.free.length && this.texts.length > this.limit) this.sweep();
    const i = this.free.pop() ?? this.texts.length;
    this.texts[i] = s;
    return (TAG | i) >>> 0;
  }
  /** Oublie les textes qu'aucune case de la mémoire ne désigne plus. */
  private sweep() {
    const live = new Set<number>(), { ram, stack } = this.b.map, step = this.b.target.esp ? 4 : 1, last = this.blocks[this.blocks.length - 1];
    const look = (a: number, z: number) => { for (; a + 4 <= z; a += step) if (this.mem[a + 3] === TAG >>> 24) live.add(this.view.getUint32(a, true) & INDEX_OF); };
    look(ram, last ? last.a + last.n : this.b.map.heap);
    look(stack, Math.min(this.top + 512, this.b.map.stackEnd));
    for (let i = 1; i < this.texts.length; i++) if (this.texts[i] !== undefined && !live.has(i)) { this.texts[i] = undefined; this.free.push(i); }
    this.limit = Math.max(512, live.size * 2);
  }
  /** Copie passagère d'un texte, pour c_str(). Une cinquantaine de textes courts y tiennent en même temps. */
  private ring = 0;
  lend(s: string): number {
    const size = LENT, base = this.mem.length - size, n = Math.min(s.length, size - 1);
    if (this.ring + n + 1 > size) this.ring = 0;
    const a = base + this.ring;
    this.setStr(a, s.slice(0, n));
    this.ring += n + 1;
    return a;
  }

  /* ── Messages ── */
  /** Ligne du croquis en cours, même au milieu d'une fonction de bibliothèque. */
  line(pc = this.pc): number { let l = this.b.lines[Math.max(0, pc - 1)] || this.b.lines[pc]; for (let i = this.calls.length - 3; !l && i >= 0; i -= 3) l = this.b.lines[Math.max(0, this.calls[i] - 1)]; return l || 0; }
  /** Conseil, dit une seule fois par ligne même si les nombres qu'il cite changent. */
  hint(msg: string, line = this.line()) { const k = `${line}:${msg.replace(/[-−]?\d+(?:[.,]\d+)?/g, '#')}`; if (this.hints.size < 20 && !this.hints.has(k)) this.hints.set(k, { msg, line }); }

  /* ── Exécution ── */
  /** Attend : l'exécution reprend `us` microsecondes plus tard. */
  sleep(us: number) { this.wake = this.us + Math.max(0, us); }
  /** Demande une interruption : la fonction `f` s'exécute dès que possible, avec la valeur `a`. */
  interrupt(f: number, a?: Val) { if (f && this.irq.length < 16 && !this.irq.some((x) => x.f === f && x.a === a)) this.irq.push({ f, a }); }
  get waiting() { return this.wake > this.us; }

  /** Avance jusqu'à l'instant `until`. S'arrête avant si `sync` est demandé. */
  run(until: number) {
    this.sync = false;
    if (this.fault) return;
    try { this.go(until); } catch (e) {
      const msg = e instanceof Halt ? e.msg : e instanceof DivZero ? 'Division par zéro' : undefined;
      if (msg === undefined) throw e;
      this.fault = { msg, line: this.line() };
    }
  }
  private go(until: number) {
    const { code, consts, fns, lines } = this.b, S = this.s, F = this.calls, end = this.b.map.stackEnd;
    let { pc, sp, fp, top } = this, n = 0, at = pc, lim = 0;
    /** Range l'état : l'exécution reprendra à `p`. */
    const save = (p: number) => { this.us += n * STEP; n = 0; this.pc = p; this.sp = sp; this.fp = fp; this.top = top; };
    /** Entre dans la fonction `id`, dont les valeurs sont sur la pile. */
    const enter = (id: number) => {
      const e = fns[id], base = top, z = base + e.frame, l = e.args;
      if (z > end) { save(at + 1); throw new Halt('Mémoire pleine : une fonction s’appelle elle-même sans fin, ou ses variables sont trop grandes'); }
      F.push(pc, fp, top);
      for (let i = l.length - 1; i >= 0; i--) { const q = l[i], v = S[--sp]; if (q.r < 0) this.copy(base + q.off, v as number, q.n); else this.put(q.r, base + q.off, v); }
      fp = base; top = z; pc = e.pc;
    };
    /** Avant de continuer : attentes, minuteries et interruptions. Faux : la tranche de temps est finie. */
    const ready = (): boolean => {
      for (;;) {
        if (this.us >= this.bell) this.strike();
        if (this.isr < 0 && this.irq.length && !this.masked) {
          const { f, a } = this.irq.shift()!, e = fns[f - 1];
          if (e && e.args.length < 2 && e.pc >= 0) { this.slept = this.wake; this.wake = 0; this.isr = F.length; if (e.args.length) S[sp++] = a ?? 0; enter(f - 1); }
        }
        const stop = Math.min(until, this.bell);
        if (this.wake > this.us) {
          this.us = Math.max(this.us, Math.min(this.wake, stop));
          if (this.us >= this.bell && this.us < until) continue;
          if (this.wake > this.us) return false;
        }
        lim = (stop - this.us) / STEP;
        return this.us < until;
      }
    };
    if (!ready()) { save(pc); return; }
    for (;;) {
      n++;
      at = pc;
      switch (code[pc++]) {
        case LIT: S[sp++] = code[pc++]; break;
        case CST: S[sp++] = consts[code[pc++]] as Val; break;
        case LOC: S[sp++] = fp + code[pc++]; break;
        case DUP: S[sp] = S[sp - 1]; sp++; break;
        case POP: sp--; break;
        case GET: { this.pc = at + 1; const v = this.get(code[pc++], S[sp - 1] as number); S[sp - 1] = v; break; }
        case PUT: this.pc = at + 1; sp -= 2; this.put(code[pc++], S[sp] as number, S[sp + 1]); break;
        case PUTK: { this.pc = at + 1; const v = S[--sp]; this.put(code[pc++], S[sp - 1] as number, v); S[sp - 1] = v; break; }
        case GETL: S[sp++] = this.get(code[pc], fp + code[pc + 1]); pc += 2; break;
        case PUTL: this.put(code[pc], fp + code[pc + 1], S[--sp]); pc += 2; break;
        case GETG: S[sp++] = this.get(code[pc], code[pc + 1]); pc += 2; break;
        case PUTG: this.put(code[pc], code[pc + 1], S[--sp]); pc += 2; break;
        case COPY: { this.pc = at + 1; const b = S[--sp] as number; this.copy(S[sp - 1] as number, b, code[pc++]); break; }
        case ZERO: { this.pc = at + 1; const k = S[--sp] as number, a = S[--sp] as number; if (a < 64 || a + k > this.mem.length) throw this.lost(a); this.mem.fill(0, a, a + k); n += k >> 2; break; }
        case BIN: {
          const f = code[pc], r = code[pc + 1], b = S[--sp], a = S[sp - 1];
          pc += 2;
          this.pc = at + 1;
          const v = S[sp - 1] = bin(f, r, a, b);
          // Un dépassement d'entier est toujours une erreur du croquis : la carte rendrait un nombre faux sans rien dire.
          if (f <= MUL && (r === I16 || r === I32) && v !== (f === ADD ? (a as number) + (b as number) : f === SUB ? (a as number) - (b as number) : (a as number) * (b as number)) && lines[at]) { save(at + 1); this.over(f, r, a as number, b as number); pc = at + 3; lim = (until - this.us) / STEP; }
          break;
        }
        case UN: S[sp - 1] = un(code[pc], code[pc + 1], S[sp - 1]); pc += 2; break;
        case CMP: { const b = S[--sp]; S[sp - 1] = cmp(code[pc++], S[sp - 1], b); break; }
        case CV: S[sp - 1] = cv(code[pc], code[pc + 1], S[sp - 1]); pc += 2; break;
        case INC: {
          this.pc = at + 1;
          const r = code[pc], d = S[--sp], a = S[sp - 1] as number, v = this.get(r, a), w = wrap(r, isWide(r) ? (v as bigint) + (d as bigint) : (v as number) + (d as number));
          this.put(r, a, w);
          S[sp - 1] = code[pc + 1] ? v : w;
          pc += 2;
          break;
        }
        case INCL: { const r = code[pc], a = fp + code[pc + 1]; this.put(r, a, wrap(r, (this.get(r, a) as number) + code[pc + 2])); pc += 3; break; }
        case INDEX: {
          const i = S[--sp] as number, k = code[pc];
          if (!(i >= 0 && i < k)) { this.pc = at + 1; const s = consts[code[pc + 2]] as string; throw new Halt(`La case ${i} ${s ? `du tableau « ${s} »` : 'de ce tableau'} n’existe pas : ${k > 1 ? `ses ${k} cases vont de 0 à ${k - 1}` : 'il n’a que la case 0'}`); }
          S[sp - 1] = (S[sp - 1] as number) + i * code[pc + 1];
          pc += 3;
          break;
        }
        case JMP: pc = code[pc]; break;
        case JZ: pc = S[--sp] ? pc + 1 : code[pc]; break;
        case JNZ: pc = S[--sp] ? code[pc] : pc + 1; break;
        case BACK: pc = code[pc]; if (n >= lim) { save(pc); if (!ready()) { save(pc); return; } } break;
        case SWITCH: { const t = consts[code[pc]] as { t: Map<number, number>; other: number }; pc = t.t.get(Number(S[--sp])) ?? t.other; break; }
        case CALL: enter(code[pc++]); break;
        case VIA: {
          const k = code[pc++], v = S[--sp] as number, e = fns[v - 1];
          if (!e || e.args.length !== k) { this.pc = at + 1; throw new Halt(v ? 'Ce pointeur ne désigne pas une fonction' : 'Ce pointeur de fonction est vide : aucune fonction ne lui a été donnée'); }
          enter(v - 1);
          break;
        }
        case RET: case RETV: {
          top = F.pop()!; fp = F.pop()!; pc = F.pop()!;
          if (F.length === this.isr) { this.isr = -1; if (code[at] === RETV) sp--; save(pc); this.wake = this.slept; if (!ready()) { save(pc); return; } }
          break;
        }
        case ONCE: if (this.mem[code[pc]]) pc = code[pc + 1]; else { this.mem[code[pc]] = 1; pc += 2; } break;
        case NAT: {
          const k = code[pc + 1];
          save(at + 1);
          const v = this.natives[code[pc]](this as Vm, S, sp - k, k);
          if (v === AGAIN) { pc = at; save(pc); if (this.sync) return; if (!ready()) { save(pc); return; } break; }
          sp -= k;
          if (code[pc + 2]) S[sp++] = v as Val;
          pc += 3;
          if (this.wake > this.us || this.us >= until || this.us >= this.bell || this.irq.length) { save(pc); if (!ready()) { save(pc); return; } } else lim = (Math.min(until, this.bell) - this.us) / STEP;
          if (this.sync) { save(pc); return; }
          break;
        }
        default: throw new Halt('Le croquis est terminé');
      }
    }
  }
  private copy(a: number, b: number, n: number) { if (a < 64 || b < 64 || a + n > this.mem.length || b + n > this.mem.length) throw this.lost(Math.min(a, b)); this.mem.copyWithin(a, b, b + n); }
  private over(f: number, r: number, a: number, b: number) {
    const s = f === ADD ? '+' : f === SUB ? '-' : '×', max = r === I16 ? 32767 : 2147483647;
    this.hint(`${a} ${s} ${b < 0 ? `(${b})` : b} = ${f === ADD ? a + b : f === SUB ? a - b : a * b} dépasse la capacité de cet entier (${max} au plus) : le résultat est faux. ${r === I16 ? 'Utilisez une variable « long », ou écrivez (long) devant le premier nombre' : 'Utilisez une variable « long long » ou « float »'}`);
  }
}
