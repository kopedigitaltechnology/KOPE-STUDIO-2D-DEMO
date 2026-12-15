/**
 * KOPE STUDIO - render_controls.js : kontrol Mutu / Mesin / Resolusi keluaran (dipakai Pengaturan proyek DAN dialog Ekspor).
 * Menampilkan rencana render nyata (resolusi akhir, jumlah lintasan, memori) dan memberi tahu bila perangkat terlalu kecil untuk mutu yang dipilih.
 */
import { h } from '../core/util.js';
import { QUALITY, QUALITY_ORDER, RES_PRESETS, normalizeRender, planRender, resLong } from '../engine/renderq.js';

export const ENGINES = [['auto', 'Otomatis (disarankan)'], ['canvas', 'Kanvas peramban (cepat)'], ['soft', 'FIHERA Soft — rasterizer buatan sendiri']];
const ACC = { float: 'akumulasi float 32-bit', canvas: 'akumulasi 8-bit', none: 'tanpa akumulasi' };

/**
 * @param initial pengaturan render awal (project.settings.render atau null)
 * @param o {pw, ph, size: () => [W,H] | null} ukuran projek dan (opsional) ukuran keluaran saat ini
 */
export function renderControls(initial, { pw, ph, size = null } = {}) {
  const cur = normalizeRender(initial);
  const q = h('select', {}, QUALITY_ORDER.map((k) => h('option', { value: k }, QUALITY[k].label))); q.value = cur.quality;
  const eng = h('select', {}, ENGINES.map(([v, l]) => h('option', { value: v }, l))); eng.value = cur.engine;
  const res = h('select', {}, RES_PRESETS.map((r) => h('option', { value: r.id }, r.label))); res.value = cur.res;
  const note = h('p', { class: 'hint' }), plan = h('p', { class: 'hint' });
  const get = () => normalizeRender({ ...cur, quality: q.value, engine: eng.value, res: res.value });
  const refresh = () => {
    const s = get(); note.textContent = QUALITY[s.quality].note;
    const [W, H] = size ? size() : [pw, ph], long = size ? Math.max(W, H) : resLong(s.res);
    const p = planRender({ pw, ph, settings: s, deviceMemoryGB: typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined, long });
    plan.textContent = `Rencana: ${p.w}×${p.h} · ${p.passes} lintasan · ${ACC[p.accum]} · ± ${p.estMB} MB (anggaran perangkat ${p.budget} MB)` + (p.degraded.length ? ' — ' + p.degraded.join(' ') : '');
    plan.classList.toggle('warn', p.degraded.length > 0);
  };
  for (const e of [q, eng, res]) e.addEventListener('change', refresh); refresh();
  return { q, eng, res, note, plan, get, refresh };
}
