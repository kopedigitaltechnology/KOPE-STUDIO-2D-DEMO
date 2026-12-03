/**
 * KOPE STUDIO - security/integrity.js : verifikasi integritas build saat berjalan.
 * dist/integrity.json memuat SHA-512 tiap berkas, ditandatangani (ECDSA P-256 + SHA-512) dengan kunci rahasia pemilik; kunci publiknya ada di seal.js.
 * Hasil: 'dev' (tanpa segel) | 'ok' | 'tampered' (tanda tangan salah / isi berkas berbeda) | 'error' (jaringan, atau respons dari pihak lain mis. captive portal — BUKAN dianggap pengubahan).
 * Batas jujur: ini mendeteksi perubahan pada server/CDN/jaringan dan salinan yang tidak tersentuh; siapa pun yang menjalankan salinan miliknya sendiri bisa membuang pemeriksaan ini.
 */
import { SEAL } from './seal.js';

const te = new TextEncoder();
export const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const sha512b64 = async (buf) => 'sha512-' + b64(new Uint8Array(await crypto.subtle.digest('SHA-512', buf)));
export const importPub = (seal) => crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: seal.x, y: seal.y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
/** verifikasi tanda tangan (raw r||s, base64/base64url) atas data */
export async function verifySig(seal, data, sigB64) { try { return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-512' }, await importPub(seal), unb64(sigB64.trim()), typeof data === 'string' ? te.encode(data) : data); } catch { return false; } }

const TYPE = { js: /javascript|ecmascript/i, mjs: /javascript|ecmascript/i, css: /^text\/css/i, json: /json/i, html: /html/i, svg: /svg/i, png: /png/i, wasm: /wasm/i };
const typeOk = (path, ct) => { const e = path.split('.').pop().toLowerCase(); return !TYPE[e] || TYPE[e].test(ct || ''); };

/**
 * @param {object} o {seal, fetchFn, base, importmapText, concurrency, onProgress}
 * @returns {Promise<{state:string, checked:number, bad:{path:string,reason:string}[], reason?:string}>}
 */
export async function verifyBuild(o = {}) {
  const seal = o.seal === undefined ? SEAL : o.seal; if (!seal) return { state: 'dev', checked: 0, bad: [] };
  const f = o.fetchFn || globalThis.fetch.bind(globalThis); const base = o.base || globalThis.document?.baseURI || globalThis.location?.href; const u = (p) => new URL(p, base).href;
  let manText, sig;
  try {
    const [a, b] = await Promise.all([f(u('integrity.json'), { cache: 'no-store' }), f(u('integrity.sig'), { cache: 'no-store' })]);
    if (!a.ok || !b.ok) return { state: 'error', checked: 0, bad: [], reason: `manifes tidak terbaca (HTTP ${a.status}/${b.status})` };
    manText = await a.text(); sig = await b.text();
  } catch (e) { return { state: 'error', checked: 0, bad: [], reason: 'jaringan: ' + (e.message || e) }; }
  if (!(await verifySig(seal, manText, sig))) {
    // bisa jadi respons dari captive portal/proxy (bukan JSON) → itu 'error'; JSON utuh dengan tanda tangan salah → 'tampered'
    let parsed = null; try { parsed = JSON.parse(manText); } catch { /* bukan JSON */ }
    if (!parsed || parsed.v !== 1) return { state: 'error', checked: 0, bad: [], reason: 'manifes bukan dari server aplikasi (proxy/captive portal?)' };
    return { state: 'tampered', checked: 0, bad: [{ path: 'integrity.json', reason: 'tanda tangan manifes tidak cocok' }], reason: 'manifes dipalsukan' };
  }
  const man = JSON.parse(manText); const bad = []; let checked = 0, interfered = 0;
  const im = o.importmapText ?? globalThis.document?.querySelector?.('script[type="importmap"]')?.textContent;
  if (man.importmap) { if (im == null) bad.push({ path: 'index.html#importmap', reason: 'importmap (SRI modul) hilang' }); else if ((await sha512b64(te.encode(im))) !== man.importmap) bad.push({ path: 'index.html#importmap', reason: 'importmap berubah' }); }
  const paths = Object.keys(man.files); let i = 0;
  const one = async (p) => {
    const want = man.files[p]; const get = async (cache) => { const r = await f(u(p), { cache }); return { r, h: r.ok ? await sha512b64(await r.arrayBuffer()) : null }; };
    let { r, h } = await get('no-store');
    if (h === want) return;
    if (!r.ok || r.redirected || !typeOk(p, r.headers.get('content-type'))) { interfered++; return; } // bukan berkas kita yang dikembalikan → gangguan jaringan, bukan pengubahan
    await new Promise((res) => setTimeout(res, 250)); ({ r, h } = await get('reload')); // cek ulang sekali dengan cache dilewati
    if (h === want) return;
    if (!r.ok || !typeOk(p, r.headers.get('content-type'))) { interfered++; return; }
    bad.push({ path: p, reason: 'isi berkas berbeda dari yang disegel' });
  };
  const pool = Array.from({ length: o.concurrency || 6 }, async () => { while (i < paths.length) { const p = paths[i++]; try { await one(p); checked++; o.onProgress?.(checked, paths.length); } catch { interfered++; } } });
  await Promise.all(pool);
  if (bad.length) return { state: 'tampered', checked, bad };
  if (interfered) return { state: 'error', checked, bad: [], reason: `${interfered} berkas tidak bisa diverifikasi (jaringan/proxy)` };
  return { state: 'ok', checked, bad: [] };
}
