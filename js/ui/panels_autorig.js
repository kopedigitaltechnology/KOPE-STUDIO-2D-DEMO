/**
 * KOPE STUDIO - panels_autorig.js : panel workspace Auto Rigging (bagian 1)
 *   ar_main     : Import Character + alur tombol (Analyze → Separate → Bones → Mesh → Weight → Generate Rig → Test → Apply → Reset), opsi, perangkat
 *   ar_progress : Rigging Progress (tahap, log, peringatan)
 *   ar_analysis : Character Analysis + Layer Separation (daftar bagian PNG / tabel pemetaan PSD)
 *   ar_manual   : Manual Correction Tools (landmark, kuas bagian, klik-AI SAM)
 *   ar_test     : Rigging Test Preview (laporan tes, gerak uji, preset rig, tambah ke Timeline)
 * Semua tombol memanggil engine nyata lewat autorig_ctx.js; tidak ada tombol tiruan.
 */
import { h, pickFiles, download } from '../core/util.js';
import { bus } from '../core/bus.js';
import { App, sc, select } from '../core/app.js';
import { registerPanel, showPanel } from './dock.js';
import { section, button, toast, dialog, confirmBox, alertBox, promptBox } from './widgets.js';
import { icon } from './icons.js';
import { AR, initAR, run, cancel, stage, importCharacter, importFromLayer, setStyle, detectStyleNow, removeBackgroundAI, removeBackgroundColor, resetRig, resetAll, applyRig, setMode, describeCaps, STAGES, STAGE_LABEL } from './autorig_ctx.js';
import { Stage, setTool, setSamMask, playMotion, stopMotion, resetPose, setMode as setStageMode } from './autorig_stage.js';
import { PSD_PART_LIST } from '../engine/autorig/psdmap.js';
import { STYLES, STYLE_IDS } from '../engine/autorig/styles.js';
import { MOTIONS, addMotion, autorigArmatures } from '../engine/autorig/apply.js';
import { saveRigPreset } from '../engine/project.js';

const EV = ['ar:change', 'ar:loaded', 'ar:mode', 'ar:applied'];
const dis = (b, off) => { b.disabled = !!off; return b; };
const S_ = () => AR.session;
const row = (...k) => h('div', { class: 'ptool' }, ...k);
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(0) + ' KB');

// ============ ar_main ============
registerPanel({
  id: 'ar_main', only: 'autorig', title: 'Auto Rig', icon: 'magic', dock: 'left', events: [...EV],
  build(root) {
    initAR(); const body = h('div', { class: 'pbody' }); root.append(body); let key = '', barFill = null, barText = null, barBtn = null;
    const sk = () => { const S = S_(); return S ? [S.mode, JSON.stringify(S.done), !!AR.busy, S.warnings.length, AR.rec?.mode, AR.prefs.mode, AR.prefs.style, S.opts?.style, !!S.rigData, !!S.srcBeforeBG, S.bg?.transparent, AR.applied?.armId, !!S.report, S.report?.pass].join('|') : 'none'; };
    const updBar = () => { if (!barFill) return; const b = AR.busy; barFill.style.width = b ? Math.round((b.frac || 0) * 100) + '%' : '0%'; barText.textContent = b ? `${b.label}: ${b.text || '…'} (${Math.round((b.frac || 0) * 100)}%)` : 'Siap.'; if (barBtn) barBtn.style.display = b ? '' : 'none'; };
    function build() {
      body.replaceChildren(); const S = S_(); barFill = null; if (!S) { body.append(h('div', { class: 'empty' }, 'Memeriksa perangkat…')); return; }
      const busy = !!AR.busy, d = S.done, loaded = !!S.mode;
      // perangkat
      const modeSel = h('select', {}, [['auto', 'Otomatis'], ['full', 'Penuh'], ['light', 'Ringan'], ['geometry', 'Geometri (tanpa AI)']].map(([v, t]) => h('option', { value: v }, t))); modeSel.value = AR.prefs.mode; modeSel.addEventListener('change', () => setMode(modeSel.value));
      body.append(section('Perangkat & mode', [h('div', { class: 'ar-chip ' + AR.rec.mode }, `Mode: ${{ full: 'penuh', light: 'ringan', geometry: 'geometri (tanpa AI)' }[AR.rec.mode]} • maks ${AR.rec.maxDim}px`), AR.rec.reasons.length ? h('p', { class: 'hint' }, AR.rec.reasons.slice(0, 3).join(' ')) : null, row(h('label', { class: 'f-label' }, 'Mode kerja'), modeSel), button('Detail perangkat', () => deviceDialog(), { ic: 'info' })], { key: 'ar_dev', open: false }));
      // impor
      const imp = [row(dis(button('Import Character', async () => { const f = await pickFiles('image/png,image/jpeg,image/webp,.psd', false); if (f[0]) { await importCharacter(f[0]); } }, { ic: 'upload', cls: 'primary', tip: 'PNG/JPG/WebP (satu gambar) atau PSD (berlapis). Diproses lokal; tidak ada yang dikirim ke server.' }), busy), dis(button('Dari layer terpilih', () => importFromLayer(), { ic: 'image', tip: 'Pakai layer gambar yang terpilih di proyek sebagai sumber' }), busy))];
      if (loaded) {
        const bg = S.bg; const txt = S.mode === 'psd' ? `PSD • ${S.P?.flat?.layers?.length || 0} layer • ${S.src.w}×${S.src.h}` : `PNG • ${S.src.w}×${S.src.h} • latar ${bg.transparent ? 'transparan' : bg.uniform ? 'seragam (bisa dihapus tanpa AI)' : 'rumit (butuh AI/PNG transparan)'}`;
        imp.push(h('p', { class: 'hint' }, txt));
        if (S.mode === 'png' && !bg.transparent) imp.push(row(dis(button('Hapus latar (warna)', () => removeBackgroundColor(), { tip: 'Tanpa AI; hanya untuk latar seragam' }), busy || !bg.uniform), dis(button('Hapus latar (AI lokal)', () => removeBackgroundAI(), { ic: 'cpu', tip: 'U²-Net-P di perangkat. Perlu model terunduh (Model AI).' }), busy || !AR.rec.aiAllowed)));
        if (S.srcBeforeBG) imp.push(dis(button('Pulihkan latar asli', () => { S.restoreBackground(); bus.emit('ar:loaded'); AR.note('Latar asli dipulihkan'); bus.emit('ar:change'); }, { ic: 'undo' }), busy));
      }
      body.append(section('1. Impor', imp, { key: 'ar_imp' }));
      // pipeline
      const P = (label, ic, fn, enabled, tip, cls) => dis(button(label, fn, { ic, tip, cls }), busy || !enabled);
      const ck = (k) => (d[k] ? ' ✓' : '');
      body.append(section('2. Alur rigging', [
        h('div', { class: 'ar-grid' },
          P('Analyze Character' + ck('analyze'), 'eye', () => stage.analyze(), d.import, 'Deteksi kepala, leher, badan, bahu, siku, pergelangan, pinggul, lutut, mata kaki (+ rambut/mata/rok)'),
          P('Separate Layers' + ck('separate'), 'layers', () => stage.separate(), d.analyze, 'Pisahkan jadi layer per bagian + isi area tersembunyi'),
          P('Generate Bones' + ck('bones'), 'bone', () => stage.bones(), d.separate, 'Hierarki bone, pivot, IK/FK, batas sendi'),
          P('Generate Mesh' + ck('mesh'), 'mesh', () => stage.mesh(), d.bones, 'Mesh otomatis per layer'),
          P('Auto Weight' + ck('weights'), 'weight', () => stage.weights(), d.mesh, 'Bobot halus, ternormalisasi, maks 4 pengaruh'),
          P('Test Rig' + ck('test'), 'check', async () => { await stage.test(); showPanel('ar_test'); }, d.weights, 'Uji struktur, bobot, deformasi 11 pose, IK/FK')),
        row(P('Generate Rig (semua tahap)', 'magic', async () => { const r = await stage.rig(); if (r) toast('Rig selesai. Periksa & koreksi, lalu Test Rig → Apply Rig.'); }, d.import, 'Jalankan semua tahap yang belum selesai', 'primary'), P('Apply Rig', 'download', () => applyRig(), d.weights, 'Terapkan ke proyek: layer armature + mesh + bobot (1 langkah undo)', 'primary'), P('Reset Rig', 'refresh', async () => { if (await confirmBox('Buang bone, mesh, dan bobot sesi ini? (Layer terpisah dan landmark dipertahankan. Rig yang sudah diterapkan di proyek tidak berubah.)', 'Reset Rig', 'Reset')) resetRig(); }, !!S.rigData, 'Kembali ke tahap sebelum bone')),
        loaded ? dis(button('Mulai ulang (buang sesi)', async () => { if (await confirmBox('Buang seluruh sesi Auto Rig ini?', 'Mulai ulang', 'Buang')) resetAll(); }, { ic: 'trash', cls: 'sm' }), busy) : null,
      ], { key: 'ar_flow' }));
      // progres ringkas
      const fill = h('div', { class: 'ar-bar-fill' }); const txt2 = h('div', { class: 'ar-bar-text' }); const cbtn = button('Batal', () => cancel(), { ic: 'close', cls: 'sm' }); barFill = fill; barText = txt2; barBtn = cbtn;
      body.append(h('div', { class: 'ar-prog' }, h('div', { class: 'ar-bar-track' }, fill), txt2, cbtn)); updBar();
      // opsi
      const o = AR.prefs; const sel = (label, opts, get, set) => { const s = h('select', {}, opts.map(([v, t]) => h('option', { value: v }, t))); s.value = get(); s.addEventListener('change', () => { set(s.value); AR.savePrefs(); }); return row(h('label', { class: 'f-label' }, label), s); };
      const chk = (label, get, set, tip) => h('label', { class: 'field check', tip }, h('input', { type: 'checkbox', checked: !!get(), onchange: (e) => { set(e.target.checked); AR.savePrefs(); } }), h('span', {}, label));
      // gaya seni (opsional): mengatur kerapatan mesh, haluskan bobot, template bone, mutu render
      { const st = AR.prefs.style ? STYLES[AR.prefs.style] : null; const info = h('p', { class: 'hint', id: 'ar-style-info' }, st ? st.note : 'Pilih gaya agar kerapatan mesh, bobot, template bone, dan mutu render menyesuaikan jenis gambar. Tanpa gaya: perilaku bawaan.');
        const gs = h('select', { id: 'ar-style' }, [h('option', { value: '' }, 'Bawaan (tanpa gaya)'), ...STYLE_IDS.map((id) => h('option', { value: id }, STYLES[id].label))]); gs.value = AR.prefs.style || ''; gs.disabled = busy; gs.addEventListener('change', () => setStyle(gs.value || null));
        const det = dis(button('Deteksi gaya dari gambar', async () => { const r = await detectStyleNow(); if (r && r.id) { info.textContent = `Saran: ${STYLES[r.id].short} (keyakinan ${Math.round(r.confidence * 100)}%). ${r.reason} Heuristik sederhana; pilih sendiri bila tidak cocok.`; if (r.confidence >= 0.5) { gs.value = r.id; } } }, { ic: 'magic', cls: 'sm' }), busy || !loaded);
        const sch = (label, key, tip) => h('label', { class: 'field check', tip }, h('input', { type: 'checkbox', checked: !!AR.prefs[key], onchange: (e) => { AR.prefs[key] = e.target.checked; AR.savePrefs(); } }), h('span', {}, label));
        body.append(section('Gaya seni', [row(h('label', { class: 'f-label' }, 'Gaya'), gs), row(det), info, sch('Atur mutu render proyek sesuai gaya saat diterapkan', 'styleRender', 'Mengubah Pengaturan proyek → Mutu & Mesin render (satu langkah undo)'), sch('Tambah efek tampilan gaya (adjustment layer)', 'styleLook', 'Grain/sharpen/tilt-shift sesuai gaya; bisa dihapus/diubah di panel Efek')], { key: 'ar_style' })); }
      body.append(section('Opsi rig', [
        sel('Arah karakter', [['auto', 'Otomatis (deteksi tanpa AI)'], ['front', 'Depan'], ['side', 'Samping']], () => o.facing, (v) => { o.facing = v; }),
        sel('Bone rambut', [['0', 'Tidak ada'], ['2', '2 ruas'], ['3', '3 ruas'], ['4', '4 ruas']], () => String(o.hair), (v) => { o.hair = +v; }),
        sel('Kerapatan mesh', [['', 'Otomatis (' + AR.rec.density + ')'], ['0.02', 'Rapat (lambat)'], ['0.03', 'Sedang'], ['0.05', 'Jarang (cepat)']], () => (o.density ? String(o.density) : ''), (v) => { o.density = v ? +v : null; }),
        chk('IK tangan & kaki', () => o.ik, (v) => { o.ik = v; }), chk('Bone wajah (mata, mulut) bila terdeteksi', () => o.face, (v) => { o.face = v; }), chk('Isi area tersembunyi dengan AI (MI-GAN, bila terpasang)', () => o.aiFill, (v) => { o.aiFill = v; }, 'Tanpa model ini pengisian memakai algoritma tanpa AI'),
        h('p', { class: 'hint' }, 'Perubahan opsi berlaku pada tahap berikutnya yang dijalankan.')], { key: 'ar_opt', open: false }));
      // peringatan
      if (S.warnings.length) body.append(section('Peringatan (' + S.warnings.length + ')', S.warnings.slice(0, 12).map((w) => h('div', { class: 'ar-warn' }, icon('warn', 13), h('span', {}, w))), { key: 'ar_warn' }));
      if (AR.applied?.armId && sc().layers[AR.applied.armId]) body.append(h('div', { class: 'ar-ok' }, icon('check', 14), h('span', {}, 'Rig sudah ada di proyek.'), button('Buka Animasi', () => window.__kope.goWorkspace('animate'), { cls: 'sm' })));
    }
    const bar = () => updBar();
    bus.on('ar:progress', bar);
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } else updBar(); } };
  },
});

function deviceDialog() {
  const c = AR.caps, r = AR.rec; const L = (a, b) => h('tr', {}, h('td', {}, a), h('td', {}, b));
  const body = h('div', {}, h('table', { class: 'ar-table' },
    L('RAM', c.ram == null ? 'tidak diketahui (peramban tidak menyediakan)' : c.ram + ' GB' + (c.ram === 8 ? ' (atau lebih; dibatasi peramban)' : '')), L('CPU', (c.cores ?? '?') + ' inti'), L('Perangkat seluler', c.mobile ? 'ya' : 'tidak'),
    L('WebGL', c.webgl.ok ? (c.webgl.v2 ? 'WebGL2' : 'WebGL1') + ' — ' + c.webgl.renderer : 'tidak ada'), L('WebGPU', c.webgpu.ok ? 'tersedia (belum dipakai oleh mesin AI di versi ini)' : c.webgpu.reason), L('WebAssembly', c.wasm.ok ? 'ya' + (c.wasm.simd ? ', SIMD' : ', tanpa SIMD') + (c.wasm.threads ? ', multi-thread' : ', 1 thread') : 'tidak ada'),
    L('Web Worker', c.worker ? 'ya' : 'tidak'), L('IndexedDB', c.storage.indexedDB ? 'ya' : 'tidak'), L('Penyimpanan', c.storage.quota == null ? 'tidak diketahui' : `kuota ${(c.storage.quota / 1073741824).toFixed(1)} GB, bebas ${(c.storage.free / 1073741824).toFixed(1)} GB${c.storage.persisted ? ', persisten' : ''}`), L('Mode terpilih', r.mode + ` (maks ${r.maxDim}px, ${r.poses} pose tes)`), L('AI diizinkan', r.aiAllowed ? 'ya' : 'tidak')),
    r.reasons.length ? h('ul', {}, r.reasons.map((x) => h('li', {}, x))) : null, h('p', { class: 'hint' }, 'Jalur geometri/PSD (tanpa AI) selalu tersedia dan tidak membutuhkan internet maupun model.'));
  dialog({ title: 'Perangkat & kemampuan', body, width: 520 });
}

// ============ ar_progress ============
registerPanel({
  id: 'ar_progress', only: 'autorig', title: 'Progres', icon: 'timeline', dock: 'bottom', events: [...EV, 'ar:log'],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = '';
    const sk = () => { const S = S_(); return S ? JSON.stringify(S.done) + AR.log.length + (AR.busy ? AR.busy.label : '') : 'none'; };
    function build() {
      body.replaceChildren(); const S = S_(); if (!S) return; const chips = STAGES.map((st) => { const on = S.done[st], cur = AR.busy?.stage === st; return h('span', { class: 'ar-stage' + (on ? ' done' : '') + (cur ? ' cur' : '') }, (on ? '✓ ' : '') + STAGE_LABEL[st]); });
      body.append(h('div', { class: 'ar-stages' }, ...chips), h('div', { class: 'btnrow' }, button('Salin log', () => { navigator.clipboard?.writeText(AR.log.join('\n')).then(() => toast('Log disalin'), () => toast('Gagal menyalin', 'err')); }, { cls: 'sm' })), h('pre', { class: 'ar-log' }, AR.log.slice(-40).join('\n') || 'Belum ada aktivitas.'));
      const lg = body.querySelector('.ar-log'); if (lg) lg.scrollTop = lg.scrollHeight;
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } } };
  },
});

// ============ ar_analysis ============
registerPanel({
  id: 'ar_analysis', only: 'autorig', title: 'Analisis & Layer', icon: 'layers', dock: 'left', events: [...EV, 'ar:select'],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = '';
    const sk = () => { const S = S_(); return S ? [S.mode, JSON.stringify(S.done), S.layers?.length, AR.active.layer, S.lm ? 1 : 0, S.mode === 'psd' ? S.P?.entries.map((e) => e.part + (e.manual ? 'm' : '')).join(',') : '', AR.mirrorLM].join('|') : 'none'; };
    function build() {
      body.replaceChildren(); const S = S_(); if (!S?.mode) { body.append(h('div', { class: 'empty' }, 'Impor karakter dulu.')); return; }
      // analisis
      const A = S.analysis; const rows = [];
      if (S.lm) {
        const H = S.H(); rows.push(h('p', { class: 'hint' }, `Tinggi badan terdeteksi ±${Math.round(H)} px${A?.conf != null ? ` • keyakinan ${(typeof A.conf === 'number' ? A.conf * 100 : 0).toFixed(0)}%` : ''}${A?.pose ? ` • pose: ${A.pose}` : ''}${A?.skirt ? ' • rok/gaun terdeteksi' : ''}`));
        rows.push(h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: !!AR.mirrorLM, onchange: (e) => { AR.mirrorLM = e.target.checked; } }), h('span', {}, 'Cermin kiri↔kanan saat geser sendi')));
        const lms = S.landmarkList(); const num = (p, ax) => { const i = h('input', { type: 'number', class: 'mini', step: 1, value: Math.round(p[ax]) }); i.addEventListener('keydown', (e) => e.stopPropagation()); i.addEventListener('change', () => { const v = parseFloat(i.value); if (Number.isFinite(v)) { S.setLandmark(p.key, { x: ax === 'x' ? v : p.x, y: ax === 'y' ? v : p.y }, { mirror: !!AR.mirrorLM }); bus.emit('ar:change'); } }); return i; };
        rows.push(h('div', { class: 'ar-lm' }, lms.map((p) => h('div', { class: 'ar-lmrow' }, h('span', {}, p.label), num(p, 'x'), num(p, 'y')))));
        rows.push(h('p', { class: 'hint' }, 'Atau seret titik di kanvas dengan alat Landmark. Setelah mengubah, ulangi Separate Layers.'));
      } else rows.push(h('div', { class: 'empty' }, 'Belum dianalisis. Tekan "Analyze Character".'));
      body.append(section('Character Analysis', rows, { key: 'ar_an' }));
      // pemisahan layer
      const lay = [];
      if (S.mode === 'psd') {
        const ents = S.mappingTable(); const opts = [...PSD_PART_LIST.map((p) => [p.key, p.label]), ['ignore', 'Abaikan (latar/panduan)']]; lay.push(h('p', { class: 'hint' }, 'Pemetaan layer PSD → bagian tubuh (dari nama + posisi). Ubah bila salah, lalu tekan Separate Layers.'));
        const tb = h('div', { class: 'ar-map' });
        for (const e of ents) { const s = h('select', {}, opts.map(([v, t]) => h('option', { value: v }, t))); s.value = e.part || 'ignore'; s.addEventListener('change', () => { try { S.setMapping(e.idx, s.value); AR.note(`Pemetaan "${e.name}" → ${s.value}`); bus.emit('ar:change'); } catch (er) { toast(er.message, 'err'); } }); tb.append(h('div', { class: 'ar-maprow' + (e.needsReview ? ' review' : '') }, h('div', { class: 'ar-mapname', tip: (e.path || []).concat(e.name).join(' / ') }, (e.needsReview ? '! ' : e.manual ? '✎ ' : '') + e.name), h('small', {}, e.manual ? 'manual' : e.via + ' ' + Math.round((e.conf || 0) * 100) + '%'), s)); }
        lay.push(tb, row(button('Simpan pemetaan', () => { const j = S.exportMapping(); if (j) { download(new Blob([JSON.stringify(j, null, 1)], { type: 'application/json' }), (S.name || 'karakter') + '.kopemap.json'); toast('Pemetaan diunduh'); } }, { ic: 'save', cls: 'sm' }), button('Muat pemetaan', async () => { const f = await pickFiles('.json', false); if (!f[0]) return; try { const n = S.importMapping(JSON.parse(await f[0].text())); toast(n + ' entri dipetakan'); AR.note('Pemetaan dimuat: ' + n); bus.emit('ar:change'); } catch (er) { toast('Berkas pemetaan tidak valid: ' + er.message, 'err'); } }, { ic: 'open', cls: 'sm' })));
      }
      if (S.layers) {
        const list = h('div', { class: 'alist' }); for (const L of S.layers.slice().sort((a, b) => b.z - a.z)) {
          const r = h('div', { class: 'arow' + (AR.active.layer === L.key ? ' sel' : ''), onclick: () => { AR.active.layer = AR.active.layer === L.key ? null : L.key; bus.emit('ar:select'); bus.emit('ar:change'); } }, h('button', { class: 'ibtn sm', tip: 'Tampil/sembunyi di pratinjau', onclick: (ev) => { ev.stopPropagation(); L.visible = L.visible === false; if (S.items) { const it = S.items.find((x) => x.key === L.key); if (it) it.spec.visible = L.visible; } bus.emit('ar:change'); } }, icon(L.visible === false ? 'eyeoff' : 'eye', 13)), h('span', { class: 'bn' }, L.label), h('small', {}, `${L.w}×${L.h}${L.extended ? ' +' + L.extended + 'px isi' : ''}`), h('small', { class: 'tagik' }, L.bone || '')); list.append(r);
        }
        lay.push(list, h('p', { class: 'hint' }, 'Bagian tersembunyi hanya diisi dengan perluasan warna (tanpa AI) — hasilnya tidak selalu sempurna; periksa area sendi.'));
      } else if (S.mode !== 'psd') lay.push(h('div', { class: 'empty' }, 'Belum ada layer terpisah. Tekan "Separate Layers".'));
      body.append(section('Layer Separation' + (S.layers ? ` (${S.layers.length})` : ''), lay, { key: 'ar_sep' }));
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } } };
  },
});

// ============ ar_manual ============
registerPanel({
  id: 'ar_manual', only: 'autorig', title: 'Koreksi Manual', icon: 'pivot', dock: 'left', events: [...EV, 'ar:tool', 'ar:sam', 'ar:select'],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = '';
    const sk = () => { const S = S_(); return S ? [S.mode, !!S.seg, AR.tool, AR.active.part, AR.samPoints.length, !!AR.samMask, AR.brush.r, !!AR.busy, AR.samNeg, S.layers?.length].join('|') : 'none'; };
    const toolBtns = [['view', 'hand', 'Geser'], ['landmark', 'pivot', 'Landmark'], ['paint', 'brush', 'Kuas bagian'], ['sam', 'select', 'Klik-AI'], ['bone', 'bone', 'Bone'], ['weight', 'weight', 'Bobot']];
    function build() {
      body.replaceChildren(); const S = S_(); if (!S?.mode) { body.append(h('div', { class: 'empty' }, 'Impor karakter dulu.')); return; }
      body.append(h('div', { class: 'ar-tools' }, toolBtns.map(([k, ic, t]) => h('button', { class: 'btn sm' + (AR.tool === k && Stage.mode === 'edit' ? ' on' : ''), type: 'button', onclick: () => setTool(k) }, icon(ic, 14), h('span', {}, t)))));
      body.append(h('p', { class: 'hint' }, { view: 'Geser dengan seret, zoom dengan roda/cubit.', landmark: 'Seret titik hijau (sendi) di kanvas ke posisi yang benar.', paint: 'Pilih bagian lalu lukis di atas karakter untuk mengoreksi kepemilikan piksel (khusus PNG).', sam: 'Klik di karakter untuk memilih area (Shift/Alt+klik = kecualikan).', bone: 'Klik bone untuk memilih; seret pangkal = pindah, seret ujung = putar/panjang.', weight: 'Pilih bone aktif lalu lukis bobotnya di mesh.' }[AR.tool]));
      if (AR.tool === 'paint' || AR.tool === 'sam') {
        const parts = S.seg ? S.seg.parts : []; if (!parts.length) body.append(h('p', { class: 'hint' }, S.mode === 'psd' ? 'Mode PSD: koreksi lewat tabel pemetaan di panel Analisis & Layer.' : 'Jalankan "Separate Layers" dulu untuk mendapat peta bagian.'));
        else { const sel = h('select', {}, [h('option', { value: '' }, '— pilih bagian —'), ...parts.map((p) => h('option', { value: p.key }, p.label || p.key))]); sel.value = AR.active.part || ''; sel.addEventListener('change', () => { AR.active.part = sel.value || null; bus.emit('ar:select'); }); body.append(row(h('label', { class: 'f-label' }, 'Bagian'), sel)); }
      }
      if (AR.tool === 'paint' || AR.tool === 'weight') { const r = h('input', { type: 'range', min: 4, max: 120, step: 1, value: AR.brush.r }); r.addEventListener('input', () => { AR.brush.r = +r.value; v.textContent = r.value; bus.emit('ar:view'); }); const v = h('span', { class: 'val' }, AR.brush.r); body.append(h('div', { class: 'field slider' }, h('label', { class: 'f-label' }, 'Radius kuas'), r, v)); }
      if (AR.tool === 'sam') {
        const aiOk = AR.engine?.available().ok; const pts = AR.samPoints;
        body.append(h('p', { class: 'hint' }, aiOk ? `${pts.length} titik • ${AR.samMask ? 'masker siap' : 'belum ada masker'}. Model MobileSAM harus terunduh (Model AI).` : 'AI dimatikan pada mode/perangkat ini; pakai Kuas bagian (tanpa AI).'));
        body.append(h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: !!AR.samNeg, onchange: (e) => { AR.samNeg = e.target.checked; bus.emit('ar:sam'); } }), h('span', {}, 'Mode titik negatif (kecualikan)')));
        body.append(row(dis(button('Segmentasi AI', async () => { const r = await run('Segmentasi klik-AI', async (s) => { const o = await AR.engine.segmentPoints(s.src, AR.samPoints, { key: s.name + s.src.w, progress: (f, t) => { AR.progress = { stage: 'separate', frac: f, text: t }; if (AR.busy) { AR.busy.frac = f; AR.busy.text = t; } bus.emit('ar:progress'); } }); return o; }); if (r) { setSamMask(r.mask); AR.note(`SAM: area ${r.area} px`); if (!r.area) toast('Masker kosong — klik tepat pada karakter.', 'err'); bus.emit('ar:sam'); } }, { ic: 'cpu', cls: 'primary sm' }), !aiOk || !pts.length || !!AR.busy),
          dis(button('Terapkan ke bagian', () => { if (!AR.active.part) return toast('Pilih bagian dulu.', 'err'); try { const n = S.assignMask(AR.samMask, AR.active.part); AR.ownerVer++; toast(`${n} piksel ditetapkan ke bagian. Jalankan Separate Layers lagi.`); setSamMask(null); AR.samPoints = []; bus.emit('ar:change'); bus.emit('ar:sam'); } catch (e) { toast(e.message, 'err'); } }, { cls: 'sm' }), !AR.samMask || !S.seg),
          button('Hapus titik', () => { AR.samPoints = []; setSamMask(null); bus.emit('ar:sam'); }, { cls: 'sm' })));
      }
      body.append(h('p', { class: 'hint' }, 'Koreksi bone/bobot/mesh ada di panel Bone, Mesh & Bobot, dan IK/FK (kanan). Semua koreksi memengaruhi rig sebelum diterapkan ke proyek.'));
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } } };
  },
});

// ============ ar_test ============
registerPanel({
  id: 'ar_test', only: 'autorig', title: 'Tes Rig', icon: 'play', dock: 'bottom', events: [...EV, 'ar:mode'],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = '';
    const sk = () => { const S = S_(); return S ? [JSON.stringify(S.done), S.report?.when, Stage.mode, Stage.preview.playing, Stage.preview.key, AR.applied?.armId, !!AR.busy].join('|') : 'none'; };
    function build() {
      body.replaceChildren(); const S = S_(); if (!S?.mode) { body.append(h('div', { class: 'empty' }, 'Impor karakter dulu.')); return; }
      const busy = !!AR.busy; const rep = S.report;
      body.append(row(dis(button('Jalankan tes rig', () => stage.test(), { ic: 'check', cls: 'primary' }), busy || !S.done.weights), dis(button('Apply Rig', () => applyRig(), { ic: 'download', cls: 'primary' }), busy || !S.done.weights), dis(button(Stage.mode === 'pose' ? 'Kembali ke Edit' : 'Pratinjau pose', () => setStageMode(Stage.mode === 'pose' ? 'edit' : 'pose'), { ic: 'pose' }), !S.done.weights)));
      if (rep) {
        body.append(h('div', { class: 'ar-rep ' + (rep.pass ? 'ok' : 'bad') }, rep.pass ? `Lulus (${rep.warns} peringatan)` : `GAGAL ${rep.fails} pemeriksaan`), h('div', { class: 'ar-checks' }, rep.checks.map((c) => h('div', { class: 'ar-check ' + c.status }, h('b', {}, c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✗'), h('span', {}, c.name), h('small', {}, c.detail)))), rep.notes?.length ? h('div', { class: 'hint' }, rep.notes.join(' ')) : null);
      } else body.append(h('p', { class: 'hint' }, S.done.weights ? 'Belum diuji. Tekan "Jalankan tes rig".' : 'Selesaikan sampai Auto Weight untuk menguji.'));
      // gerak uji
      const mv = h('div', { class: 'ar-motions' }); for (const [k, d] of Object.entries(MOTIONS)) mv.append(h('button', { class: 'btn sm' + (Stage.preview.playing && Stage.preview.key === k ? ' on' : ''), type: 'button', onclick: () => { try { if (Stage.preview.playing && Stage.preview.key === k) stopMotion(); else playMotion(k); } catch (e) { toast(e.message, 'err'); } bus.emit('ar:mode'); } }, d.label));
      body.append(section('Gerak uji (pratinjau)', [h('p', { class: 'hint' }, 'Putar template gerak di kanvas sebelum diterapkan. Seret kontrol oranye / ujung bone di mode Tes pose untuk menguji IK/FK.'), dis(mv, !S.done.bones), row(button('Hentikan & reset pose', () => { stopMotion(); resetPose(); }, { cls: 'sm' }))], { key: 'ar_mv' }));
      // timeline
      const armId = AR.applied?.armId; const arm = armId && sc().layers[armId]; const tl = [];
      if (arm?.autorig) { tl.push(h('p', { class: 'hint' }, 'Tambahkan sebagai aksi baru di Timeline (keyframe biasa: bisa diedit di Timeline/Graph Editor, onion skin, ekspor GIF/WebM/MP4).')); const g2 = h('div', { class: 'ar-motions' }); for (const [k, d] of Object.entries(MOTIONS)) g2.append(h('button', { class: 'btn sm', type: 'button', onclick: () => { try { const a = addMotion(arm, k); toast(`Aksi "${a.name}" ditambahkan (${a.length} frame). Tekan Space untuk memutar.`); } catch (e) { toast(e.message, 'err'); } } }, '+ ' + d.label)); tl.push(g2); }
      else tl.push(h('p', { class: 'hint' }, 'Terapkan rig (Apply Rig) dulu agar gerak bisa ditambahkan ke Timeline.'));
      body.append(section('Ke Timeline', tl, { key: 'ar_tl' }));
      // preset
      body.append(section('Simpan / muat rig', [row(dis(button('Unduh preset (.json)', () => { try { const j = S.exportPreset(); download(new Blob([JSON.stringify(j)], { type: 'application/json' }), (S.name || 'rig') + '.koperig.json'); toast('Preset rig diunduh'); } catch (e) { toast(e.message, 'err'); } }, { ic: 'download', cls: 'sm' }), !S.rigData), dis(button('Simpan ke perpustakaan', async () => { const n = await promptBox('Simpan preset rig', S.name || 'Rig', 'Nama preset:'); if (n) { await saveRigPreset(n, S.rigData.rig); toast('Disimpan di panel Rig → Preset'); } }, { ic: 'save', cls: 'sm' }), !S.rigData), button('Muat preset…', async () => { const f = await pickFiles('.json', false); if (!f[0]) return; await run('Muat preset rig', async (s) => { const r = await s.importPreset(JSON.parse(await f[0].text())); toast(`Preset dimuat: ${r.bones} bone${r.layersRebuilt ? ', mesh & bobot dibangun ulang' : ' (pisahkan layer lalu buat mesh/bobot)'}`); }); }, { ic: 'open', cls: 'sm' })), h('p', { class: 'hint' }, 'Rig yang sudah diterapkan tersimpan otomatis bersama proyek (.kopeproject) dan bisa dipakai ulang tanpa internet.')], { key: 'ar_pre', open: false }));
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } } };
  },
});
