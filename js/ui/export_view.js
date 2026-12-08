/**
 * KOPE STUDIO - export_view.js : tampilan dialog Ekspor yang baru
 *  - progressView : progres persen 0–100% (bilah + angka besar + pesan tahap + waktu berlalu + perkiraan sisa waktu). Tetap terlihat
 *    sampai ekspor selesai/dibatalkan/gagal; persen tidak pernah turun dan 100% hanya saat berkas benar-benar siap.
 *  - deviceCard   : kartu "Perangkat ini" (jenis perangkat, OS, CPU, chip, GPU, RAM, encoder). Chip adalah TEBAKAN dari GPU/arsitektur
 *    (peramban tidak membuka nama chip persis) dan diberi label begitu. Info hanya tampil di layar; tidak dikirim/disimpan.
 * Semua DOM lewat h() (Trusted Types): tanpa innerHTML.
 */
import { h } from '../core/util.js';
import { icon } from './icons.js';
import { createTracker, fmtDur } from '../core/progress.js';
import { readDevice, describeDevice } from '../core/devinfo.js';

export function progressView() {
  const lab = h('span', { class: 'xp-lab' }, ''), pct = h('b', { class: 'xp-pct' }, '0%'), bar = h('i', {});
  const track = h('div', { class: 'xp-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, bar);
  const meta = h('small', { class: 'xp-meta' }, '');
  const el = h('div', { class: 'xp', 'data-sec': 'progress', style: { display: 'none' } }, h('div', { class: 'xp-top' }, lab, pct), track, meta);
  let tk = null, timer = null, state = 'idle';
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };
  const paint = (s, text) => {
    pct.textContent = s.pct + '%'; bar.style.width = s.pct + '%'; track.setAttribute('aria-valuenow', String(s.pct));
    if (text != null) lab.textContent = text; else lab.textContent = s.msg || '';
    meta.textContent = state === 'run' ? `${fmtDur(s.elapsedMs)} berlalu` + (s.etaMs != null ? ` · sisa ≈ ${fmtDur(s.etaMs)}` : '') : `${fmtDur(s.elapsedMs)} total`;
  };
  const show = (cls) => { el.style.display = ''; el.className = 'xp' + (cls ? ' ' + cls : ''); };
  return {
    el,
    get state() { return state; },
    get pct() { return tk ? tk.peek().pct : 0; },
    start(label = 'Menyiapkan') { stopTimer(); tk = createTracker(); state = 'run'; show(''); paint(tk.update(0, label)); timer = setInterval(() => { if (state === 'run') paint(tk.peek()); }, 500); },
    set(v, msg) { if (!tk || state !== 'run') return; paint(tk.update(v, msg)); },
    done(text = 'Selesai') { if (!tk) return; stopTimer(); const s = tk.update(1, text); state = 'done'; show('ok'); paint(s, text); },
    fail(text, aborted = false) { if (!tk) return; stopTimer(); const s = tk.peek(); state = aborted ? 'abort' : 'fail'; show(aborted ? 'warn' : 'bad'); paint(s, `${text} (di ${s.pct}%)`); },
    hide() { stopTimer(); state = 'idle'; el.style.display = 'none'; },
    dispose() { stopTimer(); },
  };
}

/** @param {{extra?: () => Array<[string,string]>}} o baris tambahan (mis. encoder video) dihitung saat info siap */
export function deviceCard({ extra = null } = {}) {
  const head = h('b', { class: 'dv-head' }, 'Membaca info perangkat…'), brief = h('small', { class: 'dv-brief' }, '');
  const chev = h('span', { class: 'dv-chev', 'aria-hidden': 'true' }, '▾');
  const body = h('div', { class: 'dv-body', style: { display: 'none' } });
  const btn = h('button', { type: 'button', class: 'dv-toggle', 'data-act': 'device-toggle', 'aria-expanded': 'false' }, icon('cpu', 20), h('span', { class: 'dv-txt' }, head, brief), chev);
  btn.addEventListener('click', () => { const open = body.style.display === 'none'; body.style.display = open ? '' : 'none'; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); chev.textContent = open ? '▴' : '▾'; });
  const el = h('div', { class: 'dv-card', 'data-sec': 'device' }, btn, body);
  let info = null;
  const ready = readDevice().then((raw) => {
    info = describeDevice(raw); head.textContent = info.head || 'Perangkat ini'; brief.textContent = info.brief || '';
    const rows = info.rows.slice(); try { const x = extra ? extra() : []; for (const r of x) if (r?.[1]) rows.push(r); } catch { /* baris tambahan opsional */ }
    body.replaceChildren(...rows.map(([k, v]) => h('div', { class: 'dv-row' }, h('span', {}, k), h('b', {}, v))), ...info.notes.map((n) => h('p', { class: 'hint' }, n)));
    return info;
  }).catch(() => { head.textContent = 'Info perangkat tidak tersedia'; return null; });
  return { el, ready, get info() { return info; } };
}
