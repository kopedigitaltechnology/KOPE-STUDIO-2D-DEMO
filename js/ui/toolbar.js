/** KOPE STUDIO - toolbar.js : toolbar kiri, warna depan/latar, dan bilah opsi tool. */
import { h, round } from '../core/util.js';
import { App, setTool } from '../core/app.js';
import { bus } from '../core/bus.js';
import { icon } from './icons.js';
import { Tools } from './viewport.js';

const GROUPS = ['select', 'draw', 'vector', 'selection', 'rig'];
const keyLabel = (t) => (t.key ? (t.key === t.key.toUpperCase() && t.key !== t.key.toLowerCase() ? 'Shift+' + t.key : t.key.toUpperCase()) : '');
let bar, optEl, btns = {};

export function initToolbar(toolbarEl, optionsEl) {
  bar = toolbarEl; optEl = optionsEl; build();
  bus.on('tool', () => { sync(); buildOptions(); }); bus.on('colors', syncColors); bus.on('mode', syncMode);
  buildOptions(); sync();
}
function build() {
  bar.replaceChildren(); btns = {};
  for (const g of GROUPS) {
    const list = Object.values(Tools).filter((t) => t.group === g); if (!list.length) continue;
    const grp = h('div', { class: 'tgroup' });
    for (const t of list) { const b = h('button', { class: 'tbtn', tip: `${t.label}${t.key ? ' [' + keyLabel(t) + ']' : ''}`, 'data-tool': t.id, onclick: () => setTool(t.id) }, icon(t.icon, 20)); btns[t.id] = b; grp.append(b); }
    bar.append(grp);
  }
  const fg = h('input', { type: 'color', class: 'sw fg', tip: 'Warna depan (isi / garis utama)' }), bg = h('input', { type: 'color', class: 'sw bg', tip: 'Warna latar (garis tepi / sekunder)' });
  fg.addEventListener('input', () => { App.fg = fg.value; bus.emit('colors'); }); bg.addEventListener('input', () => { App.bg = bg.value; bus.emit('colors'); });
  const swap = h('button', { class: 'tbtn sm', tip: 'Tukar warna (X di Photoshop; di sini klik)', onclick: () => { [App.fg, App.bg] = [App.bg, App.fg]; bus.emit('colors'); } }, icon('rotate', 14));
  bar.append(h('div', { class: 'tfill' }), h('div', { class: 'swatches' }, bg, fg, swap)); bar._fg = fg; bar._bg = bg; syncColors();
}
function syncColors() { if (!bar?._fg) return; bar._fg.value = /^#[0-9a-f]{6}$/i.test(App.fg) ? App.fg : '#000000'; bar._bg.value = /^#[0-9a-f]{6}$/i.test(App.bg) ? App.bg : '#ffffff'; }
function sync() { for (const id in btns) btns[id].classList.toggle('on', App.tool === id); }
function syncMode() { buildOptions(); }
const objOf = (o) => (o === 'App' ? App : o === 'view' ? App.view : App.opts[o]);

export function buildOptions() {
  optEl.replaceChildren(); const t = Tools[App.tool]; if (!t) return;
  optEl.append(h('span', { class: 'opt-title' }, icon(t.icon, 15), h('b', {}, t.label.split(' — ')[0].split(' (')[0])));
  for (const d of t.options || []) {
    const obj = objOf(d.o);
    if (d.t === 'num') { const i = h('input', { type: 'number', step: d.step, min: d.min, max: d.max, value: round(obj[d.k], 1000) }); i.addEventListener('input', () => { const v = parseFloat(i.value); if (Number.isFinite(v)) obj[d.k] = Math.min(d.max, Math.max(d.min, v)); }); i.addEventListener('keydown', (e) => e.stopPropagation()); const r = h('input', { type: 'range', min: d.min, max: d.max, step: d.step, value: obj[d.k] }); r.addEventListener('input', () => { obj[d.k] = parseFloat(r.value); i.value = round(obj[d.k], 1000); }); i.addEventListener('change', () => { r.value = obj[d.k]; }); optEl.append(h('label', { class: 'opt' }, h('span', {}, d.l), r, i)); }
    else if (d.t === 'check') { const c = h('input', { type: 'checkbox' }); c.checked = !!obj[d.k]; c.addEventListener('change', () => { obj[d.k] = c.checked; bus.emit('view'); }); optEl.append(h('label', { class: 'opt chk' }, c, h('span', {}, d.l))); }
    else if (d.t === 'sel') { const s = h('select', {}, d.opts.map(([v, l]) => h('option', { value: v }, l))); s.value = obj[d.k]; s.addEventListener('change', () => { obj[d.k] = s.value; }); optEl.append(h('label', { class: 'opt' }, h('span', {}, d.l), s)); }
    else if (d.t === 'btn') optEl.append(h('button', { class: 'btn sm', onclick: d.run }, d.l));
  }
}
export const rebuildToolbar = () => { build(); sync(); };
