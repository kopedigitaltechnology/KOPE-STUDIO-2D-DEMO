/**
 * KOPE STUDIO - security/tt.js : Trusted Types.
 * Dengan header CSP `require-trusted-types-for 'script'`, peramban menolak string polos pada sink berbahaya (innerHTML, DOMParser, new Worker(url)).
 * Satu-satunya jalan lewat kebijakan di bawah. Peramban tanpa Trusted Types: fungsi ini mengembalikan string apa adanya (CSP tetap berlaku).
 *   'kope'       — HTML yang kita tulis sendiri (ikon, pesan galat); ditolak bila mengandung <script>, on*=, javascript: dll. URL worker hanya sama-origin / blob: milik kita.
 *   'kope-inert' — KHUSUS DOMParser (dokumen mati yang tidak mengeksekusi skrip); isinya selalu disanitasi sebelum dipakai (lihat sanitize.js).
 */
const TT = globalThis.trustedTypes;
const BAD = /<\s*(script|iframe|object|embed|link|meta|base|form|style)\b|\son[a-z]+\s*=|javascript:|data:text\/html|<!entity/i;
const make = (name, rules) => { if (!TT?.createPolicy) return null; try { return TT.createPolicy(name, rules); } catch { return null; } }; // nama sudah ada / tidak diizinkan CSP
const here = () => globalThis.location?.origin || 'null';
let strict, inert;
function pol() {
  if (strict === undefined) {
    strict = make('kope', {
      createHTML: (s) => { s = String(s); if (BAD.test(s)) throw new TypeError('HTML ditolak oleh kebijakan keamanan'); return s; },
      createScriptURL: (u) => {
        const s = String(u); const o = here();
        if (s.startsWith('blob:')) { if (s.startsWith('blob:' + o + '/')) return s; throw new TypeError('URL blob asing ditolak'); }
        const x = new URL(s, globalThis.location?.href); if (x.origin !== o) throw new TypeError('URL worker harus sama-origin'); return x.href;
      },
    });
    inert = make('kope-inert', { createHTML: (s) => String(s) });
  }
  return { strict, inert };
}
export const supportsTT = () => !!TT?.createPolicy;
/** HTML buatan sendiri → sink innerHTML (divalidasi) */
export const trustedHTML = (s) => { const p = pol().strict; return p ? p.createHTML(s) : String(s); };
/** teks yang akan diurai DOMParser (dokumen mati) */
export const inertHTML = (s) => { const p = pol().inert; return p ? p.createHTML(s) : String(s); };
/** URL worker (sama-origin atau blob: milik kita) */
export const trustedWorkerURL = (u) => { const p = pol().strict; return p ? p.createScriptURL(u) : String(u); };
