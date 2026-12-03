/**
 * KOPE STUDIO - security/ban.js : blokir otomatis di perangkat (TANPA server).
 * Dipicu bila integritas build terbukti dilanggar. Catatan blokir disimpan ganda (IndexedDB + Cache Storage). Kode blokir = 80 bit acak + checksum, tidak bisa ditebak.
 * Pemilik bisa membuka blokir dengan "token buka" bertanda tangan (tools/unban.mjs) — perlu untuk kasus salah-blokir.
 * BATAS JUJUR: tanpa server, blokir hanya hidup selama data situs di perangkat itu ada. Menghapus data situs / memakai peramban lain / salinan sendiri menghilangkannya.
 * Blokir "permanen" yang sebenarnya perlu server (daftar kode/perangkat di Cloudflare Worker + KV) — lihat docs/SECURITY.md.
 */
import { SEAL } from './seal.js';
import { verifySig, sha512b64 } from './integrity.js';

const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32 (tanpa I L O U)
const te = new TextEncoder();
const b32 = (bytes) => { let bits = 0, v = 0, out = ''; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += ALPHA[(v << (5 - bits)) & 31]; return out; };
const kidOf = (seal) => (seal ? seal.x.slice(0, 8) : 'dev');
/** KB-XXXX-XXXX-XXXX-XXXX-CC */
export async function makeBanCode(seal = SEAL, rnd = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const body = b32(rnd(10)); const chk = b32(new Uint8Array(await crypto.subtle.digest('SHA-512', te.encode(body + kidOf(seal))))).slice(0, 2);
  return `KB-${body.match(/.{4}/g).join('-')}-${chk}`;
}
export async function codeValid(code, seal = SEAL) {
  const m = /^KB-([0-9A-HJKMNP-TV-Z]{4})-([0-9A-HJKMNP-TV-Z]{4})-([0-9A-HJKMNP-TV-Z]{4})-([0-9A-HJKMNP-TV-Z]{4})-([0-9A-HJKMNP-TV-Z]{2})$/.exec(String(code).trim().toUpperCase()); if (!m) return false;
  const body = m.slice(1, 5).join(''); const chk = b32(new Uint8Array(await crypto.subtle.digest('SHA-512', te.encode(body + kidOf(seal))))).slice(0, 2); return chk === m[5];
}

// ---------- penyimpanan ganda ----------
const IDB = 'kope-sec', CACHE = 'kope-sec-v1', KEY = '/__ban__';
const idb = () => new Promise((res, rej) => { const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const tx = async (mode, fn) => { const d = await idb(); try { return await new Promise((res, rej) => { const t = d.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); } finally { d.close(); } };
export const browserAdapter = {
  async read() { const out = []; try { out.push(await tx('readonly', (s) => s.get('ban'))); } catch { /* IDB tidak ada */ } try { const r = await (await caches.open(CACHE)).match(KEY); if (r) out.push(await r.json()); } catch { /* Cache API tidak ada */ } return out.filter(Boolean); },
  async write(rec) { try { await tx('readwrite', (s) => s.put(rec, 'ban')); } catch { /* abaikan */ } try { await (await caches.open(CACHE)).put(KEY, new Response(JSON.stringify(rec), { headers: { 'content-type': 'application/json' } })); } catch { /* abaikan */ } },
  async clear() { try { await tx('readwrite', (s) => s.delete('ban')); } catch { /* abaikan */ } try { await (await caches.open(CACHE)).delete(KEY); } catch { /* abaikan */ } },
};
export function createBanStore(adapter = browserAdapter, seal = SEAL) {
  return {
    /** catatan blokir bila ada (salah satu penyimpanan cukup; yang lain dipulihkan) */
    async get() { const all = await adapter.read(); const rec = all.find((r) => r && typeof r.code === 'string'); if (rec && all.length < 2) await adapter.write(rec).catch(() => {}); return rec || null; },
    async issue(reason, detail = {}) { const ex = await this.get(); if (ex) return ex; const rec = { v: 1, code: await makeBanCode(seal), reason: String(reason).slice(0, 60), detail: JSON.stringify(detail).slice(0, 600), time: new Date().toISOString(), kid: kidOf(seal) }; await adapter.write(rec); return rec; },
    /** token buka = tanda tangan pemilik atas "unban:<kode>" (base64/base64url) */
    async unlock(token) { const rec = await this.get(); if (!rec || !seal) return false; if (!(await verifySig(seal, 'unban:' + rec.code, String(token || '')))) return false; await adapter.clear(); return true; },
  };
}
export const banStore = createBanStore();

// ---------- layar blokir (DOM murni, tanpa innerHTML) ----------
const S = (el, css) => { Object.assign(el.style, css); return el; };
const mk = (tag, css, text) => { const e = document.createElement(tag); if (css) S(e, css); if (text != null) e.textContent = text; return e; };
export function showBanScreen(rec, { onBackup, onUnlocked } = {}) {
  document.getElementById('kope-ban')?.remove();
  const root = S(mk('div'), { position: 'fixed', inset: '0', zIndex: '2147483647', background: '#0b111d', color: '#e8eefc', font: '15px/1.5 system-ui,sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflow: 'auto' }); root.id = 'kope-ban';
  const card = S(mk('div'), { maxWidth: '520px', width: '100%', background: '#141c30', border: '1px solid #2a3a5e', borderRadius: '12px', padding: '20px' });
  const code = S(mk('div', null, rec.code), { fontFamily: 'ui-monospace,monospace', fontSize: '18px', letterSpacing: '1px', background: '#0b111d', border: '1px dashed #5aa9ff', borderRadius: '8px', padding: '10px', margin: '10px 0', userSelect: 'all', wordBreak: 'break-all' });
  const msg = mk('div', { fontSize: '13px', minHeight: '18px', color: '#ffb4b4' });
  const token = S(mk('textarea'), { width: '100%', boxSizing: 'border-box', height: '70px', background: '#0b111d', color: '#e8eefc', border: '1px solid #2a3a5e', borderRadius: '8px', padding: '8px', fontFamily: 'ui-monospace,monospace', fontSize: '12px' }); token.placeholder = 'Tempel token buka dari pemilik aplikasi…'; token.setAttribute('spellcheck', 'false');
  const btn = (t, fn, primary) => { const b = S(mk('button', null, t), { background: primary ? '#2f7bff' : '#22304f', color: '#fff', border: '0', borderRadius: '8px', padding: '9px 14px', margin: '8px 8px 0 0', fontSize: '14px', cursor: 'pointer' }); b.addEventListener('click', fn); return b; };
  card.append(mk('div', { fontSize: '20px', fontWeight: '700', marginBottom: '6px' }, 'Akses diblokir'),
    mk('div', null, 'Berkas aplikasi ini terdeteksi berbeda dari versi resmi, sehingga aplikasi dihentikan di perangkat ini. Jika kamu merasa ini salah, kirim kode berikut ke pemilik aplikasi untuk meminta token buka.'),
    code, mk('div', { fontSize: '12px', color: '#9fb0d6' }, `Alasan: ${rec.reason} • ${rec.time}`), mk('div', { height: '10px' }), token, msg);
  const row = mk('div');
  row.append(btn('Buka blokir', async () => { msg.textContent = 'Memeriksa…'; const ok = await banStore.unlock(token.value); if (ok) { root.remove(); onUnlocked?.(); } else msg.textContent = 'Token tidak valid untuk kode ini.'; }, true),
    btn('Salin kode', async () => { try { await navigator.clipboard.writeText(rec.code); msg.style.color = '#9fe3b0'; msg.textContent = 'Kode disalin.'; } catch { msg.textContent = 'Salin manual dari kotak kode.'; } }));
  if (onBackup) row.append(btn('Simpan cadangan proyek', async () => { msg.style.color = '#9fb0d6'; msg.textContent = 'Menyimpan…'; try { await onBackup(); msg.style.color = '#9fe3b0'; msg.textContent = 'Cadangan diunduh (proyek di perangkat tidak dihapus).'; } catch (e) { msg.style.color = '#ffb4b4'; msg.textContent = 'Gagal: ' + (e.message || e); } }));
  const own = S(mk('a', null, 'Saya pemilik aplikasi: buat token'), { display: 'inline-block', marginTop: '14px', fontSize: '13px', color: '#7db8ff' }); own.href = 'owner/unban.html#' + encodeURIComponent(rec.code); own.target = '_blank'; own.rel = 'noopener noreferrer';
  card.append(row, own); root.append(card); document.body.append(root);
}
