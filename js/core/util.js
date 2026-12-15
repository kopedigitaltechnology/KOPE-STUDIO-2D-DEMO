/**
 * KOPE STUDIO - util.js
 * Utilitas umum: id, matematika, matriks 2D, warna, RNG, helper file/DOM kecil.
 * Matriks 2D memakai format canvas: [a,b,c,d,e,f]  =>  x' = a*x + c*y + e ; y' = b*x + d*y + f
 */
let _uidN = 0;
export const uid = (p = 'n') => p + Math.random().toString(36).slice(2, 7) + (_uidN++).toString(36);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
export const mod = (a, n) => ((a % n) + n) % n;
export const round = (v, p = 100) => Math.round(v * p) / p;
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
/** selisih sudut terpendek (derajat) dari a ke b */
export const angDiff = (a, b) => mod(b - a + 180, 360) - 180;
export const lerpAngle = (a, b, t) => a + angDiff(a, b) * t;

// ---------- matriks 2D ----------
export const M = {
  ident: () => [1, 0, 0, 1, 0, 0],
  mul(A, B) {
    return [
      A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
      A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
      A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
    ];
  },
  det: (m) => m[0] * m[3] - m[1] * m[2],
  inv(m) {
    const d = m[0] * m[3] - m[1] * m[2];
    if (Math.abs(d) < 1e-12) return [1, 0, 0, 1, -m[4], -m[5]];
    const id = 1 / d;
    return [m[3] * id, -m[1] * id, -m[2] * id, m[0] * id, (m[2] * m[5] - m[3] * m[4]) * id, (m[1] * m[4] - m[0] * m[5]) * id];
  },
  translate: (x, y) => [1, 0, 0, 1, x, y],
  rotate(deg_) { const r = rad(deg_), c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; },
  scale: (x, y) => [x, 0, 0, y, 0, 0],
  /** T * R * Skew * S  (skew X dalam derajat) */
  trs(x, y, rot, sx, sy, skew = 0) {
    const r = rad(rot), c = Math.cos(r), s = Math.sin(r), k = Math.tan(rad(skew));
    // R * [1 k;0 1] * S
    const a = c * sx, b = s * sx, cc = (c * k - s) * sy, d = (s * k + c) * sy;
    return [a, b, cc, d, x, y];
  },
  pt: (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]],
  vec: (m, x, y) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y],
  angle: (m) => deg(Math.atan2(m[1], m[0])),
  scaleOf: (m) => [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])],
  /** Dekomposisi ke {x,y,rot,sx,sy} (tanpa skew) */
  decompose(m) {
    const sx = Math.hypot(m[0], m[1]);
    let sy = Math.hypot(m[2], m[3]);
    if (M.det(m) < 0) sy = -sy;
    return { x: m[4], y: m[5], rot: deg(Math.atan2(m[1], m[0])), sx, sy };
  },
};

// ---------- warna ----------
export function hexToRgb(h) {
  if (typeof h !== 'string') return [0, 0, 0, 1];
  h = h.trim();
  if (h[0] === '#') {
    h = h.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length === 4) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  }
  const m = h.match(/rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(',').map(parseFloat); return [p[0], p[1], p[2], p[3] ?? 1]; }
  return [0, 0, 0, 1];
}
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export function rgba(c, a = 1) { const [r, g, b, a0] = hexToRgb(c); return `rgba(${r},${g},${b},${a * a0})`; }
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
  }
  return [h, s, l];
}

// ---------- RNG deterministik ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash1(n) { n = (n << 13) ^ n; return 1 - ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824; }
/** noise 1D halus (nilai -1..1) */
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash1(i + seed * 131), hash1(i + 1 + seed * 131), u);
}

// ---------- DOM / file ----------
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function h(tag, attrs, ...kids) {
  const e = tag.includes(':') ? document.createElementNS('http://www.w3.org/2000/svg', tag.split(':')[1]) : document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') throw new Error("h(): atribut 'html' dilarang (anti-XSS). Pakai anak elemen/teks.");
    else if (k === 'tip') e.setAttribute('data-tip', v);
    else if (k in e && !tag.includes(':') && k !== 'list' && k !== 'type' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
export function pickFiles(accept, multiple = true) {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || ''; i.multiple = multiple; i.style.display = 'none';
    i.onchange = () => { res([...i.files]); i.remove(); };
    i.oncancel = () => { res([]); i.remove(); };
    document.body.append(i); i.click();
  });
}
export const readAsArrayBuffer = (f) => (f.arrayBuffer ? f.arrayBuffer() : new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsArrayBuffer(f); }));
export const readAsText = (f) => (f.text ? f.text() : new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsText(f); }));
export const blobToDataURL = (b) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
export async function dataURLToBlob(u) { const r = await fetch(u); return r.blob(); }
export const canvasToBlob = (c, type = 'image/png', q) => new Promise((res) => (c.toBlob ? c.toBlob(res, type, q) : c.convertToBlob({ type, quality: q }).then(res)));
export const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Gagal memuat gambar')); i.src = src; }); }
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const rafThrottle = (fn) => { let q = false; return (...a) => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(...a); }); }; };
export const pad = (n, l = 2) => String(n).padStart(l, '0');
export function fmtTC(frame, fps) {
  const s = frame / fps, m = Math.floor(s / 60);
  return `${pad(m)}:${pad(Math.floor(s % 60))}:${pad(Math.floor(frame % fps))}`;
}
export const slug = (s) => String(s || 'fihera').replace(/[^\w\-]+/g, '_').slice(0, 48) || 'fihera';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
/** bbox dari array titik */
export function bboxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, x1, y1 };
}
