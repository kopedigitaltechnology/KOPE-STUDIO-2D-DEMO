/** FIHERA STUDIO - login_layout.js : tata letak layar login (murni, tanpa DOM; dites di Node).
 *  Layar login adalah "panggung" berukuran tetap yang diskalakan agar muat di layar mana pun (seperti desain asli 1600×900).
 *  HP lanskap yang pendek memakai panggung RINGKAS (1200×620) supaya huruf & tombol tidak terlalu kecil. */
export const STAGE = { wide: { w: 1600, h: 900 }, compact: { w: 1200, h: 620 } };
/** layar pendek / sempit → panggung ringkas */
export const isCompact = (w, h) => h < 520 || w < 900;
export const pickStage = (w, h) => (isCompact(w, h) ? STAGE.compact : STAGE.wide);
/** skala + posisi agar panggung S muat di (w,h) dan berada di tengah */
export function stageFit(w, h, S) { const s = Math.min(w / S.w, h / S.h); return { s, x: (w - S.w * s) / 2, y: (h - S.h * s) / 2 }; }
/**
 * geser panggung ke atas agar kolom yang sedang diisi tidak tertutup keyboard layar.
 * vvH/vvTop = tinggi & offset visualViewport; bottom = tepi bawah kolom (koordinat layar, TANPA pergeseran saat ini); pad = jarak aman.
 * Mengembalikan angka ≤ 0 (px).
 */
export function kbShift({ vvH, vvTop = 0, bottom, pad = 14 }) { const over = bottom + pad - (vvTop + vvH); return over > 0 ? -Math.round(over) : 0; }
