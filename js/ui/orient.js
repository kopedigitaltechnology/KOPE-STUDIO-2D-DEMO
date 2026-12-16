/**
 * KOPE STUDIO - orient.js : tampilan selalu LANSKAP & PENUH LAYAR, tanpa bagian yang terpotong.
 *  - Layar tegak (potret) di HP/tablet → lapisan "Putar ke lanskap" menutupi aplikasi sampai perangkat diputar.
 *  - Ketukan pertama di layar sentuh → masuk layar penuh + kunci orientasi lanskap (Android/Chrome; iOS Safari tidak mengizinkan kunci,
 *    di sana pengguna cukup memutar perangkat — lapisan ini hilang sendiri).
 *  - Ukuran area kerja memakai tinggi viewport DINAMIS (dvh + visualViewport) dan area aman (poni/indikator rumah) agar tidak terpotong.
 * Batas jujur: peramban hanya mengizinkan layar penuh + kunci orientasi setelah gestur pengguna; pada perangkat dengan "kunci rotasi" aktif,
 * pengguna harus mematikannya. Pengguna bisa memilih "Lanjut di potret" (hanya selama tab terbuka) bila perangkat memang tidak bisa diputar.
 * Murni UI: tanpa jaringan, tanpa penyimpanan selain preferensi tampilan kecil.
 */
import { h } from '../core/util.js';
import { bus } from '../core/bus.js';
import { prefGet, prefSet } from './widgets.js';
import { icon } from './icons.js';
import { isPortrait, needGuard } from '../core/orient_logic.js';

export { isPortrait, needGuard };

let cfg = { guard: true, auto: true }; let el = null, dismissed = false, started = false, btnFs = null;
let userLeft = false; // pengguna sendiri keluar dari layar penuh (tombol/pintasan): jangan dipaksa masuk lagi
export const setUserLeft = (v) => { userLeft = !!v; };
const coarse = () => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } };
const vp = () => ({ w: Math.round(window.visualViewport?.width || innerWidth), h: Math.round(window.visualViewport?.height || innerHeight) });
export const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

/** masuk layar penuh lalu kunci lanskap. Mengembalikan {fs, locked, why}. Aman dipanggil dari gestur pengguna. */
export async function enterLandscape() {
  userLeft = false;
  const out = { fs: isFullscreen(), locked: false, why: '' };
  try {
    const root = document.documentElement;
    if (!out.fs && (root.requestFullscreen || root.webkitRequestFullscreen)) { await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen()); out.fs = isFullscreen(); }
  } catch (e) { out.why = 'layar penuh ditolak: ' + (e?.message || e); }
  try { if (screen.orientation?.lock) { await screen.orientation.lock('landscape'); out.locked = true; } else out.why = out.why || 'peramban tidak mendukung kunci orientasi'; }
  catch (e) { out.why = out.why || 'kunci orientasi ditolak: ' + (e?.name || e?.message || e); }
  update(); return out;
}
export function leaveFullscreen() { userLeft = true; try { if (isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* sudah keluar */ } try { screen.orientation?.unlock?.(); } catch { /* tidak didukung */ } }

function update() {
  const { w, h: hh } = vp(); const root = document.documentElement;
  // tinggi/lebar dinamis untuk peramban tanpa dvh (dipakai CSS lewat var(--vh100)); area aman ditangani CSS env()
  root.style.setProperty('--vh100', hh + 'px'); root.style.setProperty('--vw100', w + 'px');
  const on = needGuard({ w, h: hh, coarse: coarse(), enabled: cfg.guard, dismissed });
  document.body.classList.toggle('orient-portrait', on); document.body.classList.toggle('is-landscape', !isPortrait(w, hh));
  if (el) el.hidden = !on;
  if (btnFs) btnFs.hidden = isFullscreen() && !on;
  if (on && !el?.dataset.shown) { if (el) el.dataset.shown = '1'; }
  bus.emit('orient', { portrait: isPortrait(w, hh), guard: on, fullscreen: isFullscreen(), w, h: hh });
  return on;
}

function build() {
  btnFs = h('button', { type: 'button', class: 'btn primary lg', 'data-act': 'orient-go', onclick: async () => { const r = await enterLandscape(); if (r.why && !r.locked && isPortrait(vp().w, vp().h)) note.textContent = 'Putar perangkat secara manual ke lanskap' + (r.why ? ' (' + r.why + ')' : '') + '.'; } }, icon('fullscreen', 16), 'Layar penuh + kunci lanskap');
  const note = h('p', { class: 'og-note', 'aria-live': 'polite' });
  const skip = h('button', { type: 'button', class: 'link og-skip', 'data-act': 'orient-skip', onclick: () => { dismissed = true; update(); } }, 'Lanjut di potret (tidak disarankan)');
  el = h('div', { id: 'orient-guard', class: 'orient-guard', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Putar ke lanskap', hidden: true },
    h('div', { class: 'og-card' }, h('div', { class: 'og-phone', 'aria-hidden': 'true' }, h('i', {})), h('h2', {}, 'Putar layar ke lanskap'),
      h('p', {}, 'FIHERA STUDIO 2D dirancang untuk layar lebar supaya kanvas, timeline, dan panel tidak terpotong. Putar perangkat Anda ke samping.'),
      btnFs, note, h('small', {}, 'Bila layar tidak berputar, matikan "Kunci rotasi" di pengaturan cepat perangkat.'), skip));
  document.body.append(el);
}

/** pasang pemantau orientasi. Dipanggil sekali saat boot. */
export function initOrient() {
  if (started) return; started = true;
  cfg.guard = prefGet('orient.guard', true) !== false; cfg.auto = prefGet('orient.auto', coarse()) !== false;
  build(); update();
  const on = () => update();
  window.addEventListener('resize', on); window.addEventListener('orientationchange', () => setTimeout(on, 120)); window.visualViewport?.addEventListener('resize', on);
  try { matchMedia('(orientation: portrait)').addEventListener('change', on); } catch { /* peramban lama */ }
  document.addEventListener('fullscreenchange', on); document.addEventListener('webkitfullscreenchange', on);
  // ketukan di layar sentuh = gestur pengguna: masuk layar penuh + kunci lanskap. Bila layar penuh terlepas sendiri (gestur sistem, keyboard, berpindah aplikasi)
  // ketukan berikutnya memasukkannya lagi — kecuali pengguna sendiri yang keluar, atau peramban menolak berulang kali.
  let lastTry = 0, fails = 0;
  const first = () => {
    if (!cfg.auto || !coarse() || isFullscreen() || userLeft || fails >= 4) return;
    const now = Date.now(); if (now - lastTry < 500) return; lastTry = now;
    enterLandscape().then((r) => { if (r.fs) fails = 0; else fails++; }).catch(() => { fails++; });
  };
  document.addEventListener('pointerup', first, { capture: true, passive: true });
}
export const setGuard = (v) => { cfg.guard = !!v; prefSet('orient.guard', !!v); dismissed = false; update(); };
export const setAuto = (v) => { cfg.auto = !!v; prefSet('orient.auto', !!v); };
export const getCfg = () => ({ ...cfg });
export const Orient = { initOrient, enterLandscape, leaveFullscreen, setUserLeft, isPortrait, needGuard, isFullscreen, setGuard, setAuto, getCfg, update };
