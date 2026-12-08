/**
 * KOPE STUDIO - duration.js : durasi animasi OTOMATIS (murni, tanpa DOM; dites di Node).
 * Pengguna TIDAK perlu menentukan berapa menit animasinya: panjang animasi mengikuti isi (keyframe terakhir / akhir audio).
 *  - scene.auto = true  → `duration` (ruang kerja timeline) tumbuh sendiri bila playhead/isi melewati ujung, selalu ada ruang kosong di belakang isi terakhir;
 *                         `range` (bagian yang diputar/diekspor) otomatis = [0 .. frame isi terakhir] selama scene.autoRange !== false.
 *  - scene.auto bukan true (projek lama / tutorial) → perilaku lama persis (durasi tetap, ditetapkan manual).
 * Tidak ada batas menit yang dipaksakan selain pagar pengaman MAX_FRAMES.
 */
export const MIN_SECONDS = 10;     // ruang kerja minimum timeline
export const RUNWAY_SECONDS = 5;   // ruang kosong di belakang isi terakhir
export const MAX_FRAMES = 1000000; // pagar pengaman (≈ 2,3 jam pada 120 fps)

export const isAuto = (scene) => !!scene && scene.auto === true;
const act = (scene) => (scene.actions || []).find((a) => a.id === scene.activeAction) || (scene.actions || [])[0] || null;

/** indeks frame terakhir yang punya isi (keyframe di aksi aktif / akhir klip audio); -1 bila kosong */
export function contentEnd(scene, fps) {
  let end = -1; const a = act(scene);
  if (a) for (const tr of Object.values(a.tracks || {})) for (const k of tr) if (k.f > end) end = k.f;
  for (const c of scene.audio || []) { const len = Math.max(0, (c.trimOut > 0 ? c.trimOut : c.dur || 0) - (c.trimIn || 0)); const e = Math.ceil((c.start || 0) + len * fps) - 1; if (e > end) end = e; }
  return Math.round(end);
}
export const minFrames = (fps) => Math.max(1, Math.round(fps * MIN_SECONDS));
/** panjang ruang kerja yang dibutuhkan agar isi + ruang kosong + playhead muat */
export function targetDuration(scene, fps, playhead = 0) {
  const need = Math.max(minFrames(fps), contentEnd(scene, fps) + 1 + Math.round(fps * RUNWAY_SECONDS), Math.round(playhead) + 1, scene.autoRange === false ? (scene.range?.[1] ?? 0) + 1 : 0); // range manual harus muat; range otomatis mengikuti isi
  return Math.min(MAX_FRAMES, need);
}
/** frame terakhir yang diputar/diekspor dalam mode otomatis (minimal 1 detik) */
export const autoEnd = (scene, fps) => Math.min(MAX_FRAMES - 1, Math.max(contentEnd(scene, fps), Math.round(fps) - 1));
/** panjang scene (frame) untuk urutan antar-scene & ringkasan: otomatis = sampai akhir isi; lama = durasi tetap */
export const sceneLen = (scene) => (isAuto(scene) ? Math.max(1, (scene.range?.[1] ?? scene.duration - 1) + 1) : scene.duration);

function syncActions(scene, d) { for (const a of scene.actions || []) if (!a.loop && a.length < d) a.length = d; }
/** pastikan frame f bisa dijangkau (playhead digeser melewati ujung). true bila durasi berubah */
export function growTo(scene, f, fps) {
  if (!isAuto(scene) || !(f > scene.duration - 1)) return false;
  const d = Math.min(MAX_FRAMES, Math.max(scene.duration, Math.round(f) + 1 + Math.round(fps * RUNWAY_SECONDS))); if (d === scene.duration) return false;
  scene.duration = d; syncActions(scene, d); return true;
}
/** sesuaikan durasi/range dengan isi (dipanggil setelah perubahan). true bila ada yang berubah */
export function refit(scene, fps, playhead = 0) {
  if (!isAuto(scene)) return false; let ch = false;
  const d = targetDuration(scene, fps, playhead); if (d !== scene.duration) { scene.duration = d; ch = true; } syncActions(scene, d);
  if (scene.autoRange !== false) { const r = [0, autoEnd(scene, fps)]; if (!scene.range || scene.range[0] !== r[0] || scene.range[1] !== r[1]) { scene.range = r; ch = true; } }
  else if (scene.range && scene.range[1] > scene.duration - 1) { scene.range = [Math.min(scene.range[0], scene.duration - 1), scene.duration - 1]; ch = true; }
  return ch;
}
/** ubah mode: otomatis ⇄ manual (manual = durasi tetap seperti sebelumnya) */
export function setAuto(scene, on, fps, playhead = 0) {
  if (on) { scene.auto = true; scene.autoRange = true; refit(scene, fps, playhead); }
  else { scene.auto = false; delete scene.autoRange; scene.range = [Math.max(0, scene.range?.[0] ?? 0), Math.min(scene.duration - 1, scene.range?.[1] ?? scene.duration - 1)]; }
  return scene;
}
/** "m:ss" / "j:mm:ss" untuk label panjang */
export function fmtLen(frames, fps) { const s = Math.round(frames / Math.max(1, fps)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; }
