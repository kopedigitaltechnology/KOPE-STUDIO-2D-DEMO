/**
 * KOPE STUDIO - project.js : Project manager.
 * IndexedDB (projects, assets, rasters, versions, autosave, library, rigPresets), format .kopeproject (ZIP terstruktur),
 * save/save as/open/autosave/recovery/versioning/backup, import-ekspor karakter (.kopechar).
 */
import { sceneLen } from '../core/duration.js';
import { App, Assets, Rasters, setProject, resetHistory, sc, commit, touch } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newProject, FORMAT_VERSION, newScene, isContainer } from '../core/model.js';
import { uid, clone, canvasToBlob, blobToDataURL, makeCanvas, slug } from '../core/util.js';
import { ZipWriter, readZip } from './zip.js';
import { renderToCanvas } from './render.js';
import { safeJSON, safeMime, safeName } from '../security/sanitize.js';
import { checkProjectShape } from '../security/validate.js';
import { subtreeIds } from './layers.js';

// ---------- IndexedDB ----------
const DB_NAME = 'kopestudio', DB_VER = 1;
let dbp = null;
export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('assets')) d.createObjectStore('assets', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('rasters')) d.createObjectStore('rasters', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('versions')) { const s = d.createObjectStore('versions', { keyPath: 'vid', autoIncrement: true }); s.createIndex('projectId', 'projectId'); }
      if (!d.objectStoreNames.contains('autosave')) d.createObjectStore('autosave', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('library')) d.createObjectStore('library', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('rigPresets')) d.createObjectStore('rigPresets', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (store, mode, fn) => {
  const db = await openDB();
  return new Promise((res, rej) => { const t = db.transaction(store, mode); const s = t.objectStore(store); let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
};
export const DB = {
  get: (s, k) => tx(s, 'readonly', (st) => st.get(k)),
  put: (s, v) => tx(s, 'readwrite', (st) => st.put(v)),
  del: (s, k) => tx(s, 'readwrite', (st) => st.delete(k)),
  all: (s) => tx(s, 'readonly', (st) => st.getAll()),
  async delPrefix(s, prefix) { const db = await openDB(); return new Promise((res, rej) => { const t = db.transaction(s, 'readwrite'); const st = t.objectStore(s); const rq = st.openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { if (String(c.key).startsWith(prefix)) c.delete(); c.continue(); } }; t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); },
  async byIndex(s, idx, val) { const db = await openDB(); return new Promise((res, rej) => { const rq = db.transaction(s).objectStore(s).index(idx).getAll(val); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }); },
};

// ---------- (de)serialisasi ----------
export function migrate(p) {
  p.settings = Object.assign({ width: 1280, height: 720, fps: 24 }, p.settings || {});
  p.assets = p.assets || {}; p.meta = p.meta || { name: 'Proyek', created: Date.now(), modified: Date.now() };
  if (!p.id) p.id = uid('prj');
  for (const s of p.scenes) {
    const base = newScene({ width: p.settings.width, height: p.settings.height, duration: s.duration || 120 });
    for (const k of Object.keys(base)) if (s[k] === undefined) s[k] = base[k];
    s.camera = Object.assign(base.camera, s.camera);
    for (const l of Object.values(s.layers)) { l.fx = l.fx || []; l.pivot = l.pivot || { x: 0, y: 0 }; l.anchor = l.anchor || { x: 0, y: 0 }; if (l.kind === 'armature' && !l.rig) l.rig = { bones: {}, order: [], iks: [], controllers: [] }; }
  }
  p.activeScene = p.scenes.find((s) => s.id === p.activeScene) ? p.activeScene : p.scenes[0].id;
  return p;
}
const rasterLayers = (p) => p.scenes.flatMap((s) => Object.values(s.layers).filter((l) => l.kind === 'raster'));
async function rasterBlob(layerId) { const c = Rasters.get(layerId); return c ? canvasToBlob(c, 'image/png') : null; }

async function thumbOf(project) {
  try { const sc0 = project.scenes.find((s) => s.id === project.activeScene) || project.scenes[0]; const w = 192, h = Math.round((192 * project.settings.height) / project.settings.width); const c = renderToCanvas(project, sc0, 0, { width: w, height: h, cameraView: true }); return await blobToDataURL(await canvasToBlob(c, 'image/jpeg', 0.7)); } catch { return null; }
}

const persisted = new Set();
/** tulis-lewat aset baru ke IndexedDB */
async function persistAssets() {
  const pid = App.project.id;
  for (const [id, rec] of Assets.map) { const k = pid + '/' + id; if (persisted.has(k) || !App.project.assets[id]) continue; try { await DB.put('assets', { key: k, projectId: pid, meta: App.project.assets[id], blob: rec.blob }); persisted.add(k); } catch (e) { console.warn('persist aset gagal', e); } }
}
bus.on('assets', () => { persistAssets().catch(() => {}); });

async function writeRasters(storeName, prefix) {
  for (const l of rasterLayers(App.project)) { const b = await rasterBlob(l.id); if (b) await DB.put(storeName, { key: prefix + l.id, blob: b }); }
}

/** ringkasan kecil untuk kartu projek di Beranda (agar daftar tidak perlu memuat JSON besar) */
export const infoOf = (p) => ({ w: p.settings.width, h: p.settings.height, fps: p.settings.fps, scenes: p.scenes.length, sec: Math.round(p.scenes.reduce((n, s) => n + sceneLen(s), 0) / Math.max(1, p.settings.fps)) });
const verAt = new Map(); // projectId -> waktu versi terakhir (autosave senyap hanya menambah versi tiap ≥10 menit)
export async function saveProject({ asNew = false, label = '', silent = false } = {}) {
  const p = App.project;
  if (asNew) { const oldId = p.id; p.id = uid('prj'); persisted.clear(); App.projectDbId = null; bus.emit('project:idchanged', oldId); }
  p.meta.modified = Date.now();
  await persistAssets();
  await writeRasters('rasters', p.id + '/');
  const json = JSON.stringify(p);
  await DB.put('projects', { id: p.id, name: p.meta.name, modified: p.meta.modified, thumb: await thumbOf(p), info: infoOf(p), json });
  // versi (maks 25); autosave senyap tidak menumpuk versi
  if (!silent || Date.now() - (verAt.get(p.id) || 0) > 600000) {
    const vers = await DB.byIndex('versions', 'projectId', p.id);
    await DB.put('versions', { projectId: p.id, time: Date.now(), label: label || (silent ? 'Autosimpan' : asNew ? 'Simpan sebagai' : 'Simpan'), json }); verAt.set(p.id, Date.now());
    vers.sort((a, b) => a.vid - b.vid); while (vers.length > 24) await DB.del('versions', vers.shift().vid);
  }
  App.projectDbId = p.id; App.dirty = false; await DB.del('autosave', 'current').catch(() => {}); bus.emit(silent ? 'autosaved' : 'saved');
  return p.id;
}
/** proyek aktif sudah punya baris di daftar projek (IndexedDB)? */
export const isListed = () => !!App.projectDbId && App.projectDbId === App.project.id;
/** buat projek baru dari spesifikasi Beranda LANGSUNG tersimpan: muncul di daftar Beranda sesuai namanya, bahkan bila pengguna langsung keluar */
export async function createProject(spec) {
  newProjectFresh(spec); await saveProject({ label: 'Dibuat' }); return App.project.id;
}
/** simpan senyap bila ada perubahan (dipanggil saat keluar ke Beranda / sembunyi tab). true bila ada yang disimpan */
export async function flushProject() {
  if (!App.dirty || !isListed()) return false; await saveProject({ silent: true }); return true;
}
/** ganti nama projek di daftar (juga nama di dalam JSON) */
export async function renameProject(id, name) {
  const nm = String(name || '').trim().slice(0, 80); if (!nm) return false;
  if (App.project.id === id) { App.project.meta.name = nm; if (isListed()) { await saveProject({ silent: true }); bus.emit('change'); return true; } }
  const rec = await DB.get('projects', id); if (!rec) return false;
  const j = JSON.parse(rec.json); j.meta = { ...(j.meta || {}), name: nm }; await DB.put('projects', { ...rec, name: nm, json: JSON.stringify(j) }); return true;
}
/** salin semua baris suatu store yang kuncinya berawalan `from` menjadi awalan `to` */
async function copyPrefix(store, from, to) {
  const db = await openDB(); const rows = await new Promise((res, rej) => { const out = []; const rq = db.transaction(store).objectStore(store).openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { if (String(c.key).startsWith(from)) out.push(c.value); c.continue(); } else res(out); }; rq.onerror = () => rej(rq.error); });
  for (const v of rows) await DB.put(store, { ...v, key: to + String(v.key).slice(from.length), ...(v.projectId ? { projectId: to.split('/')[0] } : {}) });
  return rows.length;
}
/** gandakan projek di daftar (aset & raster ikut disalin) */
export async function duplicateProject(id) {
  const rec = await DB.get('projects', id); if (!rec) return null;
  const nid = uid('prj'); const j = JSON.parse(rec.json); j.id = nid; j.meta = { ...(j.meta || {}), name: (rec.name + ' (salinan)').slice(0, 80), modified: Date.now() };
  await copyPrefix('assets', id + '/', nid + '/'); await copyPrefix('rasters', id + '/', nid + '/');
  await DB.put('projects', { id: nid, name: j.meta.name, modified: j.meta.modified, thumb: rec.thumb, info: rec.info, json: JSON.stringify(j) }); return nid;
}
export const listProjects = async () => (await DB.all('projects')).sort((a, b) => b.modified - a.modified);
/** daftar ringan untuk Beranda: tanpa JSON proyek (bisa berukuran MB). Catatan lama tanpa `info` dihitung dari JSON-nya sekali. */
export async function listProjectsLite() {
  const db = await openDB();
  const rows = await new Promise((res, rej) => { const out = []; const rq = db.transaction('projects').objectStore('projects').openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { const v = c.value; let info = v.info; if (!info) { try { info = infoOf(JSON.parse(v.json)); } catch { info = null; } } out.push({ id: v.id, name: v.name, modified: v.modified, thumb: v.thumb, info }); c.continue(); } else res(out); }; rq.onerror = () => rej(rq.error); });
  return rows.sort((a, b) => b.modified - a.modified);
}
export async function deleteProject(id) { if (App.projectDbId === id) App.projectDbId = null; /* projek yang sedang terbuka dihapus → jangan disimpan ulang oleh autosave */ await DB.del('projects', id); await DB.delPrefix('assets', id + '/'); await DB.delPrefix('rasters', id + '/'); for (const v of await DB.byIndex('versions', 'projectId', id)) await DB.del('versions', v.vid); }
export const listVersions = async (pid) => (await DB.byIndex('versions', 'projectId', pid)).sort((a, b) => b.vid - a.vid);

/** muat proyek dari JSON + sumber aset/raster */
async function loadInto(json, getAsset, getRaster) {
  const p = migrate(JSON.parse(json));
  Assets.clear(); Rasters.clear(); persisted.clear();
  for (const id in p.assets) { const blob = await getAsset(id); if (blob) { await Assets.restore(p.assets[id], blob); persisted.add(p.id + '/' + id); } }
  for (const l of rasterLayers(p)) {
    const blob = await getRaster(l.id); const c = makeCanvas(l.w || p.settings.width, l.h || p.settings.height);
    if (blob) { const bmp = await Assets.decodeImage(blob); c.getContext('2d').drawImage(bmp, 0, 0); } Rasters.set(l.id, c);
  }
  setProject(p); App.projectDbId = p.id;
  return p;
}
export async function openProject(id) {
  const rec = await DB.get('projects', id); if (!rec) throw new Error('Proyek tidak ditemukan');
  return loadInto(rec.json, async (aid) => (await DB.get('assets', id + '/' + aid))?.blob, async (lid) => (await DB.get('rasters', id + '/' + lid))?.blob);
}
export async function restoreVersion(vid) {
  const v = await DB.get('versions', vid); if (!v) return null; const pid = v.projectId;
  return loadInto(v.json, async (aid) => (await DB.get('assets', pid + '/' + aid))?.blob, async (lid) => (await DB.get('rasters', pid + '/' + lid))?.blob);
}
export function newProjectFresh(opts) {
  Assets.clear(); Rasters.clear(); persisted.clear(); setProject(newProject(opts)); App.projectDbId = null;
}
/** pakai objek proyek siap-pakai (mis. proyek tutorial bawaan) sebagai proyek aktif; belum tersimpan di IndexedDB sampai pengguna menyimpan */
export function openBuiltProject(p) { Assets.clear(); Rasters.clear(); persisted.clear(); setProject(p); App.projectDbId = null; }

// ---------- autosave & pemulihan ----------
let asTimer = null;
export async function autosaveNow() {
  if (!App.dirty) return false;
  if (isListed()) { await saveProject({ silent: true }); return true; } // projek sudah di daftar → langsung disimpan di sana (tanpa salinan autosave terpisah)
  const p = App.project; await persistAssets(); await writeRasters('autosave', 'r/'); // raster ke 'autosave' dgn prefix r/
  await DB.put('autosave', { key: 'current', projectId: p.id, name: p.meta.name, time: Date.now(), json: JSON.stringify(p) });
  bus.emit('autosaved'); return true;
}
export function startAutosave(ms = 20000) { clearInterval(asTimer); asTimer = setInterval(() => { autosaveNow().catch((e) => console.warn('autosave', e)); }, ms); }
export async function checkRecovery() {
  const rec = await DB.get('autosave', 'current').catch(() => null); if (!rec) return null;
  const saved = await DB.get('projects', rec.projectId).catch(() => null);
  return !saved || rec.time > saved.modified ? rec : null;
}
export async function recoverAutosave() {
  const rec = await DB.get('autosave', 'current'); if (!rec) return null; const pid = rec.projectId;
  const p = await loadInto(rec.json, async (aid) => (await DB.get('assets', pid + '/' + aid))?.blob, async (lid) => (await DB.get('autosave', 'r/' + lid))?.blob || (await DB.get('rasters', pid + '/' + lid))?.blob);
  App.dirty = true; return p;
}
export const discardAutosave = () => DB.del('autosave', 'current');

// ---------- format berkas .kopeproject ----------
export async function exportProjectBlob() {
  const p = App.project; const z = new ZipWriter();
  await z.add('meta.json', JSON.stringify({ format: 'kopeproject', version: FORMAT_VERSION, app: 'FIHERA STUDIO', exported: Date.now() }));
  await z.add('project.json', JSON.stringify(p));
  for (const id in p.assets) { const rec = Assets.get(id); if (rec) await z.add(`assets/${id}`, rec.blob); }
  for (const l of rasterLayers(p)) { const b = await rasterBlob(l.id); if (b) await z.add(`rasters/${l.id}.png`, b); }
  return z.blob();
}
export async function importProjectFile(file) {
  const z = await readZip(file); const pj = z.get('project.json'); if (!pj) throw new Error('project.json tidak ditemukan di dalam berkas');
  const meta = safeJSON(await pj.text()); checkProjectShape(meta); const json = JSON.stringify(meta); // JSON dari luar: kunci pencemar-prototipe dibuang, struktur diperiksa
  const p = await loadInto(json, async (id) => { const e = z.get('assets/' + id); return e ? new Blob([await e.read()], { type: safeMime(meta.assets?.[id]?.mime) }) : null; }, async (id) => { const e = z.get(`rasters/${id}.png`); return e ? new Blob([await e.read()], { type: 'image/png' }) : null; });
  p.id = uid('prj'); App.project.id = p.id; await persistAssets(); App.dirty = true; await saveProject({ label: 'Impor' }); return p;
}

// ---------- karakter (.kopechar) ----------
export async function exportCharacterBlob(scene, ids) {
  const all = new Set(); for (const id of ids) for (const s of subtreeIds(scene, id)) all.add(s);
  const layers = {}; for (const id of all) layers[id] = scene.layers[id];
  const act = scene.actions.find((a) => a.id === scene.activeAction) || scene.actions[0]; const tracks = {};
  for (const path in act.tracks) if (all.has(path.split('.')[0])) tracks[path] = act.tracks[path];
  const assets = {}; for (const id of all) { const l = scene.layers[id]; for (const a of [l.asset, ...(l.variants || []).map((v) => v.asset)]) if (a && App.project.assets[a]) assets[a] = App.project.assets[a]; }
  const z = new ZipWriter();
  await z.add('character.json', JSON.stringify({ format: 'kopechar', version: FORMAT_VERSION, roots: ids, layers, tracks, assets, fps: App.project.settings.fps }));
  for (const id in assets) await z.add(`assets/${id}`, Assets.get(id).blob);
  for (const id of all) if (scene.layers[id].kind === 'raster') { const b = await rasterBlob(id); if (b) await z.add(`rasters/${id}.png`, b); }
  return z.blob();
}
/** impor karakter / layer dari .kopechar atau .kopeproject ke scene aktif; id di-remap */
export async function importCharacterFile(file) {
  const z = await readZip(file); let data, from = 'char';
  if (z.has('character.json')) data = safeJSON(await z.get('character.json').text());
  else if (z.has('project.json')) { const pr = safeJSON(await z.get('project.json').text()); checkProjectShape(pr); const s = pr.scenes[0]; const act = s.actions.find((a) => a.id === s.activeAction) || s.actions[0]; data = { roots: s.root, layers: s.layers, tracks: act.tracks, assets: pr.assets }; from = 'project'; }
  else throw new Error('Berkas bukan .kopechar / .kopeproject');
  const scene = sc(); const idMap = {}, assetMap = {};
  for (const aid in data.assets) { const e = z.get('assets/' + aid); if (!e) continue; const meta = data.assets[aid]; assetMap[aid] = await Assets.addBlob(new Blob([await e.read()], { type: safeMime(meta.mime) }), { name: safeName(meta.name), type: meta.type }); }
  for (const id in data.layers) idMap[id] = uid('l');
  const layers = clone(data.layers);
  for (const id in layers) {
    const l = layers[id]; l.id = idMap[id]; if (l.asset) l.asset = assetMap[l.asset] || l.asset; for (const v of l.variants || []) v.asset = assetMap[v.asset] || v.asset;
    if (l.children) l.children = l.children.map((c) => idMap[c]).filter(Boolean); if (l.parent) l.parent = idMap[l.parent] || null; if (l.matte) l.matte.layer = idMap[l.matte.layer] || null; for (const s of l.shapes || []) s.id = uid('sh');
    for (const f of l.fx || []) { const old = f.id; f.id = uid('fx'); l._fxmap = l._fxmap || {}; l._fxmap[old] = f.id; }
  }
  for (const id in layers) { const l = layers[id]; if (l.kind === 'raster') { const e = z.get(`rasters/${id}.png`); const c = makeCanvas(l.w, l.h); if (e) c.getContext('2d').drawImage(await Assets.decodeImage(new Blob([await e.read()], { type: 'image/png' })), 0, 0); Rasters.set(l.id, c); } }
  const roots = (data.roots || []).map((r) => idMap[r]).filter(Boolean);
  for (const id in layers) { const l = layers[id]; scene.layers[l.id] = l; }
  for (const r of roots) scene.root.push(r);
  const act = scene.actions.find((a) => a.id === scene.activeAction) || scene.actions[0];
  for (const path in data.tracks || {}) { const parts = path.split('.'); const nid = idMap[parts[0]]; if (!nid) continue; parts[0] = nid; if (parts[1] === 'fx') { const fm = layers[nid]._fxmap; if (fm?.[parts[2]]) parts[2] = fm[parts[2]]; } act.tracks[parts.join('.')] = clone(data.tracks[path]); }
  for (const id in layers) delete layers[id]._fxmap;
  commit('Impor karakter'); touch();
  return roots;
}

// ---------- pustaka aset global & preset rig ----------
export async function saveToLibrary(assetId) {
  const rec = Assets.get(assetId), meta = App.project.assets[assetId]; if (!rec) return null;
  await DB.put('library', { id: uid('lib'), name: meta.name, type: meta.type, mime: meta.mime, w: meta.w, h: meta.h, blob: rec.blob, time: Date.now() }); bus.emit('library');
}
export const listLibrary = async () => (await DB.all('library')).sort((a, b) => b.time - a.time);
export const deleteLibrary = (id) => DB.del('library', id).then(() => bus.emit('library'));
export async function addFromLibrary(id) { const r = await DB.get('library', id); if (!r) return null; return Assets.addBlob(r.blob, { name: r.name, type: r.type }); }
export const saveRigPreset = (name, rig) => DB.put('rigPresets', { id: uid('rp'), name, rig: clone(rig), time: Date.now() });
export const listRigPresets = async () => (await DB.all('rigPresets')).sort((a, b) => b.time - a.time);
export const deleteRigPreset = (id) => DB.del('rigPresets', id);
