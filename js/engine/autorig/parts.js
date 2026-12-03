/**
 * KOPE STUDIO - autorig/parts.js : definisi bagian tubuh untuk segmentasi, bobot, dan pemetaan PSD.
 * Tabel inti ada di ../bodyparts.js (publik, dipakai juga rig manual); di sini hanya diekspor ulang + warna pratinjau segmentasi.
 */
import { PART_DEFS, PART_BY_KEY, partLabel } from '../bodyparts.js';
export { PART_DEFS, PART_BY_KEY, partLabel };
/** Warna visualisasi per bagian (untuk pratinjau segmentasi) */
export const PART_COLORS = (() => { const o = {}; PART_DEFS.forEach((p, i) => { const hue = (i * 47) % 360; o[p.key] = `hsl(${hue} 70% 55%)`; }); return o; })();
