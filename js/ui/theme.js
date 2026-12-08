/**
 * KOPE STUDIO - ui/theme.js : menerapkan TEMA TAMPILAN (digital / realistis / Midnight bawaan).
 *  - variabel CSS lewat CSSOM (aman untuk CSP), atribut data-theme untuk hiasan tambahan di CSS, <meta name="theme-color">
 *  - PAL = palet kanvas (timeline/graph) yang dimutakhirkan di tempat; panel yang menggambar kanvas mendengar event bus 'theme'
 *  - pilihan disimpan sebagai preferensi tampilan kecil (kope.pref.theme); tidak ada jaringan
 */
import { h } from '../core/util.js';
import { bus } from '../core/bus.js';
import { prefGet, prefSet } from './widgets.js';
import { THEMES, THEME_IDS, DEFAULT_THEME, VAR_KEYS, normalizeTheme } from '../core/themes.js';

export { THEMES, THEME_IDS };
/** palet kanvas AKTIF (objek tunggal, diubah di tempat) */
export const PAL = { ...THEMES[DEFAULT_THEME].canvas };
let current = DEFAULT_THEME;
export const getTheme = () => current;

/** terapkan tema ke dokumen. save=false untuk pratinjau/awal. */
export function applyTheme(id, { save = true } = {}) {
  id = normalizeTheme(id); const t = THEMES[id]; const root = document.documentElement;
  for (const k of VAR_KEYS) { if (id === DEFAULT_THEME) root.style.removeProperty('--' + k); else root.style.setProperty('--' + k, t.vars[k]); }
  if (id === DEFAULT_THEME) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', id);
  Object.assign(PAL, t.canvas); current = id;
  try { const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t.meta); } catch { /* tanpa meta */ }
  if (save) prefSet('theme', id);
  bus.emit('theme', id); return id;
}
/** dipanggil sekali saat boot (sebelum UI dibangun) */
export function initTheme() { return applyTheme(prefGet('theme', DEFAULT_THEME), { save: false }); }

/** kartu pilihan tema (dipakai di Pengaturan dan Beranda). Mengembalikan elemen yang menyinkronkan dirinya dengan event 'theme'. */
export function themePicker({ compact = false } = {}) {
  const wrap = h('div', { class: 'theme-pick' + (compact ? ' compact' : ''), role: 'radiogroup', 'aria-label': 'Tema tampilan' });
  const cards = THEME_IDS.map((id) => {
    const t = THEMES[id];
    const sw = h('span', { class: 'th-sw', 'aria-hidden': 'true' }, ...t.swatch.map((c, i) => h('i', { class: 'th-c' + i, 'data-c': c })));
    sw.querySelectorAll('i').forEach((e) => { e.style.background = e.dataset.c; });
    const b = h('button', { type: 'button', class: 'th-card', role: 'radio', 'data-theme-id': id, tip: t.note, onclick: () => applyTheme(id) }, sw, h('b', {}, compact ? t.label.replace(/\s*\(.*\)\s*$/, '') : t.label), compact ? null : h('small', {}, t.note));
    return b;
  });
  wrap.append(...cards);
  const sync = () => { for (const b of cards) { const on = b.dataset.themeId === current; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); } };
  bus.on('theme', sync); sync(); return wrap;
}
export const Theme = { applyTheme, initTheme, getTheme, themePicker, PAL, THEME_IDS };
