/**
 * KOPE STUDIO - exporters.js : Export & render engine.
 * PNG, JPEG, SVG (frame), GIF (Web Worker), WebM (WebCodecs VP9/VP8 + muxer sendiri, fallback MediaRecorder), MP4 (WebCodecs H.264 + AAC + muxer sendiri),
 * image sequence (ZIP), sprite sheet (fitur tambahan), render preview. Dukungan tiap format dideteksi saat runtime (capabilities()).
 */
import { trustedWorkerURL } from '../security/tt.js';
import { App, sc, Assets } from '../core/app.js';
import { makeCanvas, canvasToBlob, slug, sleep, M, nextFrame, rgba } from '../core/util.js';
import { renderScene, renderProjectFrame, sceneSequence, camMatrix, cameraState } from './render.js';
import { evaluateScene } from './anim.js';
import { makeXform, buildTree } from './layers.js';
import { isContainer } from '../core/model.js';
import { Mp4Muxer, WebmMuxer, makeGifEncoder, gifWorkerSource } from './muxers.js';
import { ZipWriter } from './zip.js';
import { AudioEngine, encodeWav } from './audio.js';
import { buildPath2D } from './paths.js';
import { planRender, effectiveProfile, fitResolution } from './renderq.js';
import { createHQ, engineOf } from './hq.js';

export const FORMATS = [
  { id: 'png', label: 'PNG (frame saat ini)', ext: 'png', mime: 'image/png', alpha: true, still: true },
  { id: 'jpeg', label: 'JPEG (frame saat ini)', ext: 'jpg', mime: 'image/jpeg', alpha: false, still: true },
  { id: 'svg', label: 'SVG (frame saat ini)', ext: 'svg', mime: 'image/svg+xml', alpha: true, still: true },
  { id: 'gif', label: 'GIF animasi', ext: 'gif', mime: 'image/gif', alpha: true },
  { id: 'webm', label: 'WebM (video)', ext: 'webm', mime: 'video/webm', alpha: false },
  { id: 'mp4', label: 'MP4 (H.264)', ext: 'mp4', mime: 'video/mp4', alpha: false },
  { id: 'seq', label: 'Image sequence (ZIP)', ext: 'zip', mime: 'application/zip', alpha: true },
  { id: 'sprite', label: 'Sprite sheet (tambahan)', ext: 'zip', mime: 'application/zip', alpha: true },
  { id: 'wav', label: 'Audio mix (WAV)', ext: 'wav', mime: 'audio/wav', alpha: false, audioOnly: true },
];
/** bitrate dalam Mbps (UI) → bps, dibatasi ke rentang wajar agar encoder tidak gagal inisialisasi */
const bitsPerSec = (mbps) => Math.round(Math.min(80, Math.max(0.1, Number(mbps) || 6)) * 1e6);
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** deteksi dukungan encoder di browser ini */
export async function capabilities(w = 1280, h = 720, fps = 24) {
  const cap = { png: { ok: true }, jpeg: { ok: true }, svg: { ok: true }, seq: { ok: true }, sprite: { ok: true }, gif: { ok: typeof Worker !== 'undefined' || true }, wav: { ok: !!(window.OfflineAudioContext || window.webkitOfflineAudioContext) } };
  const VE = typeof VideoEncoder !== 'undefined';
  cap.mp4 = { ok: false, reason: 'WebCodecs (VideoEncoder) tidak tersedia' }; cap.webm = { ok: false, reason: 'Tidak ada WebCodecs maupun MediaRecorder' };
  if (VE) {
    for (const codec of [avcCodec(w, h), 'avc1.42001f', 'avc1.4d0028']) { try { const s = await VideoEncoder.isConfigSupported({ codec, width: even(w), height: even(h), bitrate: 4e6, framerate: fps, avc: { format: 'avc' } }); if (s.supported) { cap.mp4 = { ok: true, codec }; break; } } catch { /* coba berikutnya */ } }
    if (!cap.mp4.ok) cap.mp4.reason = 'Encoder H.264 tidak didukung browser/OS ini';
    for (const codec of ['vp09.00.40.08', 'vp09.00.10.08', 'vp8']) { try { const s = await VideoEncoder.isConfigSupported({ codec, width: even(w), height: even(h), bitrate: 4e6, framerate: fps }); if (s.supported) { cap.webm = { ok: true, codec, via: 'webcodecs' }; break; } } catch { /* next */ } }
  }
  if (!cap.webm.ok && typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm')) cap.webm = { ok: true, via: 'mediarecorder' };
  if (!cap.mp4.ok && typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/mp4')) cap.mp4 = { ok: true, via: 'mediarecorder', codec: 'video/mp4' };
  cap.audioEnc = typeof AudioEncoder !== 'undefined';
  return cap;
}
const avcCodec = (w, h) => (w * h > 1920 * 1088 ? 'avc1.640033' : w * h > 1280 * 720 ? 'avc1.640028' : 'avc1.64001f');

/** memori perangkat (GB) bila diketahui; undefined → rencana memakai 4 GB */
const deviceGB = () => (typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined);
/**
 * Rencana mutu tinggi dari pengaturan render (project.settings.render atau o.render). null = jalur lama persis (tanpa HQ).
 * Memori tak cukup → resolusi/lintasan diturunkan dan DILAPORKAN lewat warnings.
 */
export function hqPlanFor(project, o, W0, H0) {
  const rs = o.render === undefined ? project.settings.render : o.render; if (!rs) return null;
  const pw = project.settings.width, ph = project.settings.height; let settings = rs;
  if (o.motionBlur > 1) { const e = effectiveProfile(rs); settings = { ...rs, passes: Math.max(e.passes, o.motionBlur), shutter: Math.max(e.shutter, 0.5) }; }
  const long = Math.max(W0, H0), plan = planRender({ pw, ph, settings, deviceMemoryGB: deviceGB(), long, even: !!o.even });
  const useQ = plan.profile.refine > 0 || plan.profile.engine === 'soft';
  if (plan.passes <= 1 && !useQ) return null;                 // Medium biasa: jalur lama, tidak berubah
  const ratio = Math.min(1, plan.w / Math.max(1, fitResolution(pw, ph, long).w));
  return { plan, useQ, ratio };
}
function makeRenderer(project, scene, o) {
  const pw = project.settings.width, ph = project.settings.height;
  let W = o.even ? even(o.width) : Math.max(1, Math.round(o.width)), H = o.even ? even(o.height) : Math.max(1, Math.round(o.height));
  const hqp = hqPlanFor(project, o, W, H), warnings = hqp ? hqp.plan.degraded.slice() : [];
  if (hqp && hqp.ratio < 1) { W = o.even ? even(W * hqp.ratio) : Math.max(1, Math.round(W * hqp.ratio)); H = o.even ? even(H * hqp.ratio) : Math.max(1, Math.round(H * hqp.ratio)); }
  const hq = hqp && hqp.plan.passes > 1 ? createHQ(W, H, hqp.plan) : null;
  const canvas = makeCanvas(W, H), ctx = canvas.getContext('2d', { willReadFrequently: !!o.readback });
  const base = [W / pw, 0, 0, H / ph, 0, 0];
  const opts = { base, cameraView: true, pw, ph, fps: project.settings.fps, transparent: !!o.transparent, clipFrame: true };
  if (hqp && hqp.useQ) opts.q = { ...hqp.plan.profile };
  const seq = o.scope === 'project' ? sceneSequence(project) : null;
  const pf = project.settings.fps, of = o.fps || pf; const f0 = o.range[0], f1 = o.range[1];
  const total = seq && o.range[1] == null ? seq.total : f1 - f0 + 1; const count = Math.max(1, Math.floor((total * of) / pf));
  const tmp = !hq && o.motionBlur > 1 ? makeCanvas(W, H) : null, acc = !hq && o.motionBlur > 1 ? makeCanvas(W, H) : null;
  const draw = (c2d, f, jx = 0, jy = 0) => {
    const op = jx || jy ? { ...opts, base: [base[0], 0, 0, base[3], jx, jy] } : opts;      // jitter sub-piksel (hanya mutu tinggi)
    if (seq) renderProjectFrame(project, seq, f, { ctx: c2d, w: W, h: H }, op); else renderScene({ ctx: c2d, w: W, h: H }, scene, f, op);
  };
  return {
    canvas, W, H, count, fps: of, warnings, hq: hqp ? { passes: hqp.plan.passes, accum: hq ? hq.accum : 'none', engine: opts.q ? engineOf(opts.q) : 'canvas', refine: hqp.plan.profile.refine, estMB: hqp.plan.estMB } : null,
    srcFrame: (i) => f0 + (i * pf) / of,
    render(i) {
      const f = f0 + (i * pf) / of; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      if (hq) { hq.render(ctx, f, draw, o.fillBg, i); return canvas; }
      if (o.fillBg) { ctx.fillStyle = o.fillBg; ctx.fillRect(0, 0, W, H); }
      if (tmp) { const a = acc.getContext('2d'); a.clearRect(0, 0, W, H); const t = tmp.getContext('2d'); const n = o.motionBlur; for (let k = 0; k < n; k++) { t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, W, H); draw(t, Math.max(0, f + (k / n - 0.5) * 0.5)); a.globalAlpha = 1 / (k + 1); a.drawImage(tmp, 0, 0); } a.globalAlpha = 1; ctx.drawImage(acc, 0, 0); }
      else draw(ctx, f);
      return canvas;
    },
  };
}
const checkAbort = (sig) => { if (sig?.aborted) throw new DOMException('Ekspor dibatalkan', 'AbortError'); };

/**
 * Jalankan ekspor. o: {format,scope,range:[f0,f1],width,height,fps,bitrate,quality,transparent,motionBlur,cols}
 * onProgress(v 0..1, pesan): selalu dimulai dari 0 ('Menyiapkan'), TIDAK pernah melapor 100% sebelum berkas benar-benar siap
 * (tahap akhir seperti flush encoder/mux dilaporkan ≤ 99%), dan diakhiri tepat satu kali 1 ('Selesai').
 */
export async function runExport(o, onProgress = () => {}, signal = null) {
  const rep = (v, m) => onProgress(Math.min(0.99, Math.max(0, Number.isFinite(v) ? v : 0)), m);
  rep(0, 'Menyiapkan'); const r = await runExportInner(o, rep, signal); onProgress(1, 'Selesai'); return r;
}
async function runExportInner(o, onProgress, signal) {
  checkAbort(signal);
  const project = App.project, scene = sc(); const fmt = FORMATS.find((f) => f.id === o.format); const name = `${slug(project.meta.name)}_${slug(scene.name)}`;
  const warnings = []; const base = { ...o, range: o.range || [0, scene.duration - 1] };
  if (o.format === 'wav') { onProgress(0.1, 'Mixdown audio'); const b = await AudioEngine.mixdown(scene, project.settings.fps, base.range[0], base.range[1], 44100); if (!b) throw new Error('Tidak ada audio pada scene ini'); return { blob: encodeWav(b), name: `${name}.wav`, warnings }; }
  if (fmt.still) { checkAbort(signal); onProgress(0.2, 'Render gambar'); return exportStill(project, scene, base, name, fmt); }
  const R = makeRenderer(project, scene, { ...base, even: ['mp4', 'webm'].includes(o.format), readback: o.format === 'gif', fillBg: null });
  warnings.push(...R.warnings);
  const q = o.quality ?? 0.92;
  if (o.format === 'seq' || o.format === 'sprite') {
    const z = new ZipWriter(); const type = o.seqType === 'jpeg' ? 'image/jpeg' : 'image/png'; const ext = type === 'image/jpeg' ? 'jpg' : 'png';
    if (o.format === 'seq') { for (let i = 0; i < R.count; i++) { checkAbort(signal); R.render(i); await z.add(`${name}_${String(i + 1).padStart(4, '0')}.${ext}`, await canvasToBlob(R.canvas, type, q)); onProgress((i + 1) / R.count, `Frame ${i + 1}/${R.count}`); if (i % 4 === 0) await nextFrame(); } onProgress(1, 'Mengemas ZIP'); return { blob: z.blob(), name: `${name}_sequence.zip`, warnings }; }
    const cols = o.cols || Math.ceil(Math.sqrt(R.count)), rows = Math.ceil(R.count / cols); let fw = R.W, fh = R.H; const maxDim = 8192; const k = Math.min(1, maxDim / (cols * fw), maxDim / (rows * fh)); fw = Math.floor(fw * k); fh = Math.floor(fh * k);
    const sheet = makeCanvas(cols * fw, rows * fh), sg = sheet.getContext('2d'); const meta = { image: `${name}_sheet.png`, frameWidth: fw, frameHeight: fh, columns: cols, rows, fps: R.fps, frames: [] };
    for (let i = 0; i < R.count; i++) { checkAbort(signal); R.render(i); const x = (i % cols) * fw, y = Math.floor(i / cols) * fh; sg.drawImage(R.canvas, x, y, fw, fh); meta.frames.push({ i, x, y, w: fw, h: fh }); onProgress((i + 1) / R.count); if (i % 4 === 0) await nextFrame(); }
    if (k < 1) warnings.push('Sprite sheet diperkecil agar muat batas ukuran kanvas.');
    onProgress(1, 'Menyusun sprite sheet'); await z.add(`${name}_sheet.png`, await canvasToBlob(sheet, 'image/png')); await z.add(`${name}_sheet.json`, JSON.stringify(meta, null, 2)); return { blob: z.blob(), name: `${name}_spritesheet.zip`, warnings };
  }
  if (o.format === 'gif') return { blob: await encodeGif(R, base, onProgress, signal), name: `${name}.gif`, warnings };
  if (o.format === 'webm') return encodeWebm(project, scene, R, base, name, onProgress, signal, warnings);
  if (o.format === 'mp4') return encodeMp4(project, scene, R, base, name, onProgress, signal, warnings);
  throw new Error('Format tidak dikenal');
}

async function exportStill(project, scene, o, name, fmt) {
  const frame = o.frame ?? App.frame; const W = Math.round(o.width), H = Math.round(o.height);
  if (fmt.id === 'svg') return { blob: new Blob([exportSVG(project, scene, frame, { width: W, height: H })], { type: 'image/svg+xml' }), name: `${name}_f${frame}.svg`, warnings: ['SVG: layer vektor berupa path asli; layer bitmap/teks/partikel/efek dirasterisasi ke <image>.'] };
  const R = makeRenderer(project, scene, { ...o, width: W, height: H, range: [frame, frame], fps: project.settings.fps, transparent: fmt.id === 'png' && o.transparent, fillBg: fmt.id === 'jpeg' ? '#ffffff' : null });
  R.render(0); return { blob: await canvasToBlob(R.canvas, fmt.mime, o.quality ?? 0.92), name: `${name}_f${frame}.${fmt.ext}`, warnings: R.warnings.slice() };
}

// ---------- GIF ----------
async function encodeGif(R, o, onProgress, signal) {
  const transparent = !!o.transparent; let worker = null, url = null;
  try { url = URL.createObjectURL(new Blob([gifWorkerSource()], { type: 'text/javascript' })); worker = new Worker(trustedWorkerURL(url)); } catch { worker = null; }
  if (worker) {
    const waitMsg = (type) => new Promise((res, rej) => { const h = (e) => { if (e.data.t === type) { worker.removeEventListener('message', h); res(e.data); } }; worker.addEventListener('message', h); worker.onerror = (e) => rej(new Error('Worker GIF error: ' + e.message)); });
    worker.postMessage({ t: 'init', w: R.W, h: R.H, transparent }); await waitMsg('ready');
    for (let i = 0; i < R.count; i++) { checkAbort(signal); R.render(i); const d = R.canvas.getContext('2d').getImageData(0, 0, R.W, R.H); const ack = waitMsg('ack'); worker.postMessage({ t: 'frame', buf: d.data.buffer, fps: R.fps }, [d.data.buffer]); await ack; onProgress((i + 1) / R.count, `Encode GIF ${i + 1}/${R.count}`); }
    onProgress(1, 'Menyusun berkas GIF'); const done = waitMsg('done'); worker.postMessage({ t: 'done' }); const r = await done; worker.terminate(); URL.revokeObjectURL(url); return new Blob([r.buf], { type: 'image/gif' });
  }
  const Enc = makeGifEncoder(); const enc = new Enc(R.W, R.H, { transparent });
  for (let i = 0; i < R.count; i++) { checkAbort(signal); R.render(i); enc.addFrame(R.canvas.getContext('2d').getImageData(0, 0, R.W, R.H).data, R.fps); onProgress((i + 1) / R.count); await nextFrame(); }
  onProgress(1, 'Menyusun berkas GIF'); return new Blob([enc.finish()], { type: 'image/gif' });
}

// ---------- WebCodecs helpers ----------
async function encodeVideoFrames(R, cfg, onProgress, signal, label) {
  const chunks = []; let desc = null, err = null;
  const enc = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description && !desc) desc = new Uint8Array(m.decoderConfig.description.slice ? m.decoderConfig.description.slice(0) : m.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ d, key: c.type === 'key', ts: c.timestamp }); }, error: (e) => { err = e; } });
  enc.configure(cfg); const keyEvery = Math.max(1, Math.round(R.fps * 2));
  for (let i = 0; i < R.count; i++) {
    checkAbort(signal); if (err) throw err; R.render(i);
    const vf = new VideoFrame(R.canvas, { timestamp: Math.round((i * 1e6) / R.fps), duration: Math.round(1e6 / R.fps) }); enc.encode(vf, { keyFrame: i % keyEvery === 0 }); vf.close();
    while (enc.encodeQueueSize > 6) await sleep(2); onProgress((i + 1) / R.count, `${label} ${i + 1}/${R.count}`); if (i % 3 === 0) await nextFrame();
  }
  onProgress(1, `${label}: menyelesaikan encoder`); await enc.flush(); enc.close(); if (err) throw err; return { chunks, desc };
}
async function encodeMp4(project, scene, R, o, name, onProgress, signal, warnings) {
  const cap = await capabilities(R.W, R.H, R.fps);
  if (!cap.mp4.ok) throw new Error(cap.mp4.reason || 'MP4 tidak didukung');
  if (cap.mp4.via === 'mediarecorder') return recordMedia(project, scene, R, o, name, onProgress, signal, warnings, 'video/mp4', 'mp4');
  const bitrate = bitsPerSec(o.bitrate);
  const { chunks, desc } = await encodeVideoFrames(R, { codec: cap.mp4.codec, width: R.W, height: R.H, bitrate, framerate: R.fps, avc: { format: 'avc' }, latencyMode: 'quality' }, (p, l) => onProgress(p * 0.9, l), signal, 'Encode H.264');
  if (!desc) throw new Error('Encoder tidak menghasilkan konfigurasi avcC');
  let audio = null;
  if (AudioEngine.hasAudio(scene) && o.audio !== false) {
    try {
      if (typeof AudioEncoder === 'undefined') throw new Error('AudioEncoder tidak tersedia'); const sr = 48000; const buf = await AudioEngine.mixdown(scene, project.settings.fps, o.range[0], o.range[1], sr);
      if (buf) { const sup = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: 2, bitrate: 128000 }); if (!sup.supported) throw new Error('AAC tidak didukung'); audio = await encodeAac(buf, sr); }
    } catch (e) { warnings.push('Audio tidak disertakan pada MP4: ' + e.message); }
  }
  const mux = new Mp4Muxer({ width: R.W, height: R.H, fps: R.fps, avcC: desc }, audio ? { sampleRate: audio.sr, channels: 2, asc: audio.asc } : null);
  const dur = Math.round(90000 / R.fps); for (const c of chunks) mux.addVideo(c.d, c.key, dur); if (audio) for (const a of audio.frames) mux.addAudio(a);
  onProgress(0.97, 'Menyusun berkas MP4'); return { blob: mux.finish(), name: `${name}.mp4`, warnings };
}
async function encodeAac(buf, sr) {
  const frames = []; let asc = null, err = null;
  const enc = new AudioEncoder({ output: (c, m) => { if (m?.decoderConfig?.description && !asc) asc = new Uint8Array(m.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); frames.push(d); }, error: (e) => { err = e; } });
  enc.configure({ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: 2, bitrate: 128000 });
  const L = buf.getChannelData(0), Rr = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L; const step = 4096;
  for (let off = 0; off < buf.length; off += step) { const n = Math.min(step, buf.length - off); const data = new Float32Array(n * 2); data.set(L.subarray(off, off + n), 0); data.set(Rr.subarray(off, off + n), n); const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((off / sr) * 1e6), data }); enc.encode(ad); ad.close(); }
  await enc.flush(); enc.close(); if (err) throw err; if (!asc) asc = Uint8Array.from([0x11, 0x90]); return { frames, asc, sr };
}
async function encodeWebm(project, scene, R, o, name, onProgress, signal, warnings) {
  const cap = await capabilities(R.W, R.H, R.fps); const hasAudio = AudioEngine.hasAudio(scene) && o.audio !== false;
  if (!cap.webm.ok) throw new Error(cap.webm.reason || 'WebM tidak didukung');
  if (cap.webm.via === 'mediarecorder' || hasAudio) { if (hasAudio) warnings.push('WebM dengan audio direkam real-time (durasi ekspor = durasi animasi).'); return recordMedia(project, scene, R, o, name, onProgress, signal, warnings, 'video/webm', 'webm'); }
  const bitrate = bitsPerSec(o.bitrate);
  const { chunks } = await encodeVideoFrames(R, { codec: cap.webm.codec, width: R.W, height: R.H, bitrate, framerate: R.fps }, onProgress, signal, 'Encode WebM');
  const mux = new WebmMuxer({ width: R.W, height: R.H, codec: cap.webm.codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8', fps: R.fps }); for (const c of chunks) mux.add(c.d, c.ts / 1000, c.key);
  return { blob: mux.finish(), name: `${name}.webm`, warnings };
}
/** fallback: MediaRecorder real-time (membawa audio bila ada) */
async function recordMedia(project, scene, R, o, name, onProgress, signal, warnings, mime, ext) {
  const stream = R.canvas.captureStream(0); const track = stream.getVideoTracks()[0]; let adest = null;
  if (AudioEngine.hasAudio(scene) && o.audio !== false) { const ac = await AudioEngine.resume(); if (ac) { adest = ac.createMediaStreamDestination(); for (const t of adest.stream.getAudioTracks()) stream.addTrack(t); } }
  const types = [`${mime};codecs=vp9`, `${mime};codecs=avc1`, mime]; const type = types.find((t) => MediaRecorder.isTypeSupported(t)) || mime;
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitsPerSec(o.bitrate) }); const parts = []; rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise((res) => { rec.onstop = res; }); rec.start(250);
  if (adest) await AudioEngine.playInto(adest, scene, o.range[0], project.settings.fps);
  const t0 = performance.now();
  for (let i = 0; i < R.count; i++) { checkAbort(signal); R.render(i); if (track.requestFrame) track.requestFrame(); onProgress((i + 1) / R.count, `Merekam ${i + 1}/${R.count}`); const wait = t0 + ((i + 1) * 1000) / R.fps - performance.now(); if (wait > 0) await sleep(wait); else if (i % 6 === 0) await nextFrame(); }
  await sleep(150); rec.stop(); AudioEngine.stop(); await done; stream.getTracks().forEach((t) => t.stop());
  warnings.push('Dienkode via MediaRecorder (real-time).'); return { blob: new Blob(parts, { type: type.split(';')[0] }), name: `${name}.${ext}`, warnings };
}

// ---------- render preview ----------
export async function renderPreview(o, onProgress, signal) {
  const project = App.project, scene = sc(); const k = Math.min(1, 480 / project.settings.width); const R = makeRenderer(project, scene, { ...o, width: project.settings.width * k, height: project.settings.height * k, even: false, transparent: false, render: null });
  const frames = []; for (let i = 0; i < R.count; i++) { checkAbort(signal); R.render(i); const c = makeCanvas(R.W, R.H); c.getContext('2d').drawImage(R.canvas, 0, 0); frames.push(c); onProgress((i + 1) / R.count); if (i % 4 === 0) await nextFrame(); }
  return { frames, fps: R.fps };
}

// ---------- SVG ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function pathData(shape) { const n = shape.nodes; if (!n.length) return ''; let d = `M${n[0].x} ${n[0].y}`; const cnt = shape.closed ? n.length : n.length - 1; for (let i = 0; i < cnt; i++) { const a = n[i], b = n[(i + 1) % n.length]; d += `C${a.x + a.ox} ${a.y + a.oy} ${b.x + b.ix} ${b.y + b.iy} ${b.x} ${b.y}`; } return d + (shape.closed ? 'Z' : ''); }
export function exportSVG(project, scene, frame, { width, height }) {
  const pw = project.settings.width, ph = project.settings.height; const anim = evaluateScene(scene, frame); const cam = cameraState(scene, anim, frame, project.settings.fps, pw, ph);
  const F = camMatrix(pw, ph, cam); const xf = makeXform(scene, anim, { F, Fp: (p) => camMatrix(pw, ph, cam, p) }); const defs = []; let gid = 0; const out = [];
  const matStr = (m) => `matrix(${m.map((v) => +v.toFixed(5)).join(' ')})`;
  const rasterize = (keepIds) => { const skip = new Set(Object.keys(scene.layers).filter((id) => !keepIds.has(id) && !isContainer(scene.layers[id]))); const c = makeCanvas(width, height); renderScene({ ctx: c.getContext('2d'), w: width, h: height }, scene, frame, { base: [width / pw, 0, 0, height / ph, 0, 0], cameraView: true, pw, ph, fps: project.settings.fps, transparent: true, noBg: true, skip }); return `<image x="0" y="0" width="${pw}" height="${ph}" href="${c.toDataURL('image/png')}"/>`; };
  const plain = (l) => !(l.fx?.length || l.mask?.shape || l.matte || l.clip || l.blend !== 'source-over' || l.isMatte);
  const paint = (f, tag) => { if (!f || f.type === 'none') return 'none'; if (f.type === 'solid') return esc(f.color); const id = `g${gid++}`; const stops = f.stops.map((s) => `<stop offset="${s.o}" stop-color="${esc(s.c)}"/>`).join(''); defs.push(f.type === 'radial' ? `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f.x1}" cy="${f.y1}" r="${Math.hypot(f.x2 - f.x1, f.y2 - f.y1) || 1}">${stops}</radialGradient>` : `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f.x1}" y1="${f.y1}" x2="${f.x2}" y2="${f.y2}">${stops}</linearGradient>`); return `url(#${id})`; };
  const walk = (ids) => {
    for (const id of ids) {
      const l = scene.layers[id]; if (!l || !l.visible || l.isMatte || l.kind === 'adjustment') continue; const op = xf.val(l, 'opacity');
      if (isContainer(l)) { if (plain(l)) { out.push(`<g opacity="${op}">`); walk(l.children); out.push('</g>'); } else { const keep = new Set(); const addAll = (q) => { keep.add(q.id); if (isContainer(q)) q.children.forEach((c) => addAll(scene.layers[c])); }; addAll(l); out.push(`<g opacity="${op}">${rasterize(keep)}</g>`); } continue; }
      if (l.kind === 'vector' && plain(l)) { const m = xf.world(id); out.push(`<g opacity="${op}" transform="${matStr(M.mul(F, m))}">${l.shapes.map((s) => `<path d="${pathData(s)}" fill="${paint(s.fill)}" stroke="${s.stroke?.width > 0 ? esc(s.stroke.color) : 'none'}" stroke-width="${s.stroke?.width || 0}" stroke-linecap="${s.stroke?.cap || 'round'}" stroke-linejoin="${s.stroke?.join || 'round'}"/>`).join('')}</g>`); }
      else out.push(rasterize(new Set([id])).replace('<image', `<image opacity="${op}"`));
    }
  };
  walk(scene.root);
  const bg = scene.background.mode === 'transparent' ? '' : `<rect width="${pw}" height="${ph}" fill="${scene.background.mode === 'gradient' ? esc(scene.background.color) : esc(scene.background.color)}"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${pw} ${ph}"><defs>${defs.join('')}</defs>${bg}${out.join('')}</svg>`;
}
