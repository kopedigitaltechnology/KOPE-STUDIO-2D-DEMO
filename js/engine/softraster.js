/**
 * KOPE STUDIO - softraster.js : rasterizer perangkat lunak buatan sendiri untuk mesh bertekstur (tanpa GPU/VPS/AI).
 * MURNI (typed array saja, tanpa DOM) → dapat diuji di Node dan dijalankan di Web Worker.
 *
 * Mengapa: jalur kanvas menggambar tiap segitiga dengan clip + drawImage affine; tepi segitiga ber-anti-alias sendiri-sendiri
 * sehingga muncul garis tipis ("seam") dan tepi terlihat poligonal. Di sini:
 *  - cakupan dihitung dengan SAMPEL multi-titik dan aturan top-left pada fungsi tepi yang dikanonikalkan → dua segitiga yang
 *    berbagi sisi menghasilkan cakupan yang PERSIS saling melengkapi (tanpa celah, tanpa tumpang tindih),
 *  - penumpukan ADITIF per layer (bukan "over" berurutan) → tak ada lekukan alfa di sisi bersama,
 *  - tekstur premultiplied + rantai mip + filter trilinear (perkecilan) / bicubic Catmull-Rom (pembesaran).
 */

// ---------- tekstur ----------
/** RGBA 8-bit TIDAK-premultiplied (getImageData) → rantai mip premultiplied 8-bit */
export function buildMips(rgba, w, h, maxLevels = 12) {
  let d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) { const a = rgba[i + 3]; d[i] = Math.round((rgba[i] * a) / 255); d[i + 1] = Math.round((rgba[i + 1] * a) / 255); d[i + 2] = Math.round((rgba[i + 2] * a) / 255); d[i + 3] = a; }
  const levels = [{ w, h, d }];
  while (levels.length < maxLevels && (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1)) {
    const s = levels[levels.length - 1], nw = Math.max(1, s.w >> 1), nh = Math.max(1, s.h >> 1), nd = new Uint8ClampedArray(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const x0 = Math.min(s.w - 1, x * 2), x1 = Math.min(s.w - 1, x * 2 + 1), y0 = Math.min(s.h - 1, y * 2), y1 = Math.min(s.h - 1, y * 2 + 1);
      const i0 = (y0 * s.w + x0) * 4, i1 = (y0 * s.w + x1) * 4, i2 = (y1 * s.w + x0) * 4, i3 = (y1 * s.w + x1) * 4, o = (y * nw + x) * 4;
      for (let c = 0; c < 4; c++) nd[o + c] = (s.d[i0 + c] + s.d[i1 + c] + s.d[i2 + c] + s.d[i3 + c] + 2) >> 2;
    }
    levels.push({ w: nw, h: nh, d: nd });
  }
  return { w, h, levels };
}

const T = new Float32Array(4);
/** bilinear pada satu level (clamp ke tepi); hasil premultiplied 0..1 ke out */
function bilinear(L, u, v, out, k) {
  const x = u - 0.5, y = v - 0.5, fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy;
  const x0 = fx < 0 ? 0 : fx >= L.w ? L.w - 1 : fx, x1 = fx + 1 < 0 ? 0 : fx + 1 >= L.w ? L.w - 1 : fx + 1;
  const y0 = fy < 0 ? 0 : fy >= L.h ? L.h - 1 : fy, y1 = fy + 1 < 0 ? 0 : fy + 1 >= L.h ? L.h - 1 : fy + 1;
  const d = L.d, i00 = (y0 * L.w + x0) * 4, i10 = (y0 * L.w + x1) * 4, i01 = (y1 * L.w + x0) * 4, i11 = (y1 * L.w + x1) * 4;
  const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty, s = k / 255;
  for (let c = 0; c < 4; c++) out[c] += (d[i00 + c] * w00 + d[i10 + c] * w10 + d[i01 + c] * w01 + d[i11 + c] * w11) * s;
}
const cr = (t) => { const a = Math.abs(t); return a < 1 ? 1.5 * a * a * a - 2.5 * a * a + 1 : a < 2 ? -0.5 * a * a * a + 2.5 * a * a - 4 * a + 2 : 0; };
/** bicubic Catmull-Rom (pembesaran halus). Diklem agar tidak overshoot di luar [0, alfa]. */
function bicubic(L, u, v, out, k) {
  const x = u - 0.5, y = v - 0.5, fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy, d = L.d;
  const wx = [cr(tx + 1), cr(tx), cr(1 - tx), cr(2 - tx)], wy = [cr(ty + 1), cr(ty), cr(1 - ty), cr(2 - ty)];
  let r = 0, g = 0, b = 0, a = 0;
  for (let j = 0; j < 4; j++) {
    const yy = Math.min(L.h - 1, Math.max(0, fy - 1 + j));
    for (let i = 0; i < 4; i++) {
      const xx = Math.min(L.w - 1, Math.max(0, fx - 1 + i)), o = (yy * L.w + xx) * 4, w = wx[i] * wy[j];
      r += d[o] * w; g += d[o + 1] * w; b += d[o + 2] * w; a += d[o + 3] * w;
    }
  }
  a = a < 0 ? 0 : a > 255 ? 255 : a; r = r < 0 ? 0 : r > a ? a : r; g = g < 0 ? 0 : g > a ? a : g; b = b < 0 ? 0 : b > a ? a : b;
  const s = k / 255; out[0] += r * s; out[1] += g * s; out[2] += b * s; out[3] += a * s;
}
/** ambil sampel premultiplied (0..1) pada koordinat texel (u,v) dengan lod (trilinear), tulis ke out[0..3] */
export function sampleTex(tex, u, v, lod, out, cubic = false) {
  out[0] = out[1] = out[2] = out[3] = 0;
  const n = tex.levels.length;
  if (lod <= 0) { const L = tex.levels[0]; if (cubic) bicubic(L, u, v, out, 1); else bilinear(L, u, v, out, 1); return out; }
  const l0 = Math.min(n - 1, Math.floor(lod)), l1 = Math.min(n - 1, l0 + 1), f = l0 === l1 ? 0 : lod - Math.floor(lod);
  const s0 = 1 / (1 << l0), s1 = 1 / (1 << l1);
  bilinear(tex.levels[l0], u * s0, v * s0, out, 1 - f); if (f > 0) bilinear(tex.levels[l1], u * s1, v * s1, out, f);
  return out;
}

// ---------- pola sampel (urutan rendah-diskrepansi R2) ----------
const patCache = new Map();
export function samplePattern(n) {
  n = Math.max(1, n | 0); let p = patCache.get(n); if (p) return p;
  p = new Float32Array(n * 2);
  if (n === 1) { p[0] = 0.5; p[1] = 0.5; } else for (let i = 0; i < n; i++) { p[2 * i] = (0.5 + (i + 1) * 0.7548776662466927) % 1; p[2 * i + 1] = (0.5 + (i + 1) * 0.5698402909980532) % 1; }
  patCache.set(n, p); return p;
}

// ---------- buffer layer ----------
/** buffer aditif seukuran kotak batas: c = RGBA premultiplied (float), cov = jumlah cakupan */
export function createLayerBuffer(x0, y0, w, h) {
  w = Math.max(1, w | 0); h = Math.max(1, h | 0);
  return { x0: x0 | 0, y0: y0 | 0, w, h, c: new Float32Array(w * h * 4), cov: new Float32Array(w * h) };
}
/** kotak batas (piksel, bulat) dari vertex tujuan terpakai oleh t, di-clip ke [0,W)×[0,H) */
export function meshBounds(P, t, W, H, pad = 1) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < t.length; i++) { const x = P[2 * t[i]], y = P[2 * t[i] + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!(x1 >= x0)) return null;
  x0 = Math.max(0, Math.floor(x0) - pad); y0 = Math.max(0, Math.floor(y0) - pad); x1 = Math.min(W, Math.ceil(x1) + pad); y1 = Math.min(H, Math.ceil(y1) + pad);
  if (x1 <= x0 || y1 <= y0) return null; return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

// koefisien fungsi tepi: E(x,y)=A*x+B*y+C, dikanonikalkan (titik diurutkan) lalu diarahkan agar sisi dalam positif
function edgeCoef(px, py, qx, qy, rx, ry) {
  let ax = px, ay = py, bx = qx, by = qy;
  if (ax > bx || (ax === bx && ay > by)) { ax = qx; ay = qy; bx = px; by = py; }
  let A = -(by - ay), B = bx - ax, C = -(B * ay + A * ax);
  if (A * rx + B * ry + C < 0) { A = -A; B = -B; C = -C; }
  return [A, B, C];
}

/**
 * Rasterisasi satu segitiga bertekstur ke buffer aditif.
 * @param buf createLayerBuffer; @param tex buildMips
 * @param d [x0,y0,x1,y1,x2,y2] koordinat piksel tujuan (ruang kanvas penuh); @param s [u0,v0,...] koordinat texel sumber
 * @param o {samples=4, cubic=false, lodBias=0}
 * @returns jumlah piksel yang disentuh
 */
export function rasterTriangle(buf, tex, d, s, o = {}) {
  const S = o.samples || 4, pat = samplePattern(S), cubic = !!o.cubic, bias = o.lodBias || 0;
  const [x0, y0, x1, y1, x2, y2] = d;
  const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0); if (Math.abs(area) < 1e-9) return 0;
  const bx0 = Math.max(buf.x0, Math.floor(Math.min(x0, x1, x2))), bx1 = Math.min(buf.x0 + buf.w - 1, Math.floor(Math.max(x0, x1, x2)));
  const by0 = Math.max(buf.y0, Math.floor(Math.min(y0, y1, y2))), by1 = Math.min(buf.y0 + buf.h - 1, Math.floor(Math.max(y0, y1, y2)));
  if (bx1 < bx0 || by1 < by0) return 0;
  const e0 = edgeCoef(x0, y0, x1, y1, x2, y2), e1 = edgeCoef(x1, y1, x2, y2, x0, y0), e2 = edgeCoef(x2, y2, x0, y0, x1, y1);
  const r0 = 0.5 * (Math.abs(e0[0]) + Math.abs(e0[1])), r1 = 0.5 * (Math.abs(e1[0]) + Math.abs(e1[1])), r2 = 0.5 * (Math.abs(e2[0]) + Math.abs(e2[1]));
  const tl0 = e0[0] > 0 || (e0[0] === 0 && e0[1] > 0), tl1 = e1[0] > 0 || (e1[0] === 0 && e1[1] > 0), tl2 = e2[0] > 0 || (e2[0] === 0 && e2[1] > 0);
  // peta affine piksel→texel: u = ua*x + ub*y + uc
  const inv = 1 / area, [u0, v0, u1, v1, u2, v2] = s;
  const ua = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) * inv, ub = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) * inv, uc = u0 - ua * x0 - ub * y0;
  const va = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) * inv, vb = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) * inv, vc = v0 - va * x0 - vb * y0;
  const tpp = Math.sqrt(Math.abs(ua * vb - ub * va)), lod = Math.max(0, Math.log2(Math.max(1e-6, tpp)) + bias);
  const cu = cubic && tpp < 1; const c = buf.c, cv = buf.cov, tmp = T; let touched = 0;
  for (let y = by0; y <= by1; y++) {
    const py = y + 0.5;
    for (let x = bx0; x <= bx1; x++) {
      const px = x + 0.5, E0 = e0[0] * px + e0[1] * py + e0[2], E1 = e1[0] * px + e1[1] * py + e1[2], E2 = e2[0] * px + e2[1] * py + e2[2];
      if (E0 < -r0 || E1 < -r1 || E2 < -r2) continue;
      let cov;
      if (E0 > r0 && E1 > r1 && E2 > r2) cov = 1;
      else {
        let hit = 0;
        for (let k = 0; k < S; k++) {
          const sx = x + pat[2 * k], sy = y + pat[2 * k + 1];
          const a0 = e0[0] * sx + e0[1] * sy + e0[2], a1 = e1[0] * sx + e1[1] * sy + e1[2], a2 = e2[0] * sx + e2[1] * sy + e2[2];
          if ((a0 > 0 || (a0 === 0 && tl0)) && (a1 > 0 || (a1 === 0 && tl1)) && (a2 > 0 || (a2 === 0 && tl2))) hit++;
        }
        if (!hit) continue; cov = hit / S;
      }
      // tekstur disampel di pusat piksel (premultiplied → ekstrapolasi sedikit di luar segitiga tidak menodai warna)
      sampleTex(tex, ua * px + ub * py + uc, va * px + vb * py + vc, lod, tmp, cu);
      const gi = (y - buf.y0) * buf.w + (x - buf.x0), o4 = gi * 4;
      c[o4] += tmp[0] * cov; c[o4 + 1] += tmp[1] * cov; c[o4 + 2] += tmp[2] * cov; c[o4 + 3] += tmp[3] * cov; cv[gi] += cov; touched++;
    }
  }
  return touched;
}

/**
 * Rasterisasi seluruh mesh.
 * @param P posisi vertex tujuan dalam PIKSEL (Float32Array xy), @param SRC koordinat sumber (texel) tiap vertex (array xy), @param t indeks segitiga
 */
export function rasterMesh(buf, tex, P, SRC, t, o = {}) {
  const d = [0, 0, 0, 0, 0, 0], s = [0, 0, 0, 0, 0, 0]; let n = 0;
  for (let i = 0; i < t.length; i += 3) {
    for (let k = 0; k < 3; k++) { const v = t[i + k]; d[2 * k] = P[2 * v]; d[2 * k + 1] = P[2 * v + 1]; s[2 * k] = SRC[2 * v]; s[2 * k + 1] = SRC[2 * v + 1]; }
    n += rasterTriangle(buf, tex, d, s, o) ? 1 : 0;
  }
  return n;
}

/** ratakan buffer aditif → RGBA 8-bit TIDAK-premultiplied (cocok untuk ImageData). cakupan >1 (lipatan) dinormalkan. */
export function flatten(buf, out = new Uint8ClampedArray(buf.w * buf.h * 4)) {
  const { c, cov } = buf, n = buf.w * buf.h;
  for (let i = 0; i < n; i++) {
    const o = i * 4, k = cov[i] > 1 ? 1 / cov[i] : 1; let a = c[o + 3] * k;
    if (a <= 1e-6) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
    if (a > 1) a = 1;
    out[o] = Math.min(255, Math.round((c[o] * k / a) * 255)); out[o + 1] = Math.min(255, Math.round((c[o + 1] * k / a) * 255)); out[o + 2] = Math.min(255, Math.round((c[o + 2] * k / a) * 255)); out[o + 3] = Math.round(a * 255);
  }
  return out;
}
