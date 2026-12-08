/**
 * KOPE STUDIO - effects.js : Effects engine (effect stack per layer / adjustment layer).
 * Setiap efek: apply(buf, p, env) -> buf. buf = {canvas, ctx}. Semua panjang dalam satuan proyek (dikali env.scale = piksel).
 * Parameter efek bisa di-keyframe via path "<layerId>.fx.<fxId>.<param>".
 */
import { clamp, lerp, rad, rgba, hexToRgb, noise1, makeCanvas } from '../core/util.js';
import { newFx } from '../core/model.js';

export const FILTER_OK = (() => { try { const c = document.createElement('canvas').getContext('2d'); return 'filter' in c; } catch { return false; } })();

export class BufferPool {
  constructor() { this.free = []; this.w = 0; this.h = 0; }
  resize(w, h) { if (w !== this.w || h !== this.h) { this.free = []; this.w = w; this.h = h; } }
  get() {
    let b = this.free.pop();
    if (!b) { const canvas = makeCanvas(this.w, this.h); b = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: false }) }; }
    b.ctx.setTransform(1, 0, 0, 1, 0, 0); b.ctx.globalAlpha = 1; b.ctx.globalCompositeOperation = 'source-over'; b.ctx.filter = 'none';
    b.ctx.clearRect(0, 0, this.w, this.h); return b;
  }
  release(b) { if (b && b.canvas.width === this.w && b.canvas.height === this.h && this.free.length < 24) this.free.push(b); }
}

// ---------- util pixel ----------
function boxBlurPass(src, dst, w, h, r, horiz) {
  const n = horiz ? w : h, m = horiz ? h : w, d = r * 2 + 1;
  for (let j = 0; j < m; j++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0; const idx = (i) => (horiz ? (j * w + i) : (i * w + j)) * 4 + c;
      for (let i = -r; i <= r; i++) sum += src[idx(clamp(i, 0, n - 1))];
      for (let i = 0; i < n; i++) { dst[idx(i)] = sum / d; sum += src[idx(clamp(i + r + 1, 0, n - 1))] - src[idx(clamp(i - r, 0, n - 1))]; }
    }
  }
}
/** blur di ImageData (fallback tanpa ctx.filter) : 3x box blur ~ gaussian */
export function jsBlur(ctx, w, h, sigma) {
  const r = Math.max(1, Math.round(sigma * 0.9)); const id = ctx.getImageData(0, 0, w, h); let a = id.data, b = new Uint8ClampedArray(a.length);
  for (let k = 0; k < 3; k++) { boxBlurPass(a, b, w, h, r, true); boxBlurPass(b, a, w, h, r, false); }
  ctx.putImageData(id, 0, 0);
}
/** gambar src ke dst dengan blur sigma piksel */
export function drawBlurred(dst, srcCanvas, sigma, env, x = 0, y = 0) {
  if (sigma < 0.3) { dst.ctx.drawImage(srcCanvas, x, y); return; }
  if (FILTER_OK) { dst.ctx.filter = `blur(${sigma}px)`; dst.ctx.drawImage(srcCanvas, x, y); dst.ctx.filter = 'none'; }
  else { const t = env.pool.get(); t.ctx.drawImage(srcCanvas, 0, 0); jsBlur(t.ctx, env.pool.w, env.pool.h, sigma); dst.ctx.drawImage(t.canvas, x, y); env.pool.release(t); }
}
function tinted(env, src, color, alpha = 1) {
  const t = env.pool.get(); t.ctx.drawImage(src, 0, 0); t.ctx.globalCompositeOperation = 'source-in'; t.ctx.fillStyle = rgba(color, alpha); t.ctx.fillRect(0, 0, env.pool.w, env.pool.h); t.ctx.globalCompositeOperation = 'source-over'; return t;
}
function colorAdjust(buf, env, { b = 1, c = 1, s = 1, h = 0 }) {
  const { w, h: H } = { w: env.pool.w, h: env.pool.h };
  if (FILTER_OK) {
    const t = env.pool.get(); t.ctx.filter = `brightness(${b}) contrast(${c}) saturate(${s}) hue-rotate(${h}deg)`; t.ctx.drawImage(buf.canvas, 0, 0); t.ctx.filter = 'none';
    buf.ctx.setTransform(1, 0, 0, 1, 0, 0); buf.ctx.clearRect(0, 0, w, H); buf.ctx.drawImage(t.canvas, 0, 0); env.pool.release(t); return buf;
  }
  const id = buf.ctx.getImageData(0, 0, w, H), d = id.data; const ca = Math.cos(rad(h)), sa = Math.sin(rad(h));
  const m = [0.213 + ca * 0.787 - sa * 0.213, 0.715 - ca * 0.715 - sa * 0.715, 0.072 - ca * 0.072 + sa * 0.928, 0.213 - ca * 0.213 + sa * 0.143, 0.715 + ca * 0.285 + sa * 0.140, 0.072 - ca * 0.072 - sa * 0.283, 0.213 - ca * 0.213 - sa * 0.787, 0.715 - ca * 0.715 + sa * 0.715, 0.072 + ca * 0.928 + sa * 0.072];
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], bl = d[i + 2];
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * bl; r = L + (r - L) * s; g = L + (g - L) * s; bl = L + (bl - L) * s;
    const r2 = m[0] * r + m[1] * g + m[2] * bl, g2 = m[3] * r + m[4] * g + m[5] * bl, b2 = m[6] * r + m[7] * g + m[8] * bl;
    d[i] = ((r2 * b - 127.5) * c) + 127.5; d[i + 1] = ((g2 * b - 127.5) * c) + 127.5; d[i + 2] = ((b2 * b - 127.5) * c) + 127.5;
  }
  buf.ctx.putImageData(id, 0, 0); return buf;
}
function replaceWith(buf, other, env) { buf.ctx.setTransform(1, 0, 0, 1, 0, 0); buf.ctx.globalAlpha = 1; buf.ctx.globalCompositeOperation = 'source-over'; buf.ctx.clearRect(0, 0, env.pool.w, env.pool.h); buf.ctx.drawImage(other.canvas, 0, 0); env.pool.release(other); return buf; }


/** olah piksel seluruh buffer lewat fn(data, W, H) — dipakai efek per-piksel */
function pixels(buf, env, fn) { const W = env.pool.w, H = env.pool.h; const id = buf.ctx.getImageData(0, 0, W, H); fn(id.data, W, H); buf.ctx.putImageData(id, 0, 0); return buf; }
/** hash 2D deterministik → [0,1) (grain tidak berkedip antar render yang sama) */
function hash2(x, y, s) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const NUM = (k, label, def, min, max, step = 1, extra = {}) => ({ k, label, def, min, max, step, type: 'number', ...extra });
const COL = (k, label, def) => ({ k, label, def, type: 'color' });
const SEL = (k, label, def, opts) => ({ k, label, def, type: 'select', opts });

export const FX = {
  blur: { label: 'Gaussian Blur', params: [NUM('radius', 'Radius', 8, 0, 200, 0.5)], apply(b, p, env) { if (p.radius <= 0) return b; const t = env.pool.get(); drawBlurred(t, b.canvas, p.radius * env.scale, env); return replaceWith(b, t, env); } },
  motionBlur: { label: 'Motion Blur', params: [NUM('distance', 'Jarak', 30, 0, 400, 1), NUM('angle', 'Sudut', 0, -360, 360, 1), NUM('samples', 'Sampel', 14, 3, 40, 1)], apply(b, p, env) {
    const n = Math.round(p.samples); if (p.distance <= 0) return b; const t = env.pool.get(); const dx = Math.cos(rad(p.angle)) * p.distance * env.scale, dy = Math.sin(rad(p.angle)) * p.distance * env.scale;
    for (let i = 0; i < n; i++) { const k = i / (n - 1) - 0.5; t.ctx.globalAlpha = 1 / (i + 1); t.ctx.drawImage(b.canvas, dx * k, dy * k); } t.ctx.globalAlpha = 1; return replaceWith(b, t, env); } },
  glow: { label: 'Glow', params: [NUM('radius', 'Radius', 18, 0, 200, 0.5), NUM('intensity', 'Intensitas', 1, 0, 4, 0.05), COL('color', 'Warna', '#ffffff'), NUM('passes', 'Lapis', 2, 1, 4, 1)], apply(b, p, env) {
    const g = env.pool.get(); drawBlurred(g, b.canvas, p.radius * env.scale, env);
    let src = g; if (p.color && p.color.toLowerCase() !== '#ffffff') { src = tinted(env, g.canvas, p.color); env.pool.release(g); }
    b.ctx.globalCompositeOperation = 'lighter'; b.ctx.globalAlpha = clamp(p.intensity, 0, 1);
    const n = Math.max(1, Math.round(p.passes * Math.max(1, p.intensity))); for (let i = 0; i < n; i++) b.ctx.drawImage(src.canvas, 0, 0);
    b.ctx.globalAlpha = 1; b.ctx.globalCompositeOperation = 'source-over'; env.pool.release(src); return b; } },
  shadow: { label: 'Shadow', params: [NUM('distance', 'Jarak', 12, 0, 300, 1), NUM('angle', 'Sudut', 45, -360, 360, 1), NUM('blur', 'Blur', 8, 0, 100, 0.5), COL('color', 'Warna', '#000000'), NUM('opacity', 'Opasitas', 0.6, 0, 1, 0.01)], apply(b, p, env) {
    const s = tinted(env, b.canvas, p.color, p.opacity), t = env.pool.get(); const dx = Math.cos(rad(p.angle)) * p.distance * env.scale, dy = Math.sin(rad(p.angle)) * p.distance * env.scale;
    drawBlurred(t, s.canvas, p.blur * env.scale, env, dx, dy); env.pool.release(s); t.ctx.drawImage(b.canvas, 0, 0); return replaceWith(b, t, env); } },
  outline: { label: 'Outline', params: [NUM('width', 'Tebal', 4, 0, 60, 0.5), COL('color', 'Warna', '#000000'), NUM('opacity', 'Opasitas', 1, 0, 1, 0.01)], apply(b, p, env) {
    if (p.width <= 0) return b; const s = tinted(env, b.canvas, p.color, p.opacity), t = env.pool.get(); const r = p.width * env.scale; const steps = Math.max(12, Math.ceil(r * 3));
    for (let ring = 1; ring <= Math.max(1, Math.ceil(r / 3)); ring++) { const rr = (r * ring) / Math.max(1, Math.ceil(r / 3)); for (let i = 0; i < steps; i++) { const a = (i / steps) * Math.PI * 2; t.ctx.drawImage(s.canvas, Math.cos(a) * rr, Math.sin(a) * rr); } }
    env.pool.release(s); t.ctx.drawImage(b.canvas, 0, 0); return replaceWith(b, t, env); } },
  brightness: { label: 'Brightness', params: [NUM('amount', 'Jumlah', 0, -1, 1, 0.01)], apply: (b, p, env) => colorAdjust(b, env, { b: Math.max(0, 1 + p.amount) }) },
  contrast: { label: 'Contrast', params: [NUM('amount', 'Jumlah', 0, -1, 1, 0.01)], apply: (b, p, env) => colorAdjust(b, env, { c: Math.max(0, 1 + p.amount) }) },
  saturation: { label: 'Saturation', params: [NUM('amount', 'Jumlah', 0, -1, 1, 0.01)], apply: (b, p, env) => colorAdjust(b, env, { s: Math.max(0, 1 + p.amount) }) },
  hue: { label: 'Hue', params: [NUM('angle', 'Sudut', 0, -180, 180, 1)], apply: (b, p, env) => colorAdjust(b, env, { h: p.angle }) },
  colorCorrection: { label: 'Color Correction', params: [NUM('brightness', 'Brightness', 0, -1, 1, 0.01), NUM('contrast', 'Contrast', 0, -1, 1, 0.01), NUM('saturation', 'Saturation', 0, -1, 1, 0.01), NUM('hue', 'Hue', 0, -180, 180, 1)], apply: (b, p, env) => colorAdjust(b, env, { b: Math.max(0, 1 + p.brightness), c: Math.max(0, 1 + p.contrast), s: Math.max(0, 1 + p.saturation), h: p.hue }) },
  opacity: { label: 'Opacity', params: [NUM('amount', 'Opasitas', 1, 0, 1, 0.01)], apply(b, p, env) { const t = env.pool.get(); t.ctx.globalAlpha = clamp(p.amount, 0, 1); t.ctx.drawImage(b.canvas, 0, 0); t.ctx.globalAlpha = 1; return replaceWith(b, t, env); } },
  tint: { label: 'Color Overlay', params: [COL('color', 'Warna', '#ff0066'), NUM('amount', 'Jumlah', 0.5, 0, 1, 0.01)], apply(b, p, env) { b.ctx.save(); b.ctx.setTransform(1, 0, 0, 1, 0, 0); b.ctx.globalCompositeOperation = 'source-atop'; b.ctx.globalAlpha = clamp(p.amount, 0, 1); b.ctx.fillStyle = p.color; b.ctx.fillRect(0, 0, env.pool.w, env.pool.h); b.ctx.restore(); return b; } },
  gradient: { label: 'Gradient Overlay', params: [SEL('type', 'Tipe', 'linear', ['linear', 'radial']), COL('color1', 'Warna 1', '#ff7a18'), COL('color2', 'Warna 2', '#af002d'), NUM('angle', 'Sudut', 90, -360, 360, 1), NUM('amount', 'Jumlah', 1, 0, 1, 0.01), SEL('mode', 'Blend', 'source-atop', ['source-atop', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color', 'lighter'])], apply(b, p, env) {
    const W = env.pool.w, H = env.pool.h; const t = env.pool.get(); const cx = env.cx ?? W / 2, cy = env.cy ?? H / 2; const bb = env.bbox || { x: 0, y: 0, w: W, h: H };
    let g; if (p.type === 'radial') g = t.ctx.createRadialGradient(bb.x + bb.w / 2, bb.y + bb.h / 2, 0, bb.x + bb.w / 2, bb.y + bb.h / 2, Math.hypot(bb.w, bb.h) / 2); else { const a = rad(p.angle), r = Math.hypot(bb.w, bb.h) / 2, mx = bb.x + bb.w / 2, my = bb.y + bb.h / 2; g = t.ctx.createLinearGradient(mx - Math.cos(a) * r, my - Math.sin(a) * r, mx + Math.cos(a) * r, my + Math.sin(a) * r); }
    g.addColorStop(0, p.color1); g.addColorStop(1, p.color2); t.ctx.fillStyle = g; t.ctx.fillRect(0, 0, W, H); t.ctx.globalCompositeOperation = 'destination-in'; t.ctx.drawImage(b.canvas, 0, 0); t.ctx.globalCompositeOperation = 'source-over';
    b.ctx.globalAlpha = clamp(p.amount, 0, 1); b.ctx.globalCompositeOperation = p.mode === 'source-atop' ? 'source-atop' : p.mode; b.ctx.drawImage(t.canvas, 0, 0); b.ctx.globalAlpha = 1; b.ctx.globalCompositeOperation = 'source-over'; env.pool.release(t); return b; } },
  wave: { label: 'Wave Distortion', params: [NUM('amplitude', 'Amplitudo', 12, 0, 200, 0.5), NUM('wavelength', 'Panjang gelombang', 90, 4, 600, 1), NUM('speed', 'Kecepatan', 1, -10, 10, 0.1), SEL('dir', 'Arah', 'h', ['h', 'v'])], apply(b, p, env) {
    const W = env.pool.w, H = env.pool.h, t = env.pool.get(), ph = (env.frame / env.fps) * p.speed * Math.PI * 2, A = p.amplitude * env.scale, wl = p.wavelength * env.scale;
    if (p.dir === 'h') for (let y = 0; y < H; y += 2) t.ctx.drawImage(b.canvas, 0, y, W, 2, Math.sin((y / wl) * Math.PI * 2 + ph) * A, y, W, 2); else for (let x = 0; x < W; x += 2) t.ctx.drawImage(b.canvas, x, 0, 2, H, x, Math.sin((x / wl) * Math.PI * 2 + ph) * A, 2, H);
    return replaceWith(b, t, env); } },
  bulge: { label: 'Bulge / Pinch', params: [NUM('strength', 'Kekuatan', 0.5, -1, 1, 0.01), NUM('radius', 'Radius', 160, 10, 1500, 1), NUM('cx', 'Pusat X', 0, -2000, 2000, 1, { world: 'x' }), NUM('cy', 'Pusat Y', 0, -2000, 2000, 1, { world: 'y' })], apply: (b, p, env) => warp(b, env, p, (dx, dy, r, rr, s) => { const t = r / rr; const k = Math.pow(t, 1 + s); return k / (t || 1); }) },
  twirl: { label: 'Twirl', params: [NUM('angle', 'Sudut', 90, -720, 720, 1), NUM('radius', 'Radius', 160, 10, 1500, 1), NUM('cx', 'Pusat X', 0, -2000, 2000, 1, { world: 'x' }), NUM('cy', 'Pusat Y', 0, -2000, 2000, 1, { world: 'y' })], apply: (b, p, env) => warp(b, env, { ...p, strength: p.angle, twirl: true }) },
  pixelate: { label: 'Pixelate', params: [NUM('size', 'Ukuran', 8, 1, 120, 1)], apply(b, p, env) {
    const s = Math.max(1, p.size * env.scale), W = env.pool.w, H = env.pool.h, t = env.pool.get(), small = makeCanvas(Math.max(1, Math.ceil(W / s)), Math.max(1, Math.ceil(H / s))); small.getContext('2d').drawImage(b.canvas, 0, 0, small.width, small.height);
    t.ctx.imageSmoothingEnabled = false; t.ctx.drawImage(small, 0, 0, small.width * s, small.height * s); t.ctx.imageSmoothingEnabled = true; return replaceWith(b, t, env); } },
  rgbSplit: { label: 'RGB Split', params: [NUM('distance', 'Jarak', 6, 0, 80, 0.5), NUM('angle', 'Sudut', 0, -360, 360, 1)], apply(b, p, env) {
    const W = env.pool.w, H = env.pool.h, d = p.distance * env.scale, dx = Math.cos(rad(p.angle)) * d, dy = Math.sin(rad(p.angle)) * d, t = env.pool.get();
    t.ctx.globalCompositeOperation = 'lighter';
    for (const [col, k] of [['#ff0000', -1], ['#00ff00', 0], ['#0000ff', 1]]) { const ch = env.pool.get(); ch.ctx.drawImage(b.canvas, 0, 0); ch.ctx.globalCompositeOperation = 'multiply'; ch.ctx.fillStyle = col; ch.ctx.fillRect(0, 0, W, H); ch.ctx.globalCompositeOperation = 'destination-in'; ch.ctx.drawImage(b.canvas, 0, 0); t.ctx.drawImage(ch.canvas, dx * k, dy * k); env.pool.release(ch); }
    return replaceWith(b, t, env); } },
  wipe: { label: 'Wipe (mask reveal)', params: [NUM('progress', 'Progres', 1, 0, 1, 0.01), NUM('angle', 'Sudut', 0, -360, 360, 1), NUM('softness', 'Kelembutan', 0.15, 0, 1, 0.01)], apply(b, p, env) {
    const W = env.pool.w, H = env.pool.h, bb = env.bbox || { x: 0, y: 0, w: W, h: H }, t = env.pool.get(); const a = rad(p.angle), r = Math.abs(Math.cos(a)) * bb.w / 2 + Math.abs(Math.sin(a)) * bb.h / 2, mx = bb.x + bb.w / 2, my = bb.y + bb.h / 2;
    const pos = lerp(-r, r, p.progress), soft = Math.max(1, p.softness * r * 2); const ux = Math.cos(a), uy = Math.sin(a);
    const g = t.ctx.createLinearGradient(mx + ux * (pos - soft), my + uy * (pos - soft), mx + ux * pos, my + uy * pos); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)');
    const full = p.progress >= 0.999; if (full) { env.pool.release(t); return b; }
    t.ctx.fillStyle = g; t.ctx.fillRect(0, 0, W, H); t.ctx.fillStyle = '#fff'; t.ctx.beginPath(); t.ctx.moveTo(mx - ux * 1e5 - uy * 1e5, my - uy * 1e5 + ux * 1e5); t.ctx.lineTo(mx + ux * (pos - soft) - uy * 1e5, my + uy * (pos - soft) + ux * 1e5); t.ctx.lineTo(mx + ux * (pos - soft) + uy * 1e5, my + uy * (pos - soft) - ux * 1e5); t.ctx.lineTo(mx - ux * 1e5 + uy * 1e5, my - uy * 1e5 - ux * 1e5); t.ctx.fill();
    b.ctx.globalCompositeOperation = 'destination-in'; b.ctx.drawImage(t.canvas, 0, 0); b.ctx.globalCompositeOperation = 'source-over'; env.pool.release(t); return b; } },
  vignette: { label: 'Vignette', params: [NUM('amount', 'Jumlah', 0.6, 0, 1, 0.01), NUM('size', 'Ukuran', 0.55, 0.1, 1.5, 0.01), COL('color', 'Warna', '#000000')], apply(b, p, env) {
    const W = env.pool.w, H = env.pool.h, bb = env.bbox || { x: 0, y: 0, w: W, h: H }; const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2, r = Math.hypot(bb.w, bb.h) / 2;
    const g = b.ctx.createRadialGradient(cx, cy, r * p.size * 0.5, cx, cy, r * Math.max(0.2, p.size + 0.45)); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, rgba(p.color, p.amount));
    b.ctx.save(); b.ctx.setTransform(1, 0, 0, 1, 0, 0); b.ctx.globalCompositeOperation = 'source-atop'; b.ctx.fillStyle = g; b.ctx.fillRect(0, 0, W, H); b.ctx.restore(); return b; } },
  shake: { label: 'Shake (getaran layer)', params: [NUM('amount', 'Jumlah', 10, 0, 200, 0.5), NUM('speed', 'Kecepatan', 10, 0.1, 60, 0.1), NUM('seed', 'Seed', 1, 0, 999, 1)], apply(b, p, env) {
    const tm = (env.frame / env.fps) * p.speed, t = env.pool.get(); t.ctx.drawImage(b.canvas, noise1(tm, p.seed) * p.amount * env.scale, noise1(tm + 57, p.seed + 3) * p.amount * env.scale); return replaceWith(b, t, env); } },

  // ---- efek tambahan (paritas fitur Alight Motion): invert, posterize, duotone, chroma key, grain, sharpen, zoom blur, mirror, scanlines ----
  invert: { label: 'Invert (negatif)', params: [NUM('amount', 'Jumlah', 1, 0, 1, 0.01)], apply: (b, p, env) => pixels(b, env, (d) => { const a = clamp(p.amount, 0, 1); for (let i = 0; i < d.length; i += 4) { d[i] += (255 - 2 * d[i]) * a; d[i + 1] += (255 - 2 * d[i + 1]) * a; d[i + 2] += (255 - 2 * d[i + 2]) * a; } }) },
  posterize: { label: 'Posterize', params: [NUM('levels', 'Tingkat', 4, 2, 32, 1)], apply: (b, p, env) => pixels(b, env, (d) => { const n = Math.max(2, Math.round(p.levels)) - 1; for (let i = 0; i < d.length; i += 4) { d[i] = Math.round((d[i] / 255) * n) / n * 255; d[i + 1] = Math.round((d[i + 1] / 255) * n) / n * 255; d[i + 2] = Math.round((d[i + 2] / 255) * n) / n * 255; } }) },
  duotone: { label: 'Duotone', params: [COL('shadow', 'Warna gelap', '#1b1464'), COL('light', 'Warna terang', '#fbc531'), NUM('amount', 'Jumlah', 1, 0, 1, 0.01)], apply: (b, p, env) => pixels(b, env, (d) => {
    const [r1, g1, b1] = hexToRgb(p.shadow), [r2, g2, b2] = hexToRgb(p.light), a = clamp(p.amount, 0, 1);
    for (let i = 0; i < d.length; i += 4) { const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; d[i] = lerp(d[i], lerp(r1, r2, l), a); d[i + 1] = lerp(d[i + 1], lerp(g1, g2, l), a); d[i + 2] = lerp(d[i + 2], lerp(b1, b2, l), a); } }) },
  chromaKey: { label: 'Chroma Key (layar hijau)', params: [COL('color', 'Warna kunci', '#00ff00'), NUM('tolerance', 'Toleransi', 0.35, 0, 1, 0.01), NUM('softness', 'Kelembutan', 0.1, 0, 1, 0.01), NUM('spill', 'Hapus pantulan', 0.5, 0, 1, 0.01)], apply: (b, p, env) => pixels(b, env, (d) => {
    const key = hexToRgb(p.color).slice(0, 3), MAXD = 441.673, tol = p.tolerance * MAXD, soft = Math.max(1e-3, p.softness * MAXD); const ki = key[0] >= key[1] && key[0] >= key[2] ? 0 : key[1] >= key[2] ? 1 : 2; const spill = clamp(p.spill, 0, 1);
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue; const dist = Math.hypot(d[i] - key[0], d[i + 1] - key[1], d[i + 2] - key[2]); const k = clamp((dist - tol) / soft, 0, 1); d[i + 3] *= k;
      if (k > 0 && spill > 0) { const lim = (d[i + (ki + 1) % 3] + d[i + (ki + 2) % 3]) / 2; if (d[i + ki] > lim) d[i + ki] -= (d[i + ki] - lim) * spill; } } }) },
  tiltShift: { label: 'Tilt-Shift (miniatur HD-2D)', params: [NUM('focus', 'Posisi fokus', 0.55, 0, 1, 0.01), NUM('band', 'Lebar zona fokus', 0.24, 0.02, 0.9, 0.01), NUM('blur', 'Blur', 6, 0, 60, 0.5), NUM('angle', 'Sudut', 0, -90, 90, 1)], apply(b, p, env) {
    if (p.blur <= 0) return b; const W = env.pool.w, H = env.pool.h, t = env.pool.get(), m = env.pool.get(); drawBlurred(t, b.canvas, p.blur * env.scale, env);
    const a = rad(p.angle), L = Math.hypot(W, H) / 2, cx = W / 2, cy = H * clamp(p.focus, 0, 1), fw = clamp((p.band * H) / 4 / L, 0.01, 0.49), sx = Math.sin(a) * L, sy = Math.cos(a) * L;
    const g = m.ctx.createLinearGradient(cx - sx, cy - sy, cx + sx, cy + sy); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.5 - fw, 'rgba(0,0,0,0)'); g.addColorStop(0.5 + fw, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    m.ctx.setTransform(1, 0, 0, 1, 0, 0); m.ctx.fillStyle = g; m.ctx.fillRect(0, 0, W, H);
    t.ctx.setTransform(1, 0, 0, 1, 0, 0); t.ctx.globalCompositeOperation = 'destination-in'; t.ctx.drawImage(m.canvas, 0, 0); t.ctx.globalCompositeOperation = 'source-over';
    b.ctx.setTransform(1, 0, 0, 1, 0, 0); b.ctx.globalAlpha = 1; b.ctx.globalCompositeOperation = 'source-over'; b.ctx.drawImage(t.canvas, 0, 0); env.pool.release(t); env.pool.release(m); return b; } },
  grain: { label: 'Grain / Noise film', params: [NUM('amount', 'Jumlah', 0.25, 0, 1, 0.01), NUM('size', 'Ukuran butir', 1, 1, 8, 1), NUM('speed', 'Kecepatan animasi', 12, 0, 60, 1), NUM('seed', 'Seed', 1, 0, 999, 1)], apply: (b, p, env) => pixels(b, env, (d, W, H) => {
    const sz = Math.max(1, Math.round(p.size * env.scale)), fr = p.speed > 0 ? Math.floor((env.frame / env.fps) * p.speed) : 0, amp = clamp(p.amount, 0, 1) * 255 * 0.5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (!d[i + 3]) continue; const n = (hash2(Math.floor(x / sz), Math.floor(y / sz), p.seed * 7919 + fr * 104729) - 0.5) * 2 * amp; d[i] += n; d[i + 1] += n; d[i + 2] += n; } }) },
  sharpen: { label: 'Sharpen (pertajam)', params: [NUM('amount', 'Jumlah', 1, 0, 4, 0.05)], apply: (b, p, env) => pixels(b, env, (d, W, H) => {
    const src = new Uint8ClampedArray(d), a = p.amount; if (a <= 0) return; const at = (x, y, c) => src[((y < 0 ? 0 : y >= H ? H - 1 : y) * W + (x < 0 ? 0 : x >= W ? W - 1 : x)) * 4 + c];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (!src[i + 3]) continue; for (let c = 0; c < 3; c++) d[i + c] = src[i + c] * (1 + 4 * a) - a * (at(x - 1, y, c) + at(x + 1, y, c) + at(x, y - 1, c) + at(x, y + 1, c)); } }) },
  zoomBlur: { label: 'Zoom Blur (radial)', params: [NUM('amount', 'Jumlah', 0.12, 0, 1, 0.005), NUM('samples', 'Sampel', 14, 3, 40, 1), NUM('cx', 'Pusat X', 0, -2000, 2000, 1, { world: 'x' }), NUM('cy', 'Pusat Y', 0, -2000, 2000, 1, { world: 'y' })], apply(b, p, env) {
    const n = Math.round(p.samples); if (p.amount <= 0) return b; const W = env.pool.w, H = env.pool.h, c = env.warpCenter || { x: W / 2, y: H / 2 }, cx = c.x + (p.cx || 0) * env.scale, cy = c.y + (p.cy || 0) * env.scale, t = env.pool.get();
    for (let i = 0; i < n; i++) { const k = 1 + p.amount * (i / (n - 1) - 0.5) * 2; t.ctx.globalAlpha = 1 / (i + 1); t.ctx.setTransform(k, 0, 0, k, cx - cx * k, cy - cy * k); t.ctx.drawImage(b.canvas, 0, 0); }
    t.ctx.setTransform(1, 0, 0, 1, 0, 0); t.ctx.globalAlpha = 1; return replaceWith(b, t, env); } },
  mirror: { label: 'Mirror (cermin simetri)', params: [SEL('mode', 'Mode', 'l2r', ['l2r', 'r2l', 't2b', 'b2t', 'quad']), NUM('offset', 'Geser garis', 0, -2000, 2000, 1)], apply(b, p, env) {
    const W = env.pool.w, H = env.pool.h, bb = env.bbox || { x: 0, y: 0, w: W, h: H }, off = (p.offset || 0) * env.scale; let cur = b;
    const half = (src, vertical, fromFirst) => { const t = env.pool.get(), cx = vertical ? 0 : bb.x + bb.w / 2 + off, cy = vertical ? bb.y + bb.h / 2 + off : 0;
      t.ctx.save(); t.ctx.beginPath(); if (!vertical) { fromFirst ? t.ctx.rect(0, 0, cx, H) : t.ctx.rect(cx, 0, W - cx, H); } else { fromFirst ? t.ctx.rect(0, 0, W, cy) : t.ctx.rect(0, cy, W, H - cy); } t.ctx.clip(); t.ctx.drawImage(src.canvas, 0, 0); t.ctx.restore();
      t.ctx.save(); t.ctx.beginPath(); if (!vertical) { fromFirst ? t.ctx.rect(cx, 0, W - cx, H) : t.ctx.rect(0, 0, cx, H); } else { fromFirst ? t.ctx.rect(0, cy, W, H - cy) : t.ctx.rect(0, 0, W, cy); } t.ctx.clip();
      if (!vertical) t.ctx.transform(-1, 0, 0, 1, 2 * cx, 0); else t.ctx.transform(1, 0, 0, -1, 0, 2 * cy); t.ctx.drawImage(src.canvas, 0, 0); t.ctx.restore(); return replaceWith(src, t, env); };
    if (p.mode === 'quad') { cur = half(cur, false, true); return half(cur, true, true); }
    return half(cur, p.mode === 't2b' || p.mode === 'b2t', p.mode === 'l2r' || p.mode === 't2b'); } },
  scanlines: { label: 'Scanlines (CRT)', params: [NUM('spacing', 'Jarak baris', 4, 2, 40, 1), NUM('strength', 'Kekuatan', 0.35, 0, 1, 0.01), NUM('thickness', 'Tebal garis', 0.5, 0.1, 0.9, 0.05), NUM('roll', 'Gulir', 0, -60, 60, 1)], apply: (b, p, env) => pixels(b, env, (d, W, H) => {
    const sp = Math.max(2, Math.round(p.spacing * env.scale)), th = sp * clamp(p.thickness, 0.1, 0.9), k = 1 - clamp(p.strength, 0, 1), roll = Math.floor((env.frame / env.fps) * p.roll * sp);
    for (let y = 0; y < H; y++) { if ((((y + roll) % sp) + sp) % sp >= th) continue; for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } } }) },
};
export const FX_TYPES = Object.keys(FX);

/** warp radial per-piksel (bulge/twirl) di area lingkaran */
function warp(b, env, p, f) {
  const W = env.pool.w, H = env.pool.h; const bb = env.warpCenter || { x: W / 2, y: H / 2 };
  const cx = bb.x + (p.cx || 0) * env.scale, cy = bb.y + (p.cy || 0) * env.scale, R = Math.max(2, p.radius * env.scale);
  const x0 = Math.max(0, Math.floor(cx - R)), y0 = Math.max(0, Math.floor(cy - R)), x1 = Math.min(W, Math.ceil(cx + R)), y1 = Math.min(H, Math.ceil(cy + R));
  if (x1 <= x0 || y1 <= y0) return b;
  const w = x1 - x0, h = y1 - y0; const src = b.ctx.getImageData(x0, y0, w, h), dst = b.ctx.createImageData(w, h), sd = src.data, dd = dst.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x0 + x - cx, dy = y0 + y - cy, r = Math.hypot(dx, dy); let sx = x, sy = y;
    if (r < R) {
      if (p.twirl) { const t = 1 - r / R, a = rad(p.strength) * t * t, c = Math.cos(a), s = Math.sin(a); sx = cx + dx * c - dy * s - x0; sy = cy + dx * s + dy * c - y0; }
      else { const k = f(dx, dy, r, R, p.strength); sx = cx + dx * k - x0; sy = cy + dy * k - y0; }
    }
    const ix = Math.floor(sx), iy = Math.floor(sy); const o = (y * w + x) * 4;
    if (ix >= 0 && iy >= 0 && ix < w && iy < h) { const q = (iy * w + ix) * 4; dd[o] = sd[q]; dd[o + 1] = sd[q + 1]; dd[o + 2] = sd[q + 2]; dd[o + 3] = sd[q + 3]; }
  }
  b.ctx.putImageData(dst, x0, y0); return b;
}

export function defaultFxParams(type) { const o = {}; for (const p of FX[type].params) o[p.k] = p.def; return o; }
export const makeFx = (type) => newFx(type, defaultFxParams(type));
