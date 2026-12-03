/** KOPE STUDIO - security/validate.js : validasi berkas masuk (ekstensi, MIME, tanda tangan "magic bytes", ukuran, struktur proyek). */
import { safeName } from './sanitize.js';

export const LIMITS = { image: 128 << 20, psd: 512 << 20, project: 768 << 20, audio: 256 << 20, svg: 16 << 20, zipEntries: 50000, zipTotal: 2 ** 31, projectNodes: 3e6 };
const EXT = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif', bmp: 'bmp', psd: 'psd', svg: 'svg', kopeproject: 'zip', kopechar: 'zip', zip: 'zip', wav: 'wav', mp3: 'mp3', ogg: 'ogg', m4a: 'mp4a', aac: 'mp4a', flac: 'flac' };
const GROUP = { png: 'image', jpeg: 'image', webp: 'image', gif: 'image', bmp: 'image', psd: 'psd', svg: 'svg', zip: 'project', wav: 'audio', mp3: 'audio', ogg: 'audio', mp4a: 'audio', flac: 'audio' };
const MIME_OK = { png: ['image/png'], jpeg: ['image/jpeg'], webp: ['image/webp'], gif: ['image/gif'], bmp: ['image/bmp', 'image/x-ms-bmp'], psd: ['image/vnd.adobe.photoshop', 'application/x-photoshop', 'application/photoshop', 'image/x-photoshop', 'application/octet-stream'], svg: ['image/svg+xml'],
  zip: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'application/x-zip'], wav: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'], mp3: ['audio/mpeg', 'audio/mp3'], ogg: ['audio/ogg', 'application/ogg', 'audio/opus'], mp4a: ['audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/x-aac', 'video/mp4'], flac: ['audio/flac', 'audio/x-flac'] };
const at = (u, o, s) => { for (let i = 0; i < s.length; i++) if (u[o + i] !== s.charCodeAt(i)) return false; return true; };
/** kenali jenis dari ISI berkas (bukan nama). u8 = ≥ 16 byte awal; text = 2 KB awal sebagai teks (untuk SVG) */
export function sniff(u8, text = '') {
  if (u8.length >= 8 && u8[0] === 0x89 && at(u8, 1, 'PNG\r\n') && u8[6] === 0x1a) return 'png';
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'jpeg';
  if (at(u8, 0, 'GIF87a') || at(u8, 0, 'GIF89a')) return 'gif';
  if (at(u8, 0, 'RIFF') && at(u8, 8, 'WEBP')) return 'webp';
  if (at(u8, 0, 'RIFF') && at(u8, 8, 'WAVE')) return 'wav';
  if (at(u8, 0, 'BM') && u8.length >= 14) return 'bmp';
  if (at(u8, 0, '8BPS')) return 'psd';
  if (at(u8, 0, 'PK') && (u8[2] === 3 || u8[2] === 5) ) return 'zip';
  if (at(u8, 0, 'OggS')) return 'ogg';
  if (at(u8, 0, 'fLaC')) return 'flac';
  if (at(u8, 0, 'ID3') || (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0 && ((u8[1] >> 1) & 3) !== 0)) return u8[1] === 0xf1 || u8[1] === 0xf9 ? 'mp4a' : 'mp3'; // ADTS AAC (FFF1/FFF9) vs MP3
  if (at(u8, 4, 'ftyp')) return 'mp4a';
  if (/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text)) return 'svg';
  return null;
}
/**
 * periksa 1 berkas. @returns {Promise<{ok:boolean, kind?:string, group?:string, reason?:string}>}
 * allow: daftar jenis yang boleh (mis. ['png','jpeg']); kosong = semua jenis yang dikenal.
 */
export async function validateFile(file, allow = null) {
  const name = safeName(file?.name || ''); if (!name) return { ok: false, reason: 'Nama berkas kosong' };
  const ext = (name.split('.').pop() || '').toLowerCase(); const want = EXT[ext];
  if (!want) return { ok: false, reason: `Ekstensi ".${ext}" tidak didukung (${name})` };
  if (allow && !allow.includes(want)) return { ok: false, reason: `Jenis ${want.toUpperCase()} tidak boleh di sini (${name})` };
  const group = GROUP[want]; const max = LIMITS[group];
  if (!(file.size > 0)) return { ok: false, reason: `Berkas kosong: ${name}` };
  if (file.size > max) return { ok: false, reason: `Berkas terlalu besar (${(file.size / 1048576).toFixed(0)} MB; batas ${(max / 1048576).toFixed(0)} MB): ${name}` };
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer()); const text = want === 'svg' ? await file.slice(0, 4096).text() : '';
  const real = sniff(head, text);
  const compat = real === want || (want === 'mp4a' && real === 'mp3' && /aac/.test(ext)) || (want === 'mp3' && real === 'mp3');
  if (!compat) return { ok: false, reason: `Isi berkas bukan ${want.toUpperCase()} sungguhan (ekstensi dan isi tidak cocok): ${name}` };
  const t = String(file.type || '').toLowerCase(); if (t && !MIME_OK[want].includes(t)) return { ok: false, reason: `Tipe MIME "${t}" tidak cocok untuk ${want.toUpperCase()}: ${name}` };
  return { ok: true, kind: want, group };
}
/** struktur minimum proyek hasil impor (bukan validasi penuh — migrate() tetap berjalan sesudahnya) */
export function checkProjectShape(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Proyek tidak valid: bukan objek');
  if (!Array.isArray(p.scenes) || p.scenes.length < 1 || p.scenes.length > 200) throw new Error('Proyek tidak valid: daftar scene salah');
  if (p.settings != null && typeof p.settings !== 'object') throw new Error('Proyek tidak valid: settings');
  let n = 0; const st = [p];
  while (st.length) { const o = st.pop(); if (++n > LIMITS.projectNodes) throw new Error('Proyek terlalu kompleks / mencurigakan (terlalu banyak simpul)'); if (o && typeof o === 'object') for (const k in o) { const v = o[k]; if (v && typeof v === 'object') st.push(v); } }
  return true;
}
