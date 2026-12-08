/** KOPE STUDIO - homespec.js : validasi isian "Buat projek" (murni, tanpa DOM; dites di Node). */
import { MIN_SECONDS } from './duration.js';
export const MAX_FPS = 120;

/** validasi & normalisasi isian beranda → spesifikasi proyek (murni; dites di Node). Dimensi dibuat genap (kebutuhan encoder video). */
export function homeSpec({ name = '', w = 1920, hgt = 1080, fps = 30, seconds } = {}) {
  const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')));
  const W = Math.round(num(w)), H = Math.round(num(hgt)), F = Math.round(num(fps)); const auto = seconds === undefined || seconds === null || seconds === ''; const S = auto ? MIN_SECONDS : num(seconds); // tanpa isian durasi = durasi OTOMATIS (panjang animasi mengikuti isi, tanpa batas menit)
  if (!Number.isFinite(W) || !Number.isFinite(H) || W < 16 || H < 16 || W > 8192 || H > 8192) return { error: 'Ukuran harus antara 16 dan 8192 piksel.' };
  if (!Number.isFinite(F) || F < 1 || F > MAX_FPS) return { error: `FPS harus antara 1 dan ${MAX_FPS}.` };
  if (!auto && (!Number.isFinite(S) || S < 1 || S > 600)) return { error: 'Durasi harus antara 1 dan 600 detik.' };
  const even = (n) => n - (n % 2);
  return { name: String(name).trim().slice(0, 80) || 'Proyek Baru', width: even(W), height: even(H), fps: F, duration: Math.max(1, Math.round(S * F)), ...(auto ? { auto: true } : {}) };
}

const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
let cfg = { run: () => {}, goWorkspace: () => {} };
let el = null, entered = false, pendingRec = null;
