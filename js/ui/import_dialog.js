/**
 * KOPE STUDIO - import_dialog.js : dialog "Impor gambar" — tiga sumber dalam satu tempat:
 *   1. Unggah dari perangkat (pilih berkas / tarik-lepas),
 *   2. Tempel dari clipboard (Ctrl+V atau tombol),
 *   3. Pilih dari aset yang sudah ada di proyek (tanpa menyalin berkas).
 * Pilihan penempatan (muat/isi/asli) dan batas ukuran (2048/4096/8192 px) agar memori perangkat aman.
 */
import { h, pickFiles } from '../core/util.js';
import { App, Assets, select } from '../core/app.js';
import { dialog, toast, alertBox } from './widgets.js';
import { importImages, importAssets, IMPORT_LIMITS } from '../engine/importers.js';

const busy = async (msg, fn) => { toast(msg); return fn(); };
export const IMG_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif';
const isImg = (f) => f && /^image\/(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.type || '') ;
const row = (label, ...els) => h('div', { class: 'drow' }, h('label', {}, label), h('div', { class: 'dctl' }, ...els));
const FITS = [['auto', 'Otomatis (kecilkan hanya bila terlalu besar)'], ['canvas', 'Muat ke kanvas (tidak diperbesar)'], ['cover', 'Isi kanvas penuh'], ['original', 'Ukuran asli (1:1)']];

/** file gambar dari DataTransfer / ClipboardData */
export function imagesFromTransfer(dt) {
  const out = []; if (!dt) return out;
  for (const f of dt.files || []) if (isImg(f)) out.push(f);
  if (!out.length) for (const it of dt.items || []) if (it.kind === 'file') { const f = it.getAsFile(); if (isImg(f)) out.push(f); }
  return out.map((f, i) => (f.name ? f : new File([f], `tempel-${Date.now()}-${i + 1}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
}

export function importPictureDialog() {
  let files = [], picked = new Set(); const list = h('div', { class: 'imp-files' }), grid = h('div', { class: 'imp-grid' }), info = h('p', { class: 'hint' });
  const fit = h('select', {}, FITS.map(([v, l]) => h('option', { value: v }, l)));
  const lim = h('select', {}, IMPORT_LIMITS.map((v) => h('option', { value: v }, v ? `Batasi sisi terpanjang ${v}px` : 'Tanpa batas'))); lim.value = '4096';
  const grp = h('input', { type: 'checkbox', checked: true });
  const refresh = () => {
    list.replaceChildren(...files.map((f, i) => h('div', { class: 'imp-file' }, h('span', {}, f.name || 'gambar'), h('small', {}, ` ${(f.size / 1024).toFixed(0)} KB`), h('button', { class: 'ibtn', tip: 'Buang', onclick: () => { files.splice(i, 1); refresh(); } }, '×'))));
    info.textContent = `Dipilih: ${files.length} berkas baru + ${picked.size} aset proyek.`;
  };
  const add = (fs) => { const ok = fs.filter(isImg); if (fs.length > ok.length) toast('Sebagian berkas dilewati: bukan gambar (PNG/JPG/WebP/GIF/BMP/AVIF)'); files.push(...ok); refresh(); };
  // aset proyek
  const assets = Object.values(App.project.assets || {}).filter((a) => a.type === 'image');
  if (!assets.length) grid.append(h('p', { class: 'msg' }, 'Belum ada gambar di proyek ini.'));
  for (const a of assets) {
    const cv = h('canvas', { width: 64, height: 64 }), src = Assets.drawable(a.id);
    if (src) { const g = cv.getContext('2d'), w = src.naturalWidth || src.width, hh = src.naturalHeight || src.height, k = Math.min(64 / w, 64 / hh); g.drawImage(src, (64 - w * k) / 2, (64 - hh * k) / 2, w * k, hh * k); }
    const cell = h('button', { class: 'imp-asset', tip: `${a.name || a.id} · ${a.w}×${a.h}`, onclick: () => { picked.has(a.id) ? picked.delete(a.id) : picked.add(a.id); cell.classList.toggle('on', picked.has(a.id)); refresh(); } }, cv, h('small', {}, a.name || a.id));
    grid.append(cell);
  }
  const drop = h('div', { class: 'imp-drop', tabindex: 0 }, h('b', {}, 'Tarik gambar ke sini'), h('span', {}, 'atau ketuk untuk memilih dari perangkat'));
  drop.addEventListener('click', async () => add(await pickFiles(IMG_ACCEPT)));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(imagesFromTransfer(e.dataTransfer)); });
  const onPaste = (e) => { const fs = imagesFromTransfer(e.clipboardData); if (fs.length) { e.preventDefault(); add(fs); } };
  document.addEventListener('paste', onPaste);
  const pasteBtn = h('button', { class: 'btn sm', onclick: async () => {
    try { const items = await navigator.clipboard.read(), fs = []; for (const it of items) for (const t of it.types) if (t.startsWith('image/')) { const b = await it.getType(t); fs.push(new File([b], `tempel-${Date.now()}.${t.split('/')[1]}`, { type: t })); } fs.length ? add(fs) : toast('Clipboard tidak berisi gambar'); }
    catch { toast('Peramban tidak mengizinkan membaca clipboard. Tekan Ctrl+V di dialog ini.'); } } }, 'Tempel dari clipboard');
  let dlg; refresh();
  dlg = dialog({
    title: 'Impor gambar', width: 520, cls: 'tall', tut: 'dlg:importpic', onClose: () => document.removeEventListener('paste', onPaste),
    body: h('div', {}, h('h5', { class: 'set-h' }, '1 · Unggah atau tempel'), drop, h('div', { class: 'imp-row' }, pasteBtn), list,
      h('h5', { class: 'set-h' }, '2 · Pilih dari aset proyek'), grid,
      h('h5', { class: 'set-h' }, '3 · Penempatan'), row('Ukuran di kanvas', fit), row('Batas ukuran file', lim), row('Kelompokkan bila banyak', grp), info),
    buttons: [{ label: 'Batal' }, { label: 'Impor', primary: true, onClick: async () => {
      if (!files.length && !picked.size) { toast('Pilih atau unggah gambar dulu'); return false; }
      try {
        const ids = []; const o = { group: grp.checked, fit: fit.value, limit: +lim.value };
        if (files.length) { const r = await busy('Mengimpor gambar…', () => importImages(files, o)); if (r) ids.push(...r.ids); }
        if (picked.size) { const r = importAssets([...picked], o); ids.push(...r.ids); }
        if (ids.length) { select(ids); toast(`${ids.length} layer gambar dibuat`); }
      } catch (e) { alertBox(e.message || String(e), 'Gagal mengimpor'); return false; }
    } }],
  });
  return dlg;
}
