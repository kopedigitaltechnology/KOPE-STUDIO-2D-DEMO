/**
 * FIHERA STUDIO - account.js : bagian AKUN di dialog Pengaturan (MODE DEMO, akun lokal):
 *   1) Foto profil   2) Nama lengkap + UID + username   3) Keamanan: tautkan nomor telepon & verifikasi 2 langkah   4) Keluar.
 * Kode verifikasi nomor HP / 2 langkah TIDAK dikirim lewat SMS (belum ada server): kodenya ditampilkan di layar dengan label "DEMO".
 * Semua DOM dibangun lewat h() (tanpa innerHTML). Logika akun ada di core/auth.js.
 */
import { h, pickFiles, makeCanvas } from '../core/util.js';
import { AUTH_LIMITS, maskPhone, avatarCrop, initials } from '../core/auth.js';
import { Auth } from './session.js';
import { dialog, toast, confirmBox } from './widgets.js';
import { icon } from './icons.js';
import { validateFile } from '../security/validate.js';
import { autosaveNow } from '../engine/project.js';
import { ensureLogin } from './login.js';

/** foto dipangkas persegi & diperkecil; dikodekan WebP (cadangan JPEG) ≤ batas ukuran. Mengembalikan data-URL. */
export async function encodeAvatar(file) {
  const bmp = await createImageBitmap(file); const { sx, sy, s } = avatarCrop(bmp.width, bmp.height);
  try {
    for (const size of [256, 192, 128]) {
      const c = makeCanvas(size, size); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, sx, sy, s, s, 0, 0, size, size);
      for (const [type, q] of [['image/webp', 0.85], ['image/jpeg', 0.8], ['image/jpeg', 0.6]]) { const u = c.toDataURL(type, q); if (u.startsWith('data:' + type) && u.length <= AUTH_LIMITS.avatarMax) return u; }
    }
  } finally { bmp.close?.(); }
  throw new Error('Foto terlalu besar untuk disimpan. Pilih foto lain.');
}

const askPassword = (title, text) => new Promise((res) => {
  const i = h('input', { type: 'password', class: 'wide', maxlength: AUTH_LIMITS.passMax, autocomplete: 'current-password', 'data-acct': 'pw' }); let v = null;
  dialog({ title, width: 380, cls: 'sticky', body: h('div', {}, h('p', { class: 'msg' }, text), i), buttons: [{ label: 'Batal' }, { label: 'Lanjut', primary: true, onClick: () => { v = i.value; } }], onClose: () => res(v) });
});

/** dialog dua langkah: (1) masukkan nomor [opsional] → minta kode, (2) masukkan kode demo yang tampil di layar */
function codeDialog({ title, intro, withPhone, start, confirm, onDone }) {
  const phone = h('input', { type: 'tel', class: 'wide', inputmode: 'tel', autocomplete: 'tel', placeholder: '0812 3456 7890', 'data-acct': 'phone-in' });
  const code = h('input', { class: 'wide mono', inputmode: 'numeric', maxlength: 6, placeholder: 'Kode 6 digit', autocomplete: 'one-time-code', 'data-acct': 'code-in' });
  const demo = h('b', { 'data-acct': 'demo-code' }); const demoBox = h('p', { class: 'acct-demo', hidden: true }, 'MODE DEMO — SMS tidak dikirim. Kode Anda: ', demo);
  const err = h('p', { class: 'acct-err', role: 'status', 'data-acct': 'err' }); const codeRow = h('div', { hidden: true }, demoBox, code);
  let stage = withPhone ? 1 : 2, d = null;
  const show2 = (r) => { demo.textContent = r.demoCode; demoBox.hidden = false; codeRow.hidden = false; phone.hidden = true; stage = 2; const pb = d.el.querySelector('.modal-foot .btn.primary'); if (pb) pb.textContent = 'Verifikasi'; code.focus(); };
  d = dialog({ title, width: 420, cls: 'sticky', body: h('div', {}, h('p', { class: 'msg' }, intro), withPhone ? phone : null, codeRow, err), buttons: [{ label: 'Batal' }, { label: withPhone ? 'Kirim kode' : 'Verifikasi', primary: true, onClick: async () => {
    err.textContent = '';
    if (stage === 1) { const r = await start(phone.value); if (!r.ok) { err.textContent = r.message; return false; } show2(r); return false; }
    const r = await confirm(code.value); if (!r.ok) { err.textContent = r.message; return false; } onDone(r); } }] });
  if (!withPhone) start().then((r) => { if (!r.ok) { err.textContent = r.message; return; } show2(r); });
  return d;
}

/** Bagian akun untuk dialog Pengaturan. Mengembalikan elemen yang mengisi dirinya sendiri (asinkron). */
export function accountSections() {
  const root = h('div', { class: 'acct', 'data-acct': 'root' });
  let user = null;
  const refresh = async () => { try { user = await Auth.user(); } catch { user = null; } render(); };
  const sec = (t, key, ...kids) => h('section', { class: 'set-sec', 'data-acct': key }, h('h5', {}, t), ...kids);
  const row = (label, ...els) => h('div', { class: 'drow' }, h('label', {}, label), h('div', { class: 'dctl' }, ...els));
  const btn = (label, key, fn, cls = '', ic = null) => h('button', { class: 'btn sm ' + cls, type: 'button', 'data-acct': key, onclick: fn }, ic ? icon(ic, 14) : null, label);
  const msgEl = () => h('p', { class: 'acct-msg', role: 'status' });
  const say = (el, t, ok) => { el.textContent = t; el.className = 'acct-msg ' + (ok ? 'ok' : 'err'); };

  async function pickAvatar() {
    const [f] = await pickFiles('image/png,image/jpeg,image/webp', false); if (!f) return;
    const v = await validateFile(f, ['png', 'jpeg', 'webp']); if (!v.ok) { toast(v.reason, 'err'); return; }
    try { const r = await Auth.setAvatar(await encodeAvatar(f)); if (!r.ok) { toast(r.message, 'err'); return; } toast('Foto profil diperbarui'); refresh(); } catch (e) { toast(e.message || 'Foto tidak bisa dibaca', 'err'); }
  }
  async function saveField(key, el, msg) {
    const r = await Auth.updateProfile({ [key]: el.value }); if (!r.ok) { say(msg, r.message, false); return; } say(msg, 'Tersimpan.', true); toast('Profil disimpan'); refresh();
  }
  const copyUid = async () => { try { await navigator.clipboard.writeText(user.uid); toast('UID disalin'); } catch { toast('Peramban menolak menyalin. Tekan lama kolom UID lalu salin.', 'err'); } };

  function render() {
    if (!user) {
      // tamu: Beranda boleh dilihat tanpa login; masuk/daftar diminta saat masuk ke projek — atau lewat tombol ini
      root.replaceChildren(sec('Akun', 'guest', h('div', { class: 'acct-guest' }, h('span', { class: 'acct-guest-ic' }, icon('user', 26)),
        h('div', { class: 'acct-guest-tx' }, h('b', {}, 'Belum masuk'), h('p', { class: 'msg' }, 'Masuk atau daftar (mode demo) untuk membuat dan membuka projek. Foto profil, nama, UID, dan keamanan akun muncul di sini setelah masuk.')),
        btn('Masuk / Daftar', 'login', async () => { const u = await ensureLogin(); if (u) refresh(); }, 'primary', 'login'))));
      return;
    }
    const av = user.avatar ? h('img', { class: 'acct-av', src: user.avatar, alt: 'Foto profil', 'data-acct': 'avatar' }) : h('div', { class: 'acct-av ini', 'data-acct': 'avatar' }, initials(user.fullName));
    const fName = h('input', { type: 'text', class: 'wide', value: user.fullName, maxlength: AUTH_LIMITS.nameMax, autocomplete: 'name', 'data-acct': 'name' });
    const fUser = h('input', { type: 'text', class: 'wide', value: user.username, maxlength: AUTH_LIMITS.userMax, autocomplete: 'username', autocapitalize: 'none', 'data-acct': 'username' });
    const fUid = h('input', { type: 'text', class: 'wide mono', value: user.uid, readOnly: true, 'aria-label': 'UID', 'data-acct': 'uid' });
    const idMsg = msgEl(), secMsg = msgEl();
    root.replaceChildren(
      sec('1 · Foto profil', 'photo', h('div', { class: 'acct-photo' }, av, h('div', { class: 'acct-btns' }, btn('Ganti foto…', 'avatar-pick', pickAvatar, '', 'camera'), user.avatar ? btn('Hapus foto', 'avatar-del', async () => { await Auth.setAvatar(null); toast('Foto dihapus'); refresh(); }, 'danger', 'trash') : null)), h('small', {}, 'PNG/JPEG/WebP; dipangkas persegi & diperkecil, disimpan hanya di perangkat ini.')),
      sec('2 · Nama lengkap, UID & username', 'identity',
        row('Nama lengkap', fName, btn('Simpan', 'name-save', () => saveField('fullName', fName, idMsg), 'primary', 'check')),
        row('Username', fUser, btn('Simpan', 'username-save', () => saveField('username', fUser, idMsg), 'primary', 'check')),
        row('UID', fUid, btn('Salin', 'uid-copy', copyUid, '', 'copy')),
        user.email ? row('Email', h('span', { class: 'acct-val plain', 'data-acct': 'email' }, user.email)) : null,
        idMsg, h('small', {}, 'UID dibuat otomatis dan tidak bisa diubah. Username: 3–24 karakter (huruf kecil, angka, titik, garis bawah).')),
      sec('3 · Keamanan', 'security',
        row('Nomor telepon', h('span', { class: 'acct-val ' + (user.phone ? 'on' : ''), 'data-acct': 'phone-state' }, user.phone ? maskPhone(user.phone) : 'Belum tertaut'),
          user.phone ? btn('Lepas nomor', 'phone-unlink', async () => { const pw = await askPassword('Lepas nomor telepon', 'Masukkan sandi untuk melepas nomor. Verifikasi 2 langkah ikut dimatikan.'); if (pw === null) return; const r = await Auth.unlinkPhone(pw); if (!r.ok) { say(secMsg, r.message, false); return; } say(secMsg, 'Nomor dilepas.', true); refresh(); }, 'danger', 'unlock')
            : btn('Tautkan nomor…', 'phone-link', () => codeDialog({ title: 'Tautkan nomor telepon', intro: 'Masukkan nomor HP Anda. (Mode demo: kode tampil di layar, tidak dikirim lewat SMS.)', withPhone: true, start: (p) => Auth.startLinkPhone(p), confirm: (c) => Auth.confirmLinkPhone(c), onDone: () => { toast('Nomor telepon tertaut (demo)'); refresh(); } }), 'primary', 'phone')),
        row('Verifikasi 2 langkah', h('span', { class: 'acct-val ' + (user.twoFA ? 'on' : ''), 'data-acct': '2fa-state' }, user.twoFA ? 'Aktif' : 'Mati'),
          user.twoFA ? btn('Matikan', '2fa-off', async () => { const pw = await askPassword('Matikan verifikasi 2 langkah', 'Masukkan sandi untuk mematikan verifikasi 2 langkah.'); if (pw === null) return; const r = await Auth.disable2fa(pw); if (!r.ok) { say(secMsg, r.message, false); return; } say(secMsg, 'Verifikasi 2 langkah dimatikan.', true); refresh(); }, 'danger', 'unlock')
            : btn('Aktifkan', '2fa-on', () => { if (!user.phone) { say(secMsg, 'Tautkan nomor telepon dulu untuk memakai verifikasi 2 langkah.', false); return; } codeDialog({ title: 'Aktifkan verifikasi 2 langkah', intro: `Kode 6 digit akan diminta setiap login, dikirim ke ${maskPhone(user.phone)}. (Mode demo: kode tampil di layar.)`, withPhone: false, start: () => Auth.start2fa(), confirm: (c) => Auth.confirm2fa(c), onDone: () => { toast('Verifikasi 2 langkah aktif (demo)'); refresh(); } }); }, 'primary', 'shield')),
        secMsg, h('small', {}, 'MODE DEMO: akun hanya ada di perangkat ini dan kode verifikasi tidak dikirim lewat SMS. Keamanan akun yang sebenarnya memerlukan server.')),
      sec('Sesi', 'session', row('Masuk sebagai', h('span', { class: 'acct-val plain', 'data-acct': 'who' }, '@' + user.username), btn('Keluar', 'logout', async () => {
        if (!(await confirmBox('Keluar dari akun? Proyek tersimpan otomatis, lalu aplikasi dimuat ulang dan meminta login lagi.', 'Keluar', 'Keluar'))) return;
        try { await autosaveNow(); } catch { /* tetap keluar */ } Auth.logout(); location.reload();
      }, 'danger', 'logout'))));
  }
  refresh();
  return root;
}
