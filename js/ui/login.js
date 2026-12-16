/**
 * FIHERA STUDIO - login.js : layar login (MODE DEMO). Beranda boleh dilihat tanpa login; login diminta saat pengguna MASUK ke projek
 * (projek baru, buka projek, tutorial, impor, perintah editor) lewat ensureLogin(). Bila Beranda dimatikan di Pengaturan, login diminta saat aplikasi dibuka.
 * Desain mengikuti paket "fihera-studio-login" (logo, karakter duo, balon dialog, panel ungu). Dibangun murni lewat DOM (h()) — tanpa
 * innerHTML/CDN/gaya inline, sehingga lolos CSP + Trusted Types. Akun & sandi ditangani core/auth.js (lokal, PBKDF2, tanpa server).
 * Tombol Google/Facebook/Microsoft belum tersambung ke penyedia mana pun: menampilkan pemberitahuan jujur "segera hadir" (seperti desain asal).
 */
import { h } from '../core/util.js';
import { icon } from './icons.js';
import { idKind, AUTH_LIMITS } from '../core/auth.js';
import { Auth } from './session.js';
import { STAGE, pickStage, stageFit, kbShift } from '../core/login_layout.js';
import { studioBackground, googleG, facebookF, microsoftSquares } from './login_art.js';
import { startDuo, startBubble, startParticles } from './login_fx.js';

export const SPEECH = 'Silahkan login dulu yah untuk melanjutkan Engine Mode.';
export const LOGO = 'css/img/fihera-logo.png';
export const DUO = 'css/img/fihera-duo.webp';
const coarse = () => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } };

const brand = (top) => h('div', { class: 'lg-brand' + (top ? ' lg-top' : '') }, h('img', { src: LOGO, alt: top ? 'Logo FIHERA' : '', draggable: false }),
  h('div', {}, h('span', { class: 'lg-word' }, 'FIHERA'), h('small', {}, 'Studio 2D')));

/**
 * Tampilkan layar login. Mengembalikan Promise yang selesai dengan data pengguna setelah berhasil masuk/daftar,
 * atau dengan null bila `cancelable` dan pengguna menutupnya (tombol ✕ / Esc). Tidak ada jalan pintas.
 */
export async function showLogin({ auth = Auth, onShown, cancelable = false } = {}) {
  let mode = 'in', busy = false, locked = false, lockT = 0, dead = false, curFit = { s: 1, x: 0, y: 0 }, curDy = 0, base = { w: 0, h: 0 }, pend = null;
  let hasAcc = false; try { hasAcc = await auth.hasAccounts(); } catch { hasAcc = false; }
  mode = hasAcc ? 'in' : 'up';

  // ---- elemen ----
  const hp = h('input', { class: 'lg-hp', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
  const fUser = h('input', { name: 'user', 'data-lg': 'user', maxlength: AUTH_LIMITS.idMax, autocomplete: 'username', autocapitalize: 'none' }); fUser.spellcheck = false;
  const fPass = h('input', { name: 'pass', 'data-lg': 'pass', type: 'password', maxlength: AUTH_LIMITS.passMax, placeholder: 'Sandi', 'aria-label': 'Sandi', autocomplete: 'current-password' });
  const fConf = h('input', { name: 'confirm', 'data-lg': 'confirm', type: 'password', maxlength: AUTH_LIMITS.passMax, placeholder: 'Ulangi sandi', 'aria-label': 'Ulangi sandi', autocomplete: 'new-password' });
  const fCode = h('input', { name: 'code', 'data-lg': 'code', inputmode: 'numeric', maxlength: 6, placeholder: 'Kode 6 digit', 'aria-label': 'Kode verifikasi', autocomplete: 'one-time-code' });
  const eye = h('button', { type: 'button', class: 'lg-eye', 'aria-label': 'Tampilkan sandi', 'aria-pressed': 'false', onclick: () => { const show = fPass.type === 'password'; fPass.type = show ? 'text' : 'password'; eye.replaceChildren(icon(show ? 'eyeoff' : 'eye', 26)); eye.setAttribute('aria-pressed', String(show)); eye.setAttribute('aria-label', show ? 'Sembunyikan sandi' : 'Tampilkan sandi'); } }, icon('eye', 26));
  const userField = h('label', { class: 'lg-field' }, h('span', { class: 'lg-ic lg-m' }, icon('mail', 28)), h('span', { class: 'lg-ic lg-p' }, icon('phone', 28)), fUser);
  const passField = h('div', { class: 'lg-field' }, h('span', { class: 'lg-ic' }, icon('lock', 28)), fPass, eye);
  const confField = h('label', { class: 'lg-field lg-confirm' }, h('span', { class: 'lg-ic' }, icon('lock', 28)), fConf);
  const btnLabel = h('span', {}, 'Masuk');
  const btn = h('button', { type: 'submit', class: 'lg-primary', 'data-lg': 'submit' }, icon('login', 28), btnLabel);
  const msg = h('p', { class: 'lg-msg', 'data-lg': 'msg', role: 'status', 'aria-live': 'polite' });
  const say = (t, kind = '') => { msg.textContent = t; msg.className = 'lg-msg' + (kind ? ' ' + kind : ''); };
  const tabIn = h('button', { type: 'button', 'data-lg-tab': 'in', 'aria-pressed': 'true' }, icon('user', 26), ' Masuk');
  const tabUp = h('button', { type: 'button', 'data-lg-tab': 'up', 'aria-pressed': 'false' }, icon('plus', 26), ' Daftar / Buat Akun');
  const soon = (t) => () => say(t, 'info');
  const bGoogle = h('button', { type: 'button', class: 'lg-google', 'data-lg': 'google', onclick: soon('Mode demo: Login Google segera hadir. Buat akun dengan email atau username di tab Daftar.') }, h('span', { class: 'lg-gl' }, googleG()), 'Login dengan Google', h('span', { class: 'lg-chev' }, '›'));
  const bFb = h('button', { type: 'button', class: 'lg-fb', 'data-lg': 'facebook', 'aria-disabled': 'true', onclick: soon('Mode demo: Login Facebook segera hadir.') }, h('span', { class: 'lg-gl' }, facebookF()), h('span', { class: 'lg-lbl' }, 'Facebook', h('small', {}, 'Segera hadir')));
  const bMs = h('button', { type: 'button', class: 'lg-ms', 'data-lg': 'microsoft', 'aria-disabled': 'true', onclick: soon('Login Microsoft segera hadir.') }, h('span', { class: 'lg-gl' }, microsoftSquares()), h('span', { class: 'lg-lbl' }, 'Microsoft', h('small', {}, 'Segera hadir')));
  const form = h('form', { class: 'lg-form', novalidate: true, 'data-lg': 'form' }, hp, userField, passField, confField, btn);

  // langkah kode 2 langkah (kode DEMO ditampilkan, tidak ada SMS)
  const codeShow = h('b', { 'data-lg': 'demo-code' });
  const codeHint = h('p', { class: 'lg-sub2' });
  const btnVerify = h('button', { type: 'submit', class: 'lg-primary', 'data-lg': 'verify' }, icon('shield', 28), h('span', {}, 'Verifikasi'));
  const v2 = h('form', { class: 'lg-v2', novalidate: true, 'data-lg': 'v2' }, h('h2', {}, 'Verifikasi 2 langkah'), codeHint,
    h('p', { class: 'lg-demo-code' }, 'MODE DEMO — SMS tidak dikirim. Kode Anda: ', codeShow),
    h('label', { class: 'lg-field' }, h('span', { class: 'lg-ic' }, icon('key', 28)), fCode), btnVerify,
    h('div', { class: 'lg-row2' }, h('button', { type: 'button', 'data-lg': 'resend', class: 'lg-ghost', onclick: () => resend() }, 'Kirim ulang kode'), h('button', { type: 'button', 'data-lg': 'back', class: 'lg-ghost', onclick: () => leave2fa() }, 'Kembali')));

  const duoCv = h('canvas', { class: 'lg-duo', width: 1180, height: 867, role: 'img', 'aria-label': 'Karakter cowok dan cewek' });
  const bubble = h('div', { class: 'lg-bubble', role: 'status' }, h('div', { class: 'tx', 'aria-hidden': 'true' }, h('span', { class: 'ty' }), h('span', { class: 'rest' })));
  const fx = h('canvas', { class: 'lg-fx', 'aria-hidden': 'true' });
  const panel = h('section', { class: 'lg-panel' }, brand(false), h('h1', {}, 'Selamat Datang!'), h('p', { class: 'lg-sub' }, 'Masuk untuk melanjutkan ke FIHERA Studio'),
    h('div', { class: 'lg-main' }, h('div', { class: 'lg-tabs' }, tabIn, tabUp), bGoogle, h('div', { class: 'lg-row' }, bFb, bMs), h('p', { class: 'lg-or' }, 'atau'), form),
    v2, msg,
    h('footer', {}, h('button', { type: 'button', 'data-lg': 'forgot', onclick: soon('Mode demo: reset sandi memerlukan server. Akun demo hanya ada di perangkat ini.') }, icon('lock', 24), ' Lupa Sandi?'),
      h('button', { type: 'button', 'data-lg': 'help', onclick: soon(`Daftar di tab "Daftar / Buat Akun" (email atau username + sandi min. ${AUTH_LIMITS.passMin} karakter), lalu Masuk.`) }, icon('help', 24), ' Bantuan')),
    h('p', { class: 'lg-motto' }, 'Kreasi Tanpa Batas Bersama FIHERA 💜'),
    h('p', { class: 'lg-demo' }, 'MODE DEMO • akun hanya tersimpan di perangkat ini'));
  const stage = h('div', { class: 'lg-stage' },
    h('b', { class: 'lg-star', style: { left: '255px', top: '150px' } }), h('b', { class: 'lg-star', style: { left: '895px', top: '215px' } }), h('b', { class: 'lg-star', style: { left: '55px', top: '745px' } }),
    duoCv, bubble, brand(true),
    h('p', { class: 'lg-tagline' }, h('b', {}, 'Buat Animasi ', h('em', {}, '2D'), ' Impianmu!'), h('span', {}, 'Kreasi • Edit • Animasi • Tanpa Batas')), panel);
  const closeBtn = cancelable ? h('button', { type: 'button', class: 'lg-close', 'data-lg': 'close', 'aria-label': 'Tutup dan kembali ke Beranda', title: 'Kembali ke Beranda', onclick: () => cancel() }, icon('close', 26)) : null;
  const root = h('div', { id: 'lg', class: 'lgn', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Masuk ke FIHERA STUDIO 2D', 'data-lg': 'screen' }, h('div', { class: 'lg-bg' }, studioBackground()), fx, stage, closeBtn);

  // ---- tab / jenis isian ----
  const setMode = (m) => {
    mode = m; tabIn.setAttribute('aria-pressed', String(m === 'in')); tabUp.setAttribute('aria-pressed', String(m === 'up'));
    root.classList.toggle('up', m === 'up'); fConf.value = '';
    const ph = m === 'in' ? 'Email, Username, No. HP' : 'Email atau Username'; fUser.placeholder = ph; fUser.setAttribute('aria-label', ph);
    fPass.autocomplete = m === 'in' ? 'current-password' : 'new-password'; btnLabel.textContent = m === 'in' ? 'Masuk' : 'Buat Akun';
    onType(); if (!locked) say('');
  };
  const onType = () => userField.classList.toggle('phone', mode === 'in' && idKind(fUser.value) === 'phone');
  tabIn.onclick = () => setMode('in'); tabUp.onclick = () => setMode('up'); fUser.addEventListener('input', onType);

  // ---- pembatas percobaan (disimpan; bertahan saat muat ulang) ----
  const lockTick = () => {
    clearTimeout(lockT); if (dead) return; const g = auth.guard.check();
    if (!g.ok) { locked = true; btn.disabled = btnVerify.disabled = true; say(`Terlalu banyak percobaan. Coba lagi dalam ${g.waitSec} detik.`, 'err'); lockT = setTimeout(lockTick, 1000); }
    else if (locked) { locked = false; btn.disabled = btnVerify.disabled = false; say(''); }
  };
  const unlockSoon = () => setTimeout(() => { if (!dead && !locked) { busy = false; btn.disabled = btnVerify.disabled = false; } }, 600); // jeda kecil antar percobaan

  // ---- masuk / daftar ----
  const errText = (e) => /indexeddb|storage|quota|security/i.test(String(e?.name || '') + String(e?.message || '')) ? 'Penyimpanan akun tidak tersedia di peramban ini (mode privat / penyimpanan diblokir).' : 'Gagal memproses: ' + (e?.message || e);
  async function finish(user) {
    say(`Selamat datang, ${user.fullName || user.username}!`, 'ok'); root.classList.add('out');
    await new Promise((r) => setTimeout(r, 320)); destroy(); resolveFn(user);
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (hp.value || busy) return; // kolom jebakan: hanya bot yang mengisinya
    if (!auth.guard.check().ok) return lockTick();
    busy = true; btn.disabled = true; say('');
    let r; try { const a = { identifier: fUser.value, password: fPass.value }; r = mode === 'in' ? await auth.login(a) : await auth.register({ ...a, confirm: fConf.value }); } catch (err) { r = { ok: false, message: errText(err) }; }
    if (r.ok) return finish(r.user);
    if (r.need2fa) { enter2fa(r); busy = false; return; }
    if (r.code === 'locked') { busy = false; return lockTick(); }
    say(r.message, 'err'); unlockSoon();
  });

  // ---- verifikasi 2 langkah saat login ----
  const enter2fa = (r) => { pend = r; root.classList.add('v2on'); codeHint.textContent = `Kode 6 digit untuk nomor ${r.phone.slice(0, 3)} ••• ${r.phone.slice(-4)} (berlaku 5 menit).`; codeShow.textContent = r.demoCode; fCode.value = ''; say(''); btn.disabled = false; setTimeout(() => !coarse() && fCode.focus(), 50); };
  const leave2fa = () => { auth.logout(); pend = null; root.classList.remove('v2on'); fPass.value = ''; say(''); busy = false; btn.disabled = false; };
  const resend = async () => { const r = await auth.resend2fa(); if (r.ok) { codeShow.textContent = r.demoCode; fCode.value = ''; say('Kode demo baru dibuat.', 'info'); } else say(r.message, 'err'); };
  v2.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return; busy = true; btnVerify.disabled = true; say('');
    let r; try { r = await auth.verifyLogin2fa(fCode.value); } catch (err) { r = { ok: false, message: errText(err) }; }
    if (r.ok) return finish(r.user);
    if (r.code === 'expired' || r.code === 'too_many' || r.code === 'no_challenge') { say(r.message + ' Tekan "Kirim ulang kode" atau Kembali.', 'err'); } else say(r.message, 'err');
    if (!auth.guard.check().ok) { busy = false; return lockTick(); } unlockSoon();
  });

  // ---- ukuran panggung (skala), keyboard layar, efek ----
  const vv = window.visualViewport;
  const apply = () => { stage.style.transform = `translate(${curFit.x}px, ${curFit.y + curDy}px) scale(${curFit.s})`; };
  // Mode keyboard: di HP lanskap keyboard layar bisa menutupi ±80% tinggi layar. Panggung (dekorasi) dihentikan dan panel menjadi satu baris formulir
  // yang dipasang tepat di area yang masih terlihat (visualViewport). Keluar dari kolom isian → kembali ke panggung semula.
  const kbOn = () => { const a = document.activeElement; return !!(vv && coarse() && base.h - vv.height > 140 && a instanceof HTMLInputElement && root.contains(a)); };
  const setKb = () => {
    const on = kbOn(); root.classList.toggle('kb', on);
    if (on) { root.style.setProperty('--kbt', (vv.offsetTop || 0) + 'px'); root.style.setProperty('--kbh', vv.height + 'px'); } else { root.style.removeProperty('--kbt'); root.style.removeProperty('--kbh'); }
    return on;
  };
  const shift = () => {
    if (setKb()) { if (curDy) { curDy = 0; apply(); } return; }
    const el = document.activeElement;
    if (!(el instanceof HTMLInputElement) || !root.contains(el) || !coarse()) { if (curDy) { curDy = 0; apply(); } return; }
    const bottom = el.getBoundingClientRect().bottom - curDy;
    const dy = kbShift({ vvH: vv?.height ?? innerHeight, vvTop: vv?.offsetTop ?? 0, bottom }); if (dy !== curDy) { curDy = dy; apply(); }
  };
  // Ukuran panggung dihitung ulang kecuali saat keyboard layar HP sedang terbuka (tinggi menyusut > 100 px dengan kolom isian terfokus).
  // Tinggi yang BERTAMBAH (layar penuh masuk / keyboard menutup) atau susut kecil (bilah sistem) selalu dihitung ulang.
  const activeInput = () => { const a = document.activeElement; return a instanceof HTMLInputElement && root.contains(a); };
  const fit = (force) => {
    if (dead) return; const w = innerWidth, hh = innerHeight;
    if (force !== true && coarse() && w === base.w && activeInput() && base.h - hh > 100) { shift(); return; } // keyboard HP terbuka: jangan hitung ulang skala
    base.w = w; base.h = hh; const S = pickStage(w, hh); curFit = stageFit(w, hh, S); curDy = 0;
    root.classList.toggle('cm', S === STAGE.compact); stage.style.width = S.w + 'px'; stage.style.height = S.h + 'px'; apply();
    root.dataset.scale = curFit.s.toFixed(3);
    if (setKb() || activeInput()) shift();
  };
  // Pemeriksaan ulang setelah keadaan tenang: peramban HP kadang tidak mengirim event saat keyboard ditutup (kolom isian tetap terfokus),
  // sehingga tanpa ini panggung bisa tertinggal bergeser/terpotong. Dipanggil dari event, bukan dari fit() (tidak berulang).
  let settleT = 0;
  const settle = () => { clearTimeout(settleT); settleT = setTimeout(() => { if (dead) return; const kbUp = setKb(); if (!kbUp && (innerWidth !== base.w || (innerHeight !== base.h && !(activeInput() && base.h - innerHeight > 100)))) fit(true); else shift(); }, 380); };
  const onResize = () => { fit(); settle(); };
  const onFocus = () => { setKb(); setTimeout(shift, 280); settle(); }, onBlur = () => setTimeout(() => { if (!activeInput()) { setKb(); curDy = 0; apply(); settle(); } }, 120);
  window.addEventListener('resize', onResize); vv?.addEventListener('resize', onResize); vv?.addEventListener('scroll', shift); root.addEventListener('focusin', onFocus); root.addEventListener('focusout', onBlur);
  const onOrient = () => setTimeout(() => fit(true), 150); window.addEventListener('orientationchange', onOrient);

  let duo = null, bub = null, parts = null, down = null;
  const pd = (e) => { if (e.isPrimary) down = { x: e.clientX, y: e.clientY }; };
  const pu = (e) => { if (!e.isPrimary || !down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; down = null; if (e.type === 'pointerup' && Math.hypot(dx, dy) > 35) duo?.react(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : 'none'); duo?.blink(); };
  root.addEventListener('pointerdown', pd, { passive: true }); root.addEventListener('pointerup', pu, { passive: true }); root.addEventListener('pointercancel', pu, { passive: true });

  function destroy() {
    if (dead) return; dead = true; clearTimeout(lockT);
    window.removeEventListener('resize', onResize); vv?.removeEventListener('resize', onResize); clearTimeout(settleT); vv?.removeEventListener('scroll', shift); window.removeEventListener('orientationchange', onOrient);
    duo?.destroy(); bub?.destroy(); parts?.destroy(); root.remove();
  }
  let resolveFn; const done = new Promise((r) => { resolveFn = r; });
  const cancel = () => { if (dead || busy) return; destroy(); resolveFn(null); }; // ditutup pengguna: tidak ada sesi, aplikasi tetap di Beranda
  if (cancelable) root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } });

  document.body.append(root); setMode(mode); fit(true); lockTick();
  parts = startParticles(fx);
  duo = startDuo(duoCv, DUO, { onFallback: (img) => { img.className = 'lg-duo lg-duo-img'; img.alt = 'Karakter FIHERA'; duoCv.replaceWith(img); } });
  bub = startBubble(bubble, SPEECH, duo);
  if (mode === 'up' && !hasAcc) say('Belum ada akun di perangkat ini. Buat akun dulu (mode demo).', 'info');
  if (!coarse()) fUser.focus();
  root.__lg = { state: () => ({ mode, locked, dead, pending: !!pend, webgl: !!duo?.state.webgl, v2: root.classList.contains('v2on'), compact: root.classList.contains('cm'), kb: root.classList.contains('kb'), scale: curFit.s, rafs: duo?.state.rafs || 0 }), destroy };
  onShown?.(root);
  return done;
}

let pendingLogin = null;
/**
 * Pastikan ada pengguna yang masuk. Sudah masuk → langsung mengembalikan data pengguna. Belum → tampilkan layar login yang bisa ditutup;
 * mengembalikan data pengguna, atau null bila dibatalkan. Dipanggil dari Beranda/perintah sebelum masuk ke projek. Satu layar login saja pada satu waktu.
 */
export async function ensureLogin({ auth = Auth, cancelable = true } = {}) {
  if (auth.isLoggedIn()) { try { return await auth.user(); } catch { return null; } }
  if (!pendingLogin) pendingLogin = showLogin({ auth, cancelable }).finally(() => { pendingLogin = null; });
  return pendingLogin;
}
