/**
 * KOPE STUDIO - tutorial/gait.js : siklus jalan & lari prosedural (rolling foot contact).
 * Kaki menapak dalam 3 fase (tumit tertanam → telapak rata → ujung kaki tertanam) sehingga tidak meluncur di tanah
 * selama kecepatan akar = v px/frame. Hasil di-bake menjadi keyframe (Action loop) — rigging, bukan sprite sheet.
 */
import { rad, lerp, clamp, smooth, DEF, ANKLE_Y } from './kit.js';

export const GROUND = ANKLE_Y + 11; // y tanah di ruang armature (telapak setebal 11px di bawah pergelangan)
const HEEL = 11, TOE = 33, SOLE = 11; // jarak tumit/ujung sepatu dari pergelangan (x) & tinggi pergelangan dari alas (y)
const LEFF = 161; // panjang kaki efektif (< 166) → lutut selalu sedikit menekuk, IK tak pernah terentang penuh

const rotv = (phiDeg, x, y) => { const c = Math.cos(rad(phiDeg)), s = Math.sin(rad(phiDeg)); return [x * c - y * s, x * s + y * c]; };
const hermite = (p0, p1, m0, m1, u) => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1; };

export const WALK = { P: 60, v: 4.5, Ts: 36, tHeel: 7, tToe: 9, phi0: -17, phi1: 36, lift: 34, armSwing: 26, armBend: 12, lean: 3, sway: 2 };
export const RUN = { P: 40, v: 9, Ts: 14, tHeel: 0, tToe: 8, phi0: -6, phi1: 48, lift: 92, armSwing: 46, armBend: 78, lean: 11, sway: 2.5, run: true, c0: 14, c1: 22 };

/** posisi pergelangan + sudut telapak (dunia) sebuah kaki pada waktu t∈[0,P) siklus (ruang armature) */
function footAt(cfg, t) {
  const { P, v, Ts, tHeel, tToe } = cfg; t = ((t % P) + P) % P;
  const X1 = v * (Ts / 2 - tHeel), tF = Ts - tToe; // akhir fase tumit; awal fase ujung kaki
  const stance = (tt) => {
    if (tt < tHeel) { // tumit tertanam
      const u = tt / tHeel, phi = cfg.phi0 * (1 - (1 - (1 - u) * (1 - u)));
      const hx = X1 - HEEL + v * (tHeel - tt); const [dx, dy] = rotv(phi, HEEL, -SOLE);
      return [hx + dx, GROUND + dy, phi];
    }
    if (tt <= tF) return [X1 - v * (tt - tHeel), GROUND - SOLE, 0]; // telapak rata
    const u = (tt - tF) / tToe, phi = cfg.phi1 * u * u; // ujung kaki tertanam
    const tx = X1 - v * (tF - tHeel) + TOE - v * (tt - tF); const [dx, dy] = rotv(phi, -TOE, -SOLE);
    return [tx + dx, GROUND + dy, phi];
  };
  if (t <= Ts) return stance(t);
  // ayun: Hermite berkelanjutan kecepatan dengan fase tapak di kedua ujungnya
  const D = P - Ts, u = (t - Ts) / D, a = stance(Ts), a0 = stance(Ts - 1), b = stance(0), b1 = stance(1);
  const m0 = a.map((q, i) => (q - a0[i]) * D), m1 = b.map((q, i) => (b1[i] - q) * D);
  const x = hermite(a[0], b[0] + 0, m0[0], m1[0], u);
  const yBase = hermite(a[1], b[1], m0[1], m1[1], u);
  const arch = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 2) * cfg.lift;
  const phi = hermite(a[2], b[2], m0[2], m1[2], u);
  return [x, yBase - arch, phi];
}

/** tabel turun-pinggul c(t) (px ke bawah) agar kedua kaki selalu terjangkau; periodik & dihaluskan */
function hipTable(cfg) {
  const { P } = cfg, N = P; const c = [];
  for (let i = 0; i < N; i++) {
    let need = 0;
    for (const ph of [0, P / 2]) { const [ax, ay] = footAt(cfg, i + ph); need = Math.max(need, ay - Math.sqrt(Math.max(1, LEFF * LEFF - ax * ax))); }
    if (cfg.run) { const k = Math.cos(4 * Math.PI * (i - cfg.Ts / 2) / P); need = Math.max(need, cfg.c0 + cfg.c1 * k); }
    c.push(need);
  }
  const sig = 2.2, R = 7, ker = []; let ks = 0; for (let j = -R; j <= R; j++) { const w = Math.exp(-j * j / (2 * sig * sig)); ker.push(w); ks += w; }
  const sm = c.map((_, i) => { let a = 0; for (let j = -R; j <= R; j++) a += c[(i + j + 4 * N) % N] * ker[j + R]; return a / ks; });
  let margin = 0; for (let i = 0; i < N; i++) margin = Math.max(margin, c[i] - sm[i]);
  return sm.map((v) => v + margin + (cfg.run ? 0 : 1.5));
}
const tableAt = (tab, t) => { const N = tab.length; const x = ((t % N) + N) % N, i = Math.floor(x), f = x - i; return lerp(tab[i], tab[(i + 1) % N], f); };

/** pembuat siklus: {P, pose(t)->pose parsial, table, cfg} */
export function makeCycle(cfg) {
  const tab = hipTable(cfg); const { P } = cfg;
  const pose = (t) => {
    const th = 2 * Math.PI * t / P;
    const [nx, ny, nphi] = footAt(cfg, t), [fx, fy, fphi] = footAt(cfg, t + P / 2);
    const cdrop = tableAt(tab, t);
    const sw = Math.cos(th); // +1 : kaki dekat di depan → lengan dekat di belakang
    const spineCounter = cfg.sway * Math.sin(2 * th);
    const o = {
      'hip.y': cdrop, 'hip.x': 0, 'hip.r': (cfg.run ? 1.5 : 1) * Math.sin(th) + 0,
      'spine.r': cfg.lean * 0.55 + spineCounter, 'chest.r': cfg.lean * 0.45 - (cfg.run ? 4 : 2.2) * Math.sin(th), 'neck.r': -cfg.lean * 0.35 + 0.8 * Math.sin(2 * th), 'head.r': -cfg.lean * 0.55 - spineCounter * 0.6,
      'footN.x': nx, 'footN.y': ny, 'footN.phi': nphi, 'footF.x': fx, 'footF.y': fy, 'footF.phi': fphi,
      'uaN.r': cfg.armSwing * sw, 'uaF.r': -cfg.armSwing * sw,
      'faN.r': -(cfg.armBend + (cfg.run ? 10 : 12) * (0.5 - 0.5 * sw)), 'faF.r': -(cfg.armBend + (cfg.run ? 10 : 12) * (0.5 + 0.5 * sw)),
      'haN.r': 0, 'haF.r': 0,
    };
    return o;
  };
  return { cfg, P, pose, table: tab, foot: (t, far = false) => footAt(cfg, t + (far ? P / 2 : 0)) };
}

/** napas (aditif, delta terhadap nilai statis=0) : periode 120f */
export function breathePose(t, P = 120) {
  const th = 2 * Math.PI * t / P;
  return { 'hip.y': 1.4 * Math.sin(th - 0.4), 'chest.r': 0.9 * Math.sin(th - 0.9), 'spine.r': 0.4 * Math.sin(th - 0.7), 'head.r': -0.8 * Math.sin(th - 1.5), 'uaN.r': 1.6 * Math.sin(th - 1.2), 'uaF.r': 1.2 * Math.sin(th - 1.3), 'faN.r': 0.8 * Math.sin(th - 1.6), 'faF.r': 0.6 * Math.sin(th - 1.6) };
}
export { smooth, clamp };
export { DEF };
