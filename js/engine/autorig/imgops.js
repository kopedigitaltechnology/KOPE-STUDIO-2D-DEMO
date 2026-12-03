/**
 * KOPE STUDIO - autorig/imgops.js : operasi piksel murni (tanpa DOM) untuk Auto Rigging.
 * Semua fungsi bekerja pada objek gambar {w,h,data:Uint8ClampedArray RGBA} dan mask Uint8Array (0/1) agar bisa diuji di Node.
 */
export const makeImg = (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });
export const cloneImg = (im) => ({ w: im.w, h: im.h, data: new Uint8ClampedArray(im.data) });

/** resize bilinear (rata-rata area bila diperkecil banyak). Alpha-premultiplied agar tepi tidak berwarna aneh */
export function resizeImg(im, nw, nh) {
  nw = Math.max(1, Math.round(nw)); nh = Math.max(1, Math.round(nh));
  if (nw === im.w && nh === im.h) return cloneImg(im);
  const out = makeImg(nw, nh), s = im.data, d = out.data, sx = im.w / nw, sy = im.h / nh;
  const box = sx > 1.5 || sy > 1.5;
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    let r = 0, g = 0, b = 0, a = 0, wsum = 0;
    if (box) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(im.w, Math.ceil((x + 1) * sx))), y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(im.h, Math.ceil((y + 1) * sy)));
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * im.w + xx) * 4, al = s[i + 3]; r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; wsum++; }
      const o = (y * nw + x) * 4; if (a > 0) { d[o] = r / a; d[o + 1] = g / a; d[o + 2] = b / a; } d[o + 3] = a / wsum;
    } else {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5), fy = Math.max(0, (y + 0.5) * sy - 0.5), x0 = Math.min(im.w - 1, Math.floor(fx)), y0 = Math.min(im.h - 1, Math.floor(fy)), x1 = Math.min(im.w - 1, x0 + 1), y1 = Math.min(im.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (const [xx, yy, wt] of [[x0, y0, (1 - tx) * (1 - ty)], [x1, y0, tx * (1 - ty)], [x0, y1, (1 - tx) * ty], [x1, y1, tx * ty]]) { const i = (yy * im.w + xx) * 4, al = s[i + 3] * wt; r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; wsum += wt; }
      const o = (y * nw + x) * 4; if (a > 0) { d[o] = r / a; d[o + 1] = g / a; d[o + 2] = b / a; } d[o + 3] = a / (wsum || 1);
    }
  }
  return out;
}

export function alphaMask(im, thr = 20) { const m = new Uint8Array(im.w * im.h); for (let i = 0; i < m.length; i++) m[i] = im.data[i * 4 + 3] > thr ? 1 : 0; return m; }
export function maskArea(m) { let n = 0; for (let i = 0; i < m.length; i++) n += m[i]; return n; }
export function bboxOfMask(m, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** dilatasi/erosi lingkaran radius r (piksel) lewat transformasi jarak -> akurat & cepat */
export function dilate(m, w, h, r) { const dt = distanceTransform(m.map((v) => 1 - v), w, h); const o = new Uint8Array(m.length); for (let i = 0; i < o.length; i++) o[i] = m[i] || dt[i] <= r ? 1 : 0; return o; }
export function erode(m, w, h, r) { const dt = distanceTransform(m, w, h); const o = new Uint8Array(m.length); for (let i = 0; i < o.length; i++) o[i] = m[i] && dt[i] > r ? 1 : 0; return o; }
/** jarak Chamfer 3-4 ke piksel bernilai 0 terdekat (untuk piksel bernilai 1 = jarak ke tepi). piksel 0 -> 0 */
export function distanceTransform(m, w, h) {
  const INF = 1e9, d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = m[i] ? INF : 0;
  const A = 1, B = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + A); if (y > 0) { v = Math.min(v, d[i - w] + A); if (x > 0) v = Math.min(v, d[i - w - 1] + B); if (x < w - 1) v = Math.min(v, d[i - w + 1] + B); } d[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!d[i]) continue; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + A); if (y < h - 1) { v = Math.min(v, d[i + w] + A); if (x < w - 1) v = Math.min(v, d[i + w + 1] + B); if (x > 0) v = Math.min(v, d[i + w - 1] + B); } d[i] = v; }
  for (let i = 0; i < d.length; i++) if (d[i] >= INF) d[i] = Math.hypot(w, h);
  return d;
}

/** label komponen terhubung 8-arah. returns {labels:Int32Array, comps:[{id,area,x,y,w,h}]} terurut terbesar */
export function components(m, w, h) {
  const lab = new Int32Array(w * h), comps = [], st = new Int32Array(w * h); let id = 0;
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || lab[s]) continue; id++; let sp = 0; st[sp++] = s; lab[s] = id; let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
    while (sp) {
      const i = st[--sp], x = i % w, y = (i / w) | 0; area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx; if (m[j] && !lab[j]) { lab[j] = id; st[sp++] = j; } }
    }
    comps.push({ id, area, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  comps.sort((a, b) => b.area - a.area); return { labels: lab, comps };
}
export function keepComponents(m, w, h, minAreaFrac = 0.004) {
  const { labels, comps } = components(m, w, h); if (!comps.length) return m; const tot = comps.reduce((s, c) => s + c.area, 0);
  const keep = new Set(comps.filter((c, i) => i === 0 || c.area >= tot * minAreaFrac).map((c) => c.id)); const o = new Uint8Array(m.length);
  for (let i = 0; i < o.length; i++) o[i] = keep.has(labels[i]) ? 1 : 0; return o;
}
/** isi lubang internal (komponen latar yang tidak menyentuh tepi gambar) */
export function fillHoles(m, w, h) {
  const inv = m.map((v) => 1 - v), { labels, comps } = components(inv, w, h); const border = new Set();
  for (let x = 0; x < w; x++) { border.add(labels[x]); border.add(labels[(h - 1) * w + x]); } for (let y = 0; y < h; y++) { border.add(labels[y * w]); border.add(labels[y * w + w - 1]); }
  const o = new Uint8Array(m); for (let i = 0; i < o.length; i++) if (!m[i] && !border.has(labels[i])) o[i] = 1; return o;
}
/** buka-tutup morfologi kecil untuk membuang noise */
export function cleanMask(m, w, h, r = 1) { return erode(dilate(m, w, h, r), w, h, r); }

// ---------- latar belakang ----------
/** Perkirakan latar dari piksel tepi. returns {transparent, color, uniform, coverage} */
export function analyzeBackground(im) {
  const { w, h, data } = im; let tr = 0, n = 0; const cols = [];
  const probe = (x, y) => { const i = (y * w + x) * 4; n++; if (data[i + 3] < 16) tr++; else cols.push([data[i], data[i + 1], data[i + 2]]); };
  const step = Math.max(1, Math.floor(Math.max(w, h) / 200)); for (let x = 0; x < w; x += step) { probe(x, 0); probe(x, h - 1); } for (let y = 0; y < h; y += step) { probe(0, y); probe(w - 1, y); }
  let total = 0, opaqueFrac = 0; for (let i = 0; i < w * h; i += 7) { total++; if (data[i * 4 + 3] < 250) opaqueFrac++; }
  const hasAlpha = opaqueFrac / total > 0.02;
  if (tr / n > 0.85 || (hasAlpha && tr / n > 0.5)) return { transparent: true, color: null, uniform: true, coverage: 1 };
  if (!cols.length) return { transparent: true, color: null, uniform: true, coverage: 1 };
  // modus warna (kuantisasi 16 level) lalu rata-rata anggota
  const bins = new Map(); for (const c of cols) { const k = (c[0] >> 4) * 256 + (c[1] >> 4) * 16 + (c[2] >> 4); const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += c[0]; e.g += c[1]; e.b += c[2]; bins.set(k, e); }
  let best = null; for (const e of bins.values()) if (!best || e.n > best.n) best = e;
  const color = [best.r / best.n, best.g / best.n, best.b / best.n]; const cov = best.n / cols.length;
  return { transparent: false, color, uniform: cov > 0.8, coverage: cov };
}
/**
 * Hapus latar berwarna seragam: flood-fill dari tepi pada piksel yang mirip warna latar (toleransi tol), lalu haluskan alpha tepi.
 * Tidak memakai AI; gagal (uniform:false) bila latar rumit -> gunakan model AI U²-Net atau segmentasi manual.
 */
export function removeBackgroundByColor(im, bg, tol = 34, feather = 1.2) {
  const { w, h, data } = im, bgc = bg.color; const dist = (i) => Math.hypot(data[i] - bgc[0], data[i + 1] - bgc[1], data[i + 2] - bgc[2]);
  const isBg = new Uint8Array(w * h), st = new Int32Array(w * h); let sp = 0;
  const push = (x, y) => { const j = y * w + x; if (!isBg[j] && dist(j * 4) <= tol) { isBg[j] = 1; st[sp++] = j; } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); } for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (sp) { const i = st[--sp], x = i % w, y = (i / w) | 0; if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1); }
  const fg = isBg.map((v) => 1 - v); const dt = distanceTransform(fg, w, h), out = cloneImg(im);
  for (let i = 0; i < w * h; i++) {
    if (isBg[i]) out.data[i * 4 + 3] = 0;
    else if (feather > 0 && dt[i] < feather + 1) { // tepi: alpha dari kedekatan warna ke latar (anti-alias) bila dekat batas
      const d = dist(i * 4), a = Math.min(1, Math.max(0, (d - tol * 0.4) / (tol * 1.2))); out.data[i * 4 + 3] = Math.round(255 * Math.max(a, dt[i] / (feather + 1)));
    }
  }
  const mask = alphaMask(out, 16); const frac = maskArea(mask) / mask.length;
  return { img: out, ok: frac > 0.01 && frac < 0.95, fgFrac: frac };
}

// ---------- warna ----------
export const rgb2lab = (r, g, b) => { // sRGB -> CIE Lab (D65)
  const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const R = f(r), G = f(g), B = f(b); const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const t = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116); const fx = t(X), fy = t(Y), fz = t(Z); return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
/** k-means kecil pada piksel mask (Lab). deterministik (inisialisasi farthest-point). returns {centers(Lab),assign Int8Array(-1 di luar mask)} */
export function kmeansColors(im, mask, k = 4, iters = 8, maxSamples = 6000) {
  const { w, h, data } = im; const idx = []; for (let i = 0; i < w * h; i++) if (mask[i]) idx.push(i);
  const lab = new Float32Array(w * h * 3); for (const i of idx) { const L = rgb2lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); lab[i * 3] = L[0]; lab[i * 3 + 1] = L[1]; lab[i * 3 + 2] = L[2]; }
  const assign = new Int8Array(w * h).fill(-1); if (!idx.length) return { centers: [], assign, lab };
  const stride = Math.max(1, Math.floor(idx.length / maxSamples)); const samp = []; for (let q = 0; q < idx.length; q += stride) samp.push(idx[q]);
  const d2 = (i, c) => (lab[i * 3] - c[0]) ** 2 + (lab[i * 3 + 1] - c[1]) ** 2 + (lab[i * 3 + 2] - c[2]) ** 2;
  let mean = [0, 0, 0]; for (const i of samp) { mean[0] += lab[i * 3]; mean[1] += lab[i * 3 + 1]; mean[2] += lab[i * 3 + 2]; } mean = mean.map((v) => v / samp.length);
  const centers = []; let far = samp[0], fd = -1; for (const i of samp) { const d = d2(i, mean); if (d > fd) { fd = d; far = i; } } centers.push([lab[far * 3], lab[far * 3 + 1], lab[far * 3 + 2]]);
  while (centers.length < k) { let bi = samp[0], bd = -1; for (const i of samp) { let m = Infinity; for (const c of centers) m = Math.min(m, d2(i, c)); if (m > bd) { bd = m; bi = i; } } if (bd < 4) break; centers.push([lab[bi * 3], lab[bi * 3 + 1], lab[bi * 3 + 2]]); }
  for (let it = 0; it < iters; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const i of samp) { let b = 0, bd = Infinity; for (let c = 0; c < centers.length; c++) { const d = d2(i, centers[c]); if (d < bd) { bd = d; b = c; } } const s = sum[b]; s[0] += lab[i * 3]; s[1] += lab[i * 3 + 1]; s[2] += lab[i * 3 + 2]; s[3]++; }
    sum.forEach((s, c) => { if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  for (const i of idx) { let b = 0, bd = Infinity; for (let c = 0; c < centers.length; c++) { const d = d2(i, centers[c]); if (d < bd) { bd = d; b = c; } } assign[i] = b; }
  return { centers, assign, lab };
}
export const labDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
