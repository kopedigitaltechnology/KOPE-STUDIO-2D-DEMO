/** KOPE STUDIO - orient_logic.js : keputusan orientasi layar (murni, tanpa DOM; dites di Node). */
/** layar dianggap tegak bila tingginya lebih besar dari lebarnya (toleransi 5% agar jendela hampir persegi tidak berkedip) */
export const isPortrait = (w, hh) => hh > w * 1.05;
/**
 * perlu lapisan "putar ke lanskap"? Hanya perangkat sentuh (coarse) atau jendela sempit (< 640 px) —
 * jendela desktop yang kebetulan tinggi tidak diblokir. `dismissed` = pengguna memilih "Lanjut di potret" (hanya selama tab terbuka).
 */
export const needGuard = ({ w, h: hh, coarse = false, enabled = true, dismissed = false }) => !!enabled && !dismissed && isPortrait(w, hh) && (!!coarse || w < 640);
