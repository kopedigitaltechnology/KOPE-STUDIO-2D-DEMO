/**
 * KOPE STUDIO - mesh.js : pembuatan mesh (Delaunay Bowyer-Watson dari siluet alpha), auto-weight geometris,
 * weight painting, normalisasi bobot, dan deteksi komponen terhubung (untuk membantu memisah bagian karakter).
 * Semua algoritma konvensional (tanpa AI).
 */
import { M, clamp, makeCanvas } from '../core/util.js';

/** sampler alpha 0..255 dengan resolusi turun (cepat) */
export function makeAlphaSampler(drawable, w, h, maxDim = 512) {
  const k = Math.min(1, maxDim / Math.max(w, h)), gw = Math.max(1, Math.round(w * k)), gh = Math.max(1, Math.round(h * k));
  const c = makeCanvas(gw, gh), ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(drawable, 0, 0, gw, gh);
  const d = ctx.getImageData(0, 0, gw, gh).data, a = new Uint8Array(gw * gh); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  const f = (x, y) => { const ix = Math.floor(x * k), iy = Math.floor(y * k); if (ix < 0 || iy < 0 || ix >= gw || iy >= gh) return 0; return a[iy * gw + ix]; };
  f.grid = { a, gw, gh, k }; return f;
}

/** Delaunay Bowyer-Watson. pts: [[x,y],...] -> segitiga [i,j,k,...] */
export function delaunay(pts) {
  const n = pts.length; if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const d = Math.max(x1 - x0, y1 - y0, 1) * 20, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const P = pts.concat([[mx - d, my - d], [mx, my + d], [mx + d, my - d]]);
  const mk = (a, b, c) => {
    const ax = P[a][0], ay = P[a][1], bx = P[b][0], by = P[b][1], cx = P[c][0], cy = P[c][1];
    const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)) || 1e-12;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
    return { a, b, c, ux, uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2 };
  };
  let tris = [mk(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [px, py] = P[i]; const bad = [], keep = [];
    for (const t of tris) ((px - t.ux) ** 2 + (py - t.uy) ** 2 < t.r2 - 1e-9 ? bad : keep).push(t);
    const edges = new Map();
    for (const t of bad) for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const key = u < v ? u + '_' + v : v + '_' + u; if (edges.has(key)) edges.get(key).c++; else edges.set(key, { u, v, c: 1 }); }
    tris = keep; for (const e of edges.values()) if (e.c === 1) tris.push(mk(e.u, e.v, i));
  }
  const out = []; for (const t of tris) if (t.a < n && t.b < n && t.c < n) out.push(t.a, t.b, t.c);
  return out;
}

const r2 = (v) => Math.round(v * 100) / 100;
/** Bangun mesh dari siluet alpha. density = jarak titik (px) */
export function generateMesh(drawable, w, h, { density = 36, threshold = 20 } = {}) {
  const A = makeAlphaSampler(drawable, w, h, 640); const { a, gw, gh, k } = A.grid; const inside = (x, y) => A(x, y) > threshold;
  const pts = []; const sp = Math.max(6, density), cell = sp, hash = new Map();
  const near = (x, y, dist) => { const cx = Math.floor(x / cell), cy = Math.floor(y / cell); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = hash.get((cx + i) + ',' + (cy + j)); if (l) for (const p of l) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < dist * dist) return true; } return false; };
  const add = (x, y) => { pts.push([x, y]); const key = Math.floor(x / cell) + ',' + Math.floor(y / cell); if (!hash.has(key)) hash.set(key, []); hash.get(key).push([x, y]); };
  // titik batas
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (a[y * gw + x] <= threshold) continue;
    const edge = x === 0 || y === 0 || x === gw - 1 || y === gh - 1 || a[y * gw + x - 1] <= threshold || a[y * gw + x + 1] <= threshold || a[(y - 1) * gw + x] <= threshold || a[(y + 1) * gw + x] <= threshold;
    if (!edge) continue; const px = (x + 0.5) / k, py = (y + 0.5) / k; if (!near(px, py, sp * 0.75)) add(px, py);
  }
  const nb = pts.length;
  // titik interior
  for (let y = sp / 2; y < h; y += sp) for (let x = sp / 2; x < w; x += sp) if (inside(x, y) && !near(x, y, sp * 0.6)) add(x, y);
  if (pts.length < 3) { add(0, 0); add(w, 0); add(w, h); add(0, h); }
  const tri = delaunay(pts); const t = [];
  for (let i = 0; i < tri.length; i += 3) {
    const p0 = pts[tri[i]], p1 = pts[tri[i + 1]], p2 = pts[tri[i + 2]];
    const cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3;
    const m = [[(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], [(p2[0] + p0[0]) / 2, (p2[1] + p0[1]) / 2]];
    if (inside(cx, cy) && m.every(([x, y]) => A(x, y) > threshold * 0.4)) t.push(tri[i], tri[i + 1], tri[i + 2]);
  }
  // fallback grid bila Delaunay gagal
  if (!t.length) return gridMesh(w, h, sp);
  return compactMesh(pts, t);
}
export function gridMesh(w, h, sp = 40) {
  const nx = Math.max(1, Math.round(w / sp)), ny = Math.max(1, Math.round(h / sp)); const pts = [], t = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pts.push([(i / nx) * w, (j / ny) * h]);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; t.push(a, b, c, b, d, c); }
  return compactMesh(pts, t);
}
function compactMesh(pts, t) {
  const used = new Map(); const v = [], nt = [];
  for (const i of t) { if (!used.has(i)) { used.set(i, v.length / 2); v.push(r2(pts[i][0]), r2(pts[i][1])); } nt.push(used.get(i)); }
  return { v, t: nt, w: new Array(v.length / 2).fill(0).map(() => []), pins: [], pinRadius: 0 };
}
/** retriangulasi ulang setelah titik ditambah/dihapus; bobot dipertahankan */
export function retriangulate(mesh, alpha, threshold = 20) {
  const n = mesh.v.length / 2, pts = []; for (let i = 0; i < n; i++) pts.push([mesh.v[2 * i], mesh.v[2 * i + 1]]);
  const tri = delaunay(pts); const t = [];
  for (let i = 0; i < tri.length; i += 3) {
    const p0 = pts[tri[i]], p1 = pts[tri[i + 1]], p2 = pts[tri[i + 2]]; if (!alpha) { t.push(tri[i], tri[i + 1], tri[i + 2]); continue; }
    const cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3;
    const m = [[(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], [(p2[0] + p0[0]) / 2, (p2[1] + p0[1]) / 2]];
    if (alpha(cx, cy) > threshold && m.every(([x, y]) => alpha(x, y) > threshold * 0.4)) t.push(tri[i], tri[i + 1], tri[i + 2]);
  }
  mesh.t = t.length ? t : tri;
}
export function addVertex(mesh, x, y) {
  let best = 0, bd = Infinity; for (let i = 0; i < mesh.v.length / 2; i++) { const d = (mesh.v[2 * i] - x) ** 2 + (mesh.v[2 * i + 1] - y) ** 2; if (d < bd) { bd = d; best = i; } }
  mesh.v.push(r2(x), r2(y)); mesh.w.push((mesh.w[best] || []).slice()); return mesh.v.length / 2 - 1;
}
export function removeVertex(mesh, i) {
  const n = mesh.v.length / 2; if (n <= 3) return false;
  mesh.v.splice(2 * i, 2); mesh.w.splice(i, 1); mesh.t = mesh.t.filter((_, k) => { const tr = Math.floor(k / 3); return mesh.t[tr * 3] !== i && mesh.t[tr * 3 + 1] !== i && mesh.t[tr * 3 + 2] !== i; }).map((x) => (x > i ? x - 1 : x));
  return true;
}

// ---------- bobot ----------
const toMap = (w) => { const m = new Map(); for (let k = 0; k < w.length; k += 2) m.set(w[k], w[k + 1]); return m; };
const fromMap = (m, maxInf = 4) => {
  let e = [...m.entries()].filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]).slice(0, maxInf); const s = e.reduce((q, [, v]) => q + v, 0);
  if (s <= 0) return []; const out = []; for (const [b, v] of e) out.push(b, Math.round((v / s) * 1000) / 1000); return out;
};
export function normalizeWeights(mesh, maxInf = 4) { for (let i = 0; i < mesh.w.length; i++) mesh.w[i] = fromMap(toMap(mesh.w[i] || []), maxInf); }
export const weightOf = (mesh, i, boneId) => { const w = mesh.w[i]; if (!w) return 0; for (let k = 0; k < w.length; k += 2) if (w[k] === boneId) return w[k + 1]; return 0; };

/**
 * Auto weight: jarak vertex (ruang armature) ke segmen bone -> bobot ~ 1/d^p, ambil maxInf teratas, normalisasi.
 * @param Lm matriks lokal layer; restW world rest tiap bone; boneIds subset bone
 */
export function autoWeights(mesh, Lm, rig, restW, { falloff = 2.2, maxInf = 4, boneIds = null } = {}) {
  const ids = (boneIds && boneIds.length ? boneIds : rig.order).filter((b) => rig.bones[b] && restW[b]);
  const seg = ids.map((b) => { const W = restW[b], bn = rig.bones[b]; return { b, a: M.pt(W, 0, 0), c: M.pt(W, bn.len, 0) }; });
  for (let i = 0; i < mesh.v.length / 2; i++) {
    const [px, py] = M.pt(Lm, mesh.v[2 * i], mesh.v[2 * i + 1]); const m = new Map(); let sum = 0;
    for (const s of seg) {
      const dx = s.c[0] - s.a[0], dy = s.c[1] - s.a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((px - s.a[0]) * dx + (py - s.a[1]) * dy) / l2 : 0; t = clamp(t, 0, 1);
      const d = Math.hypot(px - (s.a[0] + dx * t), py - (s.a[1] + dy * t)); const wt = 1 / (Math.pow(d, falloff) + 1e-3); m.set(s.b, wt); sum += wt;
    }
    for (const [b, v] of m) m.set(b, v / sum);
    mesh.w[i] = fromMap(m, maxInf);
  }
}
/** Weight painting. pos(i) -> [x,y] posisi vertex pada ruang kuas. mode: add | subtract | replace | smooth */
export function paintWeights(mesh, boneId, cx, cy, radius, strength, mode, pos, maxInf = 4) {
  let adj = null;
  if (mode === 'smooth') { adj = adjacency(mesh); }
  const n = mesh.v.length / 2, upd = new Map();
  for (let i = 0; i < n; i++) {
    const [x, y] = pos(i); const d = Math.hypot(x - cx, y - cy); if (d > radius) continue;
    const f = Math.pow(1 - d / radius, 1.5) * strength; const m = toMap(mesh.w[i] || []);
    if (mode === 'add' || mode === 'replace') {
      const cur = m.get(boneId) || 0; const nv = mode === 'replace' ? cur + (1 - cur) * Math.min(1, f * 2) : Math.min(1, cur + f);
      const others = [...m.entries()].filter(([b]) => b !== boneId); const os = others.reduce((q, [, v]) => q + v, 0); const room = 1 - nv;
      for (const [b, v] of others) m.set(b, os > 0 ? (v / os) * room : 0); m.set(boneId, nv);
    } else if (mode === 'subtract') {
      const cur = m.get(boneId) || 0; m.set(boneId, Math.max(0, cur - f));
    } else if (mode === 'smooth') {
      const nb = adj.get(i) || []; if (!nb.length) continue; const keys = new Set(m.keys()); for (const j of nb) for (const b of toMap(mesh.w[j] || []).keys()) keys.add(b);
      for (const b of keys) { let s = 0; for (const j of nb) s += weightOf(mesh, j, b); const avg = s / nb.length, cur = m.get(b) || 0; m.set(b, cur + (avg - cur) * Math.min(1, f * 2)); }
    }
    upd.set(i, m);
  }
  for (const [i, m] of upd) mesh.w[i] = fromMap(m, maxInf);
}
function adjacency(mesh) { const adj = new Map(); const t = mesh.t; for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const a = t[i + k], b = t[i + (k + 1) % 3]; if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set()); adj.get(a).add(b); adj.get(b).add(a); } const out = new Map(); for (const [k, v] of adj) out.set(k, [...v]); return out; }
export function clearWeights(mesh) { mesh.w = new Array(mesh.v.length / 2).fill(0).map(() => []); }
export function replaceBoneWeights(mesh, fromId, toId) {
  for (let i = 0; i < mesh.w.length; i++) { const m = toMap(mesh.w[i] || []); if (!m.has(fromId)) continue; const v = m.get(fromId); m.delete(fromId); if (toId) m.set(toId, (m.get(toId) || 0) + v); mesh.w[i] = fromMap(m); }
}
/** warna heatmap bobot 0..1 (biru->hijau->kuning->merah) */
export function heat(t) { t = clamp(t, 0, 1); const r = clamp(t * 3 - 1, 0, 1), g = t < 0.5 ? t * 2 : clamp(2 - t * 2, 0, 1), b = clamp(1 - t * 3, 0, 1) + (t < 0.33 ? 0 : 0); return [Math.round(r * 255), Math.round(g * 255), Math.round(clamp(1 - t * 2, 0, 1) * 255 + b * 0)]; }

// ---------- komponen terhubung (analisis gambar konvensional) ----------
/**
 * Cari komponen terhubung pada alpha. Murni fungsi (bisa dijalankan di Web Worker via toString()).
 * @returns [{x,y,w,h,area}] diurutkan dari terbesar
 */
export function findComponents(data, w, h, thr, minArea, grow) {
  const mask = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) mask[i] = data[i * 4 + 3] > thr ? 1 : 0;
  let m = mask;
  if (grow > 0) { // dilatasi supaya bagian yang nyaris menyentuh tergabung
    for (let it = 0; it < grow; it++) { const nm = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (m[i] || (x > 0 && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y > 0 && m[i - w]) || (y < h - 1 && m[i + w])) nm[i] = 1; } m = nm; }
  }
  const lab = new Int32Array(w * h), out = []; let id = 0; const stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || lab[s]) continue; id++; let sp = 0; stack[sp++] = s; lab[s] = id; let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
    while (sp) { const i = stack[--sp], x = i % w, y = (i / w) | 0; if (mask[i]) area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && m[i - 1] && !lab[i - 1]) { lab[i - 1] = id; stack[sp++] = i - 1; } if (x < w - 1 && m[i + 1] && !lab[i + 1]) { lab[i + 1] = id; stack[sp++] = i + 1; }
      if (y > 0 && m[i - w] && !lab[i - w]) { lab[i - w] = id; stack[sp++] = i - w; } if (y < h - 1 && m[i + w] && !lab[i + w]) { lab[i + w] = id; stack[sp++] = i + w; } }
    if (area >= minArea) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area, id });
  }
  out.sort((a, b) => b.area - a.area); return { comps: out, labels: lab };
}
