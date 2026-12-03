/** KOPE STUDIO - tools_draw.js : kuas, pensil, penghapus, fill, gradient, picker, bentuk, pen bezier, node editor, teks. */
import { M, rgbToHex } from '../core/util.js';
import { App, sc, select, commit, touch, Rasters, selLayers, layerDrawable } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newFill, newStroke, newNode, newShape } from '../core/model.js';
import { buildPath2D, rectShape, ellipseShape, polygonShape, lineShape, fitPolyline, nearestOnShape, insertNode, pointInShape, distToShape } from '../engine/paths.js';
import { RasterSession, BrushStroke, floodFill, gradientFill, Selection, selectionPath } from '../engine/drawing.js';
import { registerTool, Live, pickLayer, worldToScreen, snapV, sampleColor } from './viewport.js';
import { addNew, newRasterLayer, vectorTarget, newVectorLayer, newTextLayer } from './edit.js';
import { layerWorld, toLocal, rasterize } from './tools_basic.js';
import { toast, promptBox } from './widgets.js';
import { addLayer, containerArray } from '../engine/layers.js';

/** pastikan ada layer raster yang bisa digambar; layer gambar dikonversi ke raster */
function drawTarget(ev) {
  let l = selLayers()[0] || (() => { const id = pickLayer(ev.x, ev.y); return id ? sc().layers[id] : null; })();
  if (l && (l.kind === 'image' || l.kind === 'raster')) { if (l.locked) { toast('Layer terkunci'); return null; } if (l.kind === 'image') { rasterize(l); toast('Layer gambar diubah menjadi raster agar bisa diedit'); } if (!App.sel.layers.includes(l.id)) select(l.id); return l; }
  l = newRasterLayer(); addNew(l, 'Layer raster baru'); return l;
}
const selClip = (l) => (Selection.layerId === l.id ? selectionPath() : null);

function brushLike(id, label, icon, key, optKey, erase) {
  let cur = null;
  registerTool({
    id, label, icon, key, group: 'draw', cursor: 'crosshair', coalesce: true,
    options: erase
      ? [{ t: 'num', l: 'Ukuran', o: optKey, k: 'size', min: 1, max: 400, step: 1 }, { t: 'num', l: 'Kekerasan', o: optKey, k: 'hardness', min: 0, max: 1, step: 0.05 }]
      : [{ t: 'num', l: 'Ukuran', o: optKey, k: 'size', min: 1, max: 400, step: 1 }, { t: 'num', l: 'Opasitas', o: optKey, k: 'opacity', min: 0.05, max: 1, step: 0.05 }, { t: 'num', l: 'Kekerasan', o: optKey, k: 'hardness', min: 0, max: 1, step: 0.05 }, { t: 'num', l: 'Haluskan', o: optKey, k: 'smoothing', min: 0, max: 0.95, step: 0.05 }, { t: 'check', l: 'Tekanan pena', o: optKey, k: 'pressure' }],
    down(ev) {
      const l = drawTarget(ev); if (!l) return; const W = layerWorld(l); const o = App.opts[optKey]; const ses = new RasterSession(l);
      const stroke = new BrushStroke(ses, { size: o.size / (M.scaleOf(W)[0] || 1), opacity: erase ? 1 : o.opacity, hardness: o.hardness, color: App.fg, erase, smoothing: erase ? 0.2 : o.smoothing, pressure: o.pressure !== false, clip: selClip(l) });
      cur = { stroke, inv: M.inv(W) }; const [x, y] = M.pt(cur.inv, ev.x, ev.y); stroke.begin(x, y, ev.pressure, ev.type);
    },
    move(ev) { if (!cur) return; const [x, y] = M.pt(cur.inv, ev.x, ev.y); cur.stroke.move(x, y, ev.pressure, ev.type); },
    up() { if (!cur) return; const c = cur; cur = null; if (c.stroke.end()) commit(label); touch(); },
    cancel() { cur = null; },
    overlay(g) { const p = Live.cursor; if (!p || (!Live.xf)) return; const r = (App.opts[optKey].size * App.view.zoom) / 2; g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1; g.beginPath(); g.arc(p.sx, p.sy, Math.max(1.5, r), 0, 7); g.stroke(); g.strokeStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(p.sx, p.sy, Math.max(1.5, r) + 1, 0, 7); g.stroke(); },
    hover() { /* overlay mengikuti kursor */ },
  });
}
brushLike('brush', 'Kuas (B)', 'brush', 'b', 'brush', false);
brushLike('eraser', 'Penghapus (E)', 'eraser', 'e', 'eraser', true);

// ---------- PENSIL (raster keras / vektor bebas) ----------
let pen0 = null;
registerTool({
  id: 'pencil', label: 'Pensil (N)', icon: 'pencil', key: 'n', group: 'draw', cursor: 'crosshair', coalesce: true,
  options: [{ t: 'num', l: 'Ukuran', o: 'pencil', k: 'size', min: 1, max: 80, step: 1 }, { t: 'check', l: 'Vektor (garis bezier)', o: 'pencil', k: 'vector' }],
  down(ev) {
    const o = App.opts.pencil;
    if (o.vector) { const t = vectorTarget(); const W = t.fresh ? [1, 0, 0, 1, 0, 0] : layerWorld(t.l); pen0 = { vec: true, t, inv: M.inv(W), pts: [M.pt(M.inv(W), ev.x, ev.y)] }; return; }
    const l = drawTarget(ev); if (!l) return; const W = layerWorld(l); const ses = new RasterSession(l);
    const stroke = new BrushStroke(ses, { size: o.size / (M.scaleOf(W)[0] || 1), opacity: 1, hardness: 1, color: App.fg, smoothing: 0.25, pressure: false, clip: selClip(l) });
    pen0 = { stroke, inv: M.inv(W) }; const [x, y] = M.pt(pen0.inv, ev.x, ev.y); stroke.begin(x, y, ev.pressure, ev.type);
  },
  move(ev) { if (!pen0) return; const p = M.pt(pen0.inv, ev.x, ev.y); if (pen0.vec) { const q = pen0.pts[pen0.pts.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) * ev.scale > 1.5) pen0.pts.push(p); } else pen0.stroke.move(p[0], p[1], ev.pressure, ev.type); },
  up(ev) {
    if (!pen0) return; const c = pen0; pen0 = null;
    if (c.vec) { if (c.pts.length < 2) return; const nodes = fitPolyline(c.pts, 2.2 / Math.max(0.3, ev.scale) + 0.8, 0.5); const sh = newShape(nodes, false, { ...newFill(App.fg), type: 'none' }, newStroke(App.fg, App.opts.pencil.size)); c.t.l.shapes.push(sh); if (c.t.fresh) addNew(c.t.l, 'Garis vektor'); else commit('Garis vektor'); touch(); return; }
    if (c.stroke.end()) commit('Pensil'); touch();
  },
  overlay(g) { if (pen0?.vec) { g.strokeStyle = App.fg; g.lineWidth = Math.max(1, App.opts.pencil.size * App.view.zoom); g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pen0.pts.forEach((p, i) => { const [sx, sy] = worldToScreen(...M.pt(M.inv(pen0.inv), p[0], p[1])); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); }); g.stroke(); } },
});

// ---------- FILL ----------
registerTool({
  id: 'fill', label: 'Isi warna / Fill (G)', icon: 'fill', key: 'g', group: 'draw', cursor: 'crosshair',
  options: [{ t: 'num', l: 'Toleransi', o: 'fill', k: 'tolerance', min: 0, max: 128, step: 1 }, { t: 'check', l: 'Berdekatan', o: 'fill', k: 'contiguous' }],
  down(ev) {
    const id = pickLayer(ev.x, ev.y); let l = selLayers()[0]; const hitL = id && sc().layers[id];
    if (hitL && hitL.kind === 'vector') l = hitL; if (l && l.kind === 'vector') { if (!App.sel.layers.includes(l.id)) select(l.id); fillVector(l, ev); return; }
    if (l && l.kind === 'image') { rasterize(l); toast('Layer gambar diubah menjadi raster'); }
    if (!l || (l.kind !== 'raster' && l.kind !== 'image')) { l = newRasterLayer(); addNew(l, 'Layer raster baru'); }
    if (l.locked) return toast('Layer terkunci'); const ses = new RasterSession(l); const [x, y] = toLocal(l, ev.x, ev.y); const o = App.opts.fill;
    if (floodFill(ses, x, y, App.fg, { tolerance: o.tolerance, contiguous: o.contiguous, clip: selClip(l) })) { ses.finish(); commit('Isi warna'); }
  },
});
function fillVector(l, ev) {
  const [x, y] = toLocal(l, ev.x, ev.y); for (let i = l.shapes.length - 1; i >= 0; i--) { const s = l.shapes[i]; if (s.nodes.length > 2 && pointInShape(s, x, y)) { s.closed = true; s.fill = newFill(App.fg); commit('Isi bentuk'); return; } }
  toast('Tidak ada bentuk tertutup di titik ini');
}

// ---------- GRADIENT ----------
let gr = null;
registerTool({
  id: 'gradient', label: 'Gradient (D)', icon: 'gradient', key: 'd', group: 'draw', cursor: 'crosshair',
  options: [{ t: 'sel', l: 'Tipe', o: 'gradient', k: 'type', opts: [['linear', 'Linear'], ['radial', 'Radial']] }],
  down(ev) { gr = { x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y }; }, move(ev) { if (gr) { gr.x1 = ev.x; gr.y1 = ev.y; } },
  up() {
    if (!gr) return; const s = gr; gr = null; if (Math.hypot(s.x1 - s.x0, s.y1 - s.y0) < 3) return; const t = App.opts.gradient.type;
    let l = selLayers()[0]; if (!l || (l.kind !== 'raster' && l.kind !== 'image' && l.kind !== 'vector')) { l = newRasterLayer(); addNew(l, 'Layer raster baru'); }
    if (l.kind === 'vector') { const [x0, y0] = toLocal(l, s.x0, s.y0), [x1, y1] = toLocal(l, s.x1, s.y1); const sh = l.shapes[l.shapes.length - 1]; if (!sh) return toast('Belum ada bentuk'); sh.fill = { type: t, color: App.fg, stops: [{ o: 0, c: App.fg }, { o: 1, c: App.bg }], x1: x0, y1: y0, x2: x1, y2: y1 }; commit('Gradient'); return; }
    if (l.kind === 'image') rasterize(l); const ses = new RasterSession(l); const p1 = toLocal(l, s.x0, s.y0), p2 = toLocal(l, s.x1, s.y1); gradientFill(ses, p1, p2, { type: t, c1: App.fg, c2: App.bg, clip: selClip(l) }); ses.finish(); commit('Gradient');
  },
  overlay(g) { if (!gr) return; const a = worldToScreen(gr.x0, gr.y0), b = worldToScreen(gr.x1, gr.y1); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.fillStyle = App.fg; g.beginPath(); g.arc(a[0], a[1], 6, 0, 7); g.fill(); g.fillStyle = App.bg; g.beginPath(); g.arc(b[0], b[1], 6, 0, 7); g.fill(); },
});
App.opts.gradient = { type: 'linear' };

// ---------- PICKER ----------
registerTool({
  id: 'picker', label: 'Pipet warna (I) — Alt = warna latar', icon: 'picker', key: 'i', group: 'draw', cursor: 'crosshair',
  down(ev) { const c = sampleColor(ev.sx, ev.sy); if (ev.alt) App.bg = c; else App.fg = c; bus.emit('colors'); },
  move(ev) { const c = sampleColor(ev.sx, ev.sy); if (ev.alt) App.bg = c; else App.fg = c; bus.emit('colors'); },
});

// ---------- BENTUK ----------
const toLocalShape = (s, inv) => { for (const n of s.nodes) { const [x, y] = M.pt(inv, n.x, n.y), [ix, iy] = M.vec(inv, n.ix, n.iy), [ox, oy] = M.vec(inv, n.ox, n.oy); n.x = x; n.y = y; n.ix = ix; n.iy = iy; n.ox = ox; n.oy = oy; } if (s.fill?.x1 !== undefined) { [s.fill.x1, s.fill.y1] = M.pt(inv, s.fill.x1, s.fill.y1); [s.fill.x2, s.fill.y2] = M.pt(inv, s.fill.x2, s.fill.y2); } return s; };
function styleOf() { const o = App.opts.shape; const f = o.fill ? newFill(App.fg) : { ...newFill(App.fg), type: 'none' }; const s = o.stroke ? newStroke(App.bg, o.strokeW) : newStroke(App.bg, 0); return [f, s]; }
function makeShape(kind, a, b, ev) {
  const o = App.opts.shape; const [f, s] = styleOf(); let x0 = a[0], y0 = a[1], x1 = b[0], y1 = b[1];
  if (kind === 'line') { if (ev.shift) { const ang = Math.round(Math.atan2(y1 - y0, x1 - x0) / (Math.PI / 12)) * (Math.PI / 12), d = Math.hypot(x1 - x0, y1 - y0); x1 = x0 + Math.cos(ang) * d; y1 = y0 + Math.sin(ang) * d; } return lineShape(x0, y0, x1, y1, newStroke(App.fg, Math.max(1, o.strokeW))); }
  if (kind === 'poly') { const r = Math.hypot(x1 - x0, y1 - y0); return polygonShape(x0, y0, r, o.sides, o.star, 0.45, Math.atan2(y1 - y0, x1 - x0), f, s); }
  if (ev.shift) { const m = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + Math.sign(x1 - x0 || 1) * m; y1 = y0 + Math.sign(y1 - y0 || 1) * m; }
  if (ev.alt) { x0 = a[0] - (x1 - a[0]); y0 = a[1] - (y1 - a[1]); }
  const x = Math.min(x0, x1), y = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
  return kind === 'rect' ? rectShape(x, y, w, h, o.radius, f, s) : ellipseShape(x + w / 2, y + h / 2, w / 2, h / 2, f, s);
}
function shapeTool(id, label, icon, key, kind, extra = []) {
  let st = null;
  registerTool({
    id, label, icon, key, group: 'vector', cursor: 'crosshair',
    options: [{ t: 'check', l: 'Isi', o: 'shape', k: 'fill' }, { t: 'check', l: 'Garis', o: 'shape', k: 'stroke' }, { t: 'num', l: 'Tebal', o: 'shape', k: 'strokeW', min: 0, max: 80, step: 1 }, ...extra, { t: 'check', l: 'Snap grid', o: 'view', k: 'snap' }],
    down(ev) { st = { a: [snapV(ev.x), snapV(ev.y)], b: [snapV(ev.x), snapV(ev.y)], ev }; },
    move(ev) { if (st) { st.b = [snapV(ev.x), snapV(ev.y)]; st.ev = ev; } },
    up(ev) {
      if (!st) return; const s = st; st = null; if (Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) * ev.scale < 4) return;
      const t = vectorTarget(); const W = t.fresh ? [1, 0, 0, 1, 0, 0] : layerWorld(t.l); const sh = toLocalShape(makeShape(kind, s.a, s.b, s.ev), M.inv(W)); t.l.shapes.push(sh);
      if (t.fresh) addNew(t.l, 'Bentuk'); else commit('Bentuk'); touch();
    },
    cancel() { st = null; },
    overlay(g) { if (!st) return; const sh = makeShape(kind, st.a, st.b, st.ev); g.save(); g.translate(App.view.panX, App.view.panY); g.scale(App.view.zoom, App.view.zoom); const p = buildPath2D(sh); g.globalAlpha = 0.85; if (sh.fill.type !== 'none') { g.fillStyle = sh.fill.color; g.fill(p); } if (sh.stroke.width > 0) { g.strokeStyle = sh.stroke.color; g.lineWidth = sh.stroke.width; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(p); } g.restore(); },
  });
}
shapeTool('rect', 'Persegi (R)', 'rect', 'r', 'rect', [{ t: 'num', l: 'Radius', o: 'shape', k: 'radius', min: 0, max: 400, step: 1 }]);
shapeTool('ellipse', 'Elips (O)', 'ellipse', 'o', 'ellipse');
shapeTool('polygon', 'Poligon / bintang (S)', 'polygon', 's', 'poly', [{ t: 'num', l: 'Sisi', o: 'shape', k: 'sides', min: 3, max: 24, step: 1 }, { t: 'check', l: 'Bintang', o: 'shape', k: 'star' }]);
shapeTool('line', 'Garis (L)', 'line', 'l', 'line');

// ---------- PEN BEZIER ----------
let pn = null;
function finishPen(close = false) { if (!pn) return; if (close && pn.shape.nodes.length > 2) pn.shape.closed = true; const had = pn.shape.nodes.length > 1; pn = null; if (had) commit('Pen'); touch(); }
registerTool({
  id: 'pen', label: 'Pen Bezier (P) — klik titik, seret = lengkung, Enter selesai', icon: 'pen', key: 'p', group: 'vector', cursor: 'crosshair',
  options: [{ t: 'check', l: 'Isi', o: 'pen', k: 'fill' }, { t: 'check', l: 'Garis', o: 'pen', k: 'stroke' }, { t: 'num', l: 'Tebal', o: 'pen', k: 'strokeW', min: 0, max: 80, step: 1 }, { t: 'btn', l: 'Selesai', run: () => finishPen(false) }, { t: 'btn', l: 'Tutup path', run: () => finishPen(true) }],
  down(ev) {
    if (!pn) {
      const t = vectorTarget(); const o = App.opts.pen; const sh = newShape([], false, o.fill ? newFill(App.bg) : { ...newFill(App.bg), type: 'none' }, newStroke(App.fg, o.stroke ? o.strokeW : 0)); t.l.shapes.push(sh);
      if (t.fresh) addNew(t.l, 'Pen'); pn = { l: t.l, shape: sh, inv: M.inv(t.fresh ? [1, 0, 0, 1, 0, 0] : layerWorld(t.l)), drag: null };
    }
    const p = M.pt(pn.inv, snapV(ev.x), snapV(ev.y)); const n0 = pn.shape.nodes[0];
    if (n0 && pn.shape.nodes.length > 2) { const [sx, sy] = worldToScreen(...M.pt(M.inv(pn.inv), n0.x, n0.y)); if (Math.hypot(sx - ev.sx, sy - ev.sy) < 12) { finishPen(true); return; } }
    const nn = newNode(p[0], p[1]); pn.shape.nodes.push(nn); pn.drag = { n: nn, sx: ev.sx, sy: ev.sy }; touch();
  },
  move(ev) { if (!pn?.drag) return; const d = pn.drag; if (Math.hypot(ev.sx - d.sx, ev.sy - d.sy) < 3) return; const p = M.pt(pn.inv, ev.x, ev.y); d.n.ox = p[0] - d.n.x; d.n.oy = p[1] - d.n.y; if (!ev.alt) { d.n.ix = -d.n.ox; d.n.iy = -d.n.oy; } touch(); },
  up() { if (pn) pn.drag = null; }, dbl() { finishPen(false); },
  onKey(e) { if (e.key === 'Enter') { finishPen(false); return true; } if (e.key === 'Escape') { if (pn && pn.shape.nodes.length < 2) { pn.l.shapes.pop(); } finishPen(false); return true; } return false; },
  onLeave() { finishPen(false); },
  overlay(g) {
    if (!pn) return; const W = M.inv(pn.inv); const sh = pn.shape; g.save(); g.translate(App.view.panX, App.view.panY); g.scale(App.view.zoom, App.view.zoom); g.transform(...W); g.strokeStyle = '#5aa9ff'; g.lineWidth = 1.5 / App.view.zoom; g.stroke(buildPath2D(sh)); g.restore();
    for (const n of sh.nodes) { const [x, y] = worldToScreen(...M.pt(W, n.x, n.y)); if (n.ox || n.oy) { const a = worldToScreen(...M.pt(W, n.x + n.ox, n.y + n.oy)), b = worldToScreen(...M.pt(W, n.x + n.ix, n.y + n.iy)); g.strokeStyle = '#ffb020'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.fillStyle = '#ffb020'; for (const q of [a, b]) { g.beginPath(); g.arc(q[0], q[1], 3.5, 0, 7); g.fill(); } } g.fillStyle = '#fff'; g.strokeStyle = '#2f81f7'; g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4, y - 4, 8, 8); }
  },
});
App.opts.pen = { fill: false, stroke: true, strokeW: 4 };

// ---------- NODE EDITOR ----------
App.opts.node = { mask: false };
const shapesOf = (l) => (App.opts.node.mask && l.mask?.shape ? [l.mask.shape] : l.kind === 'vector' ? l.shapes : []);
const editable = (l) => (l && ((App.opts.node.mask && l.mask?.shape) || l.kind === 'vector') ? l : null);
let nd = null; const nsel = { l: null, s: null, i: -1 };
registerTool({
  id: 'node', label: 'Edit node (A) — dobel-klik segmen = tambah node, Alt+klik node = hapus', icon: 'node', key: 'a', group: 'vector', cursor: 'default',
  options: [{ t: 'btn', l: 'Sudut/halus', run: () => toggleSmooth() }, { t: 'btn', l: 'Hapus node', run: () => delNode() }, { t: 'btn', l: 'Buka/tutup path', run: () => { const s = curShape(); if (s) { s.closed = !s.closed; commit('Buka/tutup path'); } } }],
  down(ev) {
    const l = selLayers()[0]; let vl = editable(l); if (!vl || !hitHandle(vl, ev)) { const id = pickLayer(ev.x, ev.y); const h = id && sc().layers[id]; if (editable(h)) { vl = h; if (!App.sel.layers.includes(h.id)) select(h.id); } }
    if (!vl) { nsel.l = null; return; } const W = layerWorld(vl), inv = M.inv(W); nsel.l = vl.id;
    const r = matchMedia('(pointer: coarse)').matches ? 16 : 10; let best = null;
    for (const s of shapesOf(vl)) s.nodes.forEach((n, i) => { for (const [k, ox, oy] of [['n', 0, 0], ['o', n.ox, n.oy], ['i', n.ix, n.iy]]) { if (k !== 'n' && !(n.ox || n.oy || n.ix || n.iy)) continue; const [sx, sy] = worldToScreen(...M.pt(W, n.x + ox, n.y + oy)); const d = Math.hypot(sx - ev.sx, sy - ev.sy); if (d <= r && (!best || d < best.d || (k === 'n' && d <= best.d + 2))) best = { d, s, i, k, n }; } });
    if (best) {
      if (best.k === 'n' && ev.alt) { best.s.nodes.splice(best.i, 1); if (!best.s.nodes.length && vl.kind === 'vector') vl.shapes.splice(vl.shapes.indexOf(best.s), 1); nsel.s = null; nsel.i = -1; commit('Hapus node'); return; }
      nsel.s = best.s.id; nsel.i = best.i; nd = { k: best.k, n: best.n, inv, l: vl, x0: ev.x, y0: ev.y, nx: best.n.x, ny: best.n.y }; return;
    }
    nsel.s = null; nsel.i = -1; nd = { k: 'seg-test', l: vl, ev };
  },
  move(ev) {
    if (!nd || nd.k === 'seg-test') return; const n = nd.n; const [lx, ly] = M.pt(nd.inv, ev.x, ev.y);
    if (nd.k === 'n') { const [dx, dy] = M.vec(nd.inv, ev.x - nd.x0, ev.y - nd.y0); n.x = nd.nx + dx; n.y = nd.ny + dy; }
    else if (nd.k === 'o') { n.ox = lx - n.x; n.oy = ly - n.y; if (!ev.alt) { n.ix = -n.ox; n.iy = -n.oy; } } else { n.ix = lx - n.x; n.iy = ly - n.y; if (!ev.alt) { n.ox = -n.ix; n.oy = -n.iy; } }
    touch();
  },
  up() { if (nd && nd.k !== 'seg-test') commit('Edit node'); nd = null; },
  dbl(ev) {
    const l = editable(selLayers()[0]); if (!l) return; const [x, y] = toLocal(l, ev.x, ev.y); let best = null;
    for (const s of shapesOf(l)) { const r = nearestOnShape(s, x, y); if (!best || r.d < best.d) best = { ...r, s }; }
    if (best && best.d * ev.scale < 14) { const i = insertNode(best.s, best.seg, best.t); nsel.s = best.s.id; nsel.i = i; nsel.l = l.id; commit('Tambah node'); }
  },
  onKey(e) { if (e.key === 'Delete' || e.key === 'Backspace') { return delNode(); } return false; },
  onLeave() { App.opts.node.mask = false; },
  overlay(g) {
    const l = editable(selLayers()[0]); if (!l) return; const W = layerWorld(l);
    for (const s of shapesOf(l)) {
      g.save(); g.translate(App.view.panX, App.view.panY); g.scale(App.view.zoom, App.view.zoom); g.transform(...W); g.strokeStyle = 'rgba(90,169,255,.9)'; g.lineWidth = 1 / App.view.zoom; g.stroke(buildPath2D(s)); g.restore();
      s.nodes.forEach((n, i) => { const [x, y] = worldToScreen(...M.pt(W, n.x, n.y)); const on = nsel.s === s.id && nsel.i === i; if (n.ox || n.oy || n.ix || n.iy) { const a = worldToScreen(...M.pt(W, n.x + n.ox, n.y + n.oy)), b = worldToScreen(...M.pt(W, n.x + n.ix, n.y + n.iy)); g.strokeStyle = '#ffb020'; g.lineWidth = 1; g.beginPath(); g.moveTo(...a); g.lineTo(x, y); g.lineTo(...b); g.stroke(); g.fillStyle = '#ffb020'; for (const q of [a, b]) { g.beginPath(); g.arc(q[0], q[1], 3.5, 0, 7); g.fill(); } } g.fillStyle = on ? '#2f81f7' : '#fff'; g.strokeStyle = '#2f81f7'; g.lineWidth = 1.5; g.beginPath(); g.rect(x - 4.5, y - 4.5, 9, 9); g.fill(); g.stroke(); });
    }
  },
});
function hitHandle(l, ev) { const W = layerWorld(l); const r = 12; return shapesOf(l).some((s) => s.nodes.some((n) => { const [sx, sy] = worldToScreen(...M.pt(W, n.x, n.y)); return Math.hypot(sx - ev.sx, sy - ev.sy) <= r; })); }
const curShape = () => { const l = sc().layers[nsel.l]; return l ? shapesOf(l).find((s) => s.id === nsel.s) || null : null; };
function delNode() { const s = curShape(); if (!s || nsel.i < 0) return false; s.nodes.splice(nsel.i, 1); nsel.i = -1; commit('Hapus node'); return true; }
function toggleSmooth() { const s = curShape(); if (!s || nsel.i < 0) return toast('Pilih node dulu'); const n = s.nodes[nsel.i]; if (n.ox || n.oy || n.ix || n.iy) { n.ox = n.oy = n.ix = n.iy = 0; } else { const a = s.nodes[(nsel.i - 1 + s.nodes.length) % s.nodes.length], b = s.nodes[(nsel.i + 1) % s.nodes.length]; const tx = (b.x - a.x) / 6, ty = (b.y - a.y) / 6; n.ox = tx; n.oy = ty; n.ix = -tx; n.iy = -ty; } commit('Node halus/sudut'); }

// ---------- TEKS ----------
registerTool({
  id: 'text', label: 'Teks (T)', icon: 'text', key: 't', group: 'vector', cursor: 'text',
  options: [{ t: 'num', l: 'Ukuran', o: 'text', k: 'size', min: 8, max: 600, step: 2 }],
  async down(ev) {
    const id = pickLayer(ev.x, ev.y); const l = id && sc().layers[id];
    if (l && l.kind === 'text') { select(l.id); const v = await promptBox('Edit teks', l.text, 'Isi teks (baris baru dengan \\n tidak didukung; gunakan panel Properti untuk multi-baris):'); if (v != null) { l.text = v; commit('Edit teks'); } return; }
    const v = await promptBox('Teks baru', 'Halo', 'Isi teks:'); if (v == null || !v) return; const t = newTextLayer(ev.x, ev.y, v); addNew(t, 'Teks');
  },
});
