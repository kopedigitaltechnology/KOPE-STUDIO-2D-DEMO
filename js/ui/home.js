/**
 * KOPE STUDIO - home.js : Beranda (layar awal sebelum masuk editor), dialog Privasi & kebijakan, dialog Pengaturan (⚙).
 * Tanpa jaringan: proyek dibuat/dibuka dari IndexedDB atau dibangun lokal (proyek tutorial). Satu-satunya tautan keluar
 * adalah tautan navigasi "Pengembang" (tab baru, noopener) — bukan koneksi data.
 */
import { h, pickFiles } from '../core/util.js';
import { App } from '../core/app.js';
import { bus } from '../core/bus.js';
import { APP_VERSION } from '../core/version.js';
import { icon } from './icons.js';
import { dialog, toast, confirmBox, alertBox, prefGet, prefSet } from './widgets.js';
import { Tutorial, openGuide } from './tutorial.js';
import { listProjects, openProject, deleteProject, newProjectFresh, importProjectFile, openBuiltProject, checkRecovery, recoverAutosave, discardAutosave } from '../engine/project.js';

export const DEV_NAME = 'kopedigitaltechnology.my.id';
export const DEV_URL = 'https://kopedigitaltechnology.my.id'; // tautan NAVIGASI saja (lihat NAV_ONLY di tools/audit.mjs); bukan koneksi data, tidak ada di CSP connect-src
export const MAX_FPS = 120;
export const FPS_CHOICES = [12, 24, 30, 60, 90, 120];
export const RATIOS = [
  { id: '16:9', d: 'Lanskap · YouTube, TV', sizes: [[854, 480], [1280, 720], [1920, 1080], [3840, 2160]], def: 2 },
  { id: '9:16', d: 'Vertikal · Reels, TikTok, Shorts', sizes: [[540, 960], [720, 1280], [1080, 1920]], def: 2 },
  { id: '1:1', d: 'Persegi · feed', sizes: [[720, 720], [1080, 1080]], def: 1 },
  { id: '4:5', d: 'Potret · feed', sizes: [[864, 1080], [1080, 1350]], def: 1 },
  { id: '4:3', d: 'Klasik', sizes: [[1024, 768], [1440, 1080]], def: 1 },
  { id: '21:9', d: 'Sinematik lebar', sizes: [[1920, 810], [2560, 1080]], def: 1 },
  { id: 'kustom', d: 'Ukuran sendiri', sizes: [], def: 0 },
];
const SIZE_NAME = { 480: 'SD', 720: 'HD', 960: '', 1080: 'Full HD', 2160: '4K' };

/** validasi & normalisasi isian beranda → spesifikasi proyek (murni; dites di Node). Dimensi dibuat genap (kebutuhan encoder video). */
export function homeSpec({ name = '', w = 1920, hgt = 1080, fps = 30, seconds = 10 } = {}) {
  const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')));
  const W = Math.round(num(w)), H = Math.round(num(hgt)), F = Math.round(num(fps)), S = num(seconds);
  if (!Number.isFinite(W) || !Number.isFinite(H) || W < 16 || H < 16 || W > 8192 || H > 8192) return { error: 'Ukuran harus antara 16 dan 8192 piksel.' };
  if (!Number.isFinite(F) || F < 1 || F > MAX_FPS) return { error: `FPS harus antara 1 dan ${MAX_FPS}.` };
  if (!Number.isFinite(S) || S < 1 || S > 600) return { error: 'Durasi harus antara 1 dan 600 detik.' };
  const even = (n) => n - (n % 2);
  return { name: String(name).trim().slice(0, 80) || 'Proyek Baru', width: even(W), height: even(H), fps: F, duration: Math.max(1, Math.round(S * F)) };
}

const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
let cfg = { run: () => {}, goWorkspace: () => {} };
let el = null, entered = false, pendingRec = null;
const st = { name: 'Proyek Baru', ratio: '16:9', sizeIdx: 2, cw: 1920, ch: 1080, fps: 30, seconds: 10, tutThumb: '' };

export const configure = (o) => { cfg = { ...cfg, ...o }; };
export const isOpen = () => !!el?.classList.contains('show');

function devLink(cls = '') { return h('a', { class: 'home-dev ' + cls, href: DEV_URL, target: '_blank', rel: 'noopener noreferrer', tip: 'Membuka situs pengembang di tab baru' }, icon('globe', 14), DEV_NAME); }

// ---------- privasi & kebijakan ----------
const PRIVACY = [
  ['Ringkas', 'KOPE STUDIO 2D berjalan sepenuhnya di peramban Anda. Tidak ada akun, tidak ada server aplikasi, tidak ada pelacak/analitik/iklan, tidak ada AI API, dan tidak ada pembuatan gambar oleh AI. Karya Anda tetap milik Anda.'],
  ['Data yang disimpan di perangkat ini', 'Proyek, aset, riwayat versi, dan autosave disimpan di IndexedDB (format proyek .kopeproject). Preferensi tampilan (tata letak panel, mode tutorial, pilihan beranda) disimpan sebagai setelan kecil di penyimpanan lokal peramban dengan awalan "kope" (bukan isi proyek). Catatan keamanan lokal (status blokir bila perlindungan integritas terpicu) disimpan di basis data terpisah dan tidak ikut terhapus oleh "Hapus semua data lokal", agar fitur blokir tidak bisa dilewati begitu saja.'],
  ['Yang keluar dari perangkat', 'Proyek Anda tidak pernah diunggah. Satu-satunya koneksi keluar yang diizinkan kebijakan keamanan (CSP) adalah ke daftar host tertentu untuk mengunduh runtime/model AI lokal yang OPSIONAL di Auto Rig (cdn.jsdelivr.net, github.com, *.githubusercontent.com, huggingface.co, *.hf.co). Unduhan hanya terjadi bila Anda menekan tombol Unduh di panel Model AI; setelah terpasang, model berjalan offline di perangkat.'],
  ['Tautan keluar', `Tautan "Pengembang" (${DEV_NAME}) hanya membuka situs pengembang di tab baru, seperti tautan biasa. Aplikasi tidak mengirim data apa pun ke sana. Situs itu memiliki kebijakannya sendiri.`],
  ['Kendali Anda', 'Ekspor proyek (.kopeproject) untuk cadangan kapan saja. Hapus semua data lokal lewat ⚙ Pengaturan atau Bantuan → "Hapus semua data lokal (privasi)…". Anda juga bisa menghapus data situs lewat pengaturan peramban.'],
  ['Keamanan', 'Aplikasi memakai Content-Security-Policy ketat, Trusted Types, dan Subresource Integrity pada build rilis; berkas SVG/PSD yang diimpor dibersihkan dari skrip dan tautan luar. Tidak ada jaminan keamanan mutlak: simpan cadangan proyek penting di tempat lain.'],
  ['Perubahan & pengembang', `Perubahan kebijakan dicatat di CHANGELOG. Teks ini ringkasan teknis perilaku aplikasi, bukan nasihat hukum. Pengembang: ${DEV_NAME}.`],
];
export function privacyDialog() {
  const body = h('div', { class: 'policy' }, PRIVACY.map(([t, p]) => h('section', {}, h('h5', {}, t), h('p', {}, p))), h('p', { class: 'policy-dev' }, 'Pengembang web: ', devLink()), h('small', {}, `KOPE STUDIO 2D v${APP_VERSION}`));
  return dialog({ title: 'Privasi & kebijakan', width: 620, cls: 'tall', body, buttons: [{ label: 'Tutup', primary: true }] });
}

// ---------- pengaturan (⚙) ----------
export function appSettingsDialog() {
  const sec = (t, ...kids) => h('section', { class: 'set-sec' }, h('h5', {}, t), ...kids);
  const row = (label, ...els) => h('div', { class: 'drow' }, h('label', {}, label), h('div', { class: 'dctl' }, ...els));
  const homeChk = h('input', { type: 'checkbox' }); homeChk.checked = prefGet('home.show', true) !== false; homeChk.addEventListener('change', () => prefSet('home.show', homeChk.checked));
  const seen = h('small', {}, `${Tutorial.seenCount()} panduan sudah dibaca`);
  const body = h('div', { class: 'settings' },
    sec('Tutorial', row('Tampilan panduan', Tutorial.modeSelect()), row('Riwayat', h('button', { class: 'btn sm', type: 'button', onclick: () => { Tutorial.resetSeen(); seen.textContent = '0 panduan sudah dibaca'; toast('Semua panduan akan tampil lagi'); } }, 'Tampilkan ulang semua panduan'), seen), row('Panduan', h('button', { class: 'btn sm', type: 'button', onclick: () => openGuide() }, 'Buka daftar panduan fitur'))),
    sec('Beranda', row('Saat aplikasi dibuka', h('label', { class: 'chk' }, homeChk, 'Tampilkan beranda'))),
    sec('Privasi & data', row('Kebijakan', h('button', { class: 'btn sm', type: 'button', onclick: () => privacyDialog() }, 'Privasi & kebijakan')), row('Data lokal', h('button', { class: 'btn sm danger', type: 'button', onclick: () => cfg.run('help.wipe') }, 'Hapus semua data lokal…'))),
    sec('Aplikasi', row('Bantuan', h('button', { class: 'btn sm', type: 'button', onclick: () => cfg.run('help.keys') }, 'Pintasan keyboard'), h('button', { class: 'btn sm', type: 'button', onclick: () => cfg.run('help.about') }, 'Tentang'), h('button', { class: 'btn sm', type: 'button', onclick: () => cfg.run('help.diag') }, 'Diagnostik'))),
    sec('Pengembang', h('p', { class: 'msg' }, 'Web pengembang: ', devLink()), h('small', {}, `KOPE STUDIO 2D v${APP_VERSION}`)));
  return dialog({ title: 'Pengaturan', width: 560, cls: 'tall', body, buttons: [{ label: 'Selesai', primary: true }] });
}

// ---------- beranda ----------
async function leaveOk() {
  if (pendingRec) {
    const rec = pendingRec;
    if (await confirmBox(`Ada autosave "${rec.name}" (${when(rec.time)}) yang belum dipulihkan. Pulihkan sekarang? (Pilih "Buang" untuk menghapusnya dan melanjutkan.)`, 'Pulihkan proyek', 'Pulihkan')) { await doRecover(); return false; }
    await discardAutosave().catch(() => {}); pendingRec = null;
  }
  if (entered && App.dirty && !(await confirmBox('Proyek yang sedang terbuka punya perubahan yang belum disimpan. Lanjutkan dan buang perubahan itu?', 'Perubahan belum disimpan', 'Lanjutkan'))) return false;
  return true;
}
async function doRecover() {
  try { const p = await recoverAutosave(); pendingRec = null; if (p) { bus.emit('project:replaced'); close(); toast('Proyek dipulihkan dari autosave'); } else await alertBox('Autosave tidak bisa dibaca.', 'Gagal memulihkan'); }
  catch (e) { await alertBox(e.message || String(e), 'Gagal memulihkan'); }
}
function close(ws) {
  if (!el) return; el.classList.remove('show'); document.body.classList.remove('home-open'); entered = true;
  if (ws) cfg.goWorkspace(ws); Tutorial.arm(true); bus.emit('home:closed'); bus.emit('resize'); setTimeout(() => bus.emit('resize'), 120);
}
export const hide = () => close();

async function createProject() {
  const spec = homeSpec({ name: st.name, w: st.cw, hgt: st.ch, fps: st.fps, seconds: st.seconds });
  if (spec.error) return toast(spec.error, 'err');
  if (!(await leaveOk())) return;
  newProjectFresh(spec); close('draw'); toast(`Projek "${spec.name}" dibuat — ${spec.width}×${spec.height}, ${spec.fps} fps`);
  Tutorial.request('quick:alur');
}
async function openTutorialProject(btn) {
  if (!(await leaveOk())) return;
  if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Menyiapkan…'; }
  try {
    const { buildTutorialProject } = await import('../engine/tutorial/index.js');
    const p = buildTutorialProject(); openBuiltProject(p); close('animate'); toast('Projek tutorial dibuka — tekan Spasi untuk memutar');
  } catch (e) { console.error(e); await alertBox(e.message || String(e), 'Gagal membuka projek tutorial'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label || 'Buka tutorial'; } }
}

function chip(label, on, attrs, onclick, sub) { return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), ...attrs, onclick }, h('b', {}, label), sub ? h('small', {}, sub) : null); }

function buildForm(root) {
  const nameI = h('input', { type: 'text', class: 'wide', value: st.name, maxlength: 80, 'aria-label': 'Nama projek' }); nameI.addEventListener('input', () => { st.name = nameI.value; }); nameI.addEventListener('keydown', (e) => e.stopPropagation());
  const ratioBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'Rasio' }), sizeBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'Resolusi' }), fpsBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'FPS' });
  const cw = h('input', { type: 'number', min: 16, max: 8192, value: st.cw, 'aria-label': 'Lebar', class: 'num' }), ch = h('input', { type: 'number', min: 16, max: 8192, value: st.ch, 'aria-label': 'Tinggi', class: 'num' });
  const customBox = h('div', { class: 'custom-size' }, cw, h('span', {}, '×'), ch, h('small', {}, 'piksel (16–8192)'));
  const fpsI = h('input', { type: 'number', min: 1, max: MAX_FPS, value: st.fps, id: 'home-fps-custom', 'aria-label': 'FPS kustom', class: 'num' });
  const secI = h('input', { type: 'number', min: 1, max: 600, step: 0.5, value: st.seconds, 'aria-label': 'Durasi (detik)', class: 'num' });
  for (const i of [cw, ch, fpsI, secI]) i.addEventListener('keydown', (e) => e.stopPropagation());
  const summary = h('div', { class: 'home-summary', 'aria-live': 'polite' }), box = h('div', { class: 'ratio-box' }, h('span', {}));
  const err = h('div', { class: 'home-err' });
  const curRatio = () => RATIOS.find((r) => r.id === st.ratio) || RATIOS[0];
  const paint = () => {
    const r = curRatio(); ratioBox.replaceChildren(...RATIOS.map((x) => chip(x.id === 'kustom' ? 'Kustom' : x.id, x.id === st.ratio, { 'data-ratio': x.id }, () => { st.ratio = x.id; if (x.sizes.length) { st.sizeIdx = x.def; [st.cw, st.ch] = x.sizes[x.def]; cw.value = st.cw; ch.value = st.ch; } paint(); }, x.d.split(' · ')[0])));
    sizeBox.replaceChildren(...r.sizes.map(([w, hh], i) => chip(`${w}×${hh}`, i === st.sizeIdx && w === st.cw && hh === st.ch, { 'data-size': `${w}x${hh}` }, () => { st.sizeIdx = i; st.cw = w; st.ch = hh; cw.value = w; ch.value = hh; paint(); }, SIZE_NAME[Math.min(w, hh)] || '')));
    sizeBox.style.display = r.sizes.length ? '' : 'none'; customBox.style.display = r.id === 'kustom' ? '' : 'none';
    fpsBox.replaceChildren(...FPS_CHOICES.map((f) => chip(String(f), f === st.fps, { 'data-fps': String(f) }, () => { st.fps = f; fpsI.value = f; paint(); }, 'fps')));
    const spec = homeSpec({ name: st.name, w: st.cw, hgt: st.ch, fps: st.fps, seconds: st.seconds });
    err.textContent = spec.error || ''; summary.textContent = spec.error ? '' : `${spec.width}×${spec.height} · ${spec.fps} fps · ${st.seconds} detik = ${spec.duration} frame`;
    const k = Math.max(st.cw, st.ch) || 1, bw = Math.max(8, Math.round(120 * st.cw / k)), bh = Math.max(8, Math.round(120 * st.ch / k)); box.style.width = bw + 'px'; box.style.height = bh + 'px'; box.firstChild.textContent = st.ratio === 'kustom' ? '' : st.ratio;
    create.disabled = !!spec.error;
  };
  const onNum = () => { st.cw = parseFloat(cw.value) || 0; st.ch = parseFloat(ch.value) || 0; st.fps = parseFloat(fpsI.value) || 0; st.seconds = parseFloat(secI.value) || 0; paint(); };
  for (const i of [cw, ch, fpsI, secI]) i.addEventListener('input', onNum);
  const create = h('button', { type: 'button', class: 'btn primary lg', 'data-act': 'create', onclick: createProject }, icon('plus', 16), 'Buat projek & mulai');
  const lab = (t, ...k) => h('div', { class: 'f-row' }, h('label', {}, t), ...k);
  root.append(h('h2', {}, 'Buat projek baru'),
    lab('Nama', nameI), lab('Rasio', ratioBox), lab('Resolusi', sizeBox, customBox),
    lab('FPS (maks. ' + MAX_FPS + ')', fpsBox, h('div', { class: 'fps-custom' }, h('small', {}, 'atau ketik:'), fpsI)),
    lab('Durasi (detik)', secI), h('div', { class: 'home-prev' }, box, h('div', {}, summary, err)), create);
  paint();
}

async function fillRecent(listEl) {
  listEl.replaceChildren(h('p', { class: 'msg' }, 'Memuat…'));
  let ps = []; try { ps = await listProjects(); } catch { /* IndexedDB tidak tersedia */ }
  listEl.replaceChildren();
  if (!ps.length) listEl.append(h('p', { class: 'msg' }, 'Belum ada projek tersimpan di perangkat ini. Projek yang Anda simpan (File → Simpan) muncul di sini.'));
  for (const p of ps.slice(0, 30)) listEl.append(h('div', { class: 'pitem', 'data-pid': p.id }, p.thumb ? h('img', { src: p.thumb, class: 'pthumb', alt: '' }) : h('div', { class: 'pthumb' }), h('div', { class: 'pinfo' }, h('b', {}, p.name), h('small', {}, when(p.modified))),
    h('button', { class: 'btn primary sm', type: 'button', onclick: async () => { if (!(await leaveOk())) return; try { await openProject(p.id); close('animate'); toast('Projek dibuka: ' + p.name); } catch (e) { alertBox(e.message || String(e), 'Gagal membuka'); } } }, 'Buka'),
    h('button', { class: 'ibtn', type: 'button', tip: 'Hapus', onclick: async () => { if (await confirmBox(`Hapus projek "${p.name}" beserta semua versinya?`, 'Hapus', 'Hapus')) { await deleteProject(p.id); fillRecent(listEl); } } }, icon('trash', 16))));
}

function build() {
  const form = h('div', { class: 'card home-new' }), recent = h('div', { class: 'plist' }), banner = h('div', { class: 'home-banner', hidden: true });
  buildForm(form);
  const thumb = h('div', { class: 'tut-thumb' + (st.tutThumb ? ' has' : '') }, st.tutThumb ? h('img', { src: st.tutThumb, alt: 'Cuplikan projek tutorial' }) : h('span', {}, '16:9'));
  const tutBtn = h('button', { type: 'button', class: 'btn primary', 'data-act': 'open-tutorial', onclick: (e) => openTutorialProject(e.currentTarget) }, icon('play', 15), 'Buka tutorial');
  const tut = h('div', { class: 'card home-tut' }, thumb, h('div', { class: 'tut-info' }, h('small', { class: 'tag' }, 'Projek tutorial bawaan'), h('h3', {}, '16:9 60 fps'),
    h('p', {}, 'Contoh animasi rigging siap bongkar: berjalan ke kanan dan kiri, lari, naik dan turun sepeda (roda berputar), bicara dengan NPC, mengambil dan memegang barang, serta animasi di rumah: buka pintu dan tidur.'), h('div', { class: 'tags' }, ['Walk cycle', 'Run cycle', 'Sepeda', 'IK kaki', 'Dialog', 'Pintu', 'Kamera & parallax'].map((t) => h('span', {}, t))), tutBtn));
  const importBtn = h('button', { type: 'button', class: 'btn sm', 'data-act': 'import', onclick: async () => { const f = (await pickFiles('.kopeproject,.zip,application/zip'))[0]; if (!f) return; if (!(await leaveOk())) return; try { await importProjectFile(f); close('animate'); toast('Projek diimpor'); } catch (e) { alertBox(e.message || String(e), 'Gagal impor'); } } }, icon('upload', 14), 'Impor .kopeproject');
  const rec = h('div', { class: 'card home-recent' }, h('div', { class: 'card-head' }, h('h3', {}, 'Projek tersimpan'), importBtn), recent);
  const back = h('button', { type: 'button', class: 'btn sm', 'data-act': 'back', onclick: () => close() }, icon('left', 14), 'Kembali ke projek');
  back.hidden = !entered;
  const top = h('header', { class: 'home-top' }, h('div', { class: 'logo' }, h('b', {}, 'KOPE'), h('span', {}, 'STUDIO 2D')), h('small', { class: 'home-ver' }, 'v' + APP_VERSION), h('div', { class: 'spacer' }), back,
    h('button', { type: 'button', class: 'btn sm', 'data-act': 'guide', onclick: () => openGuide() }, icon('book', 14), h('span', { class: 'lbl' }, 'Panduan')),
    h('button', { type: 'button', class: 'ibtn gear', 'data-act': 'settings', tip: 'Pengaturan', 'aria-label': 'Pengaturan', onclick: () => appSettingsDialog() }, icon('gear', 20)));
  const hero = h('section', { class: 'home-hero' }, h('h1', {}, 'Animasi 2D lewat rigging'), h('p', {}, 'Gambar karakter, pasang tulang, gerakkan. Tanpa AI, tanpa server — projek tersimpan di perangkat Anda.'));
  const foot = h('footer', { class: 'home-foot' }, h('button', { type: 'button', class: 'link', 'data-act': 'privacy', onclick: () => privacyDialog() }, icon('shield', 14), 'Privasi & kebijakan'),
    h('button', { type: 'button', class: 'link', onclick: () => openGuide() }, icon('book', 14), 'Panduan fitur'), h('button', { type: 'button', class: 'link', onclick: () => cfg.run('help.about') }, icon('info', 14), 'Tentang'),
    h('div', { class: 'spacer' }), h('span', { class: 'dev' }, icon('code', 14), 'Pengembang web: ', devLink()));
  const root = h('div', { id: 'home', class: 'home', role: 'main', 'aria-label': 'Beranda KOPE STUDIO 2D' }, top, h('div', { class: 'home-scroll' }, banner, hero, h('div', { class: 'home-grid' }, form, h('div', { class: 'home-side' }, tut, rec))), foot);
  root._refresh = async () => {
    back.hidden = !entered; fillRecent(recent);
    banner.replaceChildren(); banner.hidden = !pendingRec;
    if (pendingRec) { const r = pendingRec; banner.append(icon('warn', 16), h('span', {}, `Ditemukan autosave "${r.name}" (${when(r.time)}) yang lebih baru dari yang tersimpan.`), h('button', { type: 'button', class: 'btn primary sm', 'data-act': 'recover', onclick: doRecover }, 'Pulihkan'), h('button', { type: 'button', class: 'btn sm', 'data-act': 'discard', onclick: async () => { await discardAutosave().catch(() => {}); pendingRec = null; banner.hidden = true; toast('Autosave dibuang'); } }, 'Buang')); }
  };
  root._thumb = (url) => { st.tutThumb = url; thumb.classList.add('has'); thumb.replaceChildren(h('img', { src: url, alt: 'Cuplikan projek tutorial' })); };
  return root;
}

/** tampilkan beranda. Dipanggil saat boot dan dari tombol "Beranda" di editor. */
export async function show() {
  Tutorial.arm(false);
  el?.remove(); el = build(); document.body.append(el); document.body.classList.add('home-open'); el.classList.add('show');
  try { pendingRec = await checkRecovery(); } catch { pendingRec = null; }
  await el._refresh();
  bus.emit('home:opened'); loadThumb();
}
async function loadThumb() {
  if (st.tutThumb) return;
  try { const m = await import('../engine/tutorial/index.js'); const url = await m.tutorialThumbnail?.(); if (url && el) el._thumb(url); } catch { /* cuplikan hanya hiasan */ }
}

export const Home = { configure, show, hide, isOpen, privacyDialog, appSettingsDialog, spec: homeSpec };
