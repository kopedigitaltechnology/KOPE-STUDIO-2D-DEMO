/**
 * KOPE STUDIO - app.js
 * State global aplikasi, penyimpanan aset runtime (Assets/Rasters), seleksi, dan sistem undo/redo.
 * Undo/redo: snapshot JSON proyek (ringan) + patch piksel untuk layer raster.
 */
import { bus } from './bus.js';
import { uid, makeCanvas, loadImage } from './util.js';
import { newProject } from './model.js';
import { growTo, refit } from './duration.js';

export const App = {
  project: newProject(),
  sceneId: null,
  sel: { layers: [], bone: null, bones: [], ik: null, ctl: null, cam: false, pin: null, audio: null },
  frame: 0,
  playing: false,
  tool: 'select',
  rigMode: 'pose', // 'setup' | 'pose'
  autokey: false,
  dirty: false,
  projectDbId: null,
  fg: '#3b82f6', bg: '#111827',
  opts: {
    brush: { size: 24, opacity: 1, hardness: 0.7, smoothing: 0.4, pressure: true },
    pencil: { size: 3, opacity: 1, vector: false },
    eraser: { size: 40, hardness: 0.8 },
    fill: { tolerance: 24, contiguous: true, mode: 'solid' },
    shape: { fill: true, stroke: true, strokeW: 4, radius: 0, sides: 5, star: false },
    pen: { fill: false, stroke: true, strokeW: 4 },
    weight: { radius: 40, strength: 0.4, mode: 'add', smooth: false },
    mesh: { density: 36, threshold: 20 },
    text: { size: 72 },
  },
  view: { zoom: 1, panX: 0, panY: 0, grid: false, snap: false, safe: false, cameraView: false, bones: true, mesh: true, weights: false, onion: false, onionBefore: 2, onionAfter: 2, onionKeys: false, guides: true, checker: false },
  clipboard: { layers: null, keys: null },
  selKeys: [], // [{path,f}] keyframe terpilih di timeline
};
App.sceneId = App.project.activeScene;
window.__kope = window.__kope || {};
window.__kope.App = App;

export const sc = () => App.project.scenes.find((s) => s.id === App.sceneId) || App.project.scenes[0];
export const layerOf = (id, scene = sc()) => scene.layers[id];
export const selLayers = () => App.sel.layers.map((id) => sc().layers[id]).filter(Boolean);
export const activeAction = (scene = sc()) => scene.actions.find((a) => a.id === scene.activeAction) || scene.actions[0];
export const fps = () => App.project.settings.fps;

// ---------- Aset runtime ----------
export const Assets = {
  map: new Map(),
  /** tambah blob (gambar/audio) ke proyek, kembalikan id */
  async addBlob(blob, { name = 'aset', type = 'image', id } = {}) {
    id = id || uid('as');
    const meta = { id, name, type, mime: blob.type || '', w: 0, h: 0 };
    const rec = { id, blob };
    if (type === 'image') {
      const d = await Assets.decodeImage(blob);
      rec.bmp = d; meta.w = d.width; meta.h = d.height;
    }
    Assets.map.set(id, rec);
    App.project.assets[id] = meta;
    bus.emit('assets');
    return id;
  },
  async decodeImage(blob) {
    const isSvg = (blob.type || '').includes('svg');
    if (!isSvg && typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(blob); } catch (e) { /* fallback ke <img> */ }
    }
    const url = URL.createObjectURL(blob);
    try { const img = await loadImage(url); if (img.decode) await img.decode().catch(() => {}); if (!img.naturalWidth) { img.width = img.width || 512; img.height = img.height || 512; } return img; }
    finally { setTimeout(() => URL.revokeObjectURL(url), 10000); }
  },
  /** muat aset dari penyimpanan (saat buka proyek) */
  async restore(meta, blob) {
    const rec = { id: meta.id, blob };
    if (meta.type === 'image') rec.bmp = await Assets.decodeImage(blob);
    Assets.map.set(meta.id, rec);
  },
  get: (id) => Assets.map.get(id),
  drawable: (id) => Assets.map.get(id)?.bmp || null,
  remove(id) { Assets.map.delete(id); delete App.project.assets[id]; bus.emit('assets'); },
  clear() { Assets.map.clear(); },
};

export const Rasters = {
  map: new Map(),
  get: (layerId) => Rasters.map.get(layerId) || null,
  ensure(layer, w, h) {
    let c = Rasters.map.get(layer.id);
    if (!c) { c = makeCanvas(w || layer.w || App.project.settings.width, h || layer.h || App.project.settings.height); Rasters.map.set(layer.id, c); layer.w = c.width; layer.h = c.height; }
    return c;
  },
  set(layerId, canvas) { Rasters.map.set(layerId, canvas); },
  clear() { Rasters.map.clear(); },
};

/** drawable untuk sebuah layer bitmap (image/raster); mengikuti varian (lip-sync) */
export function layerDrawable(layer, vi) {
  if (layer.kind === 'raster') return Rasters.get(layer.id);
  if (layer.kind === 'image') {
    const id = layer.variants?.length ? layer.variants[Math.max(0, Math.min(layer.variants.length - 1, Math.round(vi ?? layer.variant ?? 0)))]?.asset : layer.asset;
    return Assets.drawable(id || layer.asset);
  }
  return null;
}

// ---------- Seleksi ----------
export function select(ids, add = false) {
  const s = App.sel;
  ids = ids == null ? [] : Array.isArray(ids) ? ids : [ids];
  if (add) { for (const id of ids) { const i = s.layers.indexOf(id); if (i >= 0) s.layers.splice(i, 1); else s.layers.push(id); } }
  else s.layers = ids.slice();
  s.cam = false;
  if (!add) { s.bone = null; s.bones = []; s.ik = null; s.ctl = null; s.pin = null; }
  bus.emit('selection');
}
export function selectBone(armId, boneId, add = false) {
  const s = App.sel;
  s.layers = [armId]; s.cam = false;
  if (add && boneId) { const i = s.bones.indexOf(boneId); if (i >= 0) s.bones.splice(i, 1); else s.bones.push(boneId); s.bone = s.bones[s.bones.length - 1] || null; }
  else { s.bone = boneId; s.bones = boneId ? [boneId] : []; }
  s.ik = null; s.ctl = null;
  bus.emit('selection');
}
export function selectCamera() { App.sel.layers = []; App.sel.cam = true; App.sel.bone = null; App.sel.bones = []; bus.emit('selection'); }
export const firstSel = () => selLayers()[0] || null;

// ---------- Perubahan + undo/redo ----------
const H = { undo: [], redo: [], last: null, raster: [] };
let touchQueued = false;

/** beri tahu UI + renderer bahwa model berubah (tanpa membuat entri undo) */
export function touch() {
  if (touchQueued) return; touchQueued = true;
  queueMicrotask(() => { touchQueued = false; bus.emit('change'); });
}
/** simpan entri undo bila proyek berubah */
export function commit(label = 'Edit') {
  { const s0 = sc(); if (s0?.auto) refit(s0, App.project.settings.fps, App.frame); } // durasi otomatis mengikuti isi
  const snap = JSON.stringify(App.project);
  if (snap === H.last && !H.raster.length) { touch(); return false; }
  H.undo.push({ label, before: H.last, after: snap, rasters: H.raster });
  H.raster = []; H.last = snap; H.redo.length = 0;
  if (H.undo.length > 120) H.undo.shift();
  App.project.meta.modified = Date.now(); App.dirty = true;
  bus.emit('history'); touch();
  return true;
}
/** jalankan mutasi lalu commit */
export function change(label, fn) { const r = fn(); commit(label); return r; }
export function pushRasterPatch(p) { H.raster.push(p); }
export function resetHistory() { H.undo = []; H.redo = []; H.raster = []; H.last = JSON.stringify(App.project); bus.emit('history'); }
export const canUndo = () => H.undo.length > 0;
export const canRedo = () => H.redo.length > 0;
export const historyLabels = () => ({ undo: H.undo[H.undo.length - 1]?.label, redo: H.redo[H.redo.length - 1]?.label });

function restore(str) {
  App.project = JSON.parse(str);
  if (!App.project.scenes.find((s) => s.id === App.sceneId)) App.sceneId = App.project.activeScene = App.project.scenes[0].id;
  const s = sc();
  App.sel.layers = App.sel.layers.filter((id) => s.layers[id]);
  App.dirty = true;
  bus.emit('project:restored'); bus.emit('selection'); touch();
}
function applyPatch(p, which) {
  const c = Rasters.get(p.layerId); if (!c) return;
  c.getContext('2d').putImageData(which === 'before' ? p.before : p.after, p.x, p.y);
}
export function undo() {
  const e = H.undo.pop(); if (!e) return false;
  for (const p of e.rasters.slice().reverse()) applyPatch(p, 'before');
  H.redo.push(e); H.last = e.before; restore(e.before); bus.emit('history');
  return e.label;
}
export function redo() {
  const e = H.redo.pop(); if (!e) return false;
  for (const p of e.rasters) applyPatch(p, 'after');
  H.undo.push(e); H.last = e.after; restore(e.after); bus.emit('history');
  return e.label;
}

/** ganti proyek aktif sepenuhnya */
export function setProject(p, { keepStores = false } = {}) {
  App.project = p; App.sceneId = p.activeScene || p.scenes[0].id;
  if (!keepStores) { /* store diisi oleh pemanggil */ }
  App.sel = { layers: [], bone: null, bones: [], ik: null, ctl: null, cam: false, pin: null, audio: null };
  App.frame = 0; App.dirty = false; App.selKeys = [];
  resetHistory();
  bus.emit('project:replaced'); bus.emit('selection'); bus.emit('frame', 0); touch();
}
export function setScene(id) {
  if (!App.project.scenes.find((s) => s.id === id)) return;
  App.sceneId = App.project.activeScene = id; App.sel.layers = []; App.sel.bone = null; App.sel.bones = [];
  App.frame = 0; bus.emit('scene'); bus.emit('selection'); bus.emit('frame', 0); touch();
}
export function setFrame(f, { silent = false } = {}) {
  const s = sc(); f = Math.round(f); if (s.auto && f > s.duration - 1 && growTo(s, f, App.project.settings.fps)) { App.dirty = true; bus.emit('duration'); } // durasi otomatis: ujung timeline memanjang sendiri
  f = Math.max(0, Math.min(s.duration - 1, f));
  if (f === App.frame) return;
  App.frame = f; if (!silent) bus.emit('frame', f);
}
export function setTool(t) { App.tool = t; bus.emit('tool', t); }
