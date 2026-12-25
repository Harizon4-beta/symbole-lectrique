import { isPad } from './enclosures';
import { EDGE, Mesh, VERT, type Move } from './mesh';
import type { P3 } from './route';
import { loopsOf, swing, WIRE0, type Box3, type CabScene, type Group, type Label, type Pick, type Scene } from './scene';

type M4 = Float32Array;
const mul = (a: M4, b: M4): M4 => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const model = (m: Move): M4 => new Float32Array([m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, m[3], m[7], m[11], 1]);
const ONE: Move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], ID = model(ONE);
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const look = (eye: P3, r: P3, u: P3, k: P3): M4 => new Float32Array([r[0], u[0], k[0], 0, r[1], u[1], k[1], 0, r[2], u[2], k[2], 0, -dot(r, eye), -dot(u, eye), -dot(k, eye), 1]);
/** Point de vue : cible, distance, lacet et site en radians. */
export interface Cam { t: P3; d: number; yaw: number; pitch: number }
const axes = (yaw: number, pitch: number): [P3, P3, P3] => { const [ca, sa, cb, sb] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]; return [[ca, 0, -sa], [-sa * sb, cb, -ca * sb], [sa * cb, sb, ca * cb]]; };
const FOV = (30 * Math.PI) / 180, SUN = unit([-0.32, 0.5, 0.82]), OPEN = 1.98;
/** Point de vue qui montre tout le volume donné. `ratio` : largeur sur hauteur. */
export function framing(b: Box3, ratio: number, yaw: number, pitch: number, air = 1.1): Cam {
  const t: P3 = [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as P3, [r, u, k] = axes(yaw, pitch), ty = Math.tan(FOV / 2) / air, tx = (Math.tan(FOV / 2) * ratio) / Math.min(air, 1.07); let d = 100;
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) { const q: P3 = [x - t[0], y - t[1], z - t[2]], zc = dot(q, k); d = Math.max(d, zc + Math.abs(dot(q, r)) / tx, zc + Math.abs(dot(q, u)) / ty); } return { t, d, yaw, pitch };
}

const HEAD = '#version 300 es\nprecision highp float;precision highp int;';
const VS = `${HEAD}layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 c;layout(location=3) in float i;uniform mat4 V,S,M;uniform float pick;uniform float dim;out vec3 wp;out vec3 wn;out vec4 col;out vec3 sp;flat out float hot;
void main(){hot=pick>0.&&abs(i-pick)<.5?1.:dim>0.&&i>=${WIRE0}.?-1.:0.;vec4 w=M*vec4(p,1.);wn=mat3(M)*n;if(hot>.5&&dim>0.)w.xyz+=wn*1.1;wp=w.xyz;col=c;vec4 s=S*w;sp=s.xyz*.5+.5;gl_Position=V*w;}`;
const FS = `${HEAD}precision highp sampler2DShadow;in vec3 wp;in vec3 wn;in vec4 col;in vec3 sp;flat in float hot;uniform vec3 eye,sun,bg,mid;uniform float shade,fade,solo;uniform sampler2DShadow sm;out vec4 o;
void main(){if(solo>0.){if(hot<.5)discard;o=vec4(.486,.176,.91,solo);return;}vec3 E=normalize(eye-wp),N=normalize(wn);if(dot(N,E)<0.)N=-N;float l=max(dot(N,sun),0.),s=1.;
if(shade>0.&&all(greaterThan(sp,vec3(0.)))&&all(lessThan(sp,vec3(1.)))){float b=.0006+.0016*(1.-l),t=1./2048.;s=0.;for(int x=0;x<2;x++)for(int y=0;y<2;y++)s+=texture(sm,vec3(sp.xy+(vec2(x,y)*1.4-.7)*t,sp.z-b));s*=.25;}
float k=.5+.08*N.y+.5*l*s+.1*max(dot(N,E),0.);vec3 c=col.rgb*col.rgb;if(hot>.5)c=mix(c,vec3(.27,.05,.82),.55);if(hot<-.5)c=mix(c,vec3(.6),.72);
vec3 q=c*k+pow(max(dot(N,normalize(E+sun)),0.),36.)*.1*s;q=sqrt(clamp(q,0.,1.));if(fade>0.){float r=length(wp.xz-mid.xz)/fade;q=mix(q,bg,smoothstep(.35,1.,r));}o=vec4(q,col.a);}`;
const LVS = `${HEAD}layout(location=0) in vec3 p;layout(location=2) in vec4 c;layout(location=3) in float i;uniform mat4 V,M;uniform float pick;out vec4 col;void main(){col=pick>0.&&abs(i-pick)<.5?vec4(.42,.12,.86,1.):c;gl_Position=V*(M*vec4(p,1.));}`;
const LFS = `${HEAD}in vec4 col;out vec4 o;void main(){o=vec4(col.rgb,col.a*.7);}`;
const TVS = `${HEAD}layout(location=0) in vec3 p;layout(location=1) in vec2 uv;layout(location=2) in vec4 c;uniform mat4 V,M;out vec2 q;out vec4 col;void main(){q=uv;col=c;gl_Position=V*(M*vec4(p,1.));}`;
const TFS = `${HEAD}in vec2 q;in vec4 col;uniform sampler2D at;out vec4 o;void main(){float a=texture(at,q).a*col.a;if(a<.02)discard;o=vec4(col.rgb,a);}`;
const DVS = `${HEAD}layout(location=0) in vec3 p;uniform mat4 S,M;void main(){gl_Position=S*(M*vec4(p,1.));}`, DFS = `${HEAD}void main(){}`;

interface Buf { vao: WebGLVertexArrayObject; n: number; lines?: WebGLVertexArrayObject; ln: number; kill: () => void }
interface TextBuf { vao: WebGLVertexArrayObject; n: number; tags: number }
interface CabBuf { s: CabScene; body: Buf; glass: Buf; cover: Buf; wires: Buf; door: Buf; doorGlass: Buf; doorWires: Buf; loops?: Buf; text: TextBuf; doorText: TextBuf }
interface Prog { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null }
export interface Shown { /** portes ouvertes */ open: boolean; /** couvercles des boîtes à boutons ouverts */ lid: boolean; /** couvercles des goulottes */ cover: boolean; wires: boolean; tags: boolean; /** un seul coffret, ou tout */ only: string | null; /** numéro mis en valeur */ pick: number; dark: boolean }
/** Relief dessiné par le processeur : images rares et simplifiées. */
const slowGpu = (gl: WebGL2RenderingContext) => { const x = gl.getExtension('WEBGL_debug_renderer_info'), s = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); return /swiftshader|llvmpipe|software|softpipe|emulat/i.test(s); };
export const has3d = (() => { let ok: boolean | undefined; return () => { if (ok === undefined) { try { const c = document.createElement('canvas'), g = c.getContext('webgl2'); ok = !!g; g?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { ok = false; } } return ok; }; })();

/** Vue 3D d'une implantation. Rien n'est redessiné tant que rien ne bouge. */
export class View3D {
  cam: Cam = { t: [0, 1000, 0], d: 3000, yaw: 0.3, pitch: 0.15 };
  shown: Shown = { open: true, lid: false, cover: false, wires: true, tags: true, only: null, pick: 0, dark: false };
  /** Rendu logiciel : ni ombres ni animations. */
  slow = false;
  private gl: WebGL2RenderingContext; private scene?: Scene; private bufs: CabBuf[] = []; private out?: { body: Buf; glass: Buf; text: TextBuf; cables: Buf }; private floor?: Buf;
  private solid!: Prog; private line!: Prog; private text!: Prog; private depth!: Prog; private atlas?: WebGLTexture; private sm?: { t: WebGLTexture; f: WebGLFramebuffer }; private blank?: WebGLTexture; private light: M4 = ID;
  private raf = 0; /** ouverture des portes et des couvercles, de 0 à 1 */ private t = { open: 1, lid: 0 }; private stale = true; private lost = false; private dead = false; private move?: { from: Cam; to: Cam; t0: number; ms: number }; private busy = 0; private beat = 0; private soft = 1;
  /** Point de vue visé, une fois le mouvement fini. */
  get goal() { return this.move?.to ?? this.cam; }
  /** Appelé après chaque image. */
  onDraw?: () => void;
  constructor(readonly canvas: HTMLCanvasElement, still = false) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); if (!gl) throw new Error('webgl2'); this.gl = gl; this.slow = slowGpu(gl); if (still) return this.init(), this;
    canvas.addEventListener('webglcontextlost', this.onLost); canvas.addEventListener('webglcontextrestored', this.onBack); this.init();
  }
  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; };
  private onBack = () => { this.lost = false; this.init(); if (this.scene) this.load(this.scene); };
  private prog(v: string, f: string): Prog {
    const gl = this.gl, p = gl.createProgram()!; for (const [k, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) { const o = gl.createShader(k)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o) ?? 'shader'); gl.attachShader(p, o); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'programme'); const m = new Map<string, WebGLUniformLocation | null>(); return { p, u: (n) => { if (!m.has(n)) m.set(n, gl.getUniformLocation(p, n)); return m.get(n)!; } };
  }
  private init() {
    const gl = this.gl; this.solid = this.prog(VS, FS); this.line = this.prog(LVS, LFS); this.text = this.prog(TVS, TFS); this.depth = this.prog(DVS, DFS); this.sm = undefined; this.atlas = undefined; this.floor = undefined; this.bufs = []; this.out = undefined;
    // Une carte de profondeur doit toujours être branchée, même sans ombres : sinon rien ne se dessine.
    this.blank = this.depthMap(1); if (this.slow) return; const t = this.depthMap(2048), f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (ok) this.sm = { t, f };
  }
  private depthMap(S: number): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, S, S); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t;
  }
  private up(m: Mesh): Buf {
    const gl = this.gl, vao = gl.createVertexArray()!, vb = gl.createBuffer()!, ib = gl.createBuffer()!, all: WebGLBuffer[] = [vb, ib]; let lines: WebGLVertexArrayObject | undefined; if (!m.m) return { vao, n: 0, ln: 0, kill: () => { gl.deleteVertexArray(vao); all.forEach((b) => gl.deleteBuffer(b)); } };
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, m.verts, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW);
    for (const [i, n, k, z, o] of [[0, 3, gl.FLOAT, false, 0], [1, 3, gl.BYTE, true, 12], [2, 4, gl.UNSIGNED_BYTE, true, 16], [3, 1, gl.FLOAT, false, 20]] as const) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, k, z, VERT, o); }
    if (m.e) { lines = gl.createVertexArray()!; const lb = gl.createBuffer()!; all.push(lb); gl.bindVertexArray(lines); gl.bindBuffer(gl.ARRAY_BUFFER, lb); gl.bufferData(gl.ARRAY_BUFFER, m.edges, gl.STATIC_DRAW); for (const [i, n, k, z, o] of [[0, 3, gl.FLOAT, false, 0], [2, 4, gl.UNSIGNED_BYTE, true, 12], [3, 1, gl.FLOAT, false, 16]] as const) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, k, z, EDGE, o); } }
    gl.bindVertexArray(null); return { vao, n: m.m, lines, ln: m.e, kill: () => { gl.deleteVertexArray(vao); if (lines) gl.deleteVertexArray(lines); all.forEach((b) => gl.deleteBuffer(b)); } };
  }
  /** Charge une scène ; le point de vue est conservé. */
  load(scene: Scene) {
    this.drop(); this.scene = scene; const gl = this.gl, write = this.letters(scene.cabs.flatMap((c) => [...c.body.labels, ...c.door.labels]).concat(scene.outside.labels));
    this.bufs = scene.cabs.map((s) => ({ s, body: this.up(s.body.solid), glass: this.up(s.body.glass), cover: this.up(s.cover), wires: this.up(s.wires), door: this.up(s.door.solid), doorGlass: this.up(s.door.glass), doorWires: this.up(s.doorWires), text: write(s.body), doorText: write(s.door) }));
    this.out = { body: this.up(scene.outside.solid), glass: this.up(scene.outside.glass), text: write(scene.outside), cables: this.up(scene.cables) }; this.stale = true; void gl; this.ask();
  }
  private drop() { const gl = this.gl; for (const b of this.bufs) { for (const k of [b.body, b.glass, b.cover, b.wires, b.door, b.doorGlass, b.doorWires, b.loops]) k?.kill(); gl.deleteVertexArray(b.text.vao); gl.deleteVertexArray(b.doorText.vao); } if (this.out) { this.out.body.kill(); this.out.glass.kill(); this.out.cables.kill(); gl.deleteVertexArray(this.out.text.vao); } this.bufs = []; this.out = undefined; if (this.atlas) gl.deleteTexture(this.atlas); this.atlas = undefined; }
  /** Dessine tous les textes dans une planche, et rend de quoi les poser. */
  private letters(all: Label[]) {
    const gl = this.gl, S = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number), cv = document.createElement('canvas'), g = cv.getContext('2d')!, key = (l: Label) => `${l.bold ? 1 : 0}${l.s}`, at = new Map<string, [number, number, number, number]>(); cv.width = cv.height = S; const list = new Map(all.map((l) => [key(l), l])); let px = 44;
    for (; px > 10; px = Math.floor(px * 0.8)) { at.clear(); let x = 8, y = 2; const H = Math.ceil(px * 1.24); for (const [k, l] of list) { g.font = `${l.bold ? 700 : 500} ${px}px Figtree, system-ui, sans-serif`; const w = Math.min(S - 12, Math.ceil(g.measureText(l.s).width) + 4); if (x + w > S) { x = 2; y += H + 2; } at.set(k, [x, y, w, H]); x += w + 2; } if (y + H <= S) break; }
    g.clearRect(0, 0, S, S); g.fillStyle = '#fff'; g.fillRect(0, 0, 5, 5); g.textBaseline = 'middle'; g.textAlign = 'center'; for (const [k, l] of list) { const [x, y, w, H] = at.get(k)!; g.font = `${l.bold ? 700 : 500} ${px}px Figtree, system-ui, sans-serif`; g.fillText(l.s, x + w / 2, y + H * 0.54, w); }
    const t = gl.createTexture()!; this.atlas = t; gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ani = gl.getExtension('EXT_texture_filter_anisotropic'); if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ani.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number)); cv.width = cv.height = 1;
    return (q: Group): TextBuf => {
      const l = [...q.labels.filter((x) => !x.tag), ...q.labels.filter((x) => x.tag)], f = new Float32Array(l.length * 18 * 6), b = new Uint8Array(f.buffer); let n = 0, tags = 0;
      const quad = (m: Move, x: number, y: number, z: number, w: number, h: number, u: [number, number, number, number], c: string) => { const col = parseInt(c.length === 4 ? c.slice(1).replace(/./g, '$&$&') : c.slice(1), 16); for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const X = x + (i - 0.5) * w, Y = y + (j - 0.5) * h, k = n * 6; f[k] = m[0] * X + m[1] * Y + m[2] * z + m[3]; f[k + 1] = m[4] * X + m[5] * Y + m[6] * z + m[7]; f[k + 2] = m[8] * X + m[9] * Y + m[10] * z + m[11]; f[k + 3] = (u[0] + i * u[2]) / S; f[k + 4] = (u[1] + j * u[3]) / S; b[k * 4 + 20] = col >> 16; b[k * 4 + 21] = (col >> 8) & 255; b[k * 4 + 22] = col & 255; b[k * 4 + 23] = 255; n++; } };
      for (const x of l) { if (x.tag && !tags) tags = n + 1; const [ux, uy, uw, uh] = at.get(key(x))!, k0 = x.fs / px, w0 = (uw - 4) * k0, k = x.max && w0 > x.max ? k0 * (x.max / w0) : k0; if (x.bg) { if (x.tag) quad(x.m, x.x, x.y, x.z, uw * k + x.fs * 0.6, x.fs * 1.36, [2, 2, 1, 1], '#26324a'); quad(x.m, x.x, x.y, x.z + 0.1, uw * k + x.fs * 0.46, x.fs * 1.22, [2, 2, 1, 1], x.bg); } quad(x.m, x.x, x.y, x.z + 0.2, uw * k, uh * k, [ux, uy, uw, uh], x.c); }
      const vao = gl.createVertexArray()!, vb = gl.createBuffer()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, f.subarray(0, n * 6), gl.STATIC_DRAW); for (const [i, c, ty, z, o] of [[0, 3, gl.FLOAT, false, 0], [1, 2, gl.FLOAT, false, 12], [2, 4, gl.UNSIGNED_BYTE, true, 20]] as const) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, c, ty, z, 24, o); } gl.bindVertexArray(null); return { vao, n, tags: tags ? tags - 1 : n };
    };
  }
  /** Change ce qui est montré. */
  set(s: Partial<Shown>) { const was = this.shown; this.shown = { ...was, ...s }; if (this.slow || still()) this.snap(); if (['open', 'lid', 'cover', 'wires', 'only'].some((k) => k in s && s[k as 'open'] !== was[k as 'open'])) this.stale = true; this.ask(); }
  /** Amène la caméra à un point de vue, en douceur si l'appareil suit. */
  go(to: Cam, ms = 420) { while (to.yaw - this.cam.yaw > Math.PI) to = { ...to, yaw: to.yaw - 2 * Math.PI }; while (to.yaw - this.cam.yaw < -Math.PI) to = { ...to, yaw: to.yaw + 2 * Math.PI }; if (!ms || this.slow || still()) { this.cam = to; this.move = undefined; } else this.move = { from: this.cam, to, t0: performance.now(), ms }; this.ask(); }
  orbit(dx: number, dy: number) { this.move = undefined; const c = this.cam; this.cam = { ...c, yaw: Math.max(-1.9, Math.min(1.9, c.yaw - dx * 0.0062)), pitch: Math.max(-0.12, Math.min(1.45, c.pitch + dy * 0.0062)) }; this.hot(); }
  pan(dx: number, dy: number) { this.move = undefined; const c = this.cam, [r, u] = axes(c.yaw, c.pitch), k = (2 * c.d * Math.tan(FOV / 2)) / Math.max(1, this.canvas.clientHeight), b = this.scene?.box, t = [0, 1, 2].map((i) => c.t[i] - r[i] * dx * k + u[i] * dy * k) as P3; if (b) for (let i = 0; i < 3; i++) t[i] = Math.max(b.min[i] - 300, Math.min(b.max[i] + 300, t[i])); this.cam = { ...c, t }; this.hot(); }
  /** Rapproche ou éloigne, autour du point touché. */
  zoom(k: number, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) { this.move = undefined; const c = this.cam, b = this.scene?.box, far = b ? Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) * 5 : 20000, d = Math.max(120, Math.min(far, c.d / k)), s = (2 * (c.d - d) * Math.tan(FOV / 2)) / Math.max(1, this.canvas.clientHeight), [r, u] = axes(c.yaw, c.pitch), dx = x - this.canvas.clientWidth / 2, dy = y - this.canvas.clientHeight / 2; this.cam = { ...c, d, t: [0, 1, 2].map((i) => c.t[i] + r[i] * dx * s - u[i] * dy * s) as P3 }; this.hot(); }
  private hot() { this.busy = performance.now(); this.ask(); }
  resize() { this.ask(); }
  ask() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.tick); }
  private tick = (now: number) => {
    this.raf = 0; if (this.dead || this.lost) return; let more = false;
    if (this.move) { const { from, to, t0, ms } = this.move, s = Math.min(1, Math.max(0, (now - t0) / ms)), e = s * s * (3 - 2 * s), mix = (a: number, b: number) => a + (b - a) * e; this.cam = { t: [0, 1, 2].map((i) => mix(from.t[i], to.t[i])) as P3, d: from.d * Math.pow(to.d / from.d, e), yaw: mix(from.yaw, to.yaw), pitch: mix(from.pitch, to.pitch) }; if (s < 1) more = true; else this.move = undefined; }
    for (const k of ['open', 'lid'] as const) { const goal = this.shown[k] ? 1 : 0, t = this.t[k]; if (t === goal) continue; const s = this.beat && now - this.beat < 100 ? (now - this.beat) / 420 : 0.04; this.t[k] = goal > t ? Math.min(1, t + s) : Math.max(0, t - s); this.stale = true; more = this.t[k] !== goal || more; }
    // Appareil lent : image allégée pendant le geste, nette dès qu'il s'arrête.
    const drag = now - this.busy < 160; if (drag && this.beat && now - this.beat < 400) { const ms = now - this.beat; if (ms > 45) this.soft = Math.max(0.5, this.soft - 0.1); else if (ms < 24) this.soft = Math.min(1, this.soft + 0.05); } this.beat = now;
    this.draw(drag ? this.soft : 1); this.onDraw?.(); if (more) this.ask(); else if (drag && this.soft < 1) { clearTimeout(this.rest); this.rest = window.setTimeout(() => this.ask(), 180); } else if (!drag) this.beat = 0;
  };
  private rest = 0;
  private boxes(): Box3 { const o = this.shown.only, c = this.scene!.cabs.find((q) => q.key === o); return c ? c.box : this.scene!.box; }
  private visible() { const o = this.shown.only; return this.bufs.filter((b) => !o || b.s.key === o); }
  /** Portes et couvercles dans la position demandée, sans mouvement. */
  private snap() { const { open, lid } = this.shown; this.t = { open: open ? 1 : 0, lid: lid ? 1 : 0 }; }
  /** Ouverture d'un coffret, de 0 à 1. Une boîte à boutons a la sienne : ses boutons sont sur le couvercle. */
  private ajar(s: CabScene): number { return ease(isPad(s.c) ? this.t.lid : this.t.open); }
  private angle(s: CabScene): number { return s.hinge.lift ? 0 : OPEN * this.ajar(s); }
  private doorM(b: CabBuf): M4 { return mul(model(b.s.m), model(swing(b.s.hinge, this.angle(b.s)))); }
  private draw(k = 1) {
    const gl = this.gl, cv = this.canvas, s = this.scene; if (!s || !this.out) return; const dpr = Math.min(this.slow ? 1 : 2, window.devicePixelRatio || 1) * k, W = Math.max(1, Math.round(cv.clientWidth * dpr)), H = Math.max(1, Math.round(cv.clientHeight * dpr)); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } this.paint(W, H);
    void gl;
  }
  private paint(W: number, H: number) {
    const gl = this.gl, s = this.scene!, v = this.shown, c = this.cam, [r, u, k] = axes(c.yaw, c.pitch), eye: P3 = [c.t[0] + k[0] * c.d, c.t[1] + k[1] * c.d, c.t[2] + k[2] * c.d], R = Math.hypot(s.box.max[0] - s.box.min[0], s.box.max[1], 1500) + 1500, near = Math.max(20, c.d - R), far = c.d + R * 1.6, f = 1 / Math.tan(FOV / 2);
    const P = new Float32Array([(f * H) / W, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]), V = mul(P, look(eye, r, u, k)), list = this.visible(), whole = !v.only, bg: P3 = v.dark ? [0.1, 0.115, 0.15] : [0.925, 0.94, 0.965];
    if (this.stale) { this.stale = false; for (const b of list) if (b.s.loops.length) { b.loops?.kill(); b.loops = this.up(loopsOf(b.s, this.angle(b.s))); } if (this.sm) this.shadows(list, whole); }
    gl.viewport(0, 0, W, H); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
    const q = this.solid; gl.useProgram(q.p); gl.uniformMatrix4fv(q.u('V'), false, V); gl.uniformMatrix4fv(q.u('S'), false, this.light); gl.uniform3fv(q.u('eye'), eye); gl.uniform3fv(q.u('sun'), SUN); gl.uniform3fv(q.u('bg'), bg); gl.uniform1f(q.u('pick'), v.pick); gl.uniform1f(q.u('dim'), v.pick >= WIRE0 ? 1 : 0); gl.uniform1f(q.u('shade'), this.sm ? 1 : 0); gl.uniform1f(q.u('fade'), 0); gl.uniform1f(q.u('solo'), 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.sm?.t ?? this.blank ?? null); gl.uniform1i(q.u('sm'), 1); gl.activeTexture(gl.TEXTURE0);
    const face = (b: Buf | undefined, m: M4) => { if (!b?.n) return; gl.uniformMatrix4fv(q.u('M'), false, m); gl.bindVertexArray(b.vao); gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_INT, 0); }, doors = (b: CabBuf) => !b.s.hinge.lift || this.ajar(b.s) < 0.5;
    // Sol et mur, fondus dans le lointain.
    const box = this.boxes(), mid: P3 = [(box.min[0] + box.max[0]) / 2, 0, (box.min[2] + box.max[2]) / 2], fade = Math.max(1800, (box.max[0] - box.min[0]) * 0.9 + 1400); if (!this.floor || this.dark !== v.dark) { this.dark = v.dark; this.floor?.kill(); this.floor = this.up(planes(v.dark)); }
    gl.uniform1f(q.u('fade'), fade); gl.uniform3fv(q.u('mid'), mid); face(this.floor, model([1, 0, 0, mid[0], 0, 1, 0, 0, 0, 0, 1, 0])); gl.uniform1f(q.u('fade'), 0);
    for (const b of list) { const m = model(b.s.m), d = this.doorM(b); face(b.body, m); if (v.cover) face(b.cover, m); if (v.wires) { face(b.wires, m); face(b.loops, m); } if (doors(b)) { face(b.door, d); if (v.wires) face(b.doorWires, d); } } if (whole) { face(this.out!.body, ID); if (v.wires) face(this.out!.cables, ID); }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    const l = this.line; gl.useProgram(l.p); gl.uniformMatrix4fv(l.u('V'), false, V); gl.uniform1f(l.u('pick'), v.pick && v.pick < WIRE0 ? v.pick : 0); const rim = (b: Buf, m: M4) => { if (!b.ln || !b.lines) return; gl.uniformMatrix4fv(l.u('M'), false, m); gl.bindVertexArray(b.lines); gl.drawArrays(gl.LINES, 0, b.ln); };
    for (const b of list) { const m = model(b.s.m); rim(b.body, m); if (v.cover) rim(b.cover, m); if (doors(b)) rim(b.door, this.doorM(b)); } if (whole) rim(this.out!.body, ID);
    const t = this.text; gl.useProgram(t.p); gl.uniformMatrix4fv(t.u('V'), false, V); gl.bindTexture(gl.TEXTURE_2D, this.atlas ?? null); gl.uniform1i(t.u('at'), 0); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2); const word = (b: TextBuf, m: M4) => { const n = v.tags ? b.n : b.tags; if (!n) return; gl.uniformMatrix4fv(t.u('M'), false, m); gl.bindVertexArray(b.vao); gl.drawArrays(gl.TRIANGLES, 0, n); };
    for (const b of list) { word(b.text, model(b.s.m)); if (doors(b)) word(b.doorText, this.doorM(b)); } gl.cullFace(gl.BACK); if (whole) { gl.cullFace(gl.FRONT); word(this.out!.text, ID); } gl.disable(gl.CULL_FACE); gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.useProgram(q.p); for (const b of list) { face(b.glass, model(b.s.m)); if (doors(b)) face(b.doorGlass, this.doorM(b)); } if (whole) face(this.out!.glass, ID);
    // Fil choisi : il se devine à travers les goulottes et les appareils.
    if (v.pick >= WIRE0) { gl.uniform1f(q.u('solo'), 0.5); gl.disable(gl.DEPTH_TEST); for (const b of list) { const m = model(b.s.m); face(b.wires, m); face(b.loops, m); if (doors(b)) face(b.doorWires, this.doorM(b)); } if (whole) face(this.out!.cables, ID); gl.enable(gl.DEPTH_TEST); }
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  private dark = false;
  /** Carte des ombres, vue du soleil. */
  private shadows(list: CabBuf[], whole: boolean) {
    const gl = this.gl, b = this.boxes(), wide = Math.max(0, ...list.map((x) => (x.s.hinge.lift || !x.s.door.solid.m || !this.ajar(x.s) ? 0 : x.s.c.w))), lo: P3 = [b.min[0] - wide * 0.5 - 60, Math.max(0, b.min[1] - 200), -10], hi: P3 = [b.max[0] + 60, b.max[1] + 20, b.max[2] + wide + 60], up: P3 = [0, 1, 0], k = SUN, r = unit([up[1] * k[2] - up[2] * k[1], up[2] * k[0] - up[0] * k[2], up[0] * k[1] - up[1] * k[0]]), u: P3 = [k[1] * r[2] - k[2] * r[1], k[2] * r[0] - k[0] * r[2], k[0] * r[1] - k[1] * r[0]];
    const e = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]; for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) [r, u, k].forEach((a, i) => { const q = dot([x, y, z], a); e[i * 2] = Math.min(e[i * 2], q); e[i * 2 + 1] = Math.max(e[i * 2 + 1], q); });
    const S = (i: number) => 2 / (e[i * 2 + 1] - e[i * 2]), T = (i: number) => -(e[i * 2 + 1] + e[i * 2]) / (e[i * 2 + 1] - e[i * 2]); this.light = mul(new Float32Array([S(0), 0, 0, 0, 0, S(1), 0, 0, 0, 0, -S(2), 0, T(0), T(1), -T(2), 1]), look([0, 0, 0], r, u, k));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sm!.f); gl.viewport(0, 0, 2048, 2048); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3); const d = this.depth; gl.useProgram(d.p); gl.uniformMatrix4fv(d.u('S'), false, this.light);
    const face = (x: Buf | undefined, m: M4) => { if (!x?.n) return; gl.uniformMatrix4fv(d.u('M'), false, m); gl.bindVertexArray(x.vao); gl.drawElements(gl.TRIANGLES, x.n, gl.UNSIGNED_INT, 0); }, v = this.shown;
    for (const x of list) { const m = model(x.s.m); face(x.body, m); if (v.cover) face(x.cover, m); if (v.wires) face(x.wires, m); if (!x.s.hinge.lift || this.ajar(x.s) < 0.5) face(x.door, this.doorM(x)); } if (whole) { face(this.out!.body, ID); if (v.wires) face(this.out!.cables, ID); } gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** Ce qui est touché : l'appareil le plus proche dont le volume est traversé, sinon un fil sous le doigt, sinon le coffret. Les portes fermées cachent l'intérieur. */
  hit(x: number, y: number): { pick?: Pick; wire?: number; cab?: string } | null {
    const s = this.scene; if (!s) return null; const cv = this.canvas, c = this.cam, [r, u, k] = axes(c.yaw, c.pitch), ty = Math.tan(FOV / 2), nx = ((x / cv.clientWidth) * 2 - 1) * ty * (cv.clientWidth / cv.clientHeight), ny = (1 - (y / cv.clientHeight) * 2) * ty, eye: P3 = [0, 1, 2].map((i) => c.t[i] + k[i] * c.d) as P3, dir = unit([0, 1, 2].map((i) => r[i] * nx + u[i] * ny - k[i]) as P3), open = (q: CabScene) => this.ajar(q) > 0.5, only = this.shown.only;
    const cast = (b: Box3, o: P3, d: P3, pad: number) => { let a = 0, z = Infinity; for (let i = 0; i < 3; i++) { const p = (b.min[i] - pad - o[i]) / (d[i] || 1e-9), q = (b.max[i] + pad - o[i]) / (d[i] || 1e-9); a = Math.max(a, Math.min(p, q)); z = Math.min(z, Math.max(p, q)); } return a <= z ? a : Infinity; }; let best: Pick | undefined, near = Infinity; const cabs = new Map(s.cabs.map((q) => [q.key, q])), pad = c.d * 0.004;
    for (const p of s.picks) { if (only && p.cab !== only) continue; const q = cabs.get(p.cab)!; if (!p.door && q.c.enc && !open(q) && p.item.on !== 'free' && p.item.on !== 'top' && !(q.c.enc.kind === 'desk' && p.item.on === 'door')) continue; if (p.door && q.hinge.lift && open(q)) continue; let o = eye, d = dir;
      if (p.door && !q.hinge.lift) { const t = this.angle(q), ax = q.m[3] + q.hinge.x, az = q.m[11] + q.hinge.z, cs = Math.cos(t), sn = Math.sin(t), turn = (v: P3, a: number, b: number): P3 => { const X = v[0] - a, Z = v[2] - b; return [cs * X + sn * Z + a, v[1], -sn * X + cs * Z + b]; }; o = turn(eye, ax, az); d = turn(dir, 0, 0); }
      const n = cast(p.box, o, d, pad); if (n < near) { near = n; best = p; } }
    if (best) return { pick: best, cab: best.cab }; if (this.shown.wires) { const w = this.wireAt(eye, dir, open, only); if (w) return w; } let cab: string | undefined; for (const q of s.cabs) { if (only && q.key !== only) continue; const n = cast(q.box, eye, dir, 0); if (n < near) { near = n; cab = q.key; } } return cab ? { cab } : null;
  }
  /** Fil dont le tracé passe au plus près du rayon, à un demi-doigt près. */
  private wireAt(eye: P3, dir: P3, open: (q: CabScene) => boolean, only: string | null): { wire: number; cab: string } | null {
    const s = this.scene!, tol = (18 * Math.tan(FOV / 2)) / Math.max(1, this.canvas.clientHeight); let n = 0, best: { wire: number; cab: string } | null = null, score = 1;
    for (const q of s.cabs) {
      const l = q.c.strands; if ((only && q.key !== only) || (q.c.enc && !open(q))) { n += l.length; continue; }
      const o: P3 = [eye[0] - q.m[3], q.m[7] - eye[1], eye[2] - q.m[11]], d: P3 = [dir[0], -dir[1], dir[2]];
      l.forEach((w, i) => { for (let k = 1; k < w.pts.length; k++) { const a = w.pts[k - 1], b = w.pts[k], u: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e: P3 = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], uu = dot(u, u), ud = dot(u, d), ue = dot(u, e), de = dot(d, e), den = uu - ud * ud, t = uu < 1e-6 ? 0 : Math.max(0, Math.min(1, den > 1e-6 ? (ud * de - ue) / den : 0)), z = de + t * ud; if (z < 1) continue; const g = Math.hypot(e[0] + u[0] * t - d[0] * z, e[1] + u[1] * t - d[1] * z, e[2] + u[2] * t - d[2] * z) / (w.od / 2 + z * tol); if (g < score) { score = g; best = { wire: n + i, cab: q.key }; } } }); n += l.length;
    } return best;
  }
  /** Image au format voulu, indépendante de l'écran. */
  shot(w: number, h: number, type = 'image/png'): string { const cv = this.canvas, was = [cv.width, cv.height]; cv.width = w; cv.height = h; this.snap(); this.stale = true; this.paint(w, h); const url = cv.toDataURL(type, 0.92); cv.width = was[0]; cv.height = was[1]; this.ask(); return url; }
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); clearTimeout(this.rest); this.canvas.removeEventListener('webglcontextlost', this.onLost); this.canvas.removeEventListener('webglcontextrestored', this.onBack); this.drop(); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
const ease = (t: number) => t * t * (3 - 2 * t);
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
function planes(dark: boolean): Mesh { const m = new Mesh(), c = dark ? '#232a38' : '#cbd3dd', w = dark ? '#1f2532' : '#dbe2ea', L = 30000; m.quad(ONE, [[-L, 0, -2], [L, 0, -2], [L, 0, L], [-L, 0, L]], [0, 1, 0], parseInt(c.slice(1), 16)); m.quad(ONE, [[-L, 0, -3], [L, 0, -3], [L, L, -3], [-L, L, -3]], [0, 0, 1], parseInt(w.slice(1), 16)); return m; }
