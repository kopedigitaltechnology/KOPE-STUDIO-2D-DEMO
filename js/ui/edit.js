/** KOPE STUDIO - edit.js : helper penyuntingan bersama (nilai teranimasi, setP, buat layer, operasi seleksi). */
import { App, sc, activeAction, commit, touch, select, selLayers, Rasters, selectBone, setFrame } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newLayer, isContainer, newMarker } from '../core/model.js';
import { M, clamp } from '../core/util.js';
import { evaluateScene, setProp, writeStatic, bumpAnim, setKey, removeKey, allKeyFrames, hasKeyAt } from '../engine/anim.js';
import { addLayer, containerArray, uniqueName, removeLayer, duplicateLayer, groupLayers, ungroupLayer, makeXform, subtreeIds } from '../engine/layers.js';
import { clone } from '../core/util.js';

let ver = 0, cache = { k: '', a: null };
export const invalidate = () => { ver++; };
bus.on('change', () => { ver++; bumpAnim(); });
bus.on('project:replaced', () => { ver++; bumpAnim(); });

/** nilai teranimasi seluruh scene pada frame (mode Setup => kosong: tampilkan nilai dasar) */
export function getAnim(frame = App.frame) {
  if (App.rigMode === 'setup') return {};
  const k = `${ver}:${frame}:${App.sceneId}`; if (cache.k === k) return cache.a;
  cache = { k, a: evaluateScene(sc(), frame) }; return cache.a;
}
export const animated = () => App.rigMode !== 'setup';
/** nilai properti layer saat ini (teranimasi bila ada) */
export function pv(l, p) { const v = getAnim()[`${l.id}.${p}`]; return v === undefined ? l[p] : v; }
/** tulis nilai properti: Setup => nilai dasar; Animasi => keyframe (bila sudah teranimasi / autokey) atau nilai dasar */
export function setP(path, v) {
  invalidate();
  if (App.rigMode === 'setup') { writeStatic(sc(), path, v); return; }
  setProp(sc(), activeAction(), path, v, App.frame, App.autokey);
}
export const hasTrack = (path) => !!activeAction()?.tracks[path]?.length;

/** simpan posisi/rotasi/skala layer ke model dengan setP */
export function setXform(l, o) { for (const k of ['x', 'y', 'rot', 'sx', 'sy', 'skew', 'opacity']) if (o[k] !== undefined) setP(`${l.id}.${k}`, o[k]); }

// ---------- layer baru ----------
export function target() {
  const l = selLayers()[0]; const scene = sc(); if (!l) return { into: null, index: null };
  if (isContainer(l)) return { into: l.id, index: null };
  const c = containerArray(scene, l.id); return { into: c?.cont || null, index: c ? c.arr.indexOf(l.id) + 1 : null };
}
export function addNew(layer, label = 'Layer baru', { selectIt = true } = {}) {
  const t = target(); addLayer(sc(), layer, t); if (selectIt) select(layer.id); commit(label); return layer;
}
export function newRasterLayer(name = 'Raster') {
  const scene = sc(), pw = App.project.settings.width, ph = App.project.settings.height;
  const l = newLayer('raster', { name: uniqueName(scene, name), w: pw, h: ph }); Rasters.ensure(l, pw, ph);
  l.pivot = { x: pw / 2, y: ph / 2 }; l.anchor = { x: pw / 2, y: ph / 2 }; l.x = pw / 2; l.y = ph / 2; return l;
}
export function newVectorLayer(name = 'Vektor') { return newLayer('vector', { name: uniqueName(sc(), name) }); }
export function newTextLayer(x, y, text = 'Teks') { const pw = App.project.settings.width, ph = App.project.settings.height; return newLayer('text', { name: uniqueName(sc(), 'Teks'), text, x: x ?? pw / 2, y: y ?? ph / 2, size: App.opts.text.size, fill: App.fg }); }
/** layer vektor aktif (terpilih atau baru) */
export function vectorTarget() {
  const l = selLayers()[0]; if (l && l.kind === 'vector' && !l.locked) return { l, fresh: false };
  const n = newVectorLayer(); return { l: n, fresh: true };
}
export function rasterTarget() {
  const l = selLayers()[0]; if (l && l.kind === 'raster' && !l.locked) return { l, fresh: false };
  const n = newRasterLayer(); return { l: n, fresh: true };
}

// ---------- operasi seleksi ----------
export function deleteSelected() {
  const scene = sc(); const ids = App.sel.layers.slice(); if (!ids.length) return false;
  for (const id of ids) if (scene.layers[id]) { for (const sid of subtreeIds(scene, id)) { Rasters.map.delete(sid); } removeLayer(scene, id); }
  App.sel.layers = []; bus.emit('selection'); commit('Hapus layer'); return true;
}
export function dupSelected() {
  const scene = sc(); const out = [];
  for (const id of App.sel.layers.slice()) { const n = duplicateLayer(scene, id); if (n) out.push(n); }
  if (out.length) { select(out); commit('Duplikat layer'); } return out.length > 0;
}
export function copySelected() {
  const scene = sc(); if (!App.sel.layers.length) return false;
  const ids = new Set(); for (const id of App.sel.layers) for (const s of subtreeIds(scene, id)) ids.add(s);
  const layers = {}; for (const id of ids) layers[id] = clone(scene.layers[id]);
  const rasters = {}; for (const id of ids) { const c = Rasters.get(id); if (c) { const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; k.getContext('2d').drawImage(c, 0, 0); rasters[id] = k; } }
  App.clipboard.layers = { roots: App.sel.layers.slice(), layers, rasters }; return true;
}
export function pasteLayers() {
  const cb = App.clipboard.layers; if (!cb) return false; const scene = sc(); const map = {};
  const nid = (o) => 'l' + Math.random().toString(36).slice(2, 8) + (nidN++).toString(36);
  for (const id in cb.layers) map[id] = nid(id);
  const made = [];
  for (const id in cb.layers) {
    const l = clone(cb.layers[id]); l.id = map[id]; if (l.children) l.children = l.children.map((c) => map[c]).filter(Boolean); if (l.parent) l.parent = map[l.parent] || null;
    for (const k of ['mask', 'matte']) if (l[k]) l[k] = map[l[k]] || null;
    scene.layers[l.id] = l; if (cb.rasters[id]) { const c = document.createElement('canvas'); c.width = cb.rasters[id].width; c.height = cb.rasters[id].height; c.getContext('2d').drawImage(cb.rasters[id], 0, 0); Rasters.set(l.id, c); }
  }
  const t = target(); const arr = t.into ? scene.layers[t.into].children : scene.root; const roots = [];
  for (const r of cb.roots) { const nl = scene.layers[map[r]]; if (!nl) continue; nl.name = uniqueName(scene, nl.name.replace(/ \d+$/, '')); arr.push(nl.id); roots.push(nl.id); }
  select(roots); commit('Tempel layer'); return true;
}
let nidN = 0;
export function groupSel() { const ids = App.sel.layers.slice(); if (!ids.length) return false; const g = groupLayers(sc(), ids, 'Grup'); if (g) { select(g); commit('Grup'); } return !!g; }
export function ungroupSel() { const l = selLayers()[0]; if (!l || !isContainer(l)) return false; const ids = ungroupLayer(sc(), l.id); select(ids || []); commit('Lepas grup'); return true; }

// ---------- keyframe ----------
/** key semua properti transform layer terpilih (atau bone terpilih) pada frame sekarang */
export function keySelection() {
  const scene = sc(), act = activeAction(), f = App.frame, a = getAnim(); let n = 0;
  if (App.sel.bones.length) {
    const arm = scene.layers[App.sel.layers[0]]; if (arm?.kind === 'armature') for (const b of App.sel.bones) for (const p of ['r', 'x', 'y', 'sx', 'sy']) { const path = `${arm.id}.b.${b}.${p}`; setKey(act, path, f, a[path] ?? (p === 'sx' || p === 'sy' ? 1 : 0)); n++; }
  } else for (const l of selLayers()) for (const p of ['x', 'y', 'rot', 'sx', 'sy', 'opacity']) { const path = `${l.id}.${p}`; setKey(act, path, f, a[path] ?? l[p]); n++; }
  if (n) { invalidate(); commit('Pasang keyframe'); } return n;
}
export function unkeySelection() {
  const act = activeAction(), f = App.frame; let n = 0;
  for (const path in act.tracks) { const owner = path.split('.')[0]; const own = App.sel.layers.includes(owner) || (path.startsWith('cam.') && App.sel.cam); if (own && hasKeyAt(act, path, f)) { if (App.sel.bones.length && path.split('.')[1] === 'b' && !App.sel.bones.includes(path.split('.')[2])) continue; removeKey(act, path, f); n++; } }
  if (n) commit('Hapus keyframe'); return n;
}
export function jumpKey(dir) {
  const act = activeAction(); const ks = allKeyFrames(act); const f = App.frame;
  const t = dir > 0 ? ks.find((k) => k > f) : [...ks].reverse().find((k) => k < f); if (t !== undefined) setFrame(t); return t;
}
export function addMarkerHere() { const act = activeAction(); const m = newMarker(App.frame, `M${act.markers.length + 1}`); act.markers.push(m); commit('Marker'); return m; }

export const fitView = (w, h) => {
  const pw = App.project.settings.width, ph = App.project.settings.height; const z = Math.max(0.02, Math.min((w - 40) / pw, (h - 40) / ph));
  App.view.zoom = z; App.view.panX = (w - pw * z) / 2; App.view.panY = (h - ph * z) / 2; bus.emit('view');
};
export const viewBase = () => [App.view.zoom, 0, 0, App.view.zoom, App.view.panX, App.view.panY];
export const toWorld = (sx, sy) => { const b = viewBase(); return M.pt(M.inv(b), sx, sy); };
export { selectBone };
