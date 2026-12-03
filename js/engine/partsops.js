/**
 * KOPE STUDIO - partsops.js : operasi layer untuk rig MANUAL — gabungkan layer, buat/tetapkan layer "bagian tubuh".
 *
 * Alur kerja yang didukung (tanpa Auto Rig):
 *   1) gambar/impor satu gambar karakter  →  pisahkan bagian (Lasso/Slice/Deteksi bagian = sudah ada)  →  tiap bagian = layer sendiri
 *   2) tetapkan tiap layer ke bagian (Kepala, Mulut, Mata, Badan, Lengan, ...) → otomatis terikat ke bone bernama sama
 *   3) bila perlu, gabungkan kembali beberapa layer menjadi satu (mis. mulut+mata+kepala → "Kepala")
 * Semua fungsi memodifikasi scene aktif; pemanggil yang memanggil commit() agar satu aksi = satu langkah undo.
 */
import { App, sc, layerDrawable } from '../core/app.js';
import { newLayer, isBitmapKind, isContainer } from '../core/model.js';
import { Rasters } from '../core/app.js';
import { makeCanvas } from '../core/util.js';
import { addLayer, removeLayer, moveLayer, makeXform, buildTree, containerArray, layerBounds, worldQuad, uniqueName, armatureOf, subtreeIds } from './layers.js';
import { canvasToImageLayer } from './importers.js';
import { PART_BY_KEY, PART_GROUPS } from './bodyparts.js';

const MAX_SIDE = 8192;
export const isCustomPart = (key) => typeof key === 'string' && key.startsWith('custom:');
export const partName = (key) => (isCustomPart(key) ? key.slice(7) : PART_BY_KEY[key]?.label || key);

/** layer bitmap "daun" dari daftar id (grup/armature diperluas ke anak-anaknya) */
export function leafBitmaps(scene, ids) {
  const out = []; const seen = new Set();
  for (const id of ids) for (const sid of subtreeIds(scene, id)) { const l = scene.layers[sid]; if (l && !isContainer(l) && !seen.has(sid)) { seen.add(sid); out.push(l); } }
  return out;
}

/**
 * Gabungkan layer bitmap menjadi SATU layer gambar (posisi, rotasi, skala, opasitas, blend mode saat ini dipertahankan).
 * Tidak ikut: efek (fx), mask/matte, dan keyframe layer sumber (layer sumber dihapus beserta track-nya).
 * Layer berbobot mesh (hasil Auto Rig / mesh manual) ditolak: gabungkan akan membuang deformasinya.
 * @returns {Promise<{layer, removed:string[], warnings:string[]}>}
 */
export async function mergeLayers(ids, { name = 'Gabungan', partKey = null } = {}) {
  const scene = sc(); const warnings = [];
  const leaves = leafBitmaps(scene, ids);
  if (leaves.length < 2) throw new Error('Pilih minimal 2 layer gambar untuk digabung.');
  for (const l of leaves) {
    if (!isBitmapKind(l)) throw new Error(`Layer "${l.name}" bukan layer gambar/raster, tidak bisa digabung.`);
    if (l.mesh?.v) throw new Error(`Layer "${l.name}" memakai mesh/bobot rig. Hapus mesh-nya dulu agar tidak kehilangan deformasi.`);
    if (!layerDrawable(l)) throw new Error(`Layer "${l.name}" belum punya piksel.`);
  }
  const tree = buildTree(scene); leaves.sort((a, b) => tree.order.indexOf(a.id) - tree.order.indexOf(b.id)); // belakang → depan
  const xf = makeXform(scene); const W = new Map(leaves.map((l) => [l.id, xf.world(l.id)]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of leaves) { if (!l.visible) continue; for (const [x, y] of worldQuad(W.get(l.id), layerBounds(l))) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
  if (!Number.isFinite(x0)) throw new Error('Semua layer terpilih tersembunyi — tidak ada yang bisa digabung.');
  const bx = Math.floor(x0), by = Math.floor(y0); const w = Math.ceil(x1) - bx, h = Math.ceil(y1) - by;
  if (w < 1 || h < 1) throw new Error('Hasil gabungan kosong.');
  if (w > MAX_SIDE || h > MAX_SIDE) throw new Error(`Hasil gabungan terlalu besar (${w}×${h}px, maksimum ${MAX_SIDE}).`);
  const cv = makeCanvas(w, h), g = cv.getContext('2d');
  for (const l of leaves) {
    if (!l.visible) continue; const d = layerDrawable(l); const m = W.get(l.id);
    g.save(); g.setTransform(m[0], m[1], m[2], m[3], m[4] - bx, m[5] - by); g.globalAlpha = Math.max(0, Math.min(1, l.opacity ?? 1)); try { g.globalCompositeOperation = l.blend || 'source-over'; } catch { /* blend tak dikenal */ } g.drawImage(d, 0, 0); g.restore();
    if (l.fx?.length) warnings.push(`Efek pada "${l.name}" tidak ikut digabung.`);
    if (l.mask || l.matte || l.clip) warnings.push(`Mask/clip pada "${l.name}" tidak ikut digabung.`);
    if (scene.actions.some((a) => Object.keys(a.tracks).some((p) => p.split('.')[0] === l.id))) warnings.push(`Keyframe "${l.name}" ikut terhapus.`);
  }
  const top = leaves[leaves.length - 1]; const loc = containerArray(scene, top.id); const topIdx = loc.arr.indexOf(top.id);
  const nl = await canvasToImageLayer(cv, uniqueName(scene, name), bx, by);
  const topBone = top.bone || null; const inArm = loc.cont && scene.layers[loc.cont]?.kind === 'armature';
  addLayer(scene, nl); // di root dulu (koordinat dunia), lalu pindah ke container yang sama dengan layer paling depan — posisi dunia dipertahankan
  if (loc.cont) moveLayer(scene, nl.id, loc.cont, topIdx + 1);
  else { scene.root.splice(scene.root.indexOf(nl.id), 1); scene.root.splice(topIdx + 1, 0, nl.id); }
  if (inArm && topBone) nl.bone = topBone;
  if (partKey) nl.partKey = partKey;
  const removed = leaves.map((l) => l.id); for (const id of removed) if (scene.layers[id]) removeLayer(scene, id);
  return { layer: nl, removed, warnings: [...new Set(warnings)] };
}

const boneByName = (arm, name) => Object.values(arm?.rig?.bones || {}).find((b) => b.name === name) || null;

/** armature tujuan: argumen → armature yang terpilih / leluhur layer terpilih → armature tunggal di scene */
export function targetArmature(scene = sc(), armId = null) {
  if (armId && scene.layers[armId]?.kind === 'armature') return scene.layers[armId];
  for (const id of App.sel.layers) { const l = scene.layers[id]; if (l?.kind === 'armature') return l; const a = l && armatureOf(scene, id); if (a) return a; }
  const arms = Object.values(scene.layers).filter((l) => l.kind === 'armature'); return arms.length === 1 ? arms[0] : null;
}

/** layer yang sudah ditetapkan ke bagian `key` (null bila belum ada) */
export const findPartLayer = (scene, key) => Object.values(scene.layers).find((l) => l.partKey === key) || null;
/** peta key → id layer untuk semua bagian yang sudah ditetapkan */
export function partStatus(scene = sc()) { const o = {}; for (const l of Object.values(scene.layers)) if (l.partKey && !o[l.partKey]) o[l.partKey] = l.id; return o; }

/** indeks sisipan agar urutan z bagian benar (bagian lain/tak dikenal dilewati) */
function insertIndexByZ(scene, arr, z) {
  for (let i = 0; i < arr.length; i++) { const k = scene.layers[arr[i]]?.partKey; const zz = k && PART_BY_KEY[k]?.z; if (zz != null && zz > z) return i; }
  return arr.length;
}

/** ikat layer ke bone (bila di dalam armature, bukan mesh) berdasarkan nama bone standar bagian */
export function bindToPartBone(scene, layer, key) {
  const def = PART_BY_KEY[key]; if (!def || layer.mesh?.v) return null;
  const arm = armatureOf(scene, layer.id); if (!arm) return null; const b = boneByName(arm, def.bone); if (!b) return null; layer.bone = b.id; return b;
}

/** buat layer raster KOSONG untuk sebuah bagian (siap digambar). key = kunci PART_DEFS atau 'custom:<nama>' */
export function createPartLayer(key, { armId = null, width, height } = {}) {
  const scene = sc(); const def = PART_BY_KEY[key]; if (!def && !isCustomPart(key)) throw new Error('Bagian tidak dikenal: ' + key);
  const existing = findPartLayer(scene, key); if (existing) throw new Error(`Bagian "${partName(key)}" sudah punya layer ("${existing.name}").`);
  const pw = width || App.project.settings.width, ph = height || App.project.settings.height;
  const l = newLayer('raster', { name: uniqueName(scene, partName(key)), w: pw, h: ph }); Rasters.ensure(l, pw, ph);
  l.pivot = { x: pw / 2, y: ph / 2 }; l.anchor = { x: pw / 2, y: ph / 2 }; l.x = pw / 2; l.y = ph / 2; l.partKey = key;
  const arm = targetArmature(scene, armId);
  addLayer(scene, l); // root dulu
  if (arm) { const idx = insertIndexByZ(scene, arm.children, def?.z ?? 99); moveLayer(scene, l.id, arm.id, idx); if (def) bindToPartBone(scene, l, key); }
  else if (def) { const idx = insertIndexByZ(scene, scene.root.filter((i) => i !== l.id), def.z); scene.root.splice(scene.root.indexOf(l.id), 1); scene.root.splice(idx, 0, l.id); }
  return l;
}

/** tetapkan layer yang sudah ada ke sebuah bagian (ganti nama + ikat ke bone bila ada armature). Mengosongkan penetapan lama bagian yang sama. */
export function assignPart(layerId, key, { rename = true } = {}) {
  const scene = sc(); const l = scene.layers[layerId]; if (!l) throw new Error('Layer tidak ditemukan.');
  if (isContainer(l)) throw new Error('Pilih layer gambar, bukan grup/armature.');
  if (!PART_BY_KEY[key] && !isCustomPart(key)) throw new Error('Bagian tidak dikenal: ' + key);
  for (const o of Object.values(scene.layers)) if (o.partKey === key && o.id !== layerId) delete o.partKey;
  l.partKey = key; if (rename) l.name = uniqueName(scene, partName(key));
  return { layer: l, bone: bindToPartBone(scene, l, key) };
}
export function unassignPart(layerId) { const l = sc().layers[layerId]; if (l) delete l.partKey; return !!l; }

/** gabungkan semua layer yang sudah ditetapkan pada sebuah grup (Kepala, Badan, ...) */
export async function mergePartGroup(groupKey) {
  const g = PART_GROUPS.find((x) => x.key === groupKey); if (!g) throw new Error('Grup tidak dikenal.');
  const scene = sc(); const ids = g.keys.map((k) => findPartLayer(scene, k)?.id).filter(Boolean);
  if (ids.length < 2) throw new Error(`Grup "${g.label}" baru punya ${ids.length} layer bagian — tetapkan minimal 2 dulu.`);
  return mergeLayers(ids, { name: g.label, partKey: `group:${g.key}` });
}
