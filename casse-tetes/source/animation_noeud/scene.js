// Scène 3D du Nœud. DATA vient de anim_noeud.py : pièces réelles et positions clés, contrôlées sans chevauchement.
const COL = { 1: '#e4674a', 2: '#ecb23c', 3: '#1f8f90', 4: '#3f70b5', 5: '#86ad6c', 6: '#a77cc4' };
const TXT = [
  ['Repère tes six barres', 'Pose chaque barre sur sa grande face plate, creux vers le haut. Compare, puis écris son numéro au crayon.'],
  ['La 1 dans la 5', 'Mets la 5 debout. Glisse la 1 dans son creux, jusqu’à la butée.'],
  ['La 2 sur la 3', 'Retourne les deux barres, creux vers le bas. Glisse la 2 sur la 3 et aligne-les comme ici.'],
  ['Réunis les deux paires', 'Glisse la paire 1-5 dans la paire 2-3, jusqu’à la butée.'],
  ['La 4 dans la 6', 'Mets la 6 debout. Bascule la 4 sur le côté, puis glisse-la dans la 6 jusqu’à la butée.'],
  ['Décale la 1', 'Dans le groupe de quatre, sors la 1 de 1 cm, jusqu’à la butée.'],
  ['Décale la 6, deux fois', 'Dans la paire 4-6, glisse la 6 de 1 cm vers le fond, puis de 1 cm sur le côté.'],
  ['Rentre la paire 4-6', 'Pousse-la d’un bloc jusqu’à la butée. Les barres ne sont pas alignées : c’est normal.'],
  ['La 5 avance', 'Glisse seulement la 5 de 1 cm, jusqu’à la butée.'],
  ['La 1 rentre', 'Pousse la 1 de 1 cm, jusqu’à la butée.'],
  ['La 3 recule', 'Pousse la 3 de 1 cm, jusqu’à la butée.'],
  ['La 6 rentre', 'Glisse la 6 de 1 cm, jusqu’à la butée.'],
  ['La 3 et la 6 ensemble', 'Glisse les deux en même temps de 1 cm, jusqu’à la butée.'],
  ['La 5 ferme le Nœud', 'Pousse la 5 de 1 cm. Tout s’aligne.'],
  ['C’est fermé', 'Pour le démonter, refais tout à l’envers, en commençant par la 5.'],
];
function makeScene(T, data, canvas) {
  const V = (x, y, z) => new T.Vector3(x, y, z), DIR = V(1, -1.15, 0.8).normalize();
  const gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.outputEncoding = T.sRGBEncoding; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.setClearColor(0, 0);
  const S = new T.Scene(), cam = new T.PerspectiveCamera(22, 1, 10, 6000); cam.up.set(0, 0, 1);
  S.add(new T.HemisphereLight(0xffffff, 0xb9b2a6, 0.95));
  const sun = new T.DirectionalLight(0xffffff, 0.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 1, far: 900 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.3; sun.shadow.radius = 4;
  S.add(sun, sun.target);
  const floor = new T.Mesh(new T.PlaneGeometry(4000, 4000), new T.ShadowMaterial({ opacity: 0.2 })); floor.receiveShadow = true; floor.position.z = -0.1; S.add(floor);
  // ----- barres et numéros
  const bars = {}, AX = { 1: 'x', 2: 'x', 3: 'y', 4: 'y', 5: 'z', 6: 'z' };
  const badge = n => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 9; g.strokeStyle = '#17181c'; g.stroke();
    g.fillStyle = '#17181c'; g.font = '700 82px Rubik, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 64, 70);
    const tx = new T.CanvasTexture(c); tx.encoding = T.sRGBEncoding;
    const s = new T.Sprite(new T.SpriteMaterial({ map: tx, depthTest: false, transparent: true })); s.scale.setScalar(10); s.renderOrder = 8; return s;
  };
  for (const i in data.mesh) {
    let g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(data.mesh[i].v), 3)); g.setIndex(data.mesh[i].f); g = g.toNonIndexed(); g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ roughness: 0.65, metalness: 0 })); m.castShadow = m.receiveShadow = true;
    const l = new T.LineSegments(new T.EdgesGeometry(g, 30), new T.LineBasicMaterial({ color: 0x17181c, transparent: true, opacity: 0.45 }));
    const o = new T.Group(); o.add(m, l); S.add(o); const b = badge(i); S.add(b); bars[i] = { o, m, l, b, col: new T.Color(COL[i]).convertSRGBToLinear() };
  }
  // ----- flèches
  const arrows = [0, 1].map(() => {
    const G = new T.Group(), put = (col, k, ord) => {
      const M = new T.MeshBasicMaterial({ color: new T.Color(col).convertSRGBToLinear(), depthTest: false, transparent: true }), a = new T.Mesh(new T.CylinderGeometry(1.7 + k, 1.7 + k, 15 + k, 20), M), c = new T.Mesh(new T.ConeGeometry(5 + k * 1.9, 10 + k * 2.6, 28), M);
      a.position.y = 7.5; c.position.y = 20 + k * 0.35; a.renderOrder = c.renderOrder = ord; G.add(a, c);
    };
    put('#ffffff', 1, 9); put('#17181c', 0, 10); S.add(G); return G;
  });
  // ----- positions
  const ease = x => x * x * (3 - 2 * x), qa = new T.Quaternion(), qb = new T.Quaternion();
  const poseAt = (s, t) => {
    const K = s.k; let n = 0; while (n < K.length - 2 && t > K[n + 1][0]) n++;
    const [t0, A] = K[n], [t1, B] = K[n + 1], x = ease(Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)))), out = {};
    for (const i in A) { const a = A[i], b = B[i]; qa.set(a[3], a[4], a[5], a[6]); qb.set(b[3], b[4], b[5], b[6]); const q = new T.Quaternion(); q.copy(qa).slerp(qb, x); out[i] = { p: V(a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x, a[2] + (b[2] - a[2]) * x), q }; }
    return out;
  };
  // points à garder dans le cadre, pour toute la durée de l'étape
  const fit = data.steps.map(s => {
    const P = [], add = f => { for (const i in f) { const a = f[i], q = new T.Quaternion(a[3], a[4], a[5], a[6]), h = AX[i] === 'x' ? [30, 10, 10] : AX[i] === 'y' ? [10, 30, 10] : [10, 10, 30]; for (let c = 0; c < 8; c++) P.push(V(c & 1 ? h[0] : -h[0], c & 2 ? h[1] : -h[1], c & 4 ? h[2] : -h[2]).applyQuaternion(q).add(V(a[0], a[1], a[2]))); } };
    s.k.forEach(k => add(k[1]));
    for (const a of s.ar) { const v = V(...a[3]).normalize(), A = poseAt(s, a[0]); for (const i of a[2]) P.push(A[i].p.clone().addScaledVector(v, -(Math.abs(v[AX[i]]) > 0.5 ? 64 : 44)).add(V(0, 0, AX[i] === 'z' ? 25 : 0))); }
    return P;
  });
  const end = fit.slice(8).flat(); for (let n = 8; n < fit.length; n++) fit[n] = end; // même cadrage pendant toute la fermeture
  const steps = data.steps, grey = new T.Color('#d8d3ca').convertSRGBToLinear();
  function frame(n, dir, w, h) {
    const P = fit[n], c = new T.Box3().setFromPoints(P).getCenter(V()), k = Math.tan(11 * Math.PI / 180); cam.aspect = w / h; let d = 700;
    for (let r = 0; r < 8; r++) {
      cam.position.copy(c).addScaledVector(dir, d); cam.lookAt(c); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
      let a = 9, b = -9, e = 9, f = -9; for (const p of P) { const v = p.clone().project(cam); a = Math.min(a, v.x); b = Math.max(b, v.x); e = Math.min(e, v.y); f = Math.max(f, v.y); }
      const R = V().setFromMatrixColumn(cam.matrixWorld, 0), U = V().setFromMatrixColumn(cam.matrixWorld, 1);
      c.addScaledVector(R, (a + b) / 2 * k * d * w / h).addScaledVector(U, (e + f) / 2 * k * d); d *= Math.max((b - a) / 2, (f - e) / 2) * 1.16;
    }
    cam.position.copy(c).addScaledVector(dir, d); cam.lookAt(c); cam.updateMatrixWorld(true); return c;
  }
  let W = 0, H = 0, PR = 0;
  function draw(n, t, o) {
    const s = steps[n], pose = poseAt(s, t), dir = DIR.clone().applyAxisAngle(V(0, 0, 1), o.yaw || 0);
    const side = V().crossVectors(V(0, 0, 1), dir).normalize(); dir.applyAxisAngle(side, -(o.pitch || 0)).normalize();
    if (o.w !== W || o.h !== H || o.pr !== PR) { W = o.w; H = o.h; PR = o.pr; gl.setPixelRatio(PR); gl.setSize(W, H, false); }
    const c = frame(n, dir, W, H); sun.target.position.copy(c); sun.position.copy(c).add(V(-150, -230, 420));
    const mv = new Set(s.hi.flatMap(h => h[2].map(String))), dim = n >= 5 && n <= 13;
    for (const i in bars) {
      const b = bars[i], p = pose[i]; b.o.visible = b.b.visible = !!p; if (!p) continue;
      b.o.position.copy(p.p); b.o.quaternion.copy(p.q); const still = dim && !mv.has(i), ghost = o.ghost && (still || (!dim && n));
      b.m.material.color.copy(b.col); if (still) b.m.material.color.lerp(grey, 0.72);
      if (b.m.material.transparent !== ghost) { b.m.material.transparent = ghost; b.m.material.needsUpdate = true; }
      b.m.material.opacity = ghost ? 0.22 : 1; b.m.material.depthWrite = !ghost; b.m.castShadow = !ghost;
      const e = V(AX[i] === 'x' ? 30 : 0, AX[i] === 'y' ? 30 : 0, AX[i] === 'z' ? 30 : 0).applyQuaternion(p.q), a = p.p.clone().add(e), z = p.p.clone().sub(e);
      const up = Math.abs(e.z) > 15; b.b.position.copy(up ? (a.z > z.z ? a : z) : a.distanceTo(cam.position) < z.distanceTo(cam.position) ? a : z);
      b.b.material.opacity = still ? 0.6 : 1; b.b.scale.setScalar(n ? 10 : 12);
    }
    arrows.forEach(a => { a.visible = false; });
    const A = s.ar.find(a => t >= a[0] && t < a[1]);
    if (A) {
      const v = V(...A[3]).normalize(), front = v.dot(dir) > 0;
      A[2].forEach((i, k) => {
        const G = arrows[k], q = pose[i].p, ax = AX[i], half = Math.abs(v[ax]) > 0.5 ? 30 : 10; G.visible = true;
        G.position.copy(q); if (ax === 'z') G.position.z += 25; G.position.addScaledVector(v, front ? half + 6 : -half - 33); G.quaternion.setFromUnitVectors(V(0, 1, 0), v);
      });
    }
    gl.render(S, cam);
  }
  return { draw, steps };
}
