/**
 * KOPE STUDIO - drawing.js : mesin gambar raster (kuas, pensil, penghapus, fill, gradient, seleksi, crop).
 * Semua operasi pada canvas layer raster; undo via patch piksel (dirty rect).
 */
import { makeCanvas, hexToRgb, clamp, rgbToHex } from '../core/util.js';
import { Rasters, pushRasterPatch } from '../core/app.js';

/** Sesi edit raster: menangkap piksel "sebelum" untuk undo, melacak dirty rect */
export class RasterSession {
  constructor(layer) {
    this.layer = layer; this.canvas = Rasters.ensure(layer); this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.before = makeCanvas(this.canvas.width, this.canvas.height); this.before.getContext('2d').drawImage(this.canvas, 0, 0);
    this.dirty = null;
  }
  grow(x, y, w, h) {
    x = Math.floor(x); y = Math.floor(y); w = Math.ceil(w) + 1; h = Math.ceil(h) + 1;
    const cw = this.canvas.width, ch = this.canvas.height; const x0 = clamp(x, 0, cw), y0 = clamp(y, 0, ch), x1 = clamp(x + w, 0, cw), y1 = clamp(y + h, 0, ch);
    if (x1 <= x0 || y1 <= y0) return;
    if (!this.dirty) this.dirty = { x0, y0, x1, y1 }; else { const d = this.dirty; d.x0 = Math.min(d.x0, x0); d.y0 = Math.min(d.y0, y0); d.x1 = Math.max(d.x1, x1); d.y1 = Math.max(d.y1, y1); }
  }
  growAll() { this.grow(0, 0, this.canvas.width, this.canvas.height); }
  finish() {
    const d = this.dirty; if (!d) return false; const w = d.x1 - d.x0, h = d.y1 - d.y0;
    pushRasterPatch({ layerId: this.layer.id, x: d.x0, y: d.y0, before: this.before.getContext('2d').getImageData(d.x0, d.y0, w, h), after: this.ctx.getImageData(d.x0, d.y0, w, h) });
    this.dirty = null; return true;
  }
}

const stampCache = new Map();
function stamp(size, hardness, color) {
  const key = `${Math.round(size)}|${Math.round(hardness * 20)}|${color}`; let s = stampCache.get(key); if (s) return s;
  const d = Math.max(2, Math.ceil(size)); const c = makeCanvas(d, d), g = c.getContext('2d'); const r = d / 2; const [R, G, B] = hexToRgb(color);
  const grad = g.createRadialGradient(r, r, 0, r, r, r); const hh = clamp(hardness, 0, 0.995);
  grad.addColorStop(0, `rgba(${R},${G},${B},1)`); grad.addColorStop(hh, `rgba(${R},${G},${B},1)`); grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  g.fillStyle = grad; g.fillRect(0, 0, d, d);
  if (stampCache.size > 80) stampCache.clear(); stampCache.set(key, c); return c;
}

/** Goresan kuas/pensil/penghapus. Koordinat dalam piksel canvas layer */
export class BrushStroke {
  constructor(session, o) {
    this.s = session; this.o = Object.assign({ size: 24, opacity: 1, hardness: 0.7, color: '#000', erase: false, smoothing: 0.4, pressure: true, clip: null }, o);
    this.stroke = makeCanvas(session.canvas.width, session.canvas.height); this.sctx = this.stroke.getContext('2d');
    this.last = null; this.carry = 0; this.sm = null;
  }
  _pressure(p, type) { return this.o.pressure && type === 'pen' && p > 0 ? clamp(p * 1.6, 0.15, 1.2) : 1; }
  _stamp(x, y, pr) {
    const size = this.o.size * pr; const st = stamp(size, this.o.hardness, this.o.color); const d = st.width;
    this.sctx.drawImage(st, x - d / 2, y - d / 2); return [x - d / 2, y - d / 2, d, d];
  }
  begin(x, y, p = 0.5, type = 'mouse') {
    this.sm = [x, y]; this.last = [x, y, this._pressure(p, type)]; this.type = type;
    const r = this._stamp(x, y, this.last[2]); this._refresh(r);
  }
  move(x, y, p = 0.5, type = 'mouse') {
    if (!this.last) return;
    this.raw = [x, y, p, type];
    const k = 1 - clamp(this.o.smoothing, 0, 0.95) * (type === 'pen' ? 0.6 : 1); this.sm[0] += (x - this.sm[0]) * k; this.sm[1] += (y - this.sm[1]) * k;
    this._advance(this.sm[0], this.sm[1], this._pressure(p, type));
  }
  /** cap garis dari titik terakhir ke (nx,ny) dengan jarak tetap */
  _advance(nx, ny, pr) {
    const [lx, ly, lp] = this.last;
    const dist = Math.hypot(nx - lx, ny - ly), step = Math.max(1, this.o.size * 0.16); let t = this.carry; let ux0 = Infinity, uy0 = Infinity, ux1 = -Infinity, uy1 = -Infinity;
    while (t <= dist) { const f = dist ? t / dist : 0; const r = this._stamp(lx + (nx - lx) * f, ly + (ny - ly) * f, lp + (pr - lp) * f); ux0 = Math.min(ux0, r[0]); uy0 = Math.min(uy0, r[1]); ux1 = Math.max(ux1, r[0] + r[2]); uy1 = Math.max(uy1, r[1] + r[3]); t += step; }
    this.carry = t - dist; this.last = [nx, ny, pr];
    if (ux1 > ux0) this._refresh([ux0, uy0, ux1 - ux0, uy1 - uy0]);
  }
  _refresh(r) {
    const c = this.s.ctx; const [x, y, w, h] = r; this.s.grow(x, y, w, h);
    c.save(); c.beginPath(); c.rect(x - 1, y - 1, w + 2, h + 2); c.clip(); c.clearRect(x - 1, y - 1, w + 2, h + 2); c.drawImage(this.s.before, 0, 0);
    if (this.o.clip) c.clip(this.o.clip);
    c.globalAlpha = this.o.opacity; c.globalCompositeOperation = this.o.erase ? 'destination-out' : 'source-over'; c.drawImage(this.stroke, 0, 0); c.restore();
  }
  /** akhiri goresan: susul sisa jarak akibat penghalusan sampai posisi kursor terakhir (tanpa lubang di ujung garis) */
  end() {
    if (this.last && this.raw) { const [x, y, p, type] = this.raw; if (Math.hypot(x - this.last[0], y - this.last[1]) > 0.25) { this.sm = [x, y]; this._advance(x, y, this._pressure(p, type)); } }
    this.last = null; this.raw = null; return this.s.finish();
  }
}

/** Flood fill. Mengembalikan true bila ada perubahan. */
export function floodFill(session, x, y, color, { tolerance = 24, contiguous = true, expand = 1, clip = null } = {}) {
  const cv = session.canvas, w = cv.width, h = cv.height; x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const id = session.ctx.getImageData(0, 0, w, h), d = id.data; const o = (y * w + x) * 4; const tr = d[o], tg = d[o + 1], tb = d[o + 2], ta = d[o + 3]; const tol = tolerance * 4;
  const match = (i) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) + Math.abs(d[i + 3] - ta) <= tol;
  let selMask = null; if (clip) { const sc = makeCanvas(w, h), sg = sc.getContext('2d'); sg.fillStyle = '#fff'; sg.fill(clip); const sd = sg.getImageData(0, 0, w, h).data; selMask = (i) => sd[i * 4 + 3] > 127; }
  const mask = new Uint8Array(w * h); let x0 = w, y0 = h, x1 = 0, y1 = 0;
  if (contiguous) {
    const st = [x, y];
    while (st.length) {
      let cy = st.pop(), cx = st.pop(); let lx = cx; while (lx >= 0 && !mask[cy * w + lx] && match((cy * w + lx) * 4) && (!selMask || selMask(cy * w + lx))) lx--; lx++;
      let up = false, dn = false;
      for (let i = lx; i < w && !mask[cy * w + i] && match((cy * w + i) * 4) && (!selMask || selMask(cy * w + i)); i++) {
        mask[cy * w + i] = 1; if (i < x0) x0 = i; if (i > x1) x1 = i; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
        if (cy > 0) { const m = match(((cy - 1) * w + i) * 4) && !mask[(cy - 1) * w + i]; if (m && !up) { st.push(i, cy - 1); up = true; } else if (!m) up = false; }
        if (cy < h - 1) { const m = match(((cy + 1) * w + i) * 4) && !mask[(cy + 1) * w + i]; if (m && !dn) { st.push(i, cy + 1); dn = true; } else if (!m) dn = false; }
      }
    }
  } else for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { const i = yy * w + xx; if (match(i * 4) && (!selMask || selMask(i))) { mask[i] = 1; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; } }
  if (x1 < x0) return false;
  let m = mask;
  for (let it = 0; it < expand; it++) { const nm = new Uint8Array(m); for (let yy = Math.max(0, y0 - 1); yy <= Math.min(h - 1, y1 + 1); yy++) for (let xx = Math.max(0, x0 - 1); xx <= Math.min(w - 1, x1 + 1); xx++) { const i = yy * w + xx; if (!m[i] && ((xx > 0 && m[i - 1]) || (xx < w - 1 && m[i + 1]) || (yy > 0 && m[i - w]) || (yy < h - 1 && m[i + w])) && (!selMask || selMask(i))) nm[i] = 1; } m = nm; }
  const [r, g, b, a] = hexToRgb(color);
  for (let yy = Math.max(0, y0 - expand); yy <= Math.min(h - 1, y1 + expand); yy++) for (let xx = Math.max(0, x0 - expand); xx <= Math.min(w - 1, x1 + expand); xx++) {
    const i = yy * w + xx; if (!m[i]) continue; const q = i * 4;
    if (a >= 1) { d[q] = r; d[q + 1] = g; d[q + 2] = b; d[q + 3] = 255; } else { const sa = a, da = d[q + 3] / 255, oa = sa + da * (1 - sa); d[q] = (r * sa + d[q] * da * (1 - sa)) / oa; d[q + 1] = (g * sa + d[q + 1] * da * (1 - sa)) / oa; d[q + 2] = (b * sa + d[q + 2] * da * (1 - sa)) / oa; d[q + 3] = oa * 255; }
  }
  session.ctx.putImageData(id, 0, 0); session.grow(x0 - expand - 1, y0 - expand - 1, x1 - x0 + expand * 2 + 3, y1 - y0 + expand * 2 + 3); return true;
}
/** isi gradient (linear/radial) dari p1 ke p2 pada seluruh layer / dalam seleksi */
export function gradientFill(session, p1, p2, { type = 'linear', c1 = '#000', c2 = '#fff', clip = null } = {}) {
  const c = session.ctx; c.save(); if (clip) c.clip(clip);
  const g = type === 'radial' ? c.createRadialGradient(p1[0], p1[1], 0, p1[0], p1[1], Math.max(1, Math.hypot(p2[0] - p1[0], p2[1] - p1[1]))) : c.createLinearGradient(p1[0], p1[1], p2[0], p2[1]);
  g.addColorStop(0, c1); g.addColorStop(1, c2); c.fillStyle = g; c.fillRect(0, 0, session.canvas.width, session.canvas.height); c.restore(); session.growAll();
}
export function pickColor(canvas, x, y) {
  const g = canvas.getContext('2d', { willReadFrequently: true }); const d = g.getImageData(Math.floor(clamp(x, 0, canvas.width - 1)), Math.floor(clamp(y, 0, canvas.height - 1)), 1, 1).data; return { hex: rgbToHex(d[0], d[1], d[2]), a: d[3] / 255 };
}

// ---------- seleksi ----------
export const Selection = { layerId: null, kind: null, pts: [], rect: null, floating: null };
export function selectionPath(sel = Selection) {
  if (!sel.kind) return null; const p = new Path2D();
  if (sel.kind === 'rect' && sel.rect) p.rect(sel.rect.x, sel.rect.y, sel.rect.w, sel.rect.h);
  else if (sel.pts.length > 2) { p.moveTo(sel.pts[0][0], sel.pts[0][1]); for (let i = 1; i < sel.pts.length; i++) p.lineTo(sel.pts[i][0], sel.pts[i][1]); p.closePath(); }
  else return null; return p;
}
export function selectionBounds(sel = Selection) {
  if (sel.kind === 'rect' && sel.rect) return { ...sel.rect };
  if (sel.pts.length) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of sel.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }
  return null;
}
export function clearSelection() { Selection.layerId = null; Selection.kind = null; Selection.pts = []; Selection.rect = null; Selection.floating = null; }
/** salin piksel seleksi ke canvas baru (ukuran bbox) */
export function copySelectionPixels(canvas, sel = Selection) {
  const b = selectionBounds(sel); if (!b || b.w < 1 || b.h < 1) return null; const p = selectionPath(sel); if (!p) return null;
  const x = Math.floor(b.x), y = Math.floor(b.y), w = Math.ceil(b.w), h = Math.ceil(b.h);
  const out = makeCanvas(w, h), g = out.getContext('2d'); g.save(); g.translate(-x, -y); g.clip(p); g.drawImage(canvas, 0, 0); g.restore();
  return { canvas: out, x, y };
}
export function eraseSelection(session, sel = Selection) {
  const p = selectionPath(sel); if (!p) return false; const c = session.ctx; c.save(); c.clip(p); c.clearRect(0, 0, session.canvas.width, session.canvas.height); c.restore(); const b = selectionBounds(sel); session.grow(b.x - 2, b.y - 2, b.w + 4, b.h + 4); return true;
}
export function stampCanvas(session, src, x, y) { session.ctx.drawImage(src, x, y); session.grow(x - 1, y - 1, src.width + 2, src.height + 2); }

// ---------- crop / trim ----------
export function trimBounds(canvas, thr = 8) {
  const w = canvas.width, h = canvas.height; const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
export function cropCanvas(src, r) {
  const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)); const w = Math.max(1, Math.min(src.width - x, Math.ceil(r.w))), h = Math.max(1, Math.min(src.height - y, Math.ceil(r.h)));
  const c = makeCanvas(w, h); c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h); return { canvas: c, x, y };
}
export function toCanvas(drawable) { const c = makeCanvas(drawable.width, drawable.height); c.getContext('2d').drawImage(drawable, 0, 0); return c; }
