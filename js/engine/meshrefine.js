/**
 * KOPE STUDIO - meshrefine.js : penghalusan mesh agar hasil deformasi TIDAK poligonal.
 * MURNI (tanpa DOM). Mesh asli tidak pernah diubah; hasil refine dibuat sebagai salinan dan di-cache.
 *  1. subdivisi titik-tengah 1→4 (berbagi titik di sisi bersama → tanpa retakan), bobot tulang titik baru = rata-rata ujung sisi,
 *  2. bobot dihaluskan (Laplacian pada peta bobot) → tekukan bundar, bukan siku,
 *  3. perpindahan hasil deformasi dihaluskan ringan (bukan posisi) → pose diam tetap persis, kink dilunakkan.
 */

const MAX_INF = 4;
const merge = (a, b) => {
  const m = new Map();
  for (let k = 0; k < a.length; k += 2) m.set(a[k], (m.get(a[k]) || 0) + a[k + 1] * 0.5);
  for (let k = 0; k < b.length; k += 2) m.set(b[k], (m.get(b[k]) || 0) + b[k + 1] * 0.5);
  return m;
};
const toArr = (m) => {
  const e = [...m.entries()].filter(([, v]) => v > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, MAX_INF); const s = e.reduce((q, [, v]) => q + v, 0);
  if (s <= 0) return []; const out = []; for (const [b, v] of e) out.push(b, v / s); return out; // tanpa pembulatan: hasil refine tidak diserialisasi, jumlah bobot persis 1 → pose diam tanpa distorsi
};
const mapOf = (w) => { const m = new Map(); if (w) for (let k = 0; k < w.length; k += 2) m.set(w[k], w[k + 1]); return m; };

/** peta sisi → titik tengah; kembalikan mesh baru {v,t,w,pins,pinRadius}. levels 0..3 (dibatasi maxTris). */
export function subdivide(mesh, levels = 1, maxTris = 24000) {
  let v = Array.from(mesh.v), t = Array.from(mesh.t), w = (mesh.w || []).map((x) => (x ? x.slice() : []));
  while (w.length < v.length / 2) w.push([]);
  for (let L = 0; L < levels; L++) {
    if ((t.length / 3) * 4 > maxTris) break;
    const nv = v.slice(), nw = w.slice(), nt = [], mid = new Map(), n0 = v.length / 2;
    const midOf = (a, b) => {
      const key = a < b ? a * (n0 + 1) + b : b * (n0 + 1) + a; let i = mid.get(key); if (i !== undefined) return i;
      i = nv.length / 2; nv.push((v[2 * a] + v[2 * b]) / 2, (v[2 * a + 1] + v[2 * b + 1]) / 2); nw.push(toArr(merge(w[a] || [], w[b] || []))); mid.set(key, i); return i;
    };
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i], b = t[i + 1], c = t[i + 2], ab = midOf(a, b), bc = midOf(b, c), ca = midOf(c, a);
      nt.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    v = nv; w = nw; t = nt;
  }
  return { v, t, w, pins: (mesh.pins || []).map((p) => ({ ...p })), pinRadius: mesh.pinRadius || 0 };
}

/** daftar tetangga (CSR) dari segitiga */
export function adjacencyOf(t, n) {
  const sets = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const a = t[i + k], b = t[i + (k + 1) % 3]; sets[a].add(b); sets[b].add(a); }
  return sets.map((s) => Int32Array.from(s));
}

/** Laplacian smoothing pada peta bobot (posisi vertex TIDAK berubah). */
export function smoothWeights(mesh, iters = 2, lambda = 0.5, adj = null) {
  const n = mesh.v.length / 2; if (!iters || n < 3) return mesh; adj = adj || adjacencyOf(mesh.t, n);
  for (let it = 0; it < iters; it++) {
    const next = new Array(n);
    for (let i = 0; i < n; i++) {
      const nb = adj[i], cur = mesh.w[i] || []; if (!nb.length || !cur.length) { next[i] = cur; continue; }
      const avg = new Map(); for (let k = 0; k < nb.length; k++) { const w = mesh.w[nb[k]] || []; for (let q = 0; q < w.length; q += 2) avg.set(w[q], (avg.get(w[q]) || 0) + w[q + 1] / nb.length); }
      const m = new Map(); for (let q = 0; q < cur.length; q += 2) m.set(cur[q], cur[q + 1] * (1 - lambda));
      for (const [b, val] of avg) m.set(b, (m.get(b) || 0) + val * lambda);
      next[i] = toArr(m);
    }
    mesh.w = next;
  }
  return mesh;
}

/**
 * Haluskan PERPINDAHAN (bukan posisi): P' = rest + smooth(P - rest). `rest` = posisi vertex tanpa deformasi pada ruang yang sama dengan P
 * (mis. hasil deformMesh dengan pose diam). Bila P == rest, hasil persis rest.
 * @param P Float32Array hasil deformasi, rest Float32Array, adj dari adjacencyOf
 */
export function smoothDisplacement(P, rest, adj, iters = 1, lambda = 0.3, out = new Float32Array(P.length)) {
  const n = P.length >> 1; let dx = new Float32Array(n), dy = new Float32Array(n);
  for (let i = 0; i < n; i++) { dx[i] = P[2 * i] - rest[2 * i]; dy[i] = P[2 * i + 1] - rest[2 * i + 1]; }
  for (let it = 0; it < iters; it++) {
    const nx = new Float32Array(n), ny = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const nb = adj[i]; if (!nb.length) { nx[i] = dx[i]; ny[i] = dy[i]; continue; }
      let sx = 0, sy = 0; for (let k = 0; k < nb.length; k++) { sx += dx[nb[k]]; sy += dy[nb[k]]; }
      nx[i] = dx[i] + (sx / nb.length - dx[i]) * lambda; ny[i] = dy[i] + (sy / nb.length - dy[i]) * lambda;
    }
    dx = nx; dy = ny;
  }
  for (let i = 0; i < n; i++) { out[2 * i] = rest[2 * i] + dx[i]; out[2 * i + 1] = rest[2 * i + 1] + dy[i]; }
  return out;
}

// ---------- cache per mesh ----------
const cache = new WeakMap();
/** tanda tangan murah: berubah bila vertex/segitiga/bobot diedit */
export function meshSig(mesh) {
  let h = (mesh.v.length * 31 + mesh.t.length) | 0;
  for (let i = 0; i < mesh.v.length; i++) h = (Math.imul(h, 31) + Math.round(mesh.v[i] * 8)) | 0;
  for (let i = 0; i < mesh.t.length; i++) h = (Math.imul(h, 31) + mesh.t[i]) | 0;
  const W = mesh.w || []; for (let i = 0; i < W.length; i++) { const w = W[i]; if (w) for (let k = 0; k < w.length; k++) h = (Math.imul(h, 31) + Math.round(w[k] * 1000)) | 0; }
  return h;
}
/** mesh ter-refine (cache). Kembalikan {mesh, adj, restId} ; mesh asli tak disentuh. */
export function refinedFor(mesh, levels = 1, wsmooth = 2) {
  if (!mesh || !mesh.v || !mesh.t || !mesh.t.length) return null;
  if (levels <= 0 && wsmooth <= 0) return null;
  const sig = meshSig(mesh) + ':' + levels + ':' + wsmooth; const c = cache.get(mesh); if (c && c.sig === sig) return c.val;
  const m = subdivide(mesh, levels); smoothWeights(m, wsmooth, 0.5);
  const val = { mesh: m, adj: adjacencyOf(m.t, m.v.length / 2), sig }; cache.set(mesh, { sig, val }); return val;
}

/** panjang sisi rata-rata (satuan vertex) */
export function avgEdge(mesh) {
  const v = mesh.v, t = mesh.t; if (!t.length) return 0; let s = 0, n = 0;
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const a = t[i + k], b = t[i + (k + 1) % 3]; s += Math.hypot(v[2 * a] - v[2 * b], v[2 * a + 1] - v[2 * b + 1]); n++; }
  return s / n;
}
/**
 * Tingkat subdivisi adaptif: cukup agar panjang sisi rata-rata di layar ≤ target piksel, dibatasi cap.
 * Mesh yang sudah rapat tidak diperhalus lagi (hemat waktu); mesh kasar naik sampai cap.
 * @param deviceScale skala vertex→piksel layar
 */
export function adaptiveLevels(mesh, deviceScale = 1, targetPx = 14, cap = 2) {
  const e = avgEdge(mesh) * Math.max(1e-6, deviceScale); if (!(e > targetPx)) return 0;
  return Math.max(0, Math.min(cap | 0, Math.ceil(Math.log2(e / Math.max(1, targetPx)))));
}
