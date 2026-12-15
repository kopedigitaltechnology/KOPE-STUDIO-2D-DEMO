/** KOPE STUDIO - dialogs.js : dialog proyek, pengaturan, deteksi bagian, ekspor, bantuan. */
import { h, download, round, clamp } from '../core/util.js';
import { App, sc, commit, select, selLayers, layerDrawable, Rasters } from '../core/app.js';
import { bus } from '../core/bus.js';
import { RESOLUTIONS, isBitmapKind } from '../core/model.js';
import { dialog, toast, confirmBox, alertBox } from './widgets.js';
import { icon } from './icons.js';
import { listProjects, openProject, deleteProject, listVersions, restoreVersion, importProjectFile } from '../engine/project.js';
import { runComponents, splitComponents } from '../engine/importers.js';
import { toCanvas } from '../engine/drawing.js';
import { addLayer, containerArray } from '../engine/layers.js';
import { FORMATS, capabilities, runExport, renderPreview } from '../engine/exporters.js';
import { rasterize } from './tools_basic.js';
import { pickFiles } from '../core/util.js';
import { newProjectDialog as homeNewProject } from './home.js';
import { setAuto as setSceneAuto } from '../core/duration.js';
import { renderControls } from './render_controls.js';
import { progressView, deviceCard } from './export_view.js';
import { fitResolution, resLong } from '../engine/renderq.js';

const row = (label, ...els) => h('div', { class: 'drow' }, h('label', {}, label), h('div', { class: 'dctl' }, ...els));
const inp = (type, val, o = {}) => { const i = h('input', { type, value: val, ...o }); i.addEventListener('keydown', (e) => e.stopPropagation()); return i; };
const FPS_LIST = [12, 24, 30, 60, 90, 120];
const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

// ---------- proyek baru ----------
export function newProjectDialog() { return homeNewProject(); } // formulir yang sama dengan ikon + di Beranda; projek langsung tersimpan & masuk daftar

// ---------- buka proyek ----------
export async function openProjectDialog() {
  const list = h('div', { class: 'plist' }, h('p', { class: 'msg' }, 'Memuat…')); let dlg;
  const refresh = async () => {
    const ps = await listProjects().catch(() => []); list.replaceChildren();
    if (!ps.length) list.append(h('p', { class: 'msg' }, 'Belum ada proyek tersimpan di perangkat ini (IndexedDB). Simpan proyek lewat File → Simpan.'));
    for (const p of ps) list.append(h('div', { class: 'pitem' }, p.thumb ? h('img', { src: p.thumb, class: 'pthumb' }) : h('div', { class: 'pthumb' }), h('div', { class: 'pinfo' }, h('b', {}, p.name), h('small', {}, when(p.modified))),
      h('button', { class: 'btn primary sm', onclick: async () => { if (App.dirty && !(await confirmBox('Buang perubahan yang belum disimpan?', 'Buka proyek', 'Buka'))) return; try { await openProject(p.id); toast('Proyek dibuka: ' + p.name); dlg.close(); } catch (e) { alertBox(e.message, 'Gagal membuka'); } } }, 'Buka'),
      h('button', { class: 'ibtn', tip: 'Hapus', onclick: async () => { if (await confirmBox(`Hapus proyek "${p.name}" beserta semua versinya?`, 'Hapus', 'Hapus')) { await deleteProject(p.id); refresh(); } } }, icon('trash', 16))));
  };
  dlg = dialog({ title: 'Buka proyek', width: 520, body: list, buttons: [{ label: 'Impor berkas .kopeproject…', onClick: async () => { const f = await pickFiles('.kopeproject,.zip,application/zip'); if (f[0]) { try { await importProjectFile(f[0]); toast('Proyek diimpor'); dlg.close(); } catch (e) { alertBox(e.message, 'Gagal impor'); } } return false; } }, { label: 'Tutup' }] });
  refresh();
}
export async function versionsDialog() {
  const pid = App.project.id; const vs = await listVersions(pid).catch(() => []);
  const body = h('div', { class: 'plist' }); if (!vs.length) body.append(h('p', { class: 'msg' }, 'Belum ada versi tersimpan. Setiap kali Simpan, satu versi dicatat (maks. 25).'));
  for (const v of vs) body.append(h('div', { class: 'pitem' }, h('div', { class: 'pinfo' }, h('b', {}, v.label || 'Versi'), h('small', {}, when(v.time))), h('button', { class: 'btn sm', onclick: async () => { if (!(await confirmBox('Pulihkan versi ini? Perubahan saat ini yang belum disimpan akan hilang.', 'Pulihkan versi', 'Pulihkan'))) return; await restoreVersion(v.vid); toast('Versi dipulihkan'); body.closest('.modal-back')?.remove(); } }, 'Pulihkan')));
  dialog({ title: 'Riwayat versi', width: 460, body, tut: 'dlg:versions' });
}

// ---------- pengaturan proyek / scene ----------
export function settingsDialog() {
  const p = App.project, s = sc(), st = p.settings;
  const name = inp('text', p.meta.name, { class: 'wide' }), author = inp('text', p.meta.author || '', { class: 'wide' }), sname = inp('text', s.name, { class: 'wide' });
  const w = inp('number', st.width, { min: 16, max: 8192 }), hh = inp('number', st.height, { min: 16, max: 8192 }), fps = inp('number', st.fps, { min: 1, max: 120 }), dur = inp('number', s.duration, { min: 1, max: 1000000 }), autoD = inp('checkbox', false); autoD.checked = !!s.auto; dur.disabled = autoD.checked; autoD.addEventListener('change', () => { dur.disabled = autoD.checked; });
  const bm = h('select', {}, [['color', 'Warna solid'], ['gradient', 'Gradient'], ['transparent', 'Transparan']].map(([v, l]) => h('option', { value: v }, l))); bm.value = s.background.mode;
  const c1 = inp('color', s.background.color), c2 = inp('color', s.background.color2 || '#8aa4ff'), ang = inp('number', s.background.angle ?? 90);
  const preset = h('select', {}, h('option', { value: '' }, 'Preset resolusi…'), RESOLUTIONS.map((r, i) => h('option', { value: i }, r.n))); preset.addEventListener('change', () => { if (preset.value !== '') { const r = RESOLUTIONS[preset.value]; w.value = r.w; hh.value = r.h; } });
  const rc = renderControls(st.render, { pw: st.width, ph: st.height });
  dialog({
    title: 'Pengaturan proyek & scene', width: 480, tut: 'dlg:settings',
    body: h('div', {}, row('Nama proyek', name), row('Pembuat', author), row('Nama scene', sname), row('Resolusi', preset), row('Lebar × tinggi', w, '×', hh), row('FPS', fps), row('Durasi scene', h('label', { class: 'chk' }, autoD, ' Otomatis (ikuti isi animasi)'), dur),  row('Latar', bm), row('Warna 1 / 2', c1, c2), row('Sudut gradient', ang), h('h5', { class: 'set-h' }, 'Render & mesin'), row('Mutu render', rc.q), rc.note, row('Mesin', rc.eng), row('Resolusi keluaran', rc.res), rc.plan, h('p', { class: 'hint' }, 'Ekspor mengikuti pengaturan ini (bisa diubah per ekspor di dialog Ekspor). Mengubah resolusi tidak menskalakan layer; sesuaikan posisi kamera bila perlu.')),
    buttons: [{ label: 'Batal' }, { label: 'Terapkan', primary: true, onClick: () => { p.meta.name = name.value || 'Proyek'; p.meta.author = author.value; s.name = sname.value || s.name; st.width = clamp(parseInt(w.value) || st.width, 16, 8192); st.height = clamp(parseInt(hh.value) || st.height, 16, 8192); st.fps = clamp(parseInt(fps.value) || st.fps, 1, 120); if (autoD.checked) setSceneAuto(s, true, st.fps, App.frame); else { if (s.auto) setSceneAuto(s, false, st.fps); const d = Math.max(1, parseInt(dur.value) || s.duration); s.duration = d; s.range = [0, d - 1]; for (const a of s.actions) if (a.length < d) a.length = d; } const d = s.duration; s.background = { mode: bm.value, color: c1.value, color2: c2.value, angle: parseFloat(ang.value) || 0 }; if (App.frame >= d) App.frame = d - 1; st.render = rc.get(); commit('Pengaturan proyek'); bus.emit('frame', App.frame); bus.emit('settings'); setTimeout(() => bus.emit('project:replaced'), 0); } }],
  });
}

// ---------- deteksi bagian otomatis (komponen terhubung) ----------
export async function partsDialog() {
  const l = selLayers().find(isBitmapKind); if (!l) return toast('Pilih layer gambar/raster dulu'); const src = layerDrawable(l); if (!src) return toast('Layer tidak punya gambar');
  const base = toCanvas(src); const id = base.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, base.width, base.height);
  const thr = inp('range', 20, { min: 0, max: 250 }), minA = inp('range', 150, { min: 1, max: 20000 }), grow = inp('range', 2, { min: 0, max: 20 }), rm = inp('checkbox', false);
  const prev = h('canvas', { class: 'parts-prev' }), list = h('div', { class: 'parts-list' }); const info = h('p', { class: 'hint' }); let an = null; const picked = new Set(); let hot = -1;
  const COL = ['#ff5d5d', '#4de0c0', '#ffd166', '#5aa9ff', '#c792ea', '#7be26b', '#ff8fb1', '#f78c6c'];
  const draw = () => { const k = Math.min(1, 440 / base.width); prev.width = Math.round(base.width * k); prev.height = Math.round(base.height * k); const g = prev.getContext('2d'); g.fillStyle = '#2a2f3a'; g.fillRect(0, 0, prev.width, prev.height); g.drawImage(base, 0, 0, prev.width, prev.height); if (!an) return; an.comps.forEach((c, i) => { g.lineWidth = hot === c.id ? 3 : 1.5; g.strokeStyle = COL[i % COL.length]; g.globalAlpha = picked.has(c.id) ? 1 : 0.4; g.strokeRect(c.x * k, c.y * k, c.w * k, c.h * k); g.globalAlpha = 1; g.fillStyle = COL[i % COL.length]; g.font = '12px sans-serif'; g.fillText('#' + (i + 1), c.x * k + 3, c.y * k + 13); }); };
  const analyze = async () => { info.textContent = 'Menganalisis…'; an = await runComponents(id, { thr: +thr.value, minArea: +minA.value, grow: +grow.value }); picked.clear(); for (const c of an.comps) picked.add(c.id); list.replaceChildren(); an.comps.forEach((c, i) => { const cb = h('input', { type: 'checkbox', checked: true }); cb.addEventListener('change', () => { cb.checked ? picked.add(c.id) : picked.delete(c.id); draw(); }); const r = h('label', { class: 'part' }, cb, h('span', { style: { color: COL[i % COL.length] } }, `#${i + 1}`), h('small', {}, `${c.w}×${c.h}px`)); r.addEventListener('pointerenter', () => { hot = c.id; draw(); }); list.append(r); }); info.textContent = `${an.comps.length} bagian terdeteksi (berdasarkan area tidak transparan yang terhubung). Tidak memakai AI — hanya analisis piksel.`; draw(); };
  for (const e of [thr, minA, grow]) e.addEventListener('change', analyze);
  const d = dialog({
    title: 'Deteksi bagian otomatis', width: 560, cls: 'tall', tut: 'dlg:parts',
    body: h('div', {}, h('div', { class: 'parts' }, prev, list), row('Ambang alpha', thr), row('Area minimum', minA), row('Gabungkan jarak (px)', grow), row('Hapus dari sumber', rm), info),
    buttons: [{ label: 'Tutup' }, { label: 'Pisahkan yang dipilih', primary: true, onClick: async () => { if (!an || !picked.size) { toast('Tidak ada bagian terpilih'); return false; } const r = await splitComponents(l, src, an, [...picked]); const c = containerArray(sc(), l.id); let idx = c ? c.arr.indexOf(l.id) + 1 : null; for (const nl of r.created) { addLayer(sc(), nl, { into: c?.cont || null, index: idx }); if (idx != null) idx++; } if (rm.checked) { rasterize(l); const cv = Rasters.get(l.id), g = cv.getContext('2d'), im = g.getImageData(0, 0, cv.width, cv.height); for (let i = 0; i < an.labels.length; i++) if (picked.has(an.labels[i])) im.data[i * 4 + 3] = 0; g.putImageData(im, 0, 0); } select(r.created.map((q) => q.id)); commit('Pisahkan bagian'); toast(`${r.created.length} layer bagian dibuat`); } }],
  });
  analyze();
}

// ---------- ekspor ----------
export async function exportDialog() {
  const p = App.project, s = sc(), st = p.settings; const cap = await capabilities(st.width, st.height, st.fps);
  const fmt = h('select', {}, FORMATS.map((f) => { const ok = cap[f.id]?.ok !== false; return h('option', { value: f.id, disabled: !ok }, f.label + (ok ? '' : ' — tidak tersedia')); })); fmt.value = 'png';
  const capNote = h('p', { class: 'hint' }); const scope = h('select', {}, [['scene', 'Scene ini'], ['project', 'Seluruh proyek (semua scene + transisi)']].map(([v, l]) => h('option', { value: v }, l)));
  const resSel = h('select', {}, h('option', { value: 'p' }, `Ukuran proyek (${st.width}×${st.height})`), h('option', { value: '2' }, 'Setengah'), RESOLUTIONS.map((r, i) => h('option', { value: 'r' + i }, r.n)), h('option', { value: 'c' }, 'Kustom…'));
  const w = inp('number', st.width, { min: 16, max: 8192 }), hh = inp('number', st.height, { min: 16, max: 8192 }); const cust = h('div', { class: 'dctl2', style: { display: 'none' } }, w, '×', hh);
  const sizeRef = { f: () => [st.width, st.height] }, rc = renderControls(st.render, { pw: st.width, ph: st.height, size: () => sizeRef.f() });
  if (rc.get().res !== 'project') { const r = fitResolution(st.width, st.height, resLong(rc.get().res)); w.value = r.w; hh.value = r.h; resSel.value = 'c'; cust.style.display = ''; }
  const fps = inp('number', st.fps, { min: 1, max: 120 }), f0 = inp('number', s.range?.[0] ?? 0, { min: 0 }), f1 = inp('number', s.range?.[1] ?? s.duration - 1, { min: 0 });
  const br = inp('number', 6, { min: 0.5, max: 80, step: 0.5 }), q = inp('number', 0.92, { min: 0.1, max: 1, step: 0.01 }), tr = inp('checkbox', false), mb = inp('number', 1, { min: 1, max: 8 }), seqT = h('select', {}, [['png', 'PNG'], ['jpeg', 'JPEG']].map(([v, l]) => h('option', { value: v }, l))), cols = inp('number', 0, { min: 0, max: 64 });
  const rows = { mutu: row('Mutu render', rc.q), mesin: row('Mesin', rc.eng), scope: row('Cakupan', scope), res: row('Resolusi', resSel, cust), fps: row('FPS', fps), range: row('Rentang frame', f0, '–', f1), br: row('Bitrate (Mbps)', br), q: row('Kualitas JPEG (0–1)', q), tr: row('Latar transparan', tr), mb: row('Motion blur (sampel)', mb), seq: row('Tipe gambar', seqT), cols: row('Kolom sprite (0=otomatis)', cols) };
  const upd = () => {
    const f = FORMATS.find((x) => x.id === fmt.value); const still = f.still, vid = ['mp4', 'webm'].includes(f.id), anim = !still && !f.audioOnly;
    rows.mutu.style.display = rows.mesin.style.display = rc.note.style.display = rc.plan.style.display = (f.audioOnly || f.id === 'svg') ? 'none' : ''; rc.refresh();
    rows.scope.style.display = anim ? '' : 'none'; rows.range.style.display = anim || f.audioOnly ? '' : 'none'; rows.fps.style.display = anim && f.id !== 'wav' ? '' : 'none'; rows.res.style.display = f.audioOnly ? 'none' : ''; rows.br.style.display = vid ? '' : 'none';
    rows.q.style.display = ['jpeg'].includes(f.id) || f.id === 'seq' ? '' : 'none'; rows.tr.style.display = f.alpha && !f.audioOnly ? '' : 'none'; rows.mb.style.display = anim ? '' : 'none'; rows.seq.style.display = f.id === 'seq' ? '' : 'none'; rows.cols.style.display = f.id === 'sprite' ? '' : 'none';
    const c = cap[f.id]; let note = ''; if (f.id === 'mp4') note = c?.ok ? (c.via === 'mediarecorder' ? 'MP4 via MediaRecorder (waktu nyata, kualitas bergantung browser).' : 'MP4: encoder H.264 WebCodecs tersedia di browser ini' + (cap.audioEnc ? ' (+audio AAC).' : ' (tanpa audio: AudioEncoder tidak tersedia).')) : 'MP4 tidak tersedia: ' + (c?.reason || ''); else if (f.id === 'webm') note = c?.ok ? (c.via === 'mediarecorder' ? 'WebM via MediaRecorder (waktu nyata, dengan audio).' : 'WebM: encoder WebCodecs (VP9/VP8) tersedia' + (cap.audioEnc ? '.' : ' — audio tidak diikutkan.')) : 'WebM tidak tersedia: ' + (c?.reason || ''); else if (f.id === 'sprite') note = 'Sprite sheet hanya fitur tambahan (untuk game engine); animasi utama tetap berbasis rig/keyframe.'; else if (f.id === 'svg') note = 'SVG: layer vektor sebagai path asli; bitmap/teks/efek dirasterisasi dan disematkan.'; else if (f.id === 'gif') note = 'GIF maksimal 256 warna per frame; ukuran file besar bila resolusi tinggi.';
    capNote.textContent = note;
  };
  fmt.addEventListener('change', upd); resSel.addEventListener('change', () => { cust.style.display = resSel.value === 'c' ? '' : 'none'; rc.refresh(); }); w.addEventListener('input', () => rc.refresh()); hh.addEventListener('input', () => rc.refresh()); upd();
  const pv = progressView(), out = h('div', { class: 'export-out' });
  const vidNote = (c) => (!c?.ok ? 'tidak tersedia' : c.via === 'mediarecorder' ? 'MediaRecorder (waktu nyata)' : 'WebCodecs ' + (/^avc/.test(c.codec || '') ? 'H.264' : /^vp09/.test(c.codec || '') ? 'VP9' : /^vp8/.test(c.codec || '') ? 'VP8' : 'encoder'));
  const dev = deviceCard({ extra: () => [['Encoder MP4', vidNote(cap.mp4)], ['Encoder WebM', vidNote(cap.webm)]] });
  let abort = null; const size = () => { const v = resSel.value; if (v === 'p') return [st.width, st.height]; if (v === '2') return [Math.round(st.width / 2), Math.round(st.height / 2)]; if (v === 'c') return [+w.value || st.width, +hh.value || st.height]; const r = RESOLUTIONS[+v.slice(1)]; return [r.w, r.h]; };
  sizeRef.f = size; rc.refresh();
  const gather = () => { const [W, H] = size(); const f = FORMATS.find((x) => x.id === fmt.value); const a = clamp(parseInt(f0.value) || 0, 0, s.duration - 1), b = clamp(parseInt(f1.value) || 0, a, s.duration - 1); return { format: fmt.value, scope: scope.value, width: W, height: H, fps: parseInt(fps.value) || st.fps, range: f.still ? [App.frame, App.frame] : [a, b], frame: App.frame, bitrate: +br.value, quality: +q.value, transparent: tr.checked, render: rc.get(), motionBlur: parseInt(mb.value) || 1, seqType: seqT.value, cols: parseInt(cols.value) || 0 }; };
  const setProg = (v, msg) => pv.set(v, msg);
  const doExport = async (btn) => {
    if (abort) { abort.abort(); return; } abort = new AbortController(); btn.textContent = 'Batal'; out.replaceChildren(); pv.start('Menyiapkan'); await new Promise((r) => setTimeout(r, 30)); /* beri kesempatan 0% tergambar sebelum kerja berat */ const o = gather(); if (o.scope === 'project') o.range = [0, null];
    try { const r = await runExport(o, (v, m) => setProg(v, m), abort.signal); download(r.blob, r.name); pv.done('Selesai'); out.append(h('p', { class: 'ok' }, `Selesai: ${r.name} (${(r.blob.size / 1048576).toFixed(2)} MB)`)); for (const w of r.warnings || []) out.append(h('p', { class: 'hint' }, 'ℹ ' + w)); }
    catch (e) { const ab = e.name === 'AbortError'; pv.fail(ab ? 'Dibatalkan' : 'Gagal', ab); out.append(h('p', { class: 'err' }, ab ? 'Ekspor dibatalkan.' : 'Gagal: ' + e.message)); if (!ab) console.error(e); }
    abort = null; btn.textContent = 'Ekspor';
  };
  const doPreview = async () => {
    const o = gather(); if (FORMATS.find((x) => x.id === o.format).still) return toast('Pratinjau untuk format animasi'); if (o.scope === 'project') o.range = [0, null]; const ac = new AbortController(); pv.start('Render pratinjau');
    try { const r = await renderPreview(o, (v) => setProg(v, 'Render pratinjau'), ac.signal); pv.hide(); const cv = h('canvas', { class: 'prev-canvas' }); const g = cv.getContext('2d'); cv.width = r.frames[0].width; cv.height = r.frames[0].height; let i = 0, run = true; const tk = () => { if (!run || !cv.isConnected) return; g.drawImage(r.frames[i % r.frames.length], 0, 0); i++; setTimeout(tk, 1000 / r.fps); }; tk(); dialog({ title: `Pratinjau (${r.frames.length} frame, ${r.fps} fps)`, width: 520, body: cv, onClose: () => { run = false; } }); } catch (e) { pv.hide(); toast('Pratinjau gagal: ' + e.message); }
  };
  let exBtn; const dlg = dialog({
    title: 'Ekspor', width: 520, cls: 'tall sticky', tut: 'dlg:export', body: h('div', {}, row('Format', fmt), capNote, rows.mutu, rc.note, rows.mesin, rows.scope, rows.res, rc.plan, rows.fps, rows.range, rows.br, rows.q, rows.tr, rows.mb, rows.seq, rows.cols, dev.el, pv.el, out),
    buttons: [{ label: 'Pratinjau', onClick: () => { doPreview(); return false; } }, { label: 'Tutup', onClick: () => { abort?.abort(); pv.dispose(); } }, { label: 'Ekspor', primary: true, onClick: () => { doExport(exBtn); return false; } }], onClose: () => { abort?.abort(); pv.dispose(); },
  });
  exBtn = dlg.el.querySelector('.modal-foot .primary');
}

// ---------- bantuan ----------
export function shortcutsDialog(list) {
  const body = h('div', { class: 'keys' }); for (const [grp, items] of list) { body.append(h('h4', {}, grp)); for (const [k, d] of items) body.append(h('div', { class: 'krow' }, h('kbd', {}, k), h('span', {}, d))); }
  dialog({ title: 'Pintasan keyboard', width: 460, cls: 'tall', body });
}
export function aboutDialog() {
  const li = (t) => h('li', {}, t);
  dialog({ title: 'Tentang FIHERA STUDIO 2D', width: 520, cls: 'tall', body: h('div', { class: 'about' },
    h('p', {}, 'Studio animasi 2D berbasis web (HTML/CSS/JS murni, tanpa server, tanpa API berbayar). Fitur AI bersifat OPSIONAL dan berjalan lokal di perangkat (workspace Auto Rig → Model AI); semua fitur lain tidak memakai AI. Semua data tersimpan lokal di IndexedDB perangkat Anda.'),
    h('h4', {}, 'Baru di 0.9.0'),
    h('ul', {},
      li('Panel Bagian: pisah tubuh jadi layer (kepala, mulut, mata, badan, lengan, kaki…), buat layer bagian sendiri, dan gabungkan kembali (Ctrl+Shift+M, bisa di-undo).'),
      li('Editor grafik keyframe: seret titik & pegangan Bézier per tulang/layer, mode nilai dan mode kecepatan (kecepatan hanya tampil).'),
      li('9 efek baru: invert, posterize, duotone, chroma key, grain, sharpen, zoom blur, mirror, scanlines.'),
      li('Bantuan → Diagnostik untuk laporan penguji; Bantuan → Hapus semua data lokal untuk privasi.')),
    h('h4', {}, 'Keamanan (0.10.x)'),
    h('ul', {},
      li('CSP enforce + Trusted Types, SRI SHA-512 untuk semua berkas, validasi berkas impor, anti zip-bomb, anti-XSS, anti-clickjacking.'),
      li('Pemeriksa integritas bertanda tangan: berkas yang diubah memicu blokir otomatis di perangkat (tanpa server).'),
      li('Tanpa cookie: aplikasi tidak memakai cookie sama sekali; akses cookie dari skrip dikunci.'),
      li('Anti-DevTools hanya penghalang ringan; blokir lokal tidak permanen tanpa server.')),
    h('h4', {}, 'Sudah diuji otomatis (Chrome headless)'),
    h('ul', {},
      li('Menggambar dengan mouse: kuas, penghapus, pensil, fill, gradien, pipet, bentuk, pen bezier + node editor, teks, seleksi/lasso/slice/crop.'),
      li('Rigging: bone (rantai), pose, IK, controller, mesh + skinning, bobot, kunci animasi, interpolasi Bezier, timeline & graph editor (mouse + sentuhan sintetis).'),
      li('Penyimpanan IndexedDB, autosave & pemulihan, undo/redo, impor PNG/SVG/PSD (RGB 8-bit, RAW & RLE)/audio/proyek.'),
      li('Ekspor yang hasilnya diperiksa dengan decoder luar: PNG, JPEG, SVG, GIF, WebM, MP4 (H.264), urutan gambar (ZIP), WAV, sprite sheet (tambahan).')),
    h('h4', {}, 'Terbatas / bergantung perangkat'),
    h('ul', {},
      li('MP4 (H.264 + audio AAC) dan WebM butuh WebCodecs/MediaRecorder; bila browser tidak mendukung, pilihan itu dinonaktifkan otomatis. Pengujian dilakukan di Chrome desktop; Safari/Firefox belum diuji.'),
      li('SVG diimpor sebagai gambar per elemen tingkat atas (bukan jalur vektor yang bisa diedit); filter/clipPath kompleks tidak didukung. PSD selain RGB 8-bit tidak didukung.'),
      li('Perangkat nyata (Android/iOS/tablet) belum diuji; sentuhan baru diuji lewat emulasi. Kinerja pada proyek sangat besar belum diukur.'),
      li('Lip-sync hanya MANUAL (memilih bentuk mulut per frame). Tidak ada lip-sync otomatis.'),
      li('Sprite sheet hanya fitur ekspor tambahan; animasi utama berbasis rig & keyframe.'),
      li('Auto Rigging: deteksi bone berbasis geometri/heuristik (terbaik untuk karakter menghadap depan dengan anggota badan terpisah). Model AI lokal (U²-Net-P, MobileSAM) butuh unduhan sekali; inferensi AI nyata belum diuji dengan bobot sebenarnya di lingkungan pengembangan. Bagian tersembunyi hanya diisi perluasan warna. Lihat README_AUTORIG.md.'),
      li('Kode klien tidak mungkin dibuat mustahil disalin; perlindungan di sini mendeteksi/menghalangi, bukan menjamin (docs/SECURITY.md). Workflow GitHub/Cloudflare belum pernah dijalankan.')),
    h('p', { class: 'hint' }, 'Versi format proyek: 1 (.kopeproject = ZIP).')) });
}
