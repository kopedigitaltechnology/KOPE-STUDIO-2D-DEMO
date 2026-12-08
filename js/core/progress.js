/**
 * KOPE STUDIO - progress.js : model progres 0–100% untuk ekspor/render (MURNI, tanpa DOM, jam disuntik agar bisa diuji).
 *  - Persen tidak pernah turun (monoton) dan HANYA mencapai 100 saat pekerjaan benar-benar selesai (v >= 1).
 *  - Perkiraan sisa waktu memakai laju pada jendela geser ±4 dtk (stabil terhadap frame yang berat sesaat); tidak ditebak bila data belum cukup.
 */
export const clamp01 = (v) => (Number.isFinite(v) ? (v >= 1 ? 1 : v > 0 ? v : 0) : 0);

/** 0:07 · 1:05 · 1:02:03 (pembulatan ke atas agar tidak menampilkan 0:00 saat masih berjalan) */
export function fmtDur(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  const t = Math.ceil(ms / 1000), s = t % 60, m = Math.floor(t / 60) % 60, hr = Math.floor(t / 3600), p2 = (n) => String(n).padStart(2, '0');
  return hr ? `${hr}:${p2(m)}:${p2(s)}` : `${m}:${p2(s)}`;
}

const WINDOW_MS = 4000, MIN_SPAN_MS = 400, MIN_V = 0.02;

/**
 * @param {() => number} now jam (ms); bawaan performance.now()
 * @returns pelacak: update(v, msg) → { v, pct, elapsedMs, etaMs|null, msg, done }
 */
export function createTracker(now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
  let t0 = now(), best = 0, pts = [], msg = '';
  const state = (t) => {
    const elapsedMs = Math.max(0, t - t0), done = best >= 1;
    let etaMs = null;
    if (done) etaMs = 0;
    else if (best >= MIN_V && elapsedMs >= MIN_SPAN_MS) {
      const first = pts[0], last = pts[pts.length - 1]; let rate = 0;                       // laju (bagian/ms)
      if (last.t - first.t >= MIN_SPAN_MS && last.v > first.v) rate = (last.v - first.v) / (last.t - first.t);
      if (!(rate > 0)) rate = best / elapsedMs;                                             // cadangan: laju rata-rata sejak mulai
      if (rate > 0) etaMs = (1 - best) / rate;
    }
    return { v: best, pct: done ? 100 : Math.min(99, Math.floor(best * 100)), elapsedMs, etaMs, msg, done };
  };
  return {
    reset() { t0 = now(); best = 0; pts = []; msg = ''; },
    update(v, m) {
      const t = now(); best = Math.max(best, clamp01(v)); if (m != null && m !== '') msg = String(m);
      pts.push({ t, v: best }); while (pts.length > 2 && t - pts[1].t > WINDOW_MS) pts.shift();
      return state(t);
    },
    peek() { return state(now()); },
  };
}
