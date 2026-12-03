/**
 * KOPE STUDIO - audio.js : Audio engine (Web Audio API).
 * Impor WAV/MP3 (decodeAudioData), waveform (peaks), multi-track, volume, fade, trim, sinkronisasi playhead (clock audio), mixdown offline.
 */
import { clamp } from '../core/util.js';
import { Assets, App, sc } from '../core/app.js';

const PEAKS_PER_SEC = 200;
let actx = null;
const live = [];
let clock = null;

export const AudioEngine = {
  get ctx() { if (!actx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; actx = new C(); } return actx; },
  async resume() { const c = AudioEngine.ctx; if (c && c.state === 'suspended') await c.resume(); return c; },
  /** decode aset audio -> AudioBuffer (cache di rec.buf), hitung peaks */
  async decode(assetId) {
    const rec = Assets.get(assetId); if (!rec) return null; if (rec.buf) return rec.buf;
    const c = AudioEngine.ctx; if (!c) throw new Error('Web Audio API tidak tersedia di browser ini');
    const ab = await rec.blob.arrayBuffer(); rec.buf = await new Promise((res, rej) => c.decodeAudioData(ab.slice(0), res, rej));
    rec.peaks = computePeaks(rec.buf); return rec.buf;
  },
  buffer: (assetId) => Assets.get(assetId)?.buf || null,
  peaks: (assetId) => Assets.get(assetId)?.peaks || null,
  /** mulai pemutaran dari frame tertentu; kembalikan fungsi frame() sebagai clock */
  async play(scene, fromFrame, fps) {
    AudioEngine.stop(); const c = await AudioEngine.resume(); if (!c) { clock = null; return null; }
    const t0 = fromFrame / fps, start = c.currentTime + 0.05; scheduleClips(c, c.destination, scene, t0, fps, start, true);
    clock = { start, t0, fps }; return clock;
  },
  /** mainkan klip ke MediaStreamDestination (untuk perekaman WebM berbunyi) */
  async playInto(dest, scene, fromFrame, fps) { const c = await AudioEngine.resume(); return scheduleClips(c, dest, scene, fromFrame / fps, fps, c.currentTime + 0.05, true); },
  stop() { for (const s of live.splice(0)) { try { s.stop(); } catch { /* sudah berhenti */ } } clock = null; },
  /** frame saat ini berdasar clock audio (null bila tidak diputar) */
  frame() { if (!clock || !actx) return null; return (clock.t0 + Math.max(0, actx.currentTime - clock.start)) * clock.fps; },
  /** potongan audio singkat saat scrubbing */
  async scrub(scene, frame, fps, dur = 0.08) {
    const c = AudioEngine.ctx; if (!c || c.state !== 'running') return;
    scheduleClips(c, c.destination, scene, frame / fps, fps, c.currentTime, false, dur);
  },
  /** render mix seluruh klip ke AudioBuffer (frame awal..akhir) */
  async mixdown(scene, fps, f0, f1, sampleRate = 44100) {
    const dur = Math.max(0.1, (f1 - f0 + 1) / fps); const O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const oc = new O(2, Math.ceil(dur * sampleRate), sampleRate);
    for (const clip of scene.audio) if (clip.asset) await AudioEngine.decode(clip.asset);
    const any = scheduleClips(oc, oc.destination, scene, f0 / fps, fps, 0, false);
    if (!any) return null; return oc.startRendering();
  },
  hasAudio: (scene) => scene.audio.some((a) => !a.muted && a.asset),
};

function computePeaks(buf) {
  const n = Math.max(1, Math.ceil(buf.duration * PEAKS_PER_SEC)), per = buf.length / n; const data = new Float32Array(n * 2); const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  for (let i = 0; i < n; i++) { let mn = 1, mx = -1; const a = Math.floor(i * per), b = Math.min(buf.length, Math.floor((i + 1) * per) + 1); const step = Math.max(1, Math.floor((b - a) / 64)); for (let k = a; k < b; k += step) for (const ch of chs) { const v = ch[k]; if (v < mn) mn = v; if (v > mx) mx = v; } data[i * 2] = mn; data[i * 2 + 1] = mx; }
  return { data, perSec: PEAKS_PER_SEC };
}

function scheduleClips(ctx, dest, scene, t0, fps, when, track, maxDur = Infinity) {
  const solo = scene.audio.some((a) => a.solo); let any = false;
  for (const clip of scene.audio) {
    if (clip.muted || (solo && !clip.solo)) continue; const buf = Assets.get(clip.asset)?.buf; if (!buf) continue;
    const tStart = clip.start / fps, trimIn = clip.trimIn || 0, trimOut = clip.trimOut > 0 ? Math.min(clip.trimOut, buf.duration) : buf.duration, len = Math.max(0, trimOut - trimIn), tEnd = tStart + len;
    if (tEnd <= t0) continue;
    const src = ctx.createBufferSource(); src.buffer = buf; const g = ctx.createGain(); src.connect(g); g.connect(dest);
    const vol = clip.volume ?? 1; const into = Math.max(0, t0 - tStart); const startAt = when + Math.max(0, tStart - t0); const offset = trimIn + into; let dur = Math.min(len - into, maxDur);
    // fade in / out (detik, relatif ke awal klip pada timeline)
    const fi = clip.fadeIn || 0, fo = clip.fadeOut || 0;
    g.gain.setValueAtTime(fi > 0 && into < fi ? vol * (into / fi) : vol, startAt);
    if (fi > 0 && into < fi) g.gain.linearRampToValueAtTime(vol, startAt + (fi - into));
    if (fo > 0) { const foStart = startAt + Math.max(0, len - fo - into); g.gain.setValueAtTime(vol, foStart); g.gain.linearRampToValueAtTime(0, startAt + (len - into)); }
    if (dur <= 0) continue; src.start(startAt, offset, dur); any = true; if (track) live.push(src);
  }
  return any;
}

/** WAV 16-bit PCM dari AudioBuffer */
export function encodeWav(buf) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, bytes = n * ch * 2, ab = new ArrayBuffer(44 + bytes), v = new DataView(ab);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); ws(8, 'WAVE'); ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, bytes, true);
  const d = []; for (let c = 0; c < ch; c++) d.push(buf.getChannelData(c)); let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = clamp(d[c][i], -1, 1); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([ab], { type: 'audio/wav' });
}
/** gambar waveform ke ctx pada rect; mengembalikan true bila peaks tersedia */
export function drawWaveform(ctx, assetId, x, y, w, h, { trimIn = 0, trimOut = 0, pxPerSec, color = '#5ad1a4' } = {}) {
  const pk = AudioEngine.peaks(assetId); if (!pk) return false; const mid = y + h / 2; ctx.fillStyle = color; const rec = Assets.get(assetId); const dur = rec.buf.duration; const t1 = trimOut > 0 ? Math.min(trimOut, dur) : dur;
  for (let px = 0; px < w; px++) {
    const ta = trimIn + (px / pxPerSec), tb = trimIn + ((px + 1) / pxPerSec); if (ta > t1) break; let mn = 1, mx = -1; const ia = Math.floor(ta * pk.perSec), ib = Math.max(ia + 1, Math.ceil(tb * pk.perSec));
    for (let i = ia; i < ib && i * 2 + 1 < pk.data.length; i++) { mn = Math.min(mn, pk.data[i * 2]); mx = Math.max(mx, pk.data[i * 2 + 1]); }
    if (mx < mn) continue; ctx.fillRect(x + px, mid - mx * (h / 2), 1, Math.max(1, (mx - mn) * (h / 2)));
  }
  return true;
}
