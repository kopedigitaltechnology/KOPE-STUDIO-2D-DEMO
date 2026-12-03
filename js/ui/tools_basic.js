/** KOPE STUDIO - tools_basic.js : select/transform, pivot/anchor, hand, zoom, seleksi piksel (marquee/lasso), crop, slice. */
import { M, deg, rad, clamp } from '../core/util.js';
import { App, sc, select, commit, touch, Rasters, Assets, layerDrawable, selLayers } from '../core/app.js';
import { bus } from '../core/bus.js';
import { isContainer, isBitmapKind } from '../core/model.js';
import { makeXform, layerBounds, worldQuad, isAncestor, worldBBox, containerArray } from '../engine/layers.js';
import { Selection, clearSelection, selectionPath, selectionBounds, copySelectionPixels, RasterSession, eraseSelection, toCanvas, cropCanvas } from '../engine/drawing.js';
import { canvasToImageLayer } from '../engine/importers.js';
import { registerTool, Live, pickLayer, worldToScreen, drawableOf, snapV, zoomAt, selBounds } from './viewport.js';
import { getAnim, setP, pv, setXform, addNew } from './edit.js';
import { toast, promptBox } from './widgets.js';
import { addLayer } from '../engine/layers.js';

export const freshXf = () => makeXform(sc(), getAnim());
export const layerWorld = (l) => freshXf().world(l.id);
export const toLocal = (l, wx, wy) => M.pt(M.inv(layerWorld(l)), wx, wy);
const HIT = () => (matchMedia('(pointer: coarse)').matches ? 16 : 10);

// ---------- SELECT / TRANSFORM ----------
function handlesOf(l) {
  const q = selBounds(l); if (!q) return null; const S = q.map((p) => worldToScreen(p[0], p[1]));
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const hs = [{ k: 'c', i: 0, p: S[0] }, { k: 'c', i: 1, p: S[1] }, { k: 'c', i: 2, p: S[2] }, { k: 'c', i: 3, p: S[3] }, { k: 'e', i: 0, p: mid(S[0], S[1]) }, { k: 'e', i: 1, p: mid(S[1], S[2]) }, { k: 'e', i: 2, p: mid(S[2], S[3]) }, { k: 'e', i: 3, p: mid(S[3], S[0]) }];
  const tm = mid(S[0], S[1]); let nx = S[1][1] - S[0][1], ny = -(S[1][0] - S[0][0]); const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl; if (ny > 0 && Math.abs(nx) < 0.01) { nx = -nx; ny = -ny; }
  hs.push({ k: 'r', i: 0, p: [tm[0] + nx * 28, tm[1] + ny * 28], from: tm }); return hs;
}
const roots = (ids) => { const scene = sc(); return ids.filter((id) => !ids.some((o) => o !== id && isAncestor(scene, o, id))); };
let st = null;
registerTool({
  id: 'select', label: 'Pilih / Transformasi', icon: 'select', key: 'v', cursor: 'default', group: 'select', cameraOk: false,
  options: [{ t: 'check', l: 'Snap grid', o: 'view', k: 'snap' }],
  down(ev) {
    const scene = sc(), l0 = App.sel.layers.length === 1 ? scene.layers[App.sel.layers[0]] : null;
    if (l0 && !l0.locked) {
      const hs = handlesOf(l0) || []; const r = HIT();
      for (const hd of hs) if (Math.hypot(ev.sx - hd.p[0], ev.sy - hd.p[1]) <= r) {
        const W = Live.xf.world(l0.id), C = M.pt(W, l0.pivot.x, l0.pivot.y);
        st = { mode: hd.k === 'r' ? 'rot' : 'scale', hd, l: l0, C, a0: Math.atan2(ev.y - C[1], ev.x - C[0]), d0: Math.hypot(ev.x - C[0], ev.y - C[1]) || 1, rot0: pv(l0, 'rot'), sx0: pv(l0, 'sx'), sy0: pv(l0, 'sy'), ax: M.vec(W, 1, 0), ay: M.vec(W, 0, 1), flip: M.det(Live.xf.space(l0.id)) < 0 ? -1 : 1 };
        const ux = Math.hypot(...st.ax) || 1, uy = Math.hypot(...st.ay) || 1; st.ax = [st.ax[0] / ux, st.ax[1] / ux]; st.ay = [st.ay[0] / uy, st.ay[1] / uy];
        st.pr0 = [(ev.x - C[0]) * st.ax[0] + (ev.y - C[1]) * st.ax[1], (ev.x - C[0]) * st.ay[0] + (ev.y - C[1]) * st.ay[1]]; return;
      }
    }
    const hit = pickLayer(ev.x, ev.y);
    if (hit) {
      if (ev.shift) { if (!App.sel.layers.includes(hit)) select(hit, true); else select(hit, true); if (!App.sel.layers.includes(hit)) return; }
      else if (!App.sel.layers.includes(hit)) select(hit);
      const ids = roots(App.sel.layers).filter((id) => !scene.layers[id].locked);
      st = { mode: 'move', x0: ev.x, y0: ev.y, items: ids.map((id) => { const l = scene.layers[id]; return { l, x: pv(l, 'x'), y: pv(l, 'y'), SI: M.inv(Live.xf.space(id)), wp: M.pt(Live.xf.space(id), pv(l, 'x'), pv(l, 'y')) }; }), moved: false };
    } else { if (!ev.shift) select([]); st = { mode: 'box', x0: ev.sx, y0: ev.sy, x1: ev.sx, y1: ev.sy, add: ev.shift }; }
  },
  move(ev) {
    if (!st) return;
    if (st.mode === 'box') { st.x1 = ev.sx; st.y1 = ev.sy; return; }
    if (st.mode === 'move') {
      let dx = ev.x - st.x0, dy = ev.y - st.y0; if (!st.moved && Math.hypot(dx, dy) * ev.scale < 3) return; st.moved = true;
      if (ev.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const f = st.items[0]; if (f && App.view.snap) { dx = snapV(f.wp[0] + dx) - f.wp[0]; dy = snapV(f.wp[1] + dy) - f.wp[1]; }
      for (const it of st.items) { const [lx, ly] = M.vec(it.SI, dx, dy); setP(`${it.l.id}.x`, it.x + lx); setP(`${it.l.id}.y`, it.y + ly); }
      touch(); return;
    }
    if (st.mode === 'rot') {
      let d = deg(Math.atan2(ev.y - st.C[1], ev.x - st.C[0]) - st.a0) * st.flip; let r = st.rot0 + d; if (ev.shift) r = Math.round(r / 15) * 15; setP(`${st.l.id}.rot`, r); touch(); return;
    }
    if (st.mode === 'scale') {
      const C = st.C, l = st.l;
      if (st.hd.k === 'c') { const k = (Math.hypot(ev.x - C[0], ev.y - C[1]) || 1) / st.d0; setP(`${l.id}.sx`, st.sx0 * k); setP(`${l.id}.sy`, st.sy0 * k); }
      else { const px = (ev.x - C[0]) * st.ax[0] + (ev.y - C[1]) * st.ax[1], py = (ev.x - C[0]) * st.ay[0] + (ev.y - C[1]) * st.ay[1]; const horiz = st.hd.i % 2 === 1; if (horiz) { if (Math.abs(st.pr0[0]) > 1e-3) setP(`${l.id}.sx`, st.sx0 * (px / st.pr0[0])); } else if (Math.abs(st.pr0[1]) > 1e-3) setP(`${l.id}.sy`, st.sy0 * (py / st.pr0[1])); }
      touch();
    }
  },
  up(ev) {
    if (!st) return; const s = st; st = null;
    if (s.mode === 'box') {
      const x0 = Math.min(s.x0, s.x1), x1 = Math.max(s.x0, s.x1), y0 = Math.min(s.y0, s.y1), y1 = Math.max(s.y0, s.y1); if (x1 - x0 < 3 && y1 - y0 < 3) return;
      const scene = sc(), hit = []; for (const id of Live.xf.tree.order) { const l = scene.layers[id]; if (!l.visible || l.locked || isContainer(l) || l.kind === 'adjustment') continue; const q = selBounds(l); if (!q) continue; const S = q.map((p) => worldToScreen(p[0], p[1])); const bx0 = Math.min(...S.map((p) => p[0])), bx1 = Math.max(...S.map((p) => p[0])), by0 = Math.min(...S.map((p) => p[1])), by1 = Math.max(...S.map((p) => p[1])); if (bx1 >= x0 && bx0 <= x1 && by1 >= y0 && by0 <= y1) hit.push(id); }
      if (s.add) { for (const id of hit) if (!App.sel.layers.includes(id)) App.sel.layers.push(id); bus.emit('selection'); } else select(hit); return;
    }
    if (s.mode === 'move' && !s.moved) return; commit(s.mode === 'move' ? 'Pindahkan' : s.mode === 'rot' ? 'Putar' : 'Skala');
  },
  cancel() { st = null; },
  dbl(ev) { const id = pickLayer(ev.x, ev.y); const l = id && sc().layers[id]; if (l?.kind === 'text') promptBox('Edit teks', l.text, 'Isi teks:').then((v) => { if (v != null) { l.text = v; commit('Edit teks'); } }); },
  overlay(g) {
    const l = App.sel.layers.length === 1 ? sc().layers[App.sel.layers[0]] : null;
    if (l && !l.locked) {
      const hs = handlesOf(l); if (hs) {
        g.fillStyle = '#fff'; g.strokeStyle = '#2f81f7'; g.lineWidth = 1.5;
        for (const hd of hs) { if (hd.k === 'r') { g.beginPath(); g.moveTo(hd.from[0], hd.from[1]); g.lineTo(hd.p[0], hd.p[1]); g.stroke(); g.beginPath(); g.arc(hd.p[0], hd.p[1], 6, 0, 7); g.fill(); g.stroke(); } else { g.beginPath(); g.rect(hd.p[0] - 5, hd.p[1] - 5, 10, 10); g.fill(); g.stroke(); } }
      }
      const W = Live.xf.world(l.id); const [px, py] = worldToScreen(...M.pt(W, l.pivot.x, l.pivot.y)); g.strokeStyle = '#ffb020'; g.beginPath(); g.arc(px, py, 5, 0, 7); g.moveTo(px - 9, py); g.lineTo(px + 9, py); g.moveTo(px, py - 9); g.lineTo(px, py + 9); g.stroke();
    }
    if (st?.mode === 'box') { g.strokeStyle = '#5aa9ff'; g.fillStyle = 'rgba(90,169,255,.12)'; g.lineWidth = 1; g.setLineDash([4, 3]); g.fillRect(st.x0, st.y0, st.x1 - st.x0, st.y1 - st.y0); g.strokeRect(st.x0, st.y0, st.x1 - st.x0, st.y1 - st.y0); g.setLineDash([]); }
  },
});

// ---------- PIVOT / ANCHOR ----------
let pv0 = null;
function setPivot(l, wx, wy, which) {
  if (App.rigMode !== 'setup') { toast('Pivot/anchor hanya diubah di mode Setup (tombol "Setup" di atas)'); return false; }
  const p = toLocal(l, wx, wy); const x = App.view.snap ? snapV(p[0]) : p[0], y = App.view.snap ? snapV(p[1]) : p[1];
  if (which === 'anchor' && isContainer(l)) {
    const dx = l.anchor.x - x, dy = l.anchor.y - y; l.anchor = { x, y }; const scene = sc();
    for (const c of l.children) { const cl = scene.layers[c]; if (cl) { cl.x += dx; cl.y += dy; } }
    if (l.kind === 'armature') { for (const id of l.rig.order) { const b = l.rig.bones[id]; if (!b.parent) { b.x += dx; b.y += dy; } } for (const c of l.rig.controllers) { c.x += dx; c.y += dy; } }
  } else { const RS = M.trs(0, 0, l.rot, l.sx, l.sy, l.skew || 0); const [vx, vy] = M.vec(RS, x - l.pivot.x, y - l.pivot.y); l.x += vx; l.y += vy; l.pivot = { x, y }; }
  touch(); return true;
}
registerTool({
  id: 'pivot', label: 'Pivot & Anchor', icon: 'pivot', key: 'x', cursor: 'crosshair', group: 'select',
  options: [{ t: 'sel', l: 'Atur', o: 'pivotTool', k: 'target', opts: [['pivot', 'Pivot (titik putar)'], ['anchor', 'Anchor (origin anak grup/armature)']] }, { t: 'check', l: 'Snap grid', o: 'view', k: 'snap' }],
  down(ev) { const l = selLayers()[0]; if (!l) { toast('Pilih layer dulu'); return; } pv0 = { l }; if (setPivot(l, ev.x, ev.y, App.opts.pivotTool.target)) pv0.moved = true; },
  move(ev) { if (pv0?.moved) setPivot(pv0.l, ev.x, ev.y, App.opts.pivotTool.target); },
  up() { if (pv0?.moved) commit('Atur pivot'); pv0 = null; },
  overlay(g) {
    const l = selLayers()[0]; if (!l) return; const xf = Live.xf; const W = xf.world(l.id);
    const [px, py] = worldToScreen(...M.pt(W, l.pivot.x, l.pivot.y)); g.strokeStyle = '#ffb020'; g.lineWidth = 2; g.beginPath(); g.arc(px, py, 7, 0, 7); g.moveTo(px - 13, py); g.lineTo(px + 13, py); g.moveTo(px, py - 13); g.lineTo(px, py + 13); g.stroke();
    if (isContainer(l)) { const [ax, ay] = worldToScreen(...M.pt(W, l.anchor.x, l.anchor.y)); g.strokeStyle = '#4de0c0'; g.beginPath(); g.moveTo(ax, ay - 9); g.lineTo(ax + 9, ay); g.lineTo(ax, ay + 9); g.lineTo(ax - 9, ay); g.closePath(); g.stroke(); }
  },
});
App.opts.pivotTool = { target: 'pivot' };

// ---------- HAND & ZOOM ----------
registerTool({ id: 'hand', label: 'Geser tampilan', icon: 'hand', key: 'h', cursor: 'grab', group: 'select', cameraOk: true });
registerTool({ id: 'zoom', label: 'Zoom (klik = perbesar, Alt = perkecil)', icon: 'zoom', key: 'z', cursor: 'zoom-in', group: 'select', cameraOk: true, down(ev) { zoomAt(ev.sx, ev.sy, ev.alt ? 0.8 : 1.25); } });

// ---------- SELEKSI PIKSEL (marquee, lasso) ----------
export const bitmapOf = (l) => (l.kind === 'raster' ? Rasters.get(l.id) : l.kind === 'image' ? layerDrawable(l) : null);
function selTarget(ev) { const l = selLayers().find((x) => isBitmapKind(x)) || (() => { const id = pickLayer(ev.x, ev.y); const q = id && sc().layers[id]; return q && isBitmapKind(q) ? q : null; })(); if (!l) { toast('Pilih layer gambar/raster dulu'); return null; } if (!App.sel.layers.includes(l.id)) select(l.id); return l; }
let sel0 = null;
function pixelSel(kind) {
  return {
    cursor: 'crosshair',
    down(ev) { const l = selTarget(ev); if (!l) return; clearSelection(); Selection.layerId = l.id; Selection.kind = kind; const p = toLocal(l, ev.x, ev.y); sel0 = { l, p0: p, inv: M.inv(layerWorld(l)) }; if (kind === 'rect') Selection.rect = { x: p[0], y: p[1], w: 0, h: 0 }; else Selection.pts = [p]; },
    move(ev) { if (!sel0) return; const p = M.pt(sel0.inv, ev.x, ev.y); if (kind === 'rect') { const [x0, y0] = sel0.p0; Selection.rect = { x: Math.min(x0, p[0]), y: Math.min(y0, p[1]), w: Math.abs(p[0] - x0), h: Math.abs(p[1] - y0) }; if (ev.shift) { const s = Math.max(Selection.rect.w, Selection.rect.h); Selection.rect.w = Selection.rect.h = s; } } else { const lp = Selection.pts[Selection.pts.length - 1]; if (Math.hypot(p[0] - lp[0], p[1] - lp[1]) * ev.scale > 2) Selection.pts.push(p); } },
    up() { sel0 = null; if (kind === 'rect' && Selection.rect && (Selection.rect.w < 2 || Selection.rect.h < 2)) clearSelection(); if (kind === 'lasso' && Selection.pts.length < 3) clearSelection(); bus.emit('selectpix'); },
    overlay(g) { drawPixSel(g); },
  };
}
export function drawPixSel(g) {
  if (!Selection.kind || !Selection.layerId) return; const l = sc().layers[Selection.layerId]; if (!l) return; const W = Live.xf?.world(l.id) || layerWorld(l);
  const pts = Selection.kind === 'rect' && Selection.rect ? [[Selection.rect.x, Selection.rect.y], [Selection.rect.x + Selection.rect.w, Selection.rect.y], [Selection.rect.x + Selection.rect.w, Selection.rect.y + Selection.rect.h], [Selection.rect.x, Selection.rect.y + Selection.rect.h]] : Selection.pts;
  if (pts.length < 2) return; g.save(); g.beginPath(); pts.forEach((p, i) => { const [sx, sy] = worldToScreen(...M.pt(W, p[0], p[1])); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); }); g.closePath(); g.fillStyle = 'rgba(90,169,255,.14)'; g.fill();
  g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.setLineDash([5, 4]); g.stroke(); g.lineDashOffset = 4.5; g.strokeStyle = '#000'; g.stroke(); g.restore();
}
registerTool({ id: 'marquee', label: 'Seleksi kotak', icon: 'marquee', key: 'm', group: 'selection', ...pixelSel('rect') });
registerTool({ id: 'lasso', label: 'Seleksi bebas (lasso)', icon: 'lasso', key: 'q', group: 'selection', ...pixelSel('lasso') });

/** salin/potong isi seleksi menjadi layer baru (alat potong manual untuk gambar tunggal) */
export async function selectionToLayer({ cut = false } = {}) {
  const l = sc().layers[Selection.layerId]; if (!l || !selectionPath()) { toast('Buat seleksi dulu (Marquee/Lasso/Slice)'); return null; }
  const src = bitmapOf(l); if (!src) { toast('Layer sumber tidak punya piksel'); return null; }
  const base = l.kind === 'raster' ? src : toCanvas(src); const cp = copySelectionPixels(base); if (!cp) { toast('Seleksi kosong'); return null; }
  const nl = await canvasToImageLayer(cp.canvas, `${l.name} bagian`, 0, 0); nl.pivot = { x: cp.canvas.width / 2, y: cp.canvas.height / 2 }; nl.anchor = { ...nl.pivot };
  // posisikan: titik pusat potongan di ruang layer sumber -> dunia
  const W = layerWorld(l); const cx = cp.x + cp.canvas.width / 2, cy = cp.y + cp.canvas.height / 2; const d = M.decompose(W);
  const [wx, wy] = M.pt(W, cx, cy); nl.x = wx; nl.y = wy; nl.rot = d.rot; nl.sx = d.sx; nl.sy = d.sy;
  const c = containerArray(sc(), l.id); addLayer(sc(), nl, { into: c?.cont || null, index: c ? c.arr.indexOf(l.id) + 1 : null });
  if (cut) { if (l.kind !== 'raster') await rasterize(l); const ses = new RasterSession(l); eraseSelection(ses); ses.finish(); }
  select(nl.id); commit(cut ? 'Potong bagian' : 'Salin bagian'); return nl;
}
/** ubah layer gambar menjadi raster agar bisa dihapus/digambar */
export async function rasterize(l) {
  if (l.kind === 'raster') return l; const d = layerDrawable(l); if (!d) return l;
  const c = toCanvas(d); Rasters.set(l.id, c); l.kind = 'raster'; l.w = c.width; l.h = c.height; delete l.asset; delete l.variants; l.mesh = l.mesh; touch(); return l;
}

// ---------- SLICE (potong manual poligon) ----------
let slc = null;
registerTool({
  id: 'slice', label: 'Slice — potong bagian manual (klik titik, dobel-klik/Enter untuk selesai)', icon: 'slice', key: 'k', group: 'selection',
  options: [{ t: 'check', l: 'Hapus dari sumber', o: 'slice', k: 'cut' }, { t: 'btn', l: 'Selesai', run: () => finishSlice() }, { t: 'btn', l: 'Batal', run: () => { slc = null; touch(); } }],
  down(ev) { if (!slc) { const l = selTarget(ev); if (!l) return; slc = { l, pts: [] }; } slc.pts.push(toLocal(slc.l, ev.x, ev.y)); touch(); },
  dbl() { finishSlice(); }, onKey(e) { if (e.key === 'Enter') { finishSlice(); return true; } if (e.key === 'Escape') { slc = null; touch(); return true; } return false; },
  overlay(g) { if (!slc) return; const W = layerWorld(slc.l); g.beginPath(); slc.pts.forEach((p, i) => { const [sx, sy] = worldToScreen(...M.pt(W, p[0], p[1])); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); }); g.strokeStyle = '#ffb020'; g.lineWidth = 2; g.stroke(); for (const p of slc.pts) { const [sx, sy] = worldToScreen(...M.pt(W, p[0], p[1])); g.fillStyle = '#fff'; g.fillRect(sx - 3, sy - 3, 6, 6); } },
});
App.opts.slice = { cut: false };
async function finishSlice() {
  if (!slc || slc.pts.length < 3) { slc = null; touch(); return; } const s = slc; slc = null; clearSelection(); Selection.layerId = s.l.id; Selection.kind = 'lasso'; Selection.pts = s.pts;
  await selectionToLayer({ cut: App.opts.slice.cut }); clearSelection(); toast('Bagian dipotong ke layer baru');
}

// ---------- CROP ----------
let crp = null;
registerTool({
  id: 'crop', label: 'Crop layer gambar/raster', icon: 'crop', key: 'c', group: 'selection',
  options: [{ t: 'btn', l: 'Terapkan crop', run: () => applyCrop() }, { t: 'btn', l: 'Trim transparan', run: () => trimLayer() }],
  down(ev) { const l = selTarget(ev); if (!l) return; const p = toLocal(l, ev.x, ev.y); crp = { l, p0: p, r: { x: p[0], y: p[1], w: 0, h: 0 }, inv: M.inv(layerWorld(l)) }; },
  move(ev) { if (!crp) return; const p = M.pt(crp.inv, ev.x, ev.y), [x0, y0] = crp.p0; crp.r = { x: Math.min(x0, p[0]), y: Math.min(y0, p[1]), w: Math.abs(p[0] - x0), h: Math.abs(p[1] - y0) }; },
  up() { if (crp && (crp.r.w < 2 || crp.r.h < 2)) crp = null; touch(); }, dbl() { applyCrop(); }, onKey(e) { if (e.key === 'Enter') { applyCrop(); return true; } if (e.key === 'Escape') { crp = null; touch(); return true; } return false; },
  overlay(g) { if (!crp) return; const W = layerWorld(crp.l), r = crp.r; const q = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map((p) => worldToScreen(...M.pt(W, p[0], p[1]))); g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = 'rgba(255,176,32,.12)'; g.fill(); g.strokeStyle = '#ffb020'; g.lineWidth = 2; g.stroke(); },
});
async function applyCrop(rect) {
  const r = rect || crp?.r; const l = rect ? selLayers()[0] : crp?.l; crp = null; if (!l || !r || r.w < 1) return; const src = bitmapOf(l); if (!src) return;
  const out = cropCanvas(toCanvas(src), r); await rasterize(l); Rasters.set(l.id, out.canvas); l.w = out.canvas.width; l.h = out.canvas.height; l.pivot = { x: l.pivot.x - out.x, y: l.pivot.y - out.y }; l.anchor = { x: l.anchor.x - out.x, y: l.anchor.y - out.y }; l.mesh = null; commit('Crop'); touch();
}
export async function trimLayer() { const l = selLayers().find(isBitmapKind); if (!l) return toast('Pilih layer gambar'); const { trimBounds } = await import('../engine/drawing.js'); const c = toCanvas(bitmapOf(l)); const b = trimBounds(c); if (!b) return toast('Layer kosong'); await applyCrop(b); toast('Area transparan dipangkas'); }
export { applyCrop };
