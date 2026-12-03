/**
 * KOPE STUDIO - owner/unban.js : alat PEMILIK untuk membuat TOKEN BUKA blokir langsung di peramban (cukup HP; tanpa komputer/Termux/Node).
 * Setara tools/unban.mjs: rahasia penyegel → PBKDF2-SHA512 → kunci ECDSA P-256 → tanda tangan "unban:<kode>".
 * PRIVASI: semua dihitung di perangkat ini. Halaman dikunci CSP connect-src 'none' (tidak bisa mengirim apa pun), tanpa localStorage/cookie, rahasia dikosongkan setelah token dibuat.
 * WebCrypto tidak bisa mengimpor kunci privat mentah tanpa titik publik, jadi titik publik d·G dihitung di sini dengan BigInt (P-256, afin) — hasilnya dicocokkan dengan Node di tests/t_security.mjs.
 * Modul ini bisa diimpor Node (tes) — bagian DOM hanya jalan bila ada `document`.
 */
import { SEAL } from '../js/security/seal.js';
import { codeValid } from '../js/security/ban.js';

const te = new TextEncoder();
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n;
const GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n;
const SALT = 'KOPE-STUDIO-SEAL-v1';
const mod = (a) => { const r = a % P; return r >= 0n ? r : r + P; };
const inv = (a) => { let r0 = P, r1 = mod(a), s0 = 0n, s1 = 1n; while (r1 !== 0n) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return mod(s0); };
function add(p, q) { // penjumlahan titik afin; null = titik tak hingga
  if (!p) return q; if (!q) return p;
  const [x1, y1] = p, [x2, y2] = q; let l;
  if (x1 === x2) { if (mod(y1 + y2) === 0n) return null; l = mod((3n * x1 * x1 - 3n) * inv(2n * y1)); } else l = mod((y2 - y1) * inv(x2 - x1));
  const x3 = mod(l * l - x1 - x2); return [x3, mod(l * (x1 - x3) - y1)];
}
const mul = (k, p) => { let r = null, a = p; while (k > 0n) { if (k & 1n) r = add(r, a); a = add(a, a); k >>= 1n; } return r; };
const hex32 = (n) => n.toString(16).padStart(64, '0');
const toBytes = (hex) => Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16)));
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const b64u = (u8) => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** rahasia → { seal:{alg,x,y,kid}, jwk } ; hasil SAMA dengan tools/lib/seal.mjs deriveKeypair */
export async function deriveKey(secret, iterations = 600000) {
  if (!secret || secret.length < 16) throw new Error('Rahasia terlalu pendek (minimal 16 karakter).');
  const base = await crypto.subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const seed = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: te.encode(SALT), iterations }, base, 512));
  const d = (BigInt('0x' + [...seed].map((b) => b.toString(16).padStart(2, '0')).join('')) % (N - 1n)) + 1n;
  const [x, y] = mul(d, [GX, GY]); const xs = b64u(toBytes(hex32(x))), ys = b64u(toBytes(hex32(y)));
  return { seal: { alg: 'ECDSA-P256-SHA512', x: xs, y: ys, kid: xs.slice(0, 8) }, jwk: { kty: 'EC', crv: 'P-256', x: xs, y: ys, d: b64u(toBytes(hex32(d))), ext: true } };
}
/** tanda tangan raw r||s (base64 standar) atas "unban:<kode>" */
export async function signUnban(jwk, code) {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return b64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-512' }, key, te.encode('unban:' + code))));
}
/**
 * Alur lengkap. Mengembalikan { ok, token?, kid, note?, error? }.
 * `deployed` = kunci publik build yang tayang (SEAL); bila ada, rahasia WAJIB cocok (mencegah token sia-sia karena salah ketik).
 */
export async function makeUnbanToken({ secret, code, iterations = 600000, deployed = SEAL }) {
  code = String(code || '').trim().toUpperCase();
  let k = await deriveKey(secret, iterations), note = '';
  if (deployed && k.seal.x !== deployed.x) {
    const t = secret.trim();
    if (t !== secret && t.length >= 16) { const k2 = await deriveKey(t, iterations); if (k2.seal.x === deployed.x) { k = k2; note = 'Spasi/baris baru di ujung rahasia diabaikan (cocok dengan build).'; } }
    if (k.seal.x !== deployed.x) return { ok: false, kid: k.seal.kid, error: `Rahasia ini TIDAK cocok dengan build yang tayang (kid hitungan: ${k.seal.kid}, kid situs: ${deployed.kid}). Periksa salah ketik, huruf besar/kecil, simbol, spasi, atau jumlah iterasi. Token tidak dibuat.` };
  }
  if (!(await codeValid(code, k.seal))) return { ok: false, kid: k.seal.kid, error: 'Kode blokir tidak valid (salah ketik? harus berbentuk KB-XXXX-XXXX-XXXX-XXXX-CC).' };
  return { ok: true, token: await signUnban(k.jwk, code), kid: k.seal.kid, note };
}

function wire() {
  const $ = (id) => document.getElementById(id);
  const secret = $('secret'), code = $('code'), iter = $('iter'), go = $('go'), out = $('out'), status = $('status'), copy = $('copy'), show = $('show');
  const say = (cls, t) => { status.className = cls; status.textContent = t; };
  if (location.hash.length > 1) { try { code.value = decodeURIComponent(location.hash.slice(1)); } catch { /* abaikan */ } history.replaceState(null, '', location.pathname); }
  show.addEventListener('change', () => { secret.type = show.checked ? 'text' : 'password'; });
  go.addEventListener('click', async () => {
    out.value = ''; copy.disabled = true; go.disabled = true; say('info', 'Menghitung… (2–15 detik di HP; jangan tutup halaman)');
    try {
      await new Promise((r) => setTimeout(r, 40));
      const it = Math.min(5000000, Math.max(1000, Math.floor(+iter.value) || 600000));
      const r = await makeUnbanToken({ secret: secret.value, code: code.value, iterations: it });
      if (!r.ok) { say('err', r.error); return; }
      out.value = r.token; copy.disabled = false; secret.value = ''; show.checked = false; secret.type = 'password';
      say('good', `Token dibuat (kid ${r.kid}). ${r.note || ''} Kirim token ke pengguna → tempel di layar blokir → "Buka blokir". Kolom rahasia sudah dikosongkan.`);
    } catch (e) { say('err', 'Gagal: ' + (e && e.message || e)); } finally { go.disabled = false; }
  });
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(out.value); say('good', 'Token disalin.'); } catch { out.select(); say('info', 'Salin manual: ketuk lama kotak token → Salin.'); } });
}
if (typeof document !== 'undefined') wire();
