/**
 * KOPE STUDIO - autorig/weights.js : mesh otomatis per bagian + auto weight halus + uji deformasi (tanpa DOM, bisa diuji di Node).
 *  - buildPartMesh   : Delaunay dari alpha layer; titik lebih rapat di dekat sendi supaya tekukan halus
 *  - computePartWeights : bobot bone utama + tetangga (blending sendi, batas pengaruh = tanpa "tarikan berlebih" dari tulang jauh)
 *  - autoWeightsSmooth  : bobot umum untuk mesh yang melintasi banyak bone (mis. layer PSD satu badan penuh)
 *  - smoothWeights / normalize : halusi di atas adjacency mesh, normalisasi, batasi maksimum pengaruh
 *  - testDeformation : memutar sendi lalu mengukur segitiga terlipat/terbalik/melar -> laporan kualitas
 */
import { M, clamp } from '../../core/util.js';
import { delaunay, normalizeWeights, weightOf } from '../mesh.js';
import { dilate, distanceTransform } from './imgops.js';
import { solvePose, deformMesh, restWorlds } from '../rig.js';

const r2 = (v) => Math.round(v * 100) / 100;
const smoothstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
function alphaGrid(img, maxDim = 512) { // sampler alpha turun-resolusi
  const k = Math.min(1, maxDim / Math.max(img.w, img.h)), gw = Math.max(1, Math.round(img.w * k)), gh = Math.max(1, Math.round(img.h * k)), a = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const sx = Math.min(img.w - 1, Math.floor((x + 0.5) / k)), sy = Math.min(img.h - 1, Math.floor((y + 0.5) / k)); a[y * gw + x] = img.data[(sy * img.w + sx) * 4 + 3]; }
  const f = (x, y) => { const ix = Math.floor(x * k), iy = Math.floor(y * k); return ix < 0 || iy < 0 || ix >= gw || iy >= gh ? 0 : a[iy * gw + ix]; }; f.grid = { a, gw, gh, k }; return f;
}

/**
 * @param img {w,h,data} layer ; o {density px, threshold, joints:[{x,y}] ruang lokal layer, jointR}
 */
export function buildPartMesh(img, o = {}) {
  const w = img.w, h = img.h, A = alphaGrid(img, 512), { a, gw, gh, k } = A.grid, thr = o.threshold ?? 20;
  // Mesh HARUS menutupi seluruh piksel buram (tepi bergerigi = lubang saat dirender). Karena itu kontur mesh diletakkan di luar alpha (dilatasi ~1.5 px)
  // dan jarak antar titik kontur dijamin <= ~spasi mesh (isi celah pada putaran kedua).
  const sp = Math.min(Math.max(4, o.density ?? 24), Math.max(4, Math.min(w, h) / 3)), joints = o.joints || [], jr = o.jointR ?? sp * 3;
  const m0 = new Uint8Array(gw * gh); for (let i = 0; i < m0.length; i++) m0[i] = a[i] > thr ? 1 : 0;
  const D = dilate(m0, gw, gh, Math.max(1, Math.ceil(1.5 * k))); const dtD = distanceTransform(D, gw, gh);
  const inD = (x, y) => { const ix = Math.floor(x * k), iy = Math.floor(y * k); return ix >= 0 && iy >= 0 && ix < gw && iy < gh && D[iy * gw + ix] === 1; };
  // uji penerimaan segitiga memakai dilatasi kedua (tepi tangga piksel membuat titik tengah rusuk jatuh ~1 px di luar D -> lubang di tepi)
  const D2 = dilate(D, gw, gh, Math.max(1, Math.ceil(2 * k))); const inD2 = (x, y) => { const ix = Math.floor(x * k), iy = Math.floor(y * k); return ix >= 0 && iy >= 0 && ix < gw && iy < gh && D2[iy * gw + ix] === 1; };
  const pts = [], hash = new Map(), cell = Math.max(2, sp * 0.3);
  const key = (cx, cy) => cx + ',' + cy;
  const nearAny = (x, y, d) => { const cx = Math.floor(x / cell), cy = Math.floor(y / cell), r = Math.ceil(d / cell); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const l = hash.get(key(cx + i, cy + j)); if (l) for (const p of l) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < d * d) return true; } return false; };
  const add = (x, y) => { pts.push([x, y]); const kk = key(Math.floor(x / cell), Math.floor(y / cell)); if (!hash.has(kk)) hash.set(kk, []); hash.get(kk).push([x, y]); };
  const jd = (x, y) => { let m = Infinity; for (const j of joints) m = Math.min(m, Math.hypot(x - j.x, y - j.y)); return m; };
  const spAt = (x, y) => (jd(x, y) < jr ? sp * 0.55 : sp);
  // piksel kontur dilatasi D
  const bpx = []; for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { if (!D[y * gw + x]) continue; if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1 || !D[y * gw + x - 1] || !D[y * gw + x + 1] || !D[(y - 1) * gw + x] || !D[(y + 1) * gw + x]) bpx.push([(x + 0.5) / k, (y + 0.5) / k]); }
  const bs = (x, y) => Math.max(2.5, 0.4 * spAt(x, y));
  for (const [x, y] of bpx) if (!nearAny(x, y, bs(x, y))) add(x, y);
  for (const [x, y] of bpx) if (!nearAny(x, y, bs(x, y) * 1.5)) add(x, y); // putaran 2: tidak boleh ada celah kontur > 1.5x spasi
  // titik dalam: grid halus, menjauh dari kontur supaya segitiga tepi tidak pipih
  const step = sp * 0.55; for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) { const s = spAt(x, y); const ix = Math.floor(x * k), iy = Math.floor(y * k); if (ix < 0 || iy < 0 || ix >= gw || iy >= gh || !m0[iy * gw + ix]) continue; if (dtD[iy * gw + ix] / k < s * 0.45) continue; if (!nearAny(x, y, s * 0.72)) add(x, y); }
  for (const j of joints) if (inD(j.x, j.y) && !nearAny(j.x, j.y, sp * 0.3)) add(j.x, j.y);
  if (pts.length < 3) { add(0, 0); add(w, 0); add(w, h); add(0, h); }
  const tri = delaunay(pts), t = []; const edgeSet = new Set(); for (const [x, y] of bpx) { /* tandai vertex kontur */ } pts.forEach((p, i) => { const ix = Math.floor(p[0] * k), iy = Math.floor(p[1] * k); if (ix >= 0 && iy >= 0 && ix < gw && iy < gh && dtD[iy * gw + ix] / k < 2.2) edgeSet.add(i); });
  for (let i = 0; i < tri.length; i += 3) {
    const p0 = pts[tri[i]], p1 = pts[tri[i + 1]], p2 = pts[tri[i + 2]]; const cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3;
    const mids = [[(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], [(p2[0] + p0[0]) / 2, (p2[1] + p0[1]) / 2]];
    if (!(inD2(cx, cy) && mids.every(([x, y]) => inD2(x, y)))) continue;
    // buang segitiga pipih (sliver) yang seluruh titiknya di kontur: luas hampir nol, mudah terbalik saat deformasi — tetapi hanya bila pusatnya tidak menutupi piksel buram
    { const q0 = triQuality(p0, p1, p2), ar = Math.abs((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1])) / 2; if (q0 < 0.12 && ar < Math.max(10, sp * sp * 0.06)) continue; } // sliver kecil: luas ~0, pasti terbalik saat sendi menekuk
    if (edgeSet.has(tri[i]) && edgeSet.has(tri[i + 1]) && edgeSet.has(tri[i + 2]) && triQuality(p0, p1, p2) < 0.1) { const ix = Math.floor(cx * k), iy = Math.floor(cy * k); if (!(m0[iy * gw + ix])) continue; }
    t.push(tri[i], tri[i + 1], tri[i + 2]);
  }
  const used = new Map(), v = [], nt = []; for (const i of t) { if (!used.has(i)) { used.set(i, v.length / 2); v.push(r2(pts[i][0]), r2(pts[i][1])); } nt.push(used.get(i)); }
  if (!nt.length) { // cadangan: kisi persegi
    const nx = Math.max(1, Math.round(w / sp)), ny = Math.max(1, Math.round(h / sp)), vv = [], tt = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) vv.push(r2((i / nx) * w), r2((j / ny) * h));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = j * (nx + 1) + i; tt.push(q, q + 1, q + nx + 1, q + 1, q + nx + 2, q + nx + 1); } return { v: vv, t: tt, w: new Array(vv.length / 2).fill(0).map(() => []), pins: [], pinRadius: 0 };
  }
  return { v, t: nt, w: new Array(v.length / 2).fill(0).map(() => []), pins: [], pinRadius: 0 };
}

/** kualitas segitiga 0..1 (1 = sama sisi): 4√3·A / (a²+b²+c²) */
export function triQuality(p0, p1, p2) { const a = (p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2, b = (p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2, c = (p0[0] - p2[0]) ** 2 + (p0[1] - p2[1]) ** 2, A = Math.abs((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1])) / 2; return (4 * Math.sqrt(3) * A) / Math.max(1e-9, a + b + c); }
const adjacency = (mesh) => { const n = mesh.v.length / 2, adj = Array.from({ length: n }, () => new Set()), t = mesh.t; for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const a = t[i + k], b = t[i + (k + 1) % 3]; adj[a].add(b); adj[b].add(a); } return adj.map((s) => [...s]); };

/** Laplacian smoothing bobot di atas adjacency, lalu normalisasi + pangkas */
export function smoothWeights(mesh, iters = 2, lambda = 0.5, maxInf = 4) {
  const n = mesh.v.length / 2; if (!n || iters <= 0) { normalizeWeights(mesh, maxInf); return; } const adj = adjacency(mesh);
  for (let it = 0; it < iters; it++) {
    const nw = new Array(n);
    for (let i = 0; i < n; i++) {
      const nb = adj[i]; const cur = mesh.w[i] || []; if (!nb.length) { nw[i] = cur; continue; }
      const m = new Map(); for (let k = 0; k < cur.length; k += 2) m.set(cur[k], cur[k + 1] * (1 - lambda));
      for (const j of nb) { const wj = mesh.w[j] || []; for (let k = 0; k < wj.length; k += 2) m.set(wj[k], (m.get(wj[k]) || 0) + (wj[k + 1] * lambda) / nb.length); }
      const arr = []; for (const [b, v] of m) arr.push(b, v); nw[i] = arr;
    }
    mesh.w = nw; normalizeWeights(mesh, maxInf + 2);
  }
  normalizeWeights(mesh, maxInf);
}

const segOf = (rig, W, id) => { const b = rig.bones[id], Wm = W[id]; return { a: M.pt(Wm, 0, 0), c: M.pt(Wm, b.len, 0), len: b.len }; };
function distSeg(px, py, s) { const dx = s.c[0] - s.a[0], dy = s.c[1] - s.a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((px - s.a[0]) * dx + (py - s.a[1]) * dy) / l2 : 0; t = clamp(t, 0, 1); return Math.hypot(px - s.a[0] - dx * t, py - s.a[1] - dy * t); }

/**
 * Bobot bagian: bone utama + tetangga. w_n = cap * (1 - smoothstep(d_n / R)), d_n = jarak titik ke segmen bone tetangga.
 * @param opt {R: radius blending px, cap: batas pengaruh tetangga (0..1), smooth: iterasi, maxInf}
 */
export function computePartWeights(mesh, Lm, rig, restW, primaryId, neighborIds, opt = {}) {
  const R = Math.max(2, opt.R ?? 24), cap = opt.cap ?? 0.5, maxInf = opt.maxInf ?? 4;
  const P = segOf(rig, restW, primaryId); const N = neighborIds.filter((id) => rig.bones[id] && restW[id] && id !== primaryId).map((id) => ({ id, s: segOf(rig, restW, id) }));
  for (let i = 0; i < mesh.v.length / 2; i++) {
    const [px, py] = M.pt(Lm, mesh.v[2 * i], mesh.v[2 * i + 1]); const arr = []; let sum = 0;
    for (const n of N) { const d = distSeg(px, py, n.s); const wn = cap * (1 - smoothstep(d / R)); if (wn > 0.004) { arr.push(n.id, wn); sum += wn; } }
    const wp = Math.max(1 - sum, 0.2); arr.push(primaryId, wp); mesh.w[i] = arr;
  }
  smoothWeights(mesh, opt.smooth ?? 2, 0.5, maxInf);
}

/**
 * Bobot umum (mesh melintasi banyak bone): softmax jarak relatif terhadap bone terdekat, hanya bone dalam 2 lompatan hierarki dari bone terdekat.
 * @param opt {boneIds, delta px, smooth, maxInf}
 */
export function autoWeightsSmooth(mesh, Lm, rig, restW, opt = {}) {
  const ids = (opt.boneIds?.length ? opt.boneIds : rig.order).filter((b) => rig.bones[b] && restW[b]); const delta = Math.max(2, opt.delta ?? 28), maxInf = opt.maxInf ?? 4; const S = ids.map((id) => ({ id, s: segOf(rig, restW, id) }));
  const hops = (a, b) => { // jarak hierarki antar bone
    const chain = (x) => { const c = [x]; let p = rig.bones[x]?.parent; while (p) { c.push(p); p = rig.bones[p]?.parent; } return c; }; const ca = chain(a), cb = chain(b); for (let i = 0; i < ca.length; i++) { const j = cb.indexOf(ca[i]); if (j >= 0) return i + j; } return 99;
  };
  for (let i = 0; i < mesh.v.length / 2; i++) {
    const [px, py] = M.pt(Lm, mesh.v[2 * i], mesh.v[2 * i + 1]); let best = null, bd = Infinity; const ds = S.map((q) => { const d = distSeg(px, py, q.s); if (d < bd) { bd = d; best = q.id; } return d; });
    const arr = []; S.forEach((q, k) => { if (hops(best, q.id) > 2) return; const rel = ds[k] - bd; const w = Math.exp(-(rel * rel) / (2 * (delta / 2) ** 2)); if (w > 0.02) arr.push(q.id, w); }); mesh.w[i] = arr;
  }
  smoothWeights(mesh, opt.smooth ?? 2, 0.5, maxInf);
}

/** fraksi piksel buram yang TIDAK tertutup segitiga mesh (0 = penuh). Dihitung pada resolusi turun (<=320px) agar murah. */
export function meshUncovered(mesh, img, thr = 128) {
  const k = Math.min(1, 320 / Math.max(img.w, img.h)), gw = Math.max(1, Math.round(img.w * k)), gh = Math.max(1, Math.round(img.h * k)); const cov = new Uint8Array(gw * gh), v = mesh.v, t = mesh.t;
  for (let q = 0; q < t.length; q += 3) { const a = t[q], b = t[q + 1], c = t[q + 2]; const ax = v[2 * a] * k, ay = v[2 * a + 1] * k, bx = v[2 * b] * k, by = v[2 * b + 1] * k, cx = v[2 * c] * k, cy = v[2 * c + 1] * k; const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(gh - 1, Math.ceil(Math.max(ay, by, cy))); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(gw - 1, Math.ceil(Math.max(ax, bx, cx))); x++) { const px = x + 0.5, py = y + 0.5; const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den, w2 = 1 - w0 - w1; if (w0 >= -0.01 && w1 >= -0.01 && w2 >= -0.01) cov[y * gw + x] = 1; } }
  let n = 0, miss = 0; for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const sx = Math.min(img.w - 1, Math.floor((x + 0.5) / k)), sy = Math.min(img.h - 1, Math.floor((y + 0.5) / k)); if (img.data[(sy * img.w + sx) * 4 + 3] > thr) { n++; if (!cov[y * gw + x]) miss++; } }
  return n ? miss / n : 0;
}
/** jumlah bobot tiap vertex dibuat PERSIS 1 (pembulatan 3 desimal bawaan normalizeWeights dapat menggeser vertex hingga ~1px pada pose istirahat) */
export function exactWeights(mesh) {
  for (let i = 0; i < mesh.w.length; i++) { const w = mesh.w[i]; if (!w || !w.length) continue; let mi = 0, others = 0; for (let k = 0; k < w.length; k += 2) if (w[k + 1] > w[mi + 1]) mi = k; for (let k = 0; k < w.length; k += 2) if (k !== mi) others += w[k + 1]; w[mi + 1] = Math.max(0, 1 - others); }
}
/** daftar kesalahan struktur bobot: jumlah != 1, bone tidak ada, NaN, vertex tanpa bobot */
export function checkWeights(mesh, rig) {
  const issues = []; let bad = 0, empty = 0, unk = 0, maxInf = 0;
  for (let i = 0; i < mesh.w.length; i++) { const w = mesh.w[i] || []; if (!w.length) { empty++; continue; } let s = 0; maxInf = Math.max(maxInf, w.length / 2); for (let k = 0; k < w.length; k += 2) { if (!rig.bones[w[k]]) unk++; if (!Number.isFinite(w[k + 1]) || w[k + 1] < 0) bad++; s += w[k + 1]; } if (Math.abs(s - 1) > 0.01) bad++; }
  if (empty) issues.push(`${empty} vertex tanpa bobot`); if (unk) issues.push(`${unk} bobot merujuk bone tidak ada`); if (bad) issues.push(`${bad} vertex bobot tidak ternormalisasi`); return { issues, maxInf, empty };
}

/**
 * Uji deformasi: untuk tiap pose uji hitung posisi vertex, bandingkan area/panjang sisi segitiga dengan pose istirahat.
 * @param items [{mesh, Lm, key}] ; poses [{name, rot:{boneName:deg}}] ; ids {boneName:id}
 * @returns {pass, worst:{minAreaRatio,maxAreaRatio,maxEdgeRatio,flipped}, perPose:[...], warnings:[]}
 */
export function testDeformation(rig, ids, items, poses, o = {}) {
  const minA = o.minAreaRatio ?? 0.12, maxA = o.maxAreaRatio ?? 4.5, maxE = o.maxEdgeRatio ?? 2.6; const rep = { pass: true, perPose: [], warnings: [], worst: { minAreaRatio: 1, maxAreaRatio: 1, maxEdgeRatio: 1, flipped: 0 } };
  const tri = (P, a, b, c) => ((P[2 * b] - P[2 * a]) * (P[2 * c + 1] - P[2 * a + 1]) - (P[2 * c] - P[2 * a]) * (P[2 * b + 1] - P[2 * a + 1])) / 2;
  const rest = items.map((it) => { const P = new Float32Array(it.mesh.v.length); for (let i = 0; i < P.length; i += 2) { const q = M.pt(it.Lm, it.mesh.v[i], it.mesh.v[i + 1]); P[i] = q[0]; P[i + 1] = q[1]; } return P; });
  for (const pose of poses) {
    const A = (key, d) => { const m = /^b\.(.+)\.r$/.exec(key); if (m) { const nm = Object.keys(ids).find((n) => ids[n] === m[1]); if (nm && pose.rot[nm] != null) return pose.rot[nm]; } return d; };
    const solved = solvePose(rig, A); const stat = { name: pose.name, minAreaRatio: 1, maxAreaRatio: 1, maxEdgeRatio: 1, flipped: 0, layer: null };
    items.forEach((it, li) => {
      const P = deformMesh(it.mesh, it.Lm, solved.skin, null, 120), R0 = rest[li], t = it.mesh.t;
      for (let i = 0; i < t.length; i += 3) {
        const a = t[i], b = t[i + 1], c = t[i + 2]; const a0 = tri(R0, a, b, c), a1 = tri(P, a, b, c); if (Math.abs(a0) < 0.5) continue; if (triQuality([R0[2 * a], R0[2 * a + 1]], [R0[2 * b], R0[2 * b + 1]], [R0[2 * c], R0[2 * c + 1]]) < 0.05) { stat.skipped = (stat.skipped || 0) + 1; continue; } const ratio = a1 / a0;
        if (ratio <= 0) { stat.flipped++; stat.layer = stat.layer || it.key; } const rr = Math.abs(ratio); if (rr < stat.minAreaRatio) { stat.minAreaRatio = rr; if (rr < minA) stat.layer = it.key; } if (rr > stat.maxAreaRatio) { stat.maxAreaRatio = rr; if (rr > maxA) stat.layer = stat.layer || it.key; }
        for (const [u, v] of [[a, b], [b, c], [c, a]]) { const l0 = Math.hypot(R0[2 * u] - R0[2 * v], R0[2 * u + 1] - R0[2 * v + 1]), l1 = Math.hypot(P[2 * u] - P[2 * v], P[2 * u + 1] - P[2 * v + 1]); if (l0 > 1) { const er = Math.max(l1 / l0, l0 / Math.max(l1, 1e-6)); if (er > stat.maxEdgeRatio) stat.maxEdgeRatio = er; } }
      }
    });
    rep.perPose.push(stat); const w = rep.worst; w.minAreaRatio = Math.min(w.minAreaRatio, stat.minAreaRatio); w.maxAreaRatio = Math.max(w.maxAreaRatio, stat.maxAreaRatio); w.maxEdgeRatio = Math.max(w.maxEdgeRatio, stat.maxEdgeRatio); w.flipped += stat.flipped;
    if (stat.flipped) rep.warnings.push(`${pose.name}: ${stat.flipped} segitiga terbalik (kink) di "${stat.layer}"`); if (stat.minAreaRatio < minA) rep.warnings.push(`${pose.name}: segitiga menyusut hingga ${(stat.minAreaRatio * 100).toFixed(0)}% (lipatan) di "${stat.layer}"`); if (stat.maxAreaRatio > maxA) rep.warnings.push(`${pose.name}: segitiga melar ${stat.maxAreaRatio.toFixed(1)}× (tarikan berlebih) di "${stat.layer}"`); if (stat.maxEdgeRatio > maxE) rep.warnings.push(`${pose.name}: sisi mesh memanjang/memendek ${stat.maxEdgeRatio.toFixed(1)}×`);
  }
  rep.pass = rep.warnings.length === 0; return rep;
}
/** parameter blending standar per layer (dipakai pipeline & tes): sendi halus tanpa kink/tarikan berlebih */
export const partWeightParams = (L, H) => ({ R: Math.min(Math.max((L.thick || 0) * 1.1, H * 0.02), L.group === 'body' ? H * 0.14 : H * 0.08), smooth: L.group === 'body' ? 3 : 2 });
export const DEFAULT_TEST_POSES = [
  { name: 'Siku kiri 60°', rot: { 'Forearm.L': 60 } }, { name: 'Siku kanan 60°', rot: { 'Forearm.R': -60 } }, { name: 'Bahu kiri 45°', rot: { 'UpperArm.L': 45 } }, { name: 'Bahu kanan 45°', rot: { 'UpperArm.R': -45 } },
  { name: 'Lutut kiri 60°', rot: { 'Shin.L': -60 } }, { name: 'Lutut kanan 60°', rot: { 'Shin.R': 60 } }, { name: 'Paha kiri 35°', rot: { 'Thigh.L': 35 } }, { name: 'Paha kanan 35°', rot: { 'Thigh.R': -35 } },
  { name: 'Tulang belakang 20°', rot: { Spine: 20, Chest: 12 } }, { name: 'Leher & kepala 30°', rot: { Neck: 20, Head: 25 } }, { name: 'Pergelangan 40°', rot: { 'Hand.L': 40, 'Hand.R': -40 } },
];
export { weightOf };
