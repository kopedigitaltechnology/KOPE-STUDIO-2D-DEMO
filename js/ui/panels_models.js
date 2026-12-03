/**
 * KOPE STUDIO - panels_models.js : AI Model Manager.
 * Daftar model/runtime lokal: ukuran, perkiraan RAM, lisensi, status, unduh dengan progres + batal, verifikasi SHA-256, impor dari berkas,
 * URL kustom, hapus, pemakaian penyimpanan. Setelah terpasang, model dibaca dari IndexedDB ("kope-models"): tidak diunduh ulang & jalan offline.
 * Jujur: URL/hash di daftar belum diverifikasi dengan unduhan nyata; aplikasi mencatat hash saat unduhan pertama (TOFU) untuk dicocokkan manual.
 */
import { h, pickFiles } from '../core/util.js';
import { bus } from '../core/bus.js';
import { registerPanel } from './dock.js';
import { section, button, toast, confirmBox, dialog } from './widgets.js';
import { icon } from './icons.js';
import { AR, initAR } from './autorig_ctx.js';
import { modelFeasibility } from '../engine/autorig/capability.js';
import { REFERENCE_APPS, ORT_VERSION } from '../engine/autorig/models.js';

const fmtMB = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(1) + ' MB');
const STATUS = { none: ['Belum diunduh', 'none'], downloading: ['Mengunduh…', 'busy'], installed: ['Terpasang (offline)', 'ok'], error: ['Galat', 'bad'] };

registerPanel({
  id: 'ar_models', only: 'autorig', title: 'Model AI', icon: 'cpu', dock: 'right', events: ['ar:models', 'ar:loaded', 'ar:change'],
  build(root) {
    initAR(); const body = h('div', { class: 'pbody' }); root.append(body); let key = '', bars = new Map(), building = false, rtNote = null;
    const dl = async (m, url) => {
      if (AR.caps?.saveData && !AR.prefs.saveDataOk) { if (!(await confirmBox('Mode hemat data aktif di perangkat ini. Tetap unduh model?', 'Hemat data', 'Unduh'))) return; AR.prefs.saveDataOk = true; AR.savePrefs(); }
      try { AR.note(`Unduh ${m.def.id}…`); const rec = await AR.store.download(m.def.id, { url, onProgress: () => {} }); AR.note(`Unduh ${m.def.id} selesai (${fmtMB(rec.size)}, sha256 ${rec.sha256.slice(0, 12)}…)`); toast(`${m.def.name} terpasang (${fmtMB(rec.size)}). Siap dipakai offline.`, 'info', 4500); AR.engine?.dispose(); }
      catch (e) { AR.note(`Unduh ${m.def.id} gagal: ${e.message}`); if (e.code !== 'aborted') toast(e.message, 'err', 7000); else toast('Unduhan dibatalkan'); }
    };
    async function build() {
      if (building) return; building = true;
      try {
        await initAR(); const st = AR.store, list = await st.list(); const caps = AR.caps, rec = AR.rec; const us = await st.usage(); bars = new Map(); const kids = [];
        const online = navigator.onLine !== false;
        kids.push(section('Perangkat & penyimpanan', [
          h('p', { class: 'hint' }, `Mode ${rec.mode} • ${online ? 'online' : 'OFFLINE'} • model tersimpan ${fmtMB(us.models)}${us.quota != null ? ` • kuota ${fmtMB(us.quota)} (terpakai ${fmtMB(us.usage || 0)})` : ''}${st.persistent ? '' : ' • IndexedDB tidak ada: model hanya bertahan selama sesi'}`),
          rec.aiAllowed ? null : h('div', { class: 'ar-warn' }, icon('warn', 13), h('span', {}, 'AI dinonaktifkan di mode/perangkat ini (' + (rec.reasons[0] || rec.mode) + '). Jalur geometri/PSD tanpa AI tetap berfungsi penuh.')),
          h('div', { class: 'btnrow' }, button('Minta penyimpanan persisten', async () => { const ok = await st.requestPersist(); toast(ok ? 'Penyimpanan persisten diberikan (model tidak akan dihapus otomatis)' : 'Peramban tidak memberikan penyimpanan persisten (tetap bisa dipakai)'); }, { cls: 'sm' }), button('Cek mesin AI', async () => { rtNote = 'Memeriksa…'; build(); try { await AR.engine.init(); rtNote = `Mesin AI siap (runtime: ${AR.engine.runtime}).`; } catch (e) { rtNote = 'Belum siap: ' + e.message; } build(); }, { ic: 'cpu', cls: 'sm', tip: 'Memuat ONNX Runtime di Web Worker (butuh runtime terpasang)' })), rtNote ? h('p', { class: 'hint' }, rtNote) : null,
        ], { key: 'ar_mm_dev' }));
        const mk = (m) => {
          const d = m.def, fe = modelFeasibility({ ...d, status: m.status }, caps, rec); const [lab, cls] = STATUS[m.status] || STATUS.none; const url = h('input', { type: 'text', class: 'wide', placeholder: d.urls[0] ? 'URL kustom (opsional)' : 'URL berkas .onnx Anda sendiri', value: '' });
          st.customUrl(d.id).then((u) => { if (u) url.value = u; }); url.addEventListener('keydown', (e) => e.stopPropagation()); url.addEventListener('change', async () => { try { await st.setCustomUrl(d.id, url.value.trim() || null); toast('URL disimpan'); } catch (e) { toast(e.message, 'err'); url.value = ''; } });
          const prog = h('div', { class: 'ar-bar-track' + (m.status === 'downloading' ? '' : ' hide') }, h('div', { class: 'ar-bar-fill', style: { width: Math.round(m.progress?.pct || 0) + '%' } })); bars.set(d.id, prog);
          const acts = [];
          if (m.status === 'downloading') acts.push(button('Batal', () => st.cancel(d.id), { ic: 'close', cls: 'sm' }));
          else { const b = button(m.status === 'installed' ? 'Unduh ulang' : 'Unduh', () => dl(m), { ic: 'download', cls: 'primary sm' }); b.disabled = !online || !fe.ok || (!d.urls.length && !url.value.trim() && !(m.status === 'installed')); if (!d.urls.length) b.disabled = !online || !fe.ok; acts.push(b); }
          acts.push(button('Impor berkas…', async () => { const f = await pickFiles(d.ext === 'js' ? '.js' : d.ext === 'wasm' ? '.wasm' : '.onnx', false); if (!f[0]) return; try { const r = await st.importFile(d.id, f[0]); toast(`${d.name} diimpor (${fmtMB(r.size)})`); AR.engine?.dispose(); } catch (e) { toast(e.message, 'err', 6000); } }, { ic: 'upload', cls: 'sm', tip: 'Tanpa jaringan: pakai berkas yang sudah Anda unduh sendiri' }));
          if (m.status === 'installed') { acts.push(button('Verifikasi', async () => { const r = await st.verify(d.id); await dialog({ title: 'Verifikasi ' + d.name, body: h('div', {}, h('p', { class: 'msg' }, (r.ok ? '✓ ' : '✗ ') + r.note), r.sha256 ? h('p', { class: 'hint' }, 'SHA-256: ' + r.sha256) : null), width: 460 }); }, { ic: 'check', cls: 'sm' })); acts.push(button('Hapus', async () => { if (await confirmBox(`Hapus ${d.name} dari perangkat? (${fmtMB(m.size)})`, 'Hapus model', 'Hapus')) { await AR.engine?.unload?.(d.id).catch(() => {}); await st.remove(d.id); toast('Model dihapus'); } }, { ic: 'trash', cls: 'sm' })); }
          return h('div', { class: 'ar-model ' + cls }, h('div', { class: 'ar-mhead' }, h('b', {}, d.name), h('span', { class: 'ar-pill ' + cls }, lab)),
            h('div', { class: 'hint' }, d.desc), h('div', { class: 'ar-meta' }, `Unduhan ±${d.sizeMB} MB • RAM puncak ±${d.ramMB || '—'} MB • Lisensi: `, h('a', { href: d.licenseUrl, target: '_blank', rel: 'noopener' }, d.license), ' • ', h('a', { href: d.source, target: '_blank', rel: 'noopener' }, 'sumber')),
            fe.reasons.length ? h('div', { class: fe.ok ? 'hint' : 'ar-warn' }, icon('warn', 12), h('span', {}, fe.reasons.join(' '))) : null, prog,
            m.status === 'installed' ? h('div', { class: 'hint' }, `Tersimpan ${fmtMB(m.size)} • ${m.installedAt ? new Date(m.installedAt).toLocaleString('id-ID') : ''} • SHA-256 ${m.sha256?.slice(0, 16)}… ${d.sha256 ? (m.hashMatchesRegistry ? '(cocok daftar)' : '(TIDAK cocok daftar)') : '(hash resmi belum ada di daftar — cocokkan manual dengan sumber)'} • dari ${m.source || '?'}`) : null,
            m.status === 'error' && m.error ? h('div', { class: 'ar-warn' }, icon('warn', 12), h('span', {}, m.error)) : null, h('div', { class: 'btnrow' }, ...acts), h('details', {}, h('summary', {}, 'URL kustom'), url), d.verified ? null : h('div', { class: 'hint' }, 'Belum diverifikasi: URL/hash di daftar belum diuji dengan unduhan nyata saat dikembangkan.'));
        };
        kids.push(section('Runtime (ONNX Runtime Web ' + ORT_VERSION + ')', [h('p', { class: 'hint' }, 'Mesin AI berjalan di Web Worker. Alternatif tanpa unduh: letakkan ort.min.js + berkas .wasm di folder vendor/ort/ pada server aplikasi.'), ...list.filter((m) => m.def.kind === 'runtime').map(mk)], { key: 'ar_mm_rt' }));
        kids.push(section('Model', list.filter((m) => m.def.kind === 'model').map(mk), { key: 'ar_mm_md' }));
        kids.push(section('Referensi aplikasi', [...REFERENCE_APPS.map((r) => h('div', { class: 'ar-ref' }, h('b', {}, r.name), h('span', { class: 'ar-pill none' }, r.status), h('div', { class: 'hint' }, r.note))), h('p', { class: 'hint' }, 'Tidak ada kode aplikasi pihak ketiga yang dibundel. Bobot model diunduh langsung dari sumbernya ke peramban Anda; tidak ada server perantara KOPE dan tidak ada gambar yang dikirim keluar.')], { key: 'ar_mm_ref', open: false }));
        body.replaceChildren(...kids.filter(Boolean)); key = list.map((m) => m.def.id + m.status + m.size).join(',') + online;
      } finally { building = false; }
    }
    const upd = () => { for (const [id, el] of bars) { const p = AR.store.progress.get(id); const f = el.firstChild; if (p && f) { el.classList.remove('hide'); f.style.width = Math.round(p.pct) + '%'; } } };
    bus.on('ar:models', async () => { if (!AR.store) return; const list = await AR.store.list(); const k = list.map((m) => m.def.id + m.status + m.size).join(',') + (navigator.onLine !== false); if (k !== key) build(); else upd(); });
    window.addEventListener('online', () => build()); window.addEventListener('offline', () => build());
    return { refresh() { if (!key) build(); }, show() { build(); } };
  },
});
