/**
 * KOPE STUDIO - tutorial.js : panduan per fitur. Saat sebuah fitur dibuka (workspace, alat, panel, dialog)
 * muncul kartu "Fungsi + Cara membuat animasi" dengan tombol "Mengerti". Mode: sekali per fitur (bawaan) | selalu | mati.
 * Hanya menyimpan preferensi tampilan (lewat prefGet/prefSet di widgets.js, bukan isi proyek); tanpa jaringan.
 */
import { h } from '../core/util.js';
import { bus } from '../core/bus.js';
import { App } from '../core/app.js';
import { icon } from './icons.js';
import { dialog, prefGet, prefSet } from './widgets.js';
import { TUT, GROUPS, guideIndex } from './tutorial_content.js';

export const TUT_MODES = [['sekali', 'Sekali per fitur (disarankan)'], ['selalu', 'Setiap kali fitur dibuka'], ['mati', 'Mati']];
const groupLabel = (key) => (GROUPS.find(([g]) => key.startsWith(g + ':')) || [, 'Panduan'])[1];

let blocker = null; // fungsi: true → kartu otomatis ditahan (mis. saat tur berlangkah aktif)
let card = null, cur = null, queue = [], armed = false, suppressUntil = 0, lastKey = '', lastAt = 0, lastMode = null;

export const getMode = () => { const m = prefGet('tut.mode', 'sekali'); return TUT_MODES.some(([k]) => k === m) ? m : 'sekali'; };
export const setMode = (m) => { if (TUT_MODES.some(([k]) => k === m)) { prefSet('tut.mode', m); if (m === 'mati') { queue = []; closeCard(); } } };
const seenSet = () => { const a = prefGet('tut.seen', []); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []); };
const markSeen = (k) => { const s = seenSet(); if (!s.has(k)) { s.add(k); prefSet('tut.seen', [...s]); } };
export const resetSeen = () => prefSet('tut.seen', []);
export const seenCount = () => seenSet().size;
export const arm = (on = true) => { armed = on; if (!on) { queue = []; closeCard(); } };
export const isArmed = () => armed;
export const isOpen = () => !!card;
export const setBlocker = (fn) => { blocker = fn; if (fn?.()) { queue = []; closeCard(); } };

/** isi kartu (dipakai juga oleh daftar panduan) */
export function guideBody(key) {
  const g = TUT[key]; if (!g) return h('p', { class: 'msg' }, 'Panduan tidak ditemukan.');
  return h('div', { class: 'tut-content' },
    h('p', { class: 'tut-f' }, h('b', {}, 'Fungsi: '), g.f),
    g.s?.length ? h('div', { class: 'tut-steps' }, h('h6', {}, 'Cara membuat animasi'), h('ol', {}, g.s.map((x) => h('li', {}, x)))) : null,
    g.k ? h('p', { class: 'tut-k' }, h('b', {}, 'Tips: '), g.k) : null);
}

function closeCard() { card?.remove(); card = null; cur = null; }
function showNext() {
  if (card) return; const key = queue.shift(); if (!key) return; const g = TUT[key]; if (!g) return showNext();
  cur = key;
  const ok = () => { if (getMode() !== 'selalu') markSeen(key); closeCard(); setTimeout(showNext, 140); };
  const more = h('span', { class: 'tut-more' }); if (queue.length) more.textContent = `+${queue.length} panduan lagi`;
  card = h('div', { class: 'tut-card', role: 'dialog', 'aria-label': 'Panduan: ' + g.t, 'data-tut': key },
    h('div', { class: 'tut-head' }, icon('book', 17), h('div', { class: 'tut-title' }, h('small', {}, groupLabel(key)), h('b', {}, g.t)), h('button', { class: 'ibtn sm', type: 'button', tip: 'Tutup panduan ini', onclick: ok }, icon('close', 14))),
    h('div', { class: 'tut-body' }, guideBody(key)),
    h('div', { class: 'tut-foot' }, more,
      h('button', { class: 'btn sm', type: 'button', tip: 'Matikan panduan otomatis. Bisa dinyalakan lagi di ⚙ Pengaturan.', onclick: () => { setMode('mati'); } }, 'Matikan tutorial'),
      h('button', { class: 'btn primary', type: 'button', 'data-act': 'ok', onclick: ok }, 'Mengerti')));
  document.body.append(card);
}

/** minta tampil. force=true: abaikan mode & riwayat (dari daftar panduan / tombol ?) */
export function request(key, { force = false } = {}) {
  if (!TUT[key]) return false;
  if (!force) {
    if (blocker?.()) return false;
    if (!armed || getMode() === 'mati') return false;
    if (getMode() === 'sekali' && seenSet().has(key)) return false;
    if (Date.now() < suppressUntil && (key.startsWith('tool:') || key.startsWith('mode:'))) return false; // pindah workspace mengganti alat/mode otomatis: cukup panduan workspace-nya
    const now = Date.now(); if (key === lastKey && now - lastAt < 1500) return false; lastKey = key; lastAt = now;
  }
  if (cur === key || queue.includes(key)) return false;
  if (force) { queue = [key]; closeCard(); } else queue.push(key);
  if (queue.length > 6) queue.splice(0, queue.length - 6);
  showNext(); return true;
}

export function modeSelect() {
  const s = h('select', {}, TUT_MODES.map(([v, l]) => h('option', { value: v }, l))); s.value = getMode(); s.addEventListener('change', () => setMode(s.value)); return s;
}

/** daftar semua panduan (dialog) — buka satu untuk membaca; tidak mengubah riwayat "sudah dibaca" kecuali dibuka */
export function openGuide(startKey = '') {
  const detail = h('div', { class: 'guide-detail' }), list = h('div', { class: 'guide-list' });
  const show = (k) => { detail.replaceChildren(h('h4', {}, TUT[k].t), guideBody(k)); for (const b of list.querySelectorAll('button')) b.classList.toggle('on', b.dataset.k === k); detail.scrollTop = 0; markSeen(k); };
  for (const [label, keys] of guideIndex()) {
    list.append(h('div', { class: 'guide-group' }, label));
    for (const k of keys) list.append(h('button', { class: 'guide-item', type: 'button', 'data-k': k, onclick: () => show(k) }, TUT[k].t));
  }
  const first = TUT[startKey] ? startKey : 'quick:alur'; show(first);
  let dlg = null;
  const tours = h('button', { class: 'btn sm primary', type: 'button', 'data-act': 'tours', onclick: () => { dlg?.close(); bus.emit('tours:open'); } }, 'Tutorial langkah demi langkah');
  const body = h('div', { class: 'guide' }, h('div', { class: 'guide-top' }, h('span', {}, 'Tampilan otomatis:'), modeSelect(), h('span', { class: 'spacer' }), tours), h('div', { class: 'guide-cols' }, list, detail));
  dlg = dialog({ title: 'Panduan fitur', width: 760, cls: 'tall', body, buttons: [{ label: 'Tampilkan semua panduan lagi', onClick: () => { resetSeen(); return false; } }, { label: 'Tutup', primary: true }] });
  return dlg;
}

/** panduan konteks saat ini: workspace aktif + alat aktif (tombol "?") */
export function openContextGuide() {
  const ws = window.__kopeWs; const k = TUT['tool:' + App.tool] ? 'tool:' + App.tool : TUT['ws:' + ws] ? 'ws:' + ws : 'quick:alur';
  return openGuide(k);
}

export function initTutorial() {
  // 'tool' & 'mode' terpancar SEBELUM 'workspace' saat pindah workspace → tunda satu tick agar penekanan (suppressUntil) berlaku dan yang tampil hanya panduan workspace
  bus.on('tool', () => setTimeout(() => request('tool:' + App.tool), 0));
  bus.on('workspace', (k) => { suppressUntil = Date.now() + 700; request('ws:' + k); });
  bus.on('panel:open', (id) => request('panel:' + id));
  bus.on('tutorial', (k) => request(k));
  bus.on('mode', () => { const m = App.rigMode === 'setup' ? 'setup' : 'pose'; const changed = lastMode !== null && m !== lastMode; lastMode = m; if (changed) setTimeout(() => request('mode:' + m), 0); });
  lastMode = App.rigMode === 'setup' ? 'setup' : 'pose';
}

export const Tutorial = { setBlocker, request, arm, isArmed, isOpen, getMode, setMode, resetSeen, seenCount, openGuide, openContextGuide, guideBody, modeSelect };
