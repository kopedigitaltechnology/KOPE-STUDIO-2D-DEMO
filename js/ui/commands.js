/** KOPE STUDIO - commands.js : registri perintah, menu bar, pintasan keyboard, menu konteks, layar penuh. */
import { h, download, pickFiles, uid } from '../core/util.js';
import { App, sc, activeAction, commit, touch, select, selLayers, undo, redo, canUndo, canRedo, setFrame, setTool, historyLabels, Rasters } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newLayer, isContainer, isBitmapKind } from '../core/model.js';
import { addLayer, nudgeLayer, moveLayer, containerArray, uniqueName, makeXform } from '../engine/layers.js';
import { Selection, clearSelection, selectionPath, RasterSession, eraseSelection } from '../engine/drawing.js';
import { saveProject, exportProjectBlob, importProjectFile, exportCharacterBlob, importCharacterFile, checkRecovery, recoverAutosave, discardAutosave } from '../engine/project.js';
import { importImages, importPSD, importSVG, importAudio } from '../engine/importers.js';
import { AudioEngine } from '../engine/audio.js';
import { Tools, fit, zoomTo, zoomBy, pickLayer } from './viewport.js';
import { deleteSelected, dupSelected, copySelected, pasteLayers, groupSel, ungroupSel, keySelection, unkeySelection, jumpKey, addMarkerHere, addNew, newRasterLayer, newVectorLayer, newTextLayer, invalidate } from './edit.js';
import { toast, alertBox, promptBox, contextMenu, confirmBox, dialog } from './widgets.js';
import { diagnosticsText } from '../core/diagnostics.js';
import { wipeLocalData } from '../security/privacy.js';
import { importPictureDialog } from './import_dialog.js';
import { newProjectDialog, openProjectDialog, versionsDialog, settingsDialog, exportDialog, partsDialog, shortcutsDialog, aboutDialog } from './dialogs.js';
import { applyWorkspace, WORKSPACES, showPanel, toggleDock, resetLayout, PANELS, layout, moveTab } from './dock.js';
import { play, stop, toggle, seek, range } from './playback.js';
import { selectionToLayer, rasterize, trimLayer } from './tools_basic.js';
import { deleteSelectedBones, setMode, curArm } from './tools_rig.js';
import { mergeLayers } from '../engine/partsops.js';
import { ensureLogin } from './login.js';
import { Orient } from './orient.js';
import { Auth } from './session.js';

export const CMD = {};
const def = (id, label, run, o = {}) => { CMD[id] = { id, label, run, ...o }; };
const GUEST_OK = /^(help|view)\./; // perintah yang boleh dijalankan tanpa login (bantuan, tampilan)
export const run = (id, ...a) => { const c = CMD[id]; if (!c) return;
  if (!GUEST_OK.test(id) && !Auth.isLoggedIn()) { ensureLogin().then((u) => { if (u) run(id, ...a); }); return; } // tamu: login dulu (MODE DEMO), lalu perintah dijalankan
  try { const r = c.run(...a); if (r && r.catch) r.catch((e) => { console.error(id, e); toast(`${c.label}: ${e.message}`, 'err'); }); return r; } catch (e) { console.error(id, e); toast(`${c.label}: ${e.message}`, 'err'); } };
const busy = async (msg, fn) => { toast(msg); try { return await fn(); } catch (e) { console.error(e); alertBox(e.message, 'Gagal'); } };

// ---------- file ----------
def('file.new', 'Proyek baru…', () => newProjectDialog(), { key: 'Alt+N' });
def('file.open', 'Buka proyek…', () => openProjectDialog(), { key: 'Ctrl+O' });
def('file.save', 'Simpan', async () => { await saveProject(); toast('Tersimpan di perangkat (IndexedDB)'); }, { key: 'Ctrl+S' });
def('file.saveAs', 'Simpan sebagai…', async () => { const n = await promptBox('Simpan sebagai', App.project.meta.name, 'Nama proyek:'); if (n == null) return; App.project.meta.name = n || App.project.meta.name; await saveProject({ asNew: true }); toast('Tersimpan sebagai salinan baru'); });
def('file.versions', 'Riwayat versi…', () => versionsDialog());
def('file.settings', 'Pengaturan proyek…', () => settingsDialog());
def('file.exportProject', 'Unduh berkas proyek (.kopeproject)', async () => { const b = await exportProjectBlob(); download(b, `${App.project.meta.name.replace(/[^\w-]+/g, '_')}.kopeproject`); toast('Berkas proyek diunduh'); });
def('file.importProject', 'Impor berkas proyek (.kopeproject)…', async () => { const f = await pickFiles('.kopeproject,.zip', false); if (f[0]) { await importProjectFile(f[0]); toast('Proyek diimpor'); } });
def('file.exportChar', 'Ekspor karakter terpilih (.kopechar)…', async () => { if (!App.sel.layers.length) return toast('Pilih layer/grup karakter dulu'); const b = await exportCharacterBlob(sc(), App.sel.layers.slice()); download(b, `${(selLayers()[0]?.name || 'karakter').replace(/[^\w-]+/g, '_')}.kopechar`); });
def('file.importChar', 'Impor karakter (.kopechar)…', async () => { const f = await pickFiles('.kopechar,.kopeproject,.zip', false); if (f[0]) { const r = await importCharacterFile(f[0]); select(r); toast('Karakter diimpor'); } });
def('file.importImages', 'Impor gambar (PNG/JPG/WebP)…', async () => { const f = await pickFiles('image/png,image/jpeg,image/webp,image/gif,image/bmp'); if (!f.length) return; const r = await busy('Mengimpor gambar…', () => importImages(f, { group: f.length > 1 })); if (r) { select(r.ids); toast(`${r.ids.length} layer gambar dibuat`); } });
def('file.importPicture', 'Impor gambar… (unggah / aset proyek / tempel)', () => { importPictureDialog(); });
def('file.importPSD', 'Impor PSD…', async () => { const f = await pickFiles('.psd', false); if (!f[0]) return; const r = await busy('Membaca PSD…', () => importPSD(f[0])); if (r) { select(r.group); toast(`PSD diimpor (${r.count} layer)`); } });
def('file.importSVG', 'Impor SVG…', async () => { const f = await pickFiles('.svg,image/svg+xml', false); if (!f[0]) return; const r = await busy('Membaca SVG…', () => importSVG(f[0])); if (r) { select(r.ids || r.group || []); toast('SVG diimpor'); } });
def('file.importAudio', 'Impor audio (WAV/MP3)…', async () => { const f = await pickFiles('audio/*,.wav,.mp3,.ogg,.m4a', false); if (!f[0]) return; await busy('Mendekode audio…', () => importAudio(f[0])); showPanel('audio'); toast('Audio ditambahkan di frame ' + App.frame); });
def('file.export', 'Ekspor media…', () => exportDialog(), { key: 'Ctrl+E' });
def('file.recover', 'Pulihkan autosave', async () => { const r = await checkRecovery(); if (!r) return toast('Tidak ada autosave untuk dipulihkan'); await recoverAutosave(); toast('Autosave dipulihkan'); });

// ---------- edit ----------
def('edit.undo', 'Urungkan', () => { const l = undo(); if (l) toast('Urungkan: ' + l); }, { key: 'Ctrl+Z', enabled: canUndo });
def('edit.redo', 'Ulangi', () => { const l = redo(); if (l) toast('Ulangi: ' + l); }, { key: 'Ctrl+Y', enabled: canRedo });
def('edit.copy', 'Salin', () => { if (Selection.kind && ['marquee', 'lasso'].includes(App.tool)) return selectionToLayer({ cut: false }); if (copySelected()) toast('Layer disalin'); }, { key: 'Ctrl+C' });
def('edit.cut', 'Potong', async () => { if (Selection.kind && ['marquee', 'lasso'].includes(App.tool)) return selectionToLayer({ cut: true }); if (copySelected()) deleteSelected(); }, { key: 'Ctrl+X' });
def('edit.paste', 'Tempel', () => pasteLayers(), { key: 'Ctrl+V' });
def('edit.duplicate', 'Duplikat', () => dupSelected(), { key: 'Ctrl+D' });
def('edit.delete', 'Hapus', () => {
  if (Selection.kind && Selection.layerId && ['marquee', 'lasso'].includes(App.tool)) { const l = sc().layers[Selection.layerId]; if (l && isBitmapKind(l)) { if (l.kind !== 'raster') rasterize(l); const s = new RasterSession(l); eraseSelection(s); s.finish(); commit('Hapus isi seleksi'); return; } }
  if (App.sel.bones.length && ['bone', 'pose', 'weight', 'ik'].includes(App.tool)) return deleteSelectedBones();
  return deleteSelected();
}, { key: 'Delete' });
def('edit.selectAll', 'Pilih semua', () => select(sc().root.slice()), { key: 'Ctrl+A' });
def('edit.deselect', 'Batalkan pilihan', () => { clearSelection(); select([]); }, { key: 'Esc' });
def('edit.group', 'Kelompokkan', () => groupSel(), { key: 'Ctrl+G' });
def('edit.ungroup', 'Lepas grup', () => ungroupSel(), { key: 'Ctrl+Shift+G' });

// ---------- layer ----------
const mkLayer = (kind, name, o = {}) => () => { const scene = sc(), pw = App.project.settings.width, ph = App.project.settings.height; const l = newLayer(kind, { name: uniqueName(scene, name), x: kind === 'vector' ? 0 : pw / 2, y: kind === 'vector' ? 0 : ph / 2, ...o }); addNew(l, 'Layer baru: ' + name); };
def('layer.raster', 'Layer raster', () => addNew(newRasterLayer(), 'Layer raster'));
def('layer.vector', 'Layer vektor', () => addNew(newVectorLayer(), 'Layer vektor'));
def('layer.text', 'Layer teks', () => addNew(newTextLayer(), 'Teks'));
def('layer.group', 'Grup kosong', mkLayer('group', 'Grup'));
def('layer.armature', 'Armature (rig)', () => mkLayer('armature', 'Armature', { y: Math.round(App.project.settings.height * 0.55) })());
def('layer.adjustment', 'Adjustment layer', mkLayer('adjustment', 'Adjustment', { x: 0, y: 0 }));
def('layer.particles', 'Emitter partikel', mkLayer('particles', 'Partikel'));
def('layer.null', 'Null / kontroler', mkLayer('null', 'Null'));
const reorder = (dir) => () => { const s = sc(); for (const id of App.sel.layers) nudgeLayer(s, id, dir); commit('Ubah urutan'); };
def('layer.up', 'Naikkan urutan', reorder(1), { key: 'Ctrl+]' }); def('layer.down', 'Turunkan urutan', reorder(-1), { key: 'Ctrl+[' });
def('layer.top', 'Ke paling atas', () => { const s = sc(); for (const id of App.sel.layers) { const c = containerArray(s, id); if (c) moveLayer(s, id, c.cont, c.arr.length); } commit('Ke atas'); });
def('layer.bottom', 'Ke paling bawah', () => { const s = sc(); for (const id of App.sel.layers) { const c = containerArray(s, id); if (c) moveLayer(s, id, c.cont, 0); } commit('Ke bawah'); });
def('layer.rasterize', 'Ubah gambar menjadi raster', () => { const l = selLayers().filter((x) => x.kind === 'image'); if (!l.length) return toast('Pilih layer gambar'); l.forEach(rasterize); commit('Ke raster'); toast('Layer diubah menjadi raster (bisa digambar/dihapus)'); });
def('layer.parts', 'Deteksi bagian otomatis…', () => partsDialog());
def('layer.merge', 'Gabungkan layer terpilih', async () => {
  if (App.sel.layers.length < 2) return toast('Pilih minimal 2 layer gambar (Ctrl/Shift + klik di panel Layer)');
  const r = await mergeLayers(App.sel.layers.slice(), { name: 'Gabungan' }); select(r.layer.id); commit('Gabungkan layer');
  toast(`${r.removed.length} layer digabung → "${r.layer.name}"` + (r.warnings.length ? ' • ' + r.warnings[0] : ''));
}, { key: 'Ctrl+Shift+M' });
def('layer.partsPanel', 'Panel Bagian (rig manual)…', () => showPanel('parts'));
def('layer.trim', 'Pangkas area transparan', () => trimLayer());
def('layer.visibility', 'Tampil/sembunyi', () => { for (const l of selLayers()) l.visible = !l.visible; commit('Visibilitas'); }, { key: 'Ctrl+H' });
def('layer.lock', 'Kunci/buka kunci', () => { for (const l of selLayers()) l.locked = !l.locked; commit('Kunci layer'); }, { key: 'Ctrl+L' });

// ---------- tampilan ----------
const tg = (k, label, key) => def('view.' + k, label, () => { App.view[k] = !App.view[k]; bus.emit('view'); }, { key, checked: () => App.view[k] });
tg('grid', 'Grid', "Ctrl+'"); tg('snap', 'Snap ke grid', ''); tg('safe', 'Safe area', ''); tg('onion', 'Onion skin', 'O'); tg('cameraView', 'Tampilan kamera (hasil akhir)', ''); tg('bones', 'Tampilkan bone', ''); tg('mesh', 'Tampilkan mesh', ''); tg('onionKeys', 'Onion pada keyframe saja', '');
def('view.fit', 'Pas ke layar', () => fit(), { key: 'Home' }); def('view.100', 'Zoom 100%', () => zoomTo(1), { key: '1' }); def('view.in', 'Perbesar', () => zoomBy(1.25), { key: '=' }); def('view.out', 'Perkecil', () => zoomBy(0.8), { key: '-' });
def('view.fullscreen', 'Layar penuh', () => toggleFullscreen(), { key: 'F' });
def('view.resetLayout', 'Reset tata letak panel', () => resetLayout());
def('view.toggleLeft', 'Dock kiri', () => toggleDock('left')); def('view.toggleRight', 'Dock kanan', () => toggleDock('right')); def('view.toggleBottom', 'Dock bawah', () => toggleDock('bottom'));

// ---------- animasi ----------
def('anim.play', 'Putar / jeda', () => toggle(), { key: 'Space' });
def('anim.stop', 'Berhenti & ke awal', () => { stop(); setFrame(range()[0]); });
def('anim.key', 'Tambah keyframe', () => { const n = keySelection(); if (!n) toast('Pilih layer / bone / kamera dulu'); }, { key: 'I' });
def('anim.unkey', 'Hapus keyframe di frame ini', () => unkeySelection(), { key: 'Alt+I' });
def('anim.autokey', 'Auto-key', () => { App.autokey = !App.autokey; bus.emit('autokey'); bus.emit('mode'); toast('Auto-key ' + (App.autokey ? 'aktif' : 'mati')); }, { key: 'K', checked: () => App.autokey });
def('anim.next', 'Frame berikut', () => seek(App.frame + 1), { key: 'ArrowRight' }); def('anim.prev', 'Frame sebelum', () => seek(App.frame - 1), { key: 'ArrowLeft' });
def('anim.next10', '+10 frame', () => seek(App.frame + 10), { key: 'Shift+ArrowRight' }); def('anim.prev10', '-10 frame', () => seek(App.frame - 10), { key: 'Shift+ArrowLeft' });
def('anim.nextKey', 'Keyframe berikut', () => jumpKey(1), { key: '.' }); def('anim.prevKey', 'Keyframe sebelum', () => jumpKey(-1), { key: ',' });
def('anim.first', 'Ke frame awal', () => seek(range()[0]), { key: 'Shift+Home' }); def('anim.last', 'Ke frame akhir', () => seek(range()[1]), { key: 'Shift+End' });
def('anim.marker', 'Tambah marker', () => { addMarkerHere(); toast('Marker ditambahkan'); }, { key: 'M' });
def('anim.loop', 'Ulangi pemutaran', () => { App.loopPlay = !App.loopPlay; bus.emit('play', App.playing); }, { checked: () => App.loopPlay });
def('anim.setup', 'Mode Setup (edit bentuk dasar)', () => setMode('setup'), { checked: () => App.rigMode === 'setup' });
def('anim.pose', 'Mode Animasi (pose & keyframe)', () => setMode('pose'), { checked: () => App.rigMode !== 'setup' });
def('anim.toggleMode', 'Ganti Setup/Animasi', () => setMode(App.rigMode === 'setup' ? 'pose' : 'setup'), { key: 'Tab' });

// ---------- bantuan ----------
export const SHORTCUTS = [
  ['Umum', [['Ctrl+Z / Ctrl+Y', 'Urungkan / ulangi'], ['Ctrl+S', 'Simpan ke IndexedDB'], ['Ctrl+O', 'Buka proyek'], ['Ctrl+E', 'Ekspor'], ['Ctrl+C/X/V', 'Salin / potong / tempel'], ['Ctrl+D', 'Duplikat'], ['Delete', 'Hapus'], ['Ctrl+G / Ctrl+Shift+G', 'Grup / lepas grup'], ['Ctrl+A', 'Pilih semua'], ['Esc', 'Batal / pilih nihil'], ['?', 'Daftar pintasan']]],
  ['Tampilan', [['Home', 'Pas ke layar'], ['1', 'Zoom 100%'], ['+ / -', 'Zoom'], ['Roda mouse / cubit', 'Zoom di titik'], ['Tengah-klik / tool Tangan (H)', 'Geser kanvas'], ['O', 'Onion skin'], ['F', 'Layar penuh']]],
  ['Animasi', [['Space', 'Putar / jeda'], ['← / →', 'Frame sebelum / berikut'], ['Shift+← / →', '±10 frame'], [', / .', 'Keyframe sebelum / berikut'], ['I / Alt+I', 'Tambah / hapus keyframe'], ['K', 'Auto-key'], ['M', 'Marker'], ['Tab', 'Setup ⇄ Animasi']]],
  ['Tool', [['V', 'Pilih'], ['X', 'Pivot/Anchor'], ['H', 'Tangan'], ['Z', 'Zoom'], ['B / N / E', 'Kuas / Pensil / Penghapus'], ['G / D / I', 'Fill / Gradient / Pipet'], ['P / A', 'Pen / Edit node'], ['R / O / S / L', 'Persegi / Elips / Poligon / Garis'], ['T', 'Teks'], ['M / Q / C / K', 'Marquee / Lasso / Crop / Slice'], ['J / W', 'Bone / Pose'], ['U / Y', 'Mesh / Cat bobot'], ['Shift+I / Shift+P / Shift+C / Shift+K', 'IK / Pin / Kontrol / Kamera'], ['[ / ]', 'Ukuran kuas'], ['Alt+Panah', 'Geser layer 1px (Shift = 10px)']]],
];
def('help.keys', 'Pintasan keyboard…', () => shortcutsDialog(SHORTCUTS), { key: '?' });
def('file.autorig', 'Auto Rigging dari gambar/PSD…', () => window.__kope.goWorkspace('autorig'));
def('help.about', 'Tentang & status fitur…', () => aboutDialog());
def('help.diag', 'Diagnostik & laporan bug…', async () => {
  const text = await diagnosticsText(App.project); const ta = h('textarea', { readonly: true, class: 'wide', rows: 14, style: { fontFamily: 'monospace', fontSize: '11px', width: '100%' } }, text);
  dialog({ title: 'Diagnostik & laporan bug', width: 560, body: h('div', {}, h('p', { class: 'msg' }, 'Salin teks ini dan kirim ke pengembang bersama langkah yang kamu lakukan. Tidak berisi gambar atau isi proyek.'), ta),
    buttons: [{ label: 'Salin', primary: true, onClick: async () => { try { await navigator.clipboard.writeText(text); toast('Laporan disalin'); } catch { ta.select(); toast('Tekan Ctrl+C untuk menyalin', 'info'); } return false; } }, { label: 'Tutup' }] });
});
def('help.wipe', 'Hapus semua data lokal (privasi)…', async () => {
  if (!(await confirmBox('Semua proyek, aset, autosave, model AI yang diunduh dan preferensi di PERANGKAT INI akan dihapus permanen. Ekspor cadangan .kopeproject dulu bila perlu. Lanjutkan?', 'Hapus data lokal'))) return;
  if (!(await confirmBox('Yakin? Ini tidak bisa dibatalkan.', 'Konfirmasi terakhir'))) return;
  try { await wipeLocalData(); } catch (e) { return alertBox(e.message || String(e), 'Gagal menghapus'); }
  location.reload();
});

// ---------- layar penuh ----------
export async function toggleFullscreen() {
  const el = document.documentElement;
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) { Orient.setUserLeft(true); await (document.exitFullscreen || document.webkitExitFullscreen).call(document); try { screen.orientation?.unlock?.(); } catch { /* abaikan */ } return; }
    Orient.setUserLeft(false); const req = el.requestFullscreen || el.webkitRequestFullscreen; if (!req) throw new Error('Fullscreen API tidak tersedia');
    await req.call(el); try { await screen.orientation?.lock?.('landscape'); } catch { /* tidak semua perangkat mengizinkan */ }
  } catch (e) { document.body.classList.toggle('pseudo-fs'); toast(document.body.classList.contains('pseudo-fs') ? 'Layar penuh native tidak tersedia — memakai mode tampilan penuh' : 'Mode tampilan penuh dimatikan'); bus.emit('resize'); }
}
document.addEventListener('fullscreenchange', () => bus.emit('resize'));

// ---------- menu bar ----------
const toItem = (id) => { const c = CMD[id]; return { label: c.label, key: c.key, run: () => run(id), disabled: c.enabled ? !c.enabled() : false, checked: c.checked ? c.checked() : false }; };
const SEP = { sep: true };
export function menuDefs() {
  const m = (...ids) => ids.map((i) => (i === '-' ? SEP : toItem(i)));
  return {
    File: () => [...m('file.new', 'file.open', 'file.save', 'file.saveAs', 'file.versions', '-', 'file.autorig', '-'), { label: 'Impor', sub: m('file.importPicture', 'file.importImages', 'file.importPSD', 'file.importSVG', 'file.importChar', 'file.importAudio', 'file.importProject') }, { label: 'Ekspor', sub: m('file.export', 'file.exportProject', 'file.exportChar') }, ...m('-', 'file.settings', 'file.recover')],
    Edit: () => [...m('edit.undo', 'edit.redo', '-', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.duplicate', 'edit.delete', '-', 'edit.selectAll', 'edit.deselect', '-', 'edit.group', 'edit.ungroup')],
    Layer: () => [{ label: 'Baru', sub: m('layer.raster', 'layer.vector', 'layer.text', 'layer.group', 'layer.armature', 'layer.adjustment', 'layer.particles', 'layer.null') }, ...m('-', 'layer.up', 'layer.down', 'layer.top', 'layer.bottom', '-', 'layer.rasterize', 'layer.parts', 'layer.merge', 'layer.partsPanel', 'layer.trim', '-', 'layer.visibility', 'layer.lock')],
    Tampilan: () => [...m('view.fit', 'view.100', 'view.in', 'view.out', '-', 'view.grid', 'view.snap', 'view.safe', 'view.onion', 'view.onionKeys', 'view.cameraView', 'view.bones', 'view.mesh', '-', 'view.fullscreen'), { label: 'Panel', sub: Object.values(PANELS).map((p) => ({ label: p.title, run: () => showPanel(p.id) })) }, { label: 'Workspace', sub: Object.entries(WORKSPACES).map(([k, w]) => ({ label: w.label, checked: layout.ws === k, run: () => { applyWorkspace(k); } })) }, ...m('view.toggleLeft', 'view.toggleRight', 'view.toggleBottom', 'view.resetLayout')],
    Animasi: () => m('anim.play', 'anim.stop', 'anim.prev', 'anim.next', 'anim.first', 'anim.last', 'anim.prevKey', 'anim.nextKey', '-', 'anim.key', 'anim.unkey', 'anim.autokey', 'anim.marker', 'anim.loop', '-', 'anim.setup', 'anim.pose'),
    Bantuan: () => m('help.keys', 'help.about', 'help.diag', 'help.wipe'),
  };
}

// ---------- menu konteks layer ----------
export function layerMenu(x, y, hitId) {
  if (hitId && !App.sel.layers.includes(hitId)) select(hitId);
  const l = selLayers()[0]; const m = (id) => toItem(id);
  contextMenu(x, y, l ? [m('edit.copy'), m('edit.cut'), m('edit.paste'), m('edit.duplicate'), m('edit.delete'), SEP, m('edit.group'), l.kind === 'group' ? m('edit.ungroup') : null, SEP, { label: 'Urutan', sub: [m('layer.up'), m('layer.down'), m('layer.top'), m('layer.bottom')] }, l.kind === 'image' ? m('layer.rasterize') : null, isBitmapKind(l) ? m('layer.parts') : null, App.sel.layers.length > 1 ? m('layer.merge') : null, m('layer.visibility'), m('layer.lock'), SEP, m('anim.key')].filter(Boolean)
    : [m('edit.paste'), m('layer.raster'), m('layer.vector'), m('layer.text'), m('view.fit')]);
}
bus.on('viewport:menu', ({ x, y, ev }) => layerMenu(x, y, pickLayer(ev.x, ev.y)));

// ---------- keyboard ----------
function combo(e) { let k = e.key; if (k === ' ') k = 'Space'; if (k.length === 1) k = k.toUpperCase() === k && k.toLowerCase() !== k ? k : k; return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey && k.length > 1 ? 'Shift+' : '') + (k.length === 1 ? k.toUpperCase() : k); }
export function initShortcuts() {
  const byKey = {}; for (const c of Object.values(CMD)) if (c.key) byKey[c.key.replace('Esc', 'Escape')] = c;
  byKey['Ctrl+Shift+Z'] = CMD['edit.redo']; byKey['Backspace'] = CMD['edit.delete']; byKey['Ctrl+Shift+G'] = CMD['edit.ungroup']; byKey['Ctrl+Shift+S'] = CMD['file.saveAs'];
  document.addEventListener('keydown', (e) => {
    const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) { if (!(e.key === 'Escape')) return; }
    if (document.querySelector('.modal-back, #home.show')) return;
    const tool = Tools[App.tool]; if (tool?.onKey?.(e)) { e.preventDefault(); return; }
    // alt+panah = geser layer
    if (e.altKey && e.key.startsWith('Arrow') && App.sel.layers.length) { e.preventDefault(); const d = e.shiftKey ? 10 : 1; const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0; import('./edit.js').then(({ setP, pv }) => { for (const l of selLayers()) { setP(`${l.id}.x`, pv(l, 'x') + dx); setP(`${l.id}.y`, pv(l, 'y') + dy); } commit('Geser layer'); }); return; }
    if (e.key === '[' || e.key === ']') { const o = App.opts[App.tool === 'eraser' ? 'eraser' : App.tool === 'pencil' ? 'pencil' : 'brush']; if (o) { o.size = Math.max(1, Math.round(o.size * (e.key === ']' ? 1.2 : 1 / 1.2) + (e.key === ']' ? 1 : -1))); import('./toolbar.js').then((m) => m.buildOptions()); } return; }
    let k = combo(e); let c = byKey[k]; if (!c && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.shiftKey) c = CMD['edit.redo'];
    if (c) { if (c.id === 'anim.play' && document.activeElement?.tagName === 'BUTTON') document.activeElement.blur(); e.preventDefault(); run(c.id); return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) { // tool hotkeys
      const ch = e.key; for (const tl of Object.values(Tools)) if (tl.key && tl.key === ch && tl.key.length === 1) { setTool(tl.id); e.preventDefault(); return; }
    }
  });
  window.addEventListener('beforeunload', (e) => { if (App.dirty) { e.preventDefault(); e.returnValue = ''; } });
}
