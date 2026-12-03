/**
 * KOPE STUDIO - autorig/capability.js : cek kemampuan perangkat (RAM, CPU, WebGL, WebGPU, WASM, penyimpanan) lalu pilih mode kerja.
 * Semua pembacaan lewat objek `env` (default globalThis) supaya dapat diuji dengan perangkat tiruan.
 * Catatan kejujuran: navigator.deviceMemory hanya ada di Chromium, dibulatkan & dibatasi maks 8 GB; Safari/Firefox tidak menyediakannya (null = tidak diketahui).
 */
const SIMD_WASM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

function glInfo(env) {
  try {
    const doc = env.document; if (!doc?.createElement) return { ok: false, v2: false };
    const c = doc.createElement('canvas'); const gl2 = c.getContext('webgl2'); const gl = gl2 || c.getContext('webgl') || c.getContext('experimental-webgl'); if (!gl) return { ok: false, v2: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info'); const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return { ok: true, v2: !!gl2, renderer: String(renderer || ''), maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
  } catch { return { ok: false, v2: false }; }
}
async function gpuInfo(env) {
  try {
    if (!env.navigator?.gpu) return { ok: false, reason: 'WebGPU tidak tersedia di peramban ini' };
    const ad = await Promise.race([env.navigator.gpu.requestAdapter(), new Promise((r) => setTimeout(() => r(null), 1500))]);
    if (!ad) return { ok: false, reason: 'tidak ada adapter WebGPU' }; return { ok: true, f16: !!ad.features?.has?.('shader-f16') };
  } catch (e) { return { ok: false, reason: String(e.message || e) }; }
}
async function storageInfo(env) {
  const out = { quota: null, usage: null, free: null, persisted: null, indexedDB: !!env.indexedDB };
  try { const s = await env.navigator?.storage?.estimate?.(); if (s) { out.quota = s.quota ?? null; out.usage = s.usage ?? 0; out.free = out.quota != null ? Math.max(0, out.quota - out.usage) : null; } } catch { /* abaikan */ }
  try { out.persisted = (await env.navigator?.storage?.persisted?.()) ?? null; } catch { /* abaikan */ }
  return out;
}

/** @returns {Promise<object>} ringkasan kemampuan; field null = tidak diketahui */
export async function detectCapabilities(env = globalThis) {
  const nav = env.navigator || {}; const ua = String(nav.userAgent || '');
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (typeof env.matchMedia === 'function' && env.matchMedia('(pointer:coarse)').matches && Math.min(env.screen?.width || 9999, env.screen?.height || 9999) < 900);
  let simd = false, wasm = false; try { wasm = typeof env.WebAssembly === 'object'; simd = wasm && env.WebAssembly.validate(SIMD_WASM); } catch { simd = false; }
  const sab = typeof env.SharedArrayBuffer === 'function'; const isolated = !!env.crossOriginIsolated;
  const [gpu, storage] = await Promise.all([gpuInfo(env), storageInfo(env)]);
  return {
    ram: nav.deviceMemory ?? null, cores: nav.hardwareConcurrency ?? null, mobile, android: /Android/i.test(ua), ios: /iPhone|iPad|iPod/i.test(ua), ua,
    webgl: glInfo(env), webgpu: gpu, wasm: { ok: wasm, simd, threads: wasm && sab && isolated }, offscreen: typeof env.OffscreenCanvas === 'function', worker: typeof env.Worker === 'function',
    storage, saveData: !!nav.connection?.saveData, online: nav.onLine !== false, detectedAt: Date.now(),
  };
}

/** pilih mode kerja. override: 'auto' | 'full' | 'light' | 'geometry' */
export function recommendMode(caps, override = 'auto') {
  const reasons = []; let mode = 'full';
  const ram = caps.ram, cores = caps.cores || 0;
  if (!caps.storage.indexedDB) { mode = 'geometry'; reasons.push('IndexedDB tidak tersedia: model AI tidak dapat disimpan offline.'); }
  if (!caps.wasm.ok) { mode = 'geometry'; reasons.push('WebAssembly tidak tersedia: inferensi AI tidak mungkin.'); }
  if (ram != null && ram <= 1) { mode = 'geometry'; reasons.push(`RAM ${ram} GB terlalu kecil untuk model AI.`); }
  else if (ram != null && ram <= 3 && mode === 'full') { mode = 'light'; reasons.push(`RAM ${ram} GB: memakai mode ringan.`); }
  if (mode === 'full' && caps.mobile) { mode = 'light'; reasons.push('Perangkat seluler: memakai mode ringan agar tidak membekukan antarmuka.'); }
  if (mode === 'full' && cores && cores <= 2) { mode = 'light'; reasons.push(`Hanya ${cores} inti CPU: mode ringan.`); }
  if (mode === 'full' && ram == null && caps.mobile) reasons.push('RAM tidak dapat dibaca di peramban ini; diasumsikan terbatas.');
  if (caps.saveData) reasons.push('Mode hemat data aktif: unduhan model dinonaktifkan sampai Anda mengonfirmasinya.');
  const forced = override && override !== 'auto'; if (forced) { reasons.unshift(`Mode dipilih manual: ${override}.`); mode = override; }
  const P = {
    full: { maxDim: 2048, analysisWork: 512, density: 0.03, aiAllowed: true, poses: 11, yieldEvery: 6 },
    light: { maxDim: 1024, analysisWork: 384, density: 0.04, aiAllowed: true, poses: 7, yieldEvery: 2 },
    geometry: { maxDim: 768, analysisWork: 320, density: 0.05, aiAllowed: false, poses: 5, yieldEvery: 1 },
  }[mode];
  if (!caps.wasm.ok || !caps.storage.indexedDB) P.aiAllowed = false;
  return { mode, reasons, ...P, backend: caps.wasm.ok ? 'wasm' : 'none' };
}

/** apakah model muat di perangkat? model: {sizeMB, ramMB, minRamGB?, needs?:['wasm'|'webgpu']} */
export function modelFeasibility(model, caps, rec) {
  const reasons = []; let level = 'ok'; const bump = (l, r) => { reasons.push(r); if (l === 'no' || (l === 'warn' && level === 'ok')) level = l; };
  if (!rec.aiAllowed) bump('no', 'Mode saat ini menonaktifkan AI (' + rec.mode + ').');
  const free = caps.storage.free; const need = model.sizeMB * 1024 * 1024 * 1.25;
  if (free != null && free < need) bump('no', `Penyimpanan tersisa ${(free / 1048576).toFixed(0)} MB, butuh sekitar ${(need / 1048576).toFixed(0)} MB.`);
  else if (free != null && free < need * 3) bump('warn', `Ruang penyimpanan hampir penuh (${(free / 1048576).toFixed(0)} MB tersisa).`);
  if (caps.ram != null) { const budget = caps.ram * 1024 * (caps.mobile ? 0.3 : 0.45); if (model.ramMB > budget) bump('no', `Perkiraan RAM puncak ${model.ramMB} MB melebihi anggaran ±${budget.toFixed(0)} MB (RAM ${caps.ram} GB).`); else if (model.ramMB > budget * 0.6) bump('warn', `Perkiraan RAM puncak ${model.ramMB} MB cukup besar untuk perangkat ini.`); }
  else if (caps.mobile && model.ramMB > 600) bump('warn', 'RAM perangkat tidak diketahui; model besar bisa gagal di ponsel.');
  if (model.minRamGB && caps.ram != null && caps.ram < model.minRamGB) bump('no', `Butuh minimal ${model.minRamGB} GB RAM.`);
  if (model.needs?.includes('webgpu') && !caps.webgpu.ok) bump('no', 'Model ini memerlukan WebGPU.');
  if (model.needs?.includes('wasm') && !caps.wasm.ok) bump('no', 'Model ini memerlukan WebAssembly.');
  if (caps.wasm.ok && !caps.wasm.simd && model.sizeMB > 10) bump('warn', 'WASM SIMD tidak tersedia: inferensi akan lambat.');
  if (!caps.online && model.status !== 'installed') bump('warn', 'Sedang offline: model belum bisa diunduh.');
  return { level, ok: level !== 'no', reasons };
}

/** ringkasan satu baris untuk UI */
export function describeCaps(c) {
  const gb = (b) => (b == null ? '?' : (b / 1073741824).toFixed(1) + ' GB');
  return [`RAM ${c.ram ?? '?'} GB${c.ram === 8 ? '+' : ''}`, `CPU ${c.cores ?? '?'} inti`, c.webgpu.ok ? 'WebGPU ✓' : 'WebGPU ✗', c.webgl.ok ? (c.webgl.v2 ? 'WebGL2 ✓' : 'WebGL ✓') : 'WebGL ✗', c.wasm.ok ? `WASM ✓${c.wasm.simd ? ' SIMD' : ''}${c.wasm.threads ? ' thread' : ''}` : 'WASM ✗', `Simpanan bebas ${gb(c.storage.free)}`];
}
