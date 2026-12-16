/**
 * KOPE STUDIO - home.js : Beranda (daftar projek tersimpan otomatis + ikon "+" projek baru + kartu Belajar), dialog Privasi & kebijakan, dialog Pengaturan (⚙).
 * Tanpa jaringan: projek dibuat/dibuka dari IndexedDB atau dibangun lokal (projek contoh). Satu-satunya tautan keluar
 * adalah tautan navigasi "Pengembang" (tab baru, noopener) — bukan koneksi data.
 */
import { h, pickFiles } from '../core/util.js';
import { App } from '../core/app.js';
import { bus } from '../core/bus.js';
import { APP_VERSION } from '../core/version.js';
import { icon } from './icons.js';
import { dialog, toast, confirmBox, alertBox, promptBox, contextMenu, prefGet, prefSet } from './widgets.js';
import { Tutorial, openGuide } from './tutorial.js';
import * as Tour from './tour.js';
import { Orient } from './orient.js';
import { themePicker } from './theme.js';
import { accountSections } from './account.js';
import { ensureLogin } from './login.js';
import { Auth } from './session.js';
import { homeSpec, MAX_FPS } from '../core/homespec.js';
export { homeSpec, MAX_FPS };
import { LESSONS, REF_LESSONS, PATH, lessonById, PRACTICE, isPractice, uniqueName } from './tour_content.js';
import { listProjectsLite, openProject, deleteProject, createProject as saveNewProject, saveProject, flushProject, renameProject, duplicateProject, isListed, newProjectFresh, importProjectFile, openBuiltProject, checkRecovery, recoverAutosave, discardAutosave } from '../engine/project.js';

export const DEV_NAME = 'kopedigitaltechnology.my.id';
export const DEV_URL = 'https://kopedigitaltechnology.my.id'; // tautan NAVIGASI saja (lihat NAV_ONLY di tools/audit.mjs); bukan koneksi data, tidak ada di CSP connect-src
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

const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const st = { name: 'Proyek Baru', ratio: '16:9', sizeIdx: 2, cw: 1920, ch: 1080, fps: 30, tutThumb: '' };

let cfg = { run: () => {}, goWorkspace: () => {} };
let el = null, entered = false, pendingRec = null;
export const configure = (o) => { cfg = { ...cfg, ...o }; };
export const isOpen = () => !!el?.classList.contains('show');
/** Beranda boleh dilihat tanpa login; MASUK ke projek (baru/buka/tutorial/impor/pulihkan) meminta login dulu (MODE DEMO). false bila dibatalkan. */
const gate = async () => !!(await ensureLogin());

function devLink(cls = '') { return h('a', { class: 'home-dev ' + cls, href: DEV_URL, target: '_blank', rel: 'noopener noreferrer', tip: 'Membuka situs pengembang di tab baru' }, icon('globe', 14), DEV_NAME); }

// ---------- privasi & kebijakan ----------
const PRIVACY = [
  ['Ringkas', 'FIHERA STUDIO 2D berjalan sepenuhnya di peramban Anda. Login saat ini hanya MODE DEMO: akun dibuat dan disimpan di perangkat ini saja (bukan server), tidak ada server aplikasi, tidak ada pelacak/analitik/iklan, tidak ada AI API, dan tidak ada pembuatan gambar oleh AI. Karya Anda tetap milik Anda.'],
  ['Akun (mode demo)', 'Login saat ini hanya DEMO. Akun (nama lengkap, username, email bila dipakai, UID, foto profil, nomor HP yang ditautkan) disimpan di IndexedDB perangkat ini (basis data "kope-auth"); sandi tidak disimpan polos, hanya hasil hash PBKDF2 dengan garam acak. Tidak ada server akun: tidak ada yang dikirim ke mana pun, dan kode verifikasi nomor HP / 2 langkah TIDAK dikirim lewat SMS, melainkan ditampilkan di layar. Sesi hanya di memori, jadi login diminta setiap aplikasi dibuka. Tombol Google/Facebook/Microsoft belum tersambung. "Hapus semua data lokal" ikut menghapus akun demo. Siapa pun yang memakai peramban + perangkat ini dapat membaca penyimpanan lokalnya, jadi ini bukan pengganti keamanan akun sungguhan di server.'],
  ['Data yang disimpan di perangkat ini', 'Proyek, aset, riwayat versi, dan autosave disimpan di IndexedDB (format proyek .kopeproject). Preferensi tampilan (tata letak panel, mode tutorial, pilihan beranda) disimpan sebagai setelan kecil di penyimpanan lokal peramban dengan awalan "kope" (bukan isi proyek). Catatan keamanan lokal (status blokir bila perlindungan integritas terpicu) disimpan di basis data terpisah dan tidak ikut terhapus oleh "Hapus semua data lokal", agar fitur blokir tidak bisa dilewati begitu saja.'],
  ['Yang keluar dari perangkat', 'Proyek Anda tidak pernah diunggah. Satu-satunya koneksi keluar yang diizinkan kebijakan keamanan (CSP) adalah ke daftar host tertentu untuk mengunduh runtime/model AI lokal yang OPSIONAL di Auto Rig (cdn.jsdelivr.net, github.com, *.githubusercontent.com, huggingface.co, *.hf.co). Unduhan hanya terjadi bila Anda menekan tombol Unduh di panel Model AI; setelah terpasang, model berjalan offline di perangkat.'],
  ['Tautan keluar', `Tautan "Pengembang" (${DEV_NAME}) hanya membuka situs pengembang di tab baru, seperti tautan biasa. Aplikasi tidak mengirim data apa pun ke sana. Situs itu memiliki kebijakannya sendiri.`],
  ['Info perangkat di dialog Ekspor', 'Kartu "Perangkat ini" membaca jumlah inti CPU, memori kasar, nama GPU, dan model/arsitektur yang diberikan peramban, hanya untuk menjelaskan kecepatan ekspor di perangkat Anda. Info ini tampil di layar saja: tidak dikirim, tidak disimpan, dan tidak dimasukkan ke proyek.'],
  ['Kendali Anda', 'Ekspor proyek (.kopeproject) untuk cadangan kapan saja. Hapus semua data lokal lewat ⚙ Pengaturan atau Bantuan → "Hapus semua data lokal (privasi)…". Anda juga bisa menghapus data situs lewat pengaturan peramban.'],
  ['Keamanan', 'Aplikasi memakai Content-Security-Policy ketat, Trusted Types, dan Subresource Integrity pada build rilis; berkas SVG/PSD yang diimpor dibersihkan dari skrip dan tautan luar. Tidak ada jaminan keamanan mutlak: simpan cadangan proyek penting di tempat lain.'],
  ['Perubahan & pengembang', `Perubahan kebijakan dicatat di CHANGELOG. Teks ini ringkasan teknis perilaku aplikasi, bukan nasihat hukum. Pengembang: ${DEV_NAME}.`],
];
export function privacyDialog() {
  const body = h('div', { class: 'policy' }, PRIVACY.map(([t, p]) => h('section', {}, h('h5', {}, t), h('p', {}, p))), h('p', { class: 'policy-dev' }, 'Pengembang web: ', devLink()), h('small', {}, `FIHERA STUDIO 2D v${APP_VERSION}`));
  return dialog({ title: 'Privasi & kebijakan', width: 620, cls: 'tall', body, buttons: [{ label: 'Tutup', primary: true }] });
}

// ---------- pengaturan (⚙) ----------
export function appSettingsDialog() {
  const sec = (t, ...kids) => h('section', { class: 'set-sec' }, h('h5', {}, t), ...kids);
  const row = (label, ...els) => h('div', { class: 'drow' }, h('label', {}, label), h('div', { class: 'dctl' }, ...els));
  const homeChk = h('input', { type: 'checkbox' }); homeChk.checked = prefGet('home.show', true) !== false; homeChk.addEventListener('change', () => prefSet('home.show', homeChk.checked));
  const oc = Orient.getCfg(); const guardChk = h('input', { type: 'checkbox', 'data-act': 'orient-guard' }), autoChk = h('input', { type: 'checkbox', 'data-act': 'orient-auto' }); guardChk.checked = !!oc.guard; autoChk.checked = !!oc.auto;
  guardChk.addEventListener('change', () => Orient.setGuard(guardChk.checked)); autoChk.addEventListener('change', () => Orient.setAuto(autoChk.checked));
  const seen = h('small', {}, `${Tutorial.seenCount()} panduan sudah dibaca`);
  const body = h('div', { class: 'settings' },
    accountSections(), // FIHERA: foto profil · nama/UID/username · keamanan (nomor HP, 2 langkah) · keluar (MODE DEMO)
    sec('Tutorial', row('Tampilan panduan', Tutorial.modeSelect()), row('Riwayat', h('button', { class: 'btn sm', type: 'button', onclick: () => { Tutorial.resetSeen(); seen.textContent = '0 panduan sudah dibaca'; toast('Semua panduan akan tampil lagi'); } }, icon('refresh', 14), 'Tampilkan ulang semua panduan'), seen), row('Tutorial berlangkah', h('button', { class: 'btn sm', type: 'button', 'data-act': 'tours', onclick: () => toursDialog() }, icon('book', 14), 'Buka daftar pelajaran')), row('Panduan', h('button', { class: 'btn sm', type: 'button', onclick: () => openGuide() }, icon('book', 14), 'Buka daftar panduan fitur'))),
    sec('Beranda', row('Saat aplikasi dibuka', h('label', { class: 'chk' }, homeChk, 'Tampilkan beranda'))),
    sec('Tema tampilan', themePicker(), h('small', {}, 'Tema berlaku seketika di seluruh aplikasi dan tersimpan di perangkat ini.')),
    sec('Tampilan layar', row('Layar tegak', h('label', { class: 'chk' }, guardChk, 'Minta putar ke lanskap (HP/tablet)')), row('Ketukan pertama', h('label', { class: 'chk' }, autoChk, 'Layar penuh + kunci lanskap otomatis')),
      row('Sekarang', h('button', { class: 'btn sm', type: 'button', 'data-act': 'orient-now', onclick: async () => { const r = await Orient.enterLandscape(); toast(r.locked ? 'Layar penuh + lanskap terkunci' : r.fs ? 'Layar penuh aktif. ' + (r.why || 'Putar perangkat ke samping.') : 'Tidak bisa: ' + (r.why || 'ditolak peramban')); } }, icon('fullscreen', 14), 'Layar penuh + lanskap'), h('button', { class: 'btn sm', type: 'button', onclick: () => Orient.leaveFullscreen() }, icon('close', 14), 'Keluar layar penuh')),
      h('small', {}, 'Peramban hanya mengizinkan layar penuh dan kunci orientasi setelah Anda menyentuh layar. Bila layar tidak berputar, matikan "Kunci rotasi" di pengaturan cepat perangkat. iPhone/iPad tidak mengizinkan kunci orientasi; cukup putar perangkat.')),
    sec('Privasi & data', row('Kebijakan', h('button', { class: 'btn sm', type: 'button', onclick: () => privacyDialog() }, icon('shield', 14), 'Privasi & kebijakan')), row('Data lokal', h('button', { class: 'btn sm danger', type: 'button', onclick: () => cfg.run('help.wipe') }, icon('trash', 14), 'Hapus semua data lokal…'))),
    sec('Aplikasi', row('Bantuan', h('button', { class: 'btn sm', type: 'button', onclick: () => cfg.run('help.keys') }, icon('key', 14), 'Pintasan keyboard'), h('button', { class: 'btn sm', type: 'button', onclick: () => cfg.run('help.about') }, icon('info', 14), 'Tentang'), h('button', { class: 'btn sm', type: 'button', onclick: () => cfg.run('help.diag') }, icon('cpu', 14), 'Diagnostik'))),
    sec('Pengembang', h('p', { class: 'msg' }, 'Web pengembang: ', devLink()), h('small', {}, `FIHERA STUDIO 2D v${APP_VERSION}`)));
  return dialog({ title: 'Pengaturan', width: 560, cls: 'tall setdlg', tut: 'dlg:homeset', body, buttons: [{ label: 'Selesai', primary: true }] });
}

// ---------- beranda ----------
export const infoText = (i) => (i && i.w ? `${i.w}×${i.h} · ${i.fps} fps · ${i.sec} dtk` : '');
const lessonName = (l) => l.t.replace(/^\d+\.\s*/, '');

let builtRef = null, gridEl = null; // builtRef: projek bawaan (tutorial) yang dibangun di memori, belum ada di daftar

/** dialog pilihan: tombol "Batal" + opsi lain; mengembalikan nilai opsi yang dipilih ('cancel' bila ditutup) */
const choose = (msg, title, opts) => new Promise((res) => {
  let v = 'cancel';
  dialog({ title, body: h('p', { class: 'msg' }, msg), buttons: [{ label: 'Batal' }, ...opts.map((o) => ({ label: o.label, primary: !!o.primary, onClick: () => { v = o.value; } }))], onClose: () => res(v) });
});

/** simpan projek yang sedang terbuka (belum ada di daftar) sebagai projek baru di daftar */
async function saveCurrentCopy() {
  const p = App.project;
  if (p === builtRef && !/\(salinan\)$/.test(p.meta.name)) p.meta.name = (p.meta.name + ' (salinan)').slice(0, 80);
  await saveProject({ asNew: true, label: 'Salinan' }); builtRef = null; return App.project.meta.name;
}

/** boleh meninggalkan projek yang terbuka? Projek di daftar disimpan otomatis (senyap); projek yang belum di daftar menanyakan. */
async function leaveOk() {
  if (pendingRec) {
    const rec = pendingRec;
    if (await confirmBox(`Ada autosave "${rec.name}" (${when(rec.time)}) yang belum dipulihkan. Pulihkan sekarang? (Pilih "Buang" untuk menghapusnya dan melanjutkan.)`, 'Pulihkan proyek', 'Pulihkan')) { await doRecover(); return false; }
    await discardAutosave().catch(() => {}); pendingRec = null;
  }
  if (!entered) return true;
  if (isListed()) {
    try { await flushProject(); } catch (e) { return confirmBox(`Perubahan terakhir gagal disimpan (${e.message || e}). Lanjutkan dan buang perubahan itu?`, 'Gagal menyimpan', 'Lanjutkan'); }
    return true;
  }
  if (!App.dirty) return true;
  const a = await choose('Projek yang sedang terbuka belum ada di daftar projek dan punya perubahan. Simpan sebagai projek baru di daftar, atau buang perubahannya?', 'Simpan projek ini?', [{ label: 'Buang', value: 'discard' }, { label: 'Simpan ke daftar', value: 'save', primary: true }]);
  if (a === 'save') { try { toast(`Disimpan: "${await saveCurrentCopy()}"`); return true; } catch (e) { await alertBox(e.message || String(e), 'Gagal menyimpan'); return false; } }
  return a === 'discard';
}
async function doRecover() {
  if (!(await gate())) return;
  try { const p = await recoverAutosave(); pendingRec = null; if (p) { bus.emit('project:replaced'); close(); toast('Proyek dipulihkan dari autosave'); } else await alertBox('Autosave tidak bisa dibaca.', 'Gagal memulihkan'); }
  catch (e) { await alertBox(e.message || String(e), 'Gagal memulihkan'); }
}
function close(ws) {
  if (!el) return; el.classList.remove('show'); document.body.classList.remove('home-open'); entered = true;
  if (ws) cfg.goWorkspace(ws); Tutorial.arm(true); bus.emit('home:closed'); bus.emit('resize'); setTimeout(() => bus.emit('resize'), 120);
}
export const hide = () => close();
/** tandai bahwa editor sudah dipakai (beranda dimatikan di Pengaturan): projek terbuka dilindungi saat pindah */
export const enter = () => { entered = true; };

// ---------- projek baru (formulir HANYA muncul setelah ikon + diklik) ----------
let creating = false;
async function submitForm(dlg) {
  if (creating) return;
  const spec = homeSpec({ name: st.name, w: st.cw, hgt: st.ch, fps: st.fps });
  if (spec.error) return toast(spec.error, 'err');
  creating = true;
  try {
    if (!(await leaveOk())) return;
    try { spec.name = uniqueName(spec.name, (await listProjectsLite()).map((p) => p.name)); } catch { /* daftar tak terbaca: pakai nama apa adanya */ } // nama kembar → "Nama 2" agar kartu di Beranda tidak membingungkan
    await saveNewProject(spec); // langsung tersimpan → muncul di daftar Beranda dengan nama ini
    dlg?.close(); st.name = 'Proyek Baru'; builtRef = null;
    if (isOpen()) close('draw'); else cfg.goWorkspace('draw');
    toast(`Projek "${spec.name}" dibuat dan tersimpan — ${spec.width}×${spec.height}, ${spec.fps} fps`);
    Tutorial.request('quick:alur');
  } catch (e) { console.error(e); await alertBox(e.message || String(e), 'Gagal membuat projek'); }
  finally { creating = false; }
}
export function newProjectDialog() {
  if (!Auth.isLoggedIn()) { ensureLogin().then((u) => { if (u) newProjectDialog(); }); return null; } // tamu: login dulu, lalu formulir tampil
  const root = h('div', { class: 'home-new' }); let dlg = null;
  buildForm(root, () => dlg);
  dlg = dialog({ title: 'Projek baru', width: 520, cls: 'tall', body: root, buttons: [] });
  if (matchMedia('(pointer: coarse)').matches) document.activeElement?.blur?.(); // layar sentuh: jangan langsung memunculkan keyboard
  return dlg;
}

async function openTutorialProject(btn) {
  if (!(await gate())) return;
  if (!(await leaveOk())) return;
  if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Menyiapkan…'; }
  try {
    const { buildTutorialProject } = await import('../engine/tutorial/index.js');
    const p = buildTutorialProject(); openBuiltProject(p); builtRef = p; close('animate'); toast('Projek tutorial dibuka — tekan Spasi untuk memutar');
  } catch (e) { console.error(e); await alertBox(e.message || String(e), 'Gagal membuka projek tutorial'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label || 'Buka tutorial'; } }
}

function chip(label, on, attrs, onclick, sub) { return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), ...attrs, onclick }, h('b', {}, label), sub ? h('small', {}, sub) : null); }

function buildForm(root, getDlg) {
  const nameI = h('input', { type: 'text', class: 'wide', value: st.name, maxlength: 80, 'aria-label': 'Nama projek', id: 'home-name' }); nameI.addEventListener('input', () => { st.name = nameI.value; }); nameI.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !create.disabled) submitForm(getDlg()); });
  const ratioBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'Rasio' }), sizeBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'Resolusi' }), fpsBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'FPS' });
  const cw = h('input', { type: 'number', min: 16, max: 8192, value: st.cw, 'aria-label': 'Lebar', class: 'num' }), ch = h('input', { type: 'number', min: 16, max: 8192, value: st.ch, 'aria-label': 'Tinggi', class: 'num' });
  const customBox = h('div', { class: 'custom-size' }, cw, h('span', {}, '×'), ch, h('small', {}, 'piksel (16–8192)'));
  const fpsI = h('input', { type: 'number', min: 1, max: MAX_FPS, value: st.fps, id: 'home-fps-custom', 'aria-label': 'FPS kustom', class: 'num' });
  for (const i of [cw, ch, fpsI]) i.addEventListener('keydown', (e) => e.stopPropagation());
  const summary = h('div', { class: 'home-summary', 'aria-live': 'polite' }), box = h('div', { class: 'ratio-box' }, h('span', {}));
  const err = h('div', { class: 'home-err' });
  const curRatio = () => RATIOS.find((r) => r.id === st.ratio) || RATIOS[0];
  const paint = () => {
    const r = curRatio(); ratioBox.replaceChildren(...RATIOS.map((x) => chip(x.id === 'kustom' ? 'Kustom' : x.id, x.id === st.ratio, { 'data-ratio': x.id }, () => { st.ratio = x.id; if (x.sizes.length) { st.sizeIdx = x.def; [st.cw, st.ch] = x.sizes[x.def]; cw.value = st.cw; ch.value = st.ch; } paint(); }, x.d.split(' · ')[0])));
    sizeBox.replaceChildren(...r.sizes.map(([w, hh], i) => chip(`${w}×${hh}`, i === st.sizeIdx && w === st.cw && hh === st.ch, { 'data-size': `${w}x${hh}` }, () => { st.sizeIdx = i; st.cw = w; st.ch = hh; cw.value = w; ch.value = hh; paint(); }, SIZE_NAME[Math.min(w, hh)] || '')));
    sizeBox.style.display = r.sizes.length ? '' : 'none'; customBox.style.display = r.id === 'kustom' ? '' : 'none';
    fpsBox.replaceChildren(...FPS_CHOICES.map((f) => chip(String(f), f === st.fps, { 'data-fps': String(f) }, () => { st.fps = f; fpsI.value = f; paint(); }, 'fps')));
    const spec = homeSpec({ name: st.name, w: st.cw, hgt: st.ch, fps: st.fps });
    err.textContent = spec.error || ''; summary.textContent = spec.error ? '' : `${spec.width}×${spec.height} · ${spec.fps} fps · durasi otomatis (mengikuti isi animasi)`;
    const k = Math.max(st.cw, st.ch) || 1, bw = Math.max(8, Math.round(120 * st.cw / k)), bh = Math.max(8, Math.round(120 * st.ch / k)); box.style.width = bw + 'px'; box.style.height = bh + 'px'; box.firstChild.textContent = st.ratio === 'kustom' ? '' : st.ratio;
    create.disabled = !!spec.error;
  };
  const onNum = () => { st.cw = parseFloat(cw.value) || 0; st.ch = parseFloat(ch.value) || 0; st.fps = parseFloat(fpsI.value) || 0; paint(); };
  for (const i of [cw, ch, fpsI]) i.addEventListener('input', onNum);
  const create = h('button', { type: 'button', class: 'btn primary lg', 'data-act': 'create', onclick: () => submitForm(getDlg()) }, icon('plus', 16), 'Buat projek & mulai');
  const lab = (t, ...k) => h('div', { class: 'f-row' }, h('label', {}, t), ...k);
  root.append(h('p', { class: 'msg new-hint' }, 'Projek langsung tersimpan otomatis dan muncul di daftar Beranda sesuai namanya.'),
    lab('Nama', nameI), lab('Rasio', ratioBox), lab('Resolusi', sizeBox, customBox),
    lab('FPS (maks. ' + MAX_FPS + ')', fpsBox, h('div', { class: 'fps-custom' }, h('small', {}, 'atau ketik:'), fpsI)),
    h('p', { class: 'hint home-auto' }, 'Durasi tidak perlu diisi: panjang animasi otomatis mengikuti isi (bisa detik, menit, atau jam).'), h('div', { class: 'home-prev' }, box, h('div', {}, summary, err)), create);
  paint();
}

// ---------- tutorial berlangkah ----------
/** pastikan ada projek latihan yang terbuka (dibuat/dibuka bila perlu). false bila dibatalkan/gagal */
async function ensurePractice() {
  if (entered && isListed() && isPractice(App.project.meta.name)) { await flushProject().catch(() => {}); return true; }
  if (!(await leaveOk())) return false;
  try {
    const prev = (await listProjectsLite()).find((p) => isPractice(p.name));
    if (prev) await openProject(prev.id); else await saveNewProject(homeSpec({ name: PRACTICE, w: 1280, hgt: 720, fps: 24, seconds: 10 }));
    builtRef = null; toast(`Memakai projek "${App.project.meta.name}" untuk berlatih`); return true;
  } catch (e) { console.error(e); await alertBox(e.message || String(e), 'Gagal menyiapkan projek latihan'); return false; }
}
/** mulai pelajaran. Pelajaran jalur pemula memakai projek "Latihan Tutorial" (projek asli tidak berubah); tur referensi memakai projek yang terbuka. */
export async function startLesson(id, from = 0) {
  const lesson = lessonById(id); if (!lesson) return false;
  if (!(await gate())) return false;
  if (PATH.includes(id) && !(await ensurePractice())) return false;
  if (isOpen()) close();
  return Tour.start(id, from);
}
function nextAction() {
  const done = new Set(Tour.doneIds()), r = Tour.getResume();
  if (r) return { id: r.id, from: r.i, label: `Lanjutkan: ${lessonName(lessonById(r.id))}` };
  const nx = PATH.find((x) => !done.has(x));
  if (nx) return { id: nx, from: 0, label: done.size ? `Pelajaran berikutnya: ${lessonName(lessonById(nx))}` : 'Mulai tutorial' };
  return { id: PATH[0], from: 0, label: 'Ulangi tutorial dari awal' };
}
function lessonRow(l, done, resume, onStart) {
  const isRes = resume?.id === l.id;
  return h('div', { class: 'lsrow' + (done ? ' done' : '') + (isRes ? ' resume' : ''), 'data-lesson': l.id },
    h('span', { class: 'lsmark', 'aria-hidden': 'true' }, done ? icon('check', 14) : isRes ? icon('play', 12) : ''),
    h('div', { class: 'lsinfo' }, h('b', {}, l.t), h('small', {}, `${l.steps.length} langkah · ±${l.min} mnt · ${l.goal}`)),
    h('button', { class: 'btn sm' + (isRes ? ' primary' : ''), type: 'button', 'data-act': 'lesson', 'data-lesson': l.id, onclick: () => onStart(l.id, isRes ? resume.i : 0) }, isRes ? 'Lanjutkan' : done ? 'Ulangi' : 'Mulai'));
}
function learnBody(onStart, withRefs) {
  const done = new Set(Tour.doneIds()), resume = Tour.getResume();
  const wrap = h('div', { class: 'lessons' }, LESSONS.map((l) => lessonRow(l, done.has(l.id), resume, onStart)));
  if (withRefs) wrap.append(h('div', { class: 'lgroup' }, 'Tur referensi — satu langkah untuk setiap alat dan panel'), ...REF_LESSONS.map((l) => lessonRow(l, done.has(l.id), resume, onStart)));
  return wrap;
}
/** daftar pelajaran sebagai dialog (dibuka dari Beranda/Panduan/Pengaturan) */
export function toursDialog() {
  const body = h('div', { class: 'tours' }); let dlg = null;
  dlg = dialog({ title: 'Tutorial langkah demi langkah', width: 560, cls: 'tall', body, buttons: [{ label: 'Tutup', primary: true }] });
  body.append(h('p', { class: 'msg' }, 'Aplikasi menyorot bagian yang harus diklik, menjelaskan caranya, lalu lanjut sendiri begitu Anda melakukannya.'), learnBody((id, from) => { dlg.close(); startLesson(id, from); }, true));
  return dlg;
}
function welcome() {
  prefSet('onboard.seen', true);
  dialog({ title: 'Selamat datang di FIHERA STUDIO 2D', width: 460, cls: 'welcome', body: h('div', { class: 'welcome-body' },
    h('p', {}, 'Mulai dari tutorial singkat: Anda dituntun klik demi klik membuat animasi pertama — memasukkan gambar, menggambar, rigging, menggerakkan karakter, keyframe, auto rig, sampai ekspor.'),
    h('p', { class: 'msg' }, `${PATH.length} pelajaran pendek. Bisa dilewati, diulang, dan dilanjutkan kapan saja dari Beranda.`)),
  buttons: [{ label: 'Nanti saja' }, { label: 'Mulai tutorial', primary: true, onClick: () => { startLesson(PATH[0]); } }] });
}

// ---------- daftar projek ----------
async function openCard(p) {
  if (!(await gate())) return;
  if (entered && isListed() && App.project.id === p.id) { close(); return; } // projek yang sama: lanjutkan tanpa memuat ulang (riwayat undo tetap)
  if (!(await leaveOk())) return;
  try { await openProject(p.id); builtRef = null; close('animate'); toast('Projek dibuka: ' + p.name); } catch (e) { alertBox(e.message || String(e), 'Gagal membuka'); }
}
async function renameCard(p) {
  if (!(await gate())) return;
  const n = await promptBox('Ganti nama projek', p.name, 'Nama baru:'); if (!n || !n.trim() || n.trim() === p.name) return;
  try { await renameProject(p.id, n); toast('Nama projek diganti'); } catch (e) { await alertBox(e.message || String(e), 'Gagal mengganti nama'); }
  refreshGrid();
}
async function duplicateCard(p) {
  if (!(await gate())) return;
  try { if (App.project.id === p.id) await flushProject().catch(() => {}); const id = await duplicateProject(p.id); toast(id ? 'Projek digandakan' : 'Projek tidak ditemukan', id ? 'info' : 'err'); } catch (e) { await alertBox(e.message || String(e), 'Gagal menggandakan'); }
  refreshGrid();
}
async function deleteCard(p) {
  if (!(await gate())) return;
  const open = entered && App.project.id === p.id;
  if (!(await confirmBox(`Hapus projek "${p.name}" beserta semua versinya?${open ? ' Projek ini sedang terbuka; editor akan dikosongkan.' : ''} Ini tidak bisa dibatalkan.`, 'Hapus projek', 'Hapus'))) return;
  try { await deleteProject(p.id); if (open) { newProjectFresh({}); bus.emit('project:replaced'); } } catch (e) { await alertBox(e.message || String(e), 'Gagal menghapus'); }
  refreshGrid();
}
const refreshGrid = () => (gridEl ? fillProjects(gridEl) : Promise.resolve(0));

function projectCard(p) {
  const cur = entered && isListed() && App.project.id === p.id;
  const menuBtn = h('button', { class: 'ibtn', type: 'button', 'data-act': 'menu', tip: 'Ganti nama, gandakan, hapus', 'aria-label': 'Menu projek ' + p.name, onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.bottom + 2, [
    { label: cur ? 'Lanjutkan' : 'Buka', icon: 'folder', run: () => openCard(p) }, { label: 'Ganti nama…', icon: 'pencil', run: () => renameCard(p) }, { label: 'Gandakan', icon: 'copy', run: () => duplicateCard(p) }, { sep: true }, { label: 'Hapus…', icon: 'trash', run: () => deleteCard(p) }]); } }, icon('more', 18));
  return h('article', { class: 'pcard' + (cur ? ' cur' : ''), 'data-pid': p.id, 'data-name': p.name },
    h('button', { class: 'pthumbbtn', type: 'button', 'data-act': 'open', 'aria-label': (cur ? 'Lanjutkan ' : 'Buka ') + p.name, onclick: () => openCard(p) },
      p.thumb ? h('img', { src: p.thumb, class: 'pthumb', alt: '' }) : h('div', { class: 'pthumb' }, icon('layers', 22)), cur ? h('span', { class: 'pbadge' }, 'sedang dibuka') : null),
    h('div', { class: 'pmeta' }, h('b', { class: 'pttl', title: p.name }, p.name), h('small', {}, [infoText(p.info), when(p.modified)].filter(Boolean).join(' · '))),
    h('div', { class: 'pbtns' }, h('button', { class: 'btn primary sm', type: 'button', 'data-act': 'open', onclick: () => openCard(p) }, cur ? 'Lanjutkan' : 'Buka'), menuBtn));
}
/** kartu untuk projek terbuka yang belum ada di daftar (mis. salinan tutorial yang sudah diubah) */
function unsavedCard() {
  const p = App.project;
  return h('article', { class: 'pcard cur unsaved', 'data-pid': '__open', 'data-name': p.meta.name },
    h('button', { class: 'pthumbbtn', type: 'button', 'aria-label': 'Lanjutkan ' + p.meta.name, onclick: () => close() }, h('div', { class: 'pthumb' }, icon('layers', 22)), h('span', { class: 'pbadge warn' }, 'belum disimpan')),
    h('div', { class: 'pmeta' }, h('b', { class: 'pttl', title: p.meta.name }, p.meta.name), h('small', {}, 'Ada perubahan yang belum masuk daftar projek.')),
    h('div', { class: 'pbtns' }, h('button', { class: 'btn primary sm', type: 'button', 'data-act': 'save-open', onclick: async () => { try { toast(`Disimpan: "${await saveCurrentCopy()}"`); } catch (e) { await alertBox(e.message || String(e), 'Gagal menyimpan'); } refreshGrid(); } }, 'Simpan ke daftar'), h('button', { class: 'btn sm', type: 'button', onclick: () => close() }, 'Lanjutkan')));
}
async function fillProjects(grid) {
  const plus = h('button', { class: 'pnew', type: 'button', 'data-act': 'new', 'aria-label': 'Buat projek baru', onclick: () => newProjectDialog() }, h('span', { class: 'plus' }, icon('plus', 34)), h('b', {}, 'Projek baru'), h('small', {}, 'Ketuk untuk mengatur ukuran, rasio, dan FPS'));
  let ps = null; try { ps = await listProjectsLite(); } catch { /* IndexedDB tidak tersedia */ }
  grid.replaceChildren(plus);
  if (entered && !isListed() && App.dirty) grid.append(unsavedCard());
  if (ps === null) grid.append(h('p', { class: 'msg wide' }, 'Penyimpanan perangkat (IndexedDB) tidak tersedia, jadi daftar projek tidak bisa ditampilkan.'));
  else { if (!ps.length && !grid.querySelector('.unsaved')) grid.append(h('p', { class: 'msg pempty' }, 'Belum ada projek. Ketuk + untuk membuat yang pertama — projek tersimpan otomatis dan muncul di sini.')); for (const p of ps) grid.append(projectCard(p)); }
  return ps ? ps.length : 0;
}

function build() {
  gridEl = h('div', { class: 'pgrid', 'data-sec': 'projects' });
  const banner = h('div', { class: 'home-banner', hidden: true });
  const act = nextAction(), doneN = Tour.doneIds().filter((i) => PATH.includes(i)).length;
  const learn = h('section', { class: 'card home-learn', 'data-sec': 'learn' },
    h('div', { class: 'card-head' }, h('h3', {}, 'Belajar membuat animasi'), h('small', { class: 'lcount' }, `${doneN} dari ${PATH.length} pelajaran selesai`)),
    h('div', { class: 'lprog' }, h('i', { style: { width: Math.round((doneN / PATH.length) * 100) + '%' } })),
    h('p', { class: 'lead' }, 'Tutorial langkah demi langkah langsung di aplikasi: bagian yang harus diklik disorot, caranya dijelaskan, dan lanjut otomatis begitu Anda mencobanya. Dari memasukkan gambar, menggambar, rigging, menggerakkan karakter, keyframe, sampai auto rig dan ekspor.'),
    h('button', { type: 'button', class: 'btn primary lg', 'data-act': 'learn', onclick: () => startLesson(act.id, act.from) }, icon('play', 16), act.label),
    h('details', { class: 'lessons-d' }, h('summary', {}, 'Semua pelajaran & tur alat/panel'), learnBody(startLesson, true)));
  const importBtn = h('button', { type: 'button', class: 'btn sm', 'data-act': 'import', onclick: async () => { const f = (await pickFiles('.kopeproject,.zip,application/zip'))[0]; if (!f) return; if (!(await gate())) return; if (!(await leaveOk())) return; try { await importProjectFile(f); builtRef = null; close('animate'); toast('Projek diimpor dan masuk ke daftar'); } catch (e) { alertBox(e.message || String(e), 'Gagal impor'); } } }, icon('upload', 14), 'Impor .kopeproject');
  const mine = h('section', { class: 'home-mine', 'data-sec': 'mine' }, h('div', { class: 'hsec-head' }, h('h2', {}, 'Projek saya'), importBtn), gridEl);
  const thumb = h('div', { class: 'tut-thumb' + (st.tutThumb ? ' has' : '') }, st.tutThumb ? h('img', { src: st.tutThumb, alt: 'Cuplikan projek tutorial' }) : h('span', {}, '16:9'));
  const tutBtn = h('button', { type: 'button', class: 'btn primary', 'data-act': 'open-tutorial', onclick: (e) => openTutorialProject(e.currentTarget) }, icon('play', 15), 'Buka contoh');
  const sample = h('section', { class: 'card home-tut', 'data-sec': 'sample' }, thumb, h('div', { class: 'tut-info' }, h('small', { class: 'tag' }, 'Contoh animasi bawaan'), h('h3', {}, 'Projek contoh · 16:9 60 fps'),
    h('p', {}, 'Contoh animasi rigging siap bongkar: berjalan ke kanan dan kiri, lari, naik dan turun sepeda (roda berputar), bicara dengan NPC, mengambil dan memegang barang, serta animasi di rumah: buka pintu dan tidur.'), h('div', { class: 'tags' }, ['Walk cycle', 'Run cycle', 'Sepeda', 'IK kaki', 'Dialog', 'Pintu', 'Kamera & parallax'].map((t) => h('span', {}, t))), tutBtn));
  const back = h('button', { type: 'button', class: 'btn sm back', 'data-act': 'back', tip: 'Kembali ke projek yang sedang dibuka', 'aria-label': 'Kembali ke projek', onclick: () => close() }, icon('left', 14), 'Kembali');
  back.hidden = !entered;
  const top = h('header', { class: 'home-top' }, h('div', { class: 'logo' }, h('img', { class: 'logo-img', src: 'css/img/fihera-logo-48.png', alt: '', width: 26, height: 26, draggable: false }), h('b', {}, 'FIHERA'), h('span', {}, 'STUDIO 2D')), h('small', { class: 'home-ver' }, 'v' + APP_VERSION), h('div', { class: 'spacer' }), back,
    h('button', { type: 'button', class: 'btn sm', 'data-act': 'guide', onclick: () => openGuide() }, icon('book', 14), h('span', { class: 'lbl' }, 'Panduan')),
    h('button', { type: 'button', class: 'ibtn gear', 'data-act': 'settings', tip: 'Pengaturan', 'aria-label': 'Pengaturan', onclick: () => appSettingsDialog() }, icon('gear', 20)));
  const FEATS = ['Render hingga 4K', 'HD · HDR · Smooth', 'Auto Rig + 5 gaya seni', 'Impor gambar sendiri', 'IK/FK & Graph editor', 'Ekspor MP4 · WebM · GIF', 'Offline & privat'];
  const sv = (tag, a, ...k) => h('svg:' + tag, a, ...k); // ilustrasi rig: SVG murni + animasi CSS (tanpa gambar, tanpa skrip tambahan)
  const rigArt = sv('svg', { class: 'rig-art', viewBox: '0 0 240 190', role: 'img', 'aria-label': 'Ilustrasi rig karakter: tulang dan sendi yang bergerak' },
    sv('ellipse', { class: 'ra-floor', cx: 120, cy: 176, rx: 78, ry: 7 }),
    sv('path', { class: 'ra-grid', d: 'M24 176H216M44 164H196M72 154H168M120 150V176M84 150L58 176M156 150L182 176' }),
    sv('g', { class: 'ra-body' },
      sv('path', { class: 'ra-bone', d: 'M120 70V112' }),
      sv('g', { class: 'ra-legL' }, sv('path', { class: 'ra-bone', d: 'M114 112L102 146L96 174' }), sv('circle', { class: 'ra-j', cx: 102, cy: 146, r: 4 })),
      sv('g', { class: 'ra-legR' }, sv('path', { class: 'ra-bone', d: 'M126 112L138 146L144 174' }), sv('circle', { class: 'ra-j', cx: 138, cy: 146, r: 4 })),
      sv('g', { class: 'ra-armL' }, sv('path', { class: 'ra-bone', d: 'M120 74L96 94' }), sv('g', { class: 'ra-fore' }, sv('path', { class: 'ra-bone', d: 'M96 94L80 116' }), sv('circle', { class: 'ra-ik', cx: 80, cy: 116, r: 5 })), sv('circle', { class: 'ra-j', cx: 96, cy: 94, r: 4 })),
      sv('g', { class: 'ra-armR' }, sv('path', { class: 'ra-bone', d: 'M120 74L144 94' }), sv('g', { class: 'ra-fore' }, sv('path', { class: 'ra-bone', d: 'M144 94L160 116' }), sv('circle', { class: 'ra-ik', cx: 160, cy: 116, r: 5 })), sv('circle', { class: 'ra-j', cx: 144, cy: 94, r: 4 })),
      sv('circle', { class: 'ra-head', cx: 120, cy: 50, r: 18 }), sv('circle', { class: 'ra-j', cx: 120, cy: 72, r: 4.5 }), sv('circle', { class: 'ra-j', cx: 120, cy: 112, r: 5 })));
  const hero = h('section', { class: 'home-hero' },
    h('div', { class: 'hero-txt' }, h('h1', {}, 'Animasi 2D lewat rigging'), h('p', {}, 'Gambar karakter, pasang tulang, gerakkan. Tanpa AI, tanpa server — projek tersimpan otomatis di perangkat Anda.'),
      h('div', { class: 'home-feats' }, FEATS.map((t) => h('span', { class: 'feat' }, t))),
      h('div', { class: 'home-theme' }, h('small', {}, 'Tema'), themePicker({ compact: true }))),
    h('div', { class: 'hero-art', 'aria-hidden': 'false' }, rigArt));
  const foot = h('footer', { class: 'home-foot' }, h('button', { type: 'button', class: 'link', 'data-act': 'privacy', onclick: () => privacyDialog() }, icon('shield', 14), 'Privasi & kebijakan'),
    h('button', { type: 'button', class: 'link', onclick: () => openGuide() }, icon('book', 14), 'Panduan fitur'), h('button', { type: 'button', class: 'link', onclick: () => cfg.run('help.about') }, icon('info', 14), 'Tentang'),
    h('div', { class: 'spacer' }), h('span', { class: 'dev' }, icon('code', 14), 'Pengembang web: ', devLink()));
  const sections = h('div', { class: 'home-sections' }, learn, mine, sample);
  const root = h('div', { id: 'home', class: 'home', role: 'main', 'aria-label': 'Beranda FIHERA STUDIO 2D' }, top, h('div', { class: 'home-scroll' }, banner, hero, sections), foot);
  root._refresh = async () => {
    back.hidden = !entered;
    const n = await fillProjects(gridEl);
    sections.classList.toggle('learn-first', doneN === 0 && n === 0); // pengguna baru: tutorial paling atas
    banner.replaceChildren(); banner.hidden = !pendingRec;
    if (pendingRec) { const r = pendingRec; banner.append(icon('warn', 16), h('span', {}, `Ditemukan autosave "${r.name}" (${when(r.time)}) yang lebih baru dari yang tersimpan.`), h('button', { type: 'button', class: 'btn primary sm', 'data-act': 'recover', onclick: doRecover }, 'Pulihkan'), h('button', { type: 'button', class: 'btn sm', 'data-act': 'discard', onclick: async () => { await discardAutosave().catch(() => {}); pendingRec = null; banner.hidden = true; toast('Autosave dibuang'); } }, 'Buang')); }
    return n;
  };
  root._thumb = (url) => { st.tutThumb = url; thumb.classList.add('has'); thumb.replaceChildren(h('img', { src: url, alt: 'Cuplikan projek tutorial' })); };
  return root;
}

/** tampilkan beranda. Dipanggil saat boot dan dari tombol "Beranda" di editor. */
export async function show() {
  Tour.stop(true); Tutorial.arm(false); // tur dijeda (bisa dilanjutkan dari kartu Belajar)
  if (entered) { try { await flushProject(); } catch (e) { console.warn('flush', e); } } // simpan senyap projek yang terbuka agar daftar & cuplikannya mutakhir
  el?.remove(); el = build(); document.body.append(el); document.body.classList.add('home-open'); el.classList.add('show');
  try { pendingRec = await checkRecovery(); } catch { pendingRec = null; }
  const n = await el._refresh();
  bus.emit('home:opened'); loadThumb();
  if (!entered && n === 0 && !prefGet('onboard.seen', false) && Tutorial.getMode() !== 'mati' && !Tour.doneIds().length && !pendingRec) welcome();
}
async function loadThumb() {
  if (st.tutThumb) return;
  try { const m = await import('../engine/tutorial/index.js'); const url = await m.tutorialThumbnail?.(); if (url && el) el._thumb(url); } catch { /* cuplikan hanya hiasan */ }
}

export const Home = { configure, show, hide, enter, isOpen, privacyDialog, appSettingsDialog, newProjectDialog, toursDialog, startLesson, spec: homeSpec };
