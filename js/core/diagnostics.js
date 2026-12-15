/**
 * KOPE STUDIO - diagnostics.js : data untuk "Diagnostik & laporan bug" (dikirim pengguna uji ke pengembang).
 * Hanya berisi info perangkat/peramban + galat terakhir + ringkasan proyek (jumlah layer/aset) — TANPA isi gambar atau proyek.
 */
import { APP_VERSION, BUILD } from './version.js';
import { securityLines } from '../security/index.js';

const errors = [];
/** catat galat terakhir (ring buffer 30) */
export function recordError(msg) { errors.push({ t: Date.now(), msg: String(msg).slice(0, 300) }); if (errors.length > 30) errors.shift(); }
export const recentErrors = () => errors.slice();

const yn = (v) => (v ? 'ya' : 'tidak');
/** kemampuan peramban yang dipakai KOPE (penting untuk menjelaskan fitur yang tidak jalan di perangkat tertentu) */
export function featureSupport() {
  const g = globalThis;
  return {
    indexedDB: yn(!!g.indexedDB), webCrypto: yn(!!g.crypto?.subtle), compressionStream: yn(typeof g.DecompressionStream === 'function'), worker: yn(typeof g.Worker === 'function'),
    offscreenCanvas: yn(typeof g.OffscreenCanvas === 'function'), webCodecs: yn(typeof g.VideoEncoder === 'function'), mediaRecorder: yn(typeof g.MediaRecorder === 'function'),
    createImageBitmap: yn(typeof g.createImageBitmap === 'function'), secureContext: yn(g.isSecureContext), webGPU: yn(!!g.navigator?.gpu), wasm: yn(typeof g.WebAssembly === 'object'),
  };
}

/** @param {object} project proyek aktif (opsional) @returns {Promise<string>} teks laporan siap salin */
export async function diagnosticsText(project = null) {
  const n = globalThis.navigator || {}; const L = [];
  L.push(`FIHERA STUDIO 2D v${APP_VERSION} (build ${BUILD.hardened ? 'diperketat' : 'dev'}, ${BUILD.commit}, ${BUILD.date})`);
  L.push(`Waktu: ${new Date().toISOString()}`);
  try { L.push(...securityLines()); } catch { /* modul keamanan belum siap */ }
  L.push(`Peramban: ${n.userAgent || '?'}`);
  L.push(`Bahasa: ${n.language || '?'} • Layar: ${globalThis.screen?.width || '?'}×${globalThis.screen?.height || '?'} @${globalThis.devicePixelRatio || 1}x • Sentuh: ${n.maxTouchPoints || 0} titik`);
  L.push(`CPU: ${n.hardwareConcurrency || '?'} inti • RAM perkiraan: ${n.deviceMemory ? n.deviceMemory + ' GB' : '?'}`);
  try { const e = await n.storage?.estimate?.(); if (e) L.push(`Penyimpanan: terpakai ${(e.usage / 1048576).toFixed(1)} MB dari kuota ${(e.quota / 1048576).toFixed(0)} MB`); } catch { /* tidak didukung */ }
  L.push('Fitur: ' + Object.entries(featureSupport()).map(([k, v]) => `${k}=${v}`).join(', '));
  if (project) { let layers = 0; for (const s of project.scenes || []) layers += Object.keys(s.layers || {}).length; L.push(`Proyek: ${project.settings?.width}×${project.settings?.height} @${project.settings?.fps}fps • ${project.scenes?.length || 0} scene • ${layers} layer • ${Object.keys(project.assets || {}).length} aset`); }
  L.push(''); L.push(`Galat terakhir (${errors.length}):`);
  if (!errors.length) L.push('  (tidak ada)'); for (const e of errors.slice(-12)) L.push(`  ${new Date(e.t).toISOString().slice(11, 19)} ${e.msg}`);
  return L.join('\n');
}
