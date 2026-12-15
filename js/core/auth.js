/**
 * FIHERA STUDIO - core/auth.js : akun MODE DEMO (lokal). Tanpa server, tanpa SMS, tanpa jaringan.
 *
 * Yang NYATA: akun disimpan di IndexedDB perangkat ini ('kope-auth'); sandi tidak pernah disimpan polos — hanya hasil PBKDF2-SHA256
 * (garam acak per akun, 120.000 putaran) lewat WebCrypto; UID/kode dibuat dengan crypto.getRandomValues; percobaan beruntun dibatasi
 * (30 dtk, lalu ×2 … maks 8 mnt) dan bertahan walau halaman dimuat ulang.
 * Yang DEMO (bukan keamanan sungguhan): kode verifikasi tautan nomor HP / 2 langkah TIDAK dikirim lewat SMS — kodenya ditampilkan di
 * layar dan diberi label "demo". Siapa pun yang memegang perangkat + browser ini bisa membaca penyimpanan lokalnya; keamanan akun yang
 * sebenarnya memerlukan server (lihat docs/SECURITY.md). Sesi hanya di memori: tiap aplikasi dibuka, login diminta lagi.
 *
 * Modul ini murni (tanpa DOM) dan dapat diuji di Node: penyimpanan/jam/acak disuntikkan (createAuth({store, now, rand, guardIO, iters})).
 */
export const AUTH_LIMITS = { userMin: 3, userMax: 24, passMin: 8, passMax: 128, nameMax: 60, idMax: 254, avatarMax: 200000, codeTtlMs: 5 * 60 * 1000, codeTries: 5 };
export const PBKDF2_ITERS = 120000;
const UID_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 simbol (tanpa I/O/0/1 yang membingungkan) → byte & 31 seragam

const enc = new TextEncoder();
const toB64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const defRand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// ---------- pembantu murni (dipakai UI & diuji) ----------
/** jenis isian: 'phone' | 'email' | 'username' (sama dengan halaman login asli) */
export const idKind = (v) => { v = String(v || '').trim(); return /^[+\d][\d\s().-]*$/.test(v) && v.replace(/\D/g, '').length >= 3 ? 'phone' : v.includes('@') ? 'email' : 'username'; };
/** 08xx / 62xx / +62xx → +62xx (kode negara Indonesia sebagai bawaan) */
export const e164 = (v) => { const d = String(v || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, ''); return d[0] === '+' ? d : d[0] === '0' ? '+62' + d.slice(1) : d.startsWith('62') ? '+' + d : '+62' + d; };
export const validPhone = (v) => /^\+\d{9,15}$/.test(e164(v));
export const validEmail = (v) => { v = String(v || '').trim(); return v.length <= AUTH_LIMITS.idMax && /^[^\s@]{1,64}@[^\s@.][^\s@]*\.[^\s@.]{2,}$/.test(v); };
export const validUsername = (v) => /^[a-z0-9][a-z0-9._]{2,23}$/.test(String(v || '').toLowerCase()) && !/[._]$/.test(String(v));
export const cleanName = (v) => String(v || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, AUTH_LIMITS.nameMax);
export const maskPhone = (p) => { p = String(p || ''); return p.length > 6 ? p.slice(0, 3) + ' ' + '•'.repeat(Math.max(3, p.length - 7)) + ' ' + p.slice(-4) : p; };
export const validAvatar = (s) => typeof s === 'string' && s.length <= AUTH_LIMITS.avatarMax && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
/** pangkas persegi di tengah untuk foto profil (murni): {sx, sy, s} */
export const avatarCrop = (w, h) => { const s = Math.min(w, h); return { sx: Math.floor((w - s) / 2), sy: Math.floor((h - s) / 2), s }; };
/** inisial 1–2 huruf untuk avatar tanpa foto */
export const initials = (name) => { const w = String(name || '').trim().split(/\s+/).filter(Boolean); return ((w[0]?.[0] || '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
export function makeUid(rand = defRand) { const b = rand(8); let s = 'FH-'; for (const x of b) s += UID_ALPHA[x & 31]; return s; }
/** username dari bagian depan email (huruf kecil, hanya a-z 0-9 . _), dibuat unik terhadap `taken` */
export function usernameFrom(email, taken = new Set(), rand = defRand) {
  let u = String(email).split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, AUTH_LIMITS.userMax - 4).replace(/^[._]+|[._]+$/g, '');
  if (u.length < AUTH_LIMITS.userMin) u = (u + 'user').slice(0, 8);
  let c = u; while (taken.has(c)) c = u + String(rand(2).reduce((a, x) => a * 256 + x, 0) % 10000).padStart(4, '0');
  return c;
}
/** kode 6 digit demo (penolakan bias agar seragam) */
export function makeCode(rand = defRand) { for (;;) { const b = rand(4); const n = ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]; if (n < 4294000000) return String(n % 1000000).padStart(6, '0'); } }

// ---------- pembatas percobaan (di sisi klien: hanya memperlambat percobaan buta, bukan pengganti anti-DDoS di server) ----------
export function createGuard({ io = null, now = Date.now, max = 5, windowMs = 60000, baseLockMs = 30000, maxLevel = 5, resetMs = 600000 } = {}) {
  let s = {}; try { s = io?.load?.() || {}; } catch { s = {}; }
  const keep = () => { try { io?.save?.(s); } catch { /* penyimpanan penuh / diblokir */ } };
  return {
    /** → {ok:true} atau {ok:false, waitSec} */
    check() { const left = (s.until || 0) - now(); return left > 0 ? { ok: false, waitSec: Math.ceil(left / 1000) } : { ok: true }; },
    /** catat SATU percobaan gagal; bila melebihi batas, kunci sementara (berlipat ganda) */
    fail() {
      const t = now(); if (t - (s.until || 0) > resetMs) s.level = 0;
      s.hits = (s.hits || []).filter((x) => t - x < windowMs); s.hits.push(t);
      if (s.hits.length >= max) { s.level = Math.min((s.level || 0) + 1, maxLevel); s.until = t + baseLockMs * 2 ** (s.level - 1); s.hits = []; }
      keep(); return this.check();
    },
    ok() { s = {}; keep(); },
    state: () => JSON.parse(JSON.stringify(s)),
  };
}

// ---------- penyimpanan ----------
/** penyimpanan memori (uji Node) */
export function memoryStore() {
  const m = new Map();
  return { async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; }, async put(r) { m.set(r.uid, structuredClone(r)); }, async list() { return [...m.values()].map((x) => structuredClone(x)); }, async del(k) { m.delete(k); }, _raw: m };
}
/** IndexedDB 'kope-auth' / toko 'accounts' (kunci = uid) */
export function idbStore(name = 'kope-auth') {
  let dbp;
  const db = () => dbp ||= new Promise((res, rej) => { const q = indexedDB.open(name, 1); q.onupgradeneeded = () => q.result.createObjectStore('accounts', { keyPath: 'uid' }); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('accounts', mode); const r = fn(t.objectStore('accounts')); t.oncomplete = () => res(r?.result ?? null); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return { get: (k) => tx('readonly', (s) => s.get(k)), put: (r) => tx('readwrite', (s) => s.put(r)), list: () => tx('readonly', (s) => s.getAll()).then((x) => x || []), del: (k) => tx('readwrite', (s) => s.delete(k)) };
}

// ---------- inti ----------
const fail = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });
export const MSG = {
  locked: (n) => `Terlalu banyak percobaan. Coba lagi dalam ${n} detik.`,
  badLogin: 'Akun atau sandi salah.',
};

export function createAuth({ store = idbStore(), iters = PBKDF2_ITERS, now = Date.now, rand = defRand, guardIO = null } = {}) {
  let cur = null;          // uid akun yang sedang masuk — HANYA di memori
  let chal = null;         // tantangan kode yang sedang berjalan: { kind:'login'|'link'|'2fa', uid, code, exp, tries, phone? }
  const guard = createGuard({ io: guardIO, now });

  const derive = async (pw, salt, it) => {
    const k = await globalThis.crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await globalThis.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256));
  };
  const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
  const verifyPw = async (acc, pw) => same(await derive(String(pw), fromB64(acc.salt), acc.iters), fromB64(acc.hash));
  const pub = (a) => a && ({ uid: a.uid, username: a.username, fullName: a.fullName, email: a.email || null, avatar: a.avatar || null, phone: a.phone || null, twoFA: !!a.twoFA, created: a.created, lastLogin: a.lastLogin || null });
  const all = () => store.list();
  const find = async (id) => {
    const k = idKind(id), v = String(id).trim().toLowerCase(), list = await all();
    if (k === 'phone') { const p = e164(id); return list.find((a) => a.phone === p) || null; }
    return list.find((a) => (k === 'email' ? a.email === v : a.username === v)) || null;
  };
  const me = async () => (cur ? store.get(cur) : null);
  const issue = (kind, uid, extra = {}) => { const code = makeCode(rand); chal = { kind, uid, code, exp: now() + AUTH_LIMITS.codeTtlMs, tries: 0, ...extra }; return code; };
  const checkCode = (kind, uid, code) => {
    if (!chal || chal.kind !== kind || chal.uid !== uid) return fail('no_challenge', 'Minta kode baru terlebih dahulu.');
    if (now() > chal.exp) { chal = null; return fail('expired', 'Kode kedaluwarsa. Minta kode baru.'); }
    if (++chal.tries > AUTH_LIMITS.codeTries) { chal = null; return fail('too_many', 'Terlalu banyak salah. Minta kode baru.'); }
    if (String(code || '').trim() !== chal.code) return fail('bad_code', `Kode salah. Sisa percobaan: ${AUTH_LIMITS.codeTries - chal.tries}.`);
    return null;
  };
  const startSession = async (acc) => { acc.lastLogin = now(); await store.put(acc); cur = acc.uid; chal = null; guard.ok(); return { ok: true, user: pub(acc) }; };

  return {
    guard,
    /** apakah sudah ada akun di perangkat ini */
    async hasAccounts() { return (await all()).length > 0; },
    user: async () => pub(await me()),
    isLoggedIn: () => !!cur,
    logout() { cur = null; chal = null; },

    async register({ identifier, password, confirm, fullName = '' }) {
      const g = guard.check(); if (!g.ok) return fail('locked', MSG.locked(g.waitSec), { waitSec: g.waitSec });
      const id = String(identifier || '').trim(), k = idKind(id), pw = String(password ?? '');
      if (!id) return fail('empty', 'Isi email atau username.');
      if (k === 'phone') return fail('phone_register', 'Daftar memakai email atau username. Nomor HP ditautkan nanti di Pengaturan.');
      if (k === 'email' ? !validEmail(id) : !validUsername(id)) return fail('invalid_id', k === 'email' ? 'Format email tidak valid.' : 'Username 3–24 karakter: huruf kecil, angka, titik, garis bawah.');
      if (pw.length < AUTH_LIMITS.passMin) return fail('weak_pass', `Sandi minimal ${AUTH_LIMITS.passMin} karakter.`);
      if (pw.length > AUTH_LIMITS.passMax) return fail('weak_pass', `Sandi maksimal ${AUTH_LIMITS.passMax} karakter.`);
      if (confirm !== undefined && pw !== String(confirm)) return fail('mismatch', 'Ulangi sandi belum sama.');
      const list = await all(), low = id.toLowerCase();
      const taken = new Set(list.map((a) => a.username));
      if (list.some((a) => (k === 'email' ? a.email === low : a.username === low))) { guard.fail(); return fail('exists', k === 'email' ? 'Email ini sudah terdaftar.' : 'Username ini sudah dipakai.'); }
      const username = k === 'email' ? usernameFrom(low, taken, rand) : low;
      if (k === 'email' && !validUsername(username)) return fail('invalid_id', 'Email tidak dapat dijadikan username. Pakai username biasa.');
      let uid = makeUid(rand); while (list.some((a) => a.uid === uid)) uid = makeUid(rand);
      const salt = rand(16), hash = await derive(pw, salt, iters);
      const acc = { uid, username, email: k === 'email' ? low : null, fullName: cleanName(fullName) || username, avatar: null, phone: null, twoFA: false, salt: toB64(salt), hash: toB64(hash), iters, created: now(), lastLogin: null, demo: true };
      await store.put(acc);
      return startSession(acc);
    },

    /** → {ok:true,user} | {ok:false,need2fa:true,demoCode,phone} | {ok:false,code,message} */
    async login({ identifier, password }) {
      const g = guard.check(); if (!g.ok) return fail('locked', MSG.locked(g.waitSec), { waitSec: g.waitSec });
      const id = String(identifier || '').trim(), pw = String(password ?? '');
      if (!id) return fail('empty', 'Isi email, username, atau nomor HP.');
      if (idKind(id) === 'phone' && !validPhone(id)) return fail('invalid_id', 'Nomor HP tidak valid. Contoh: 0812 3456 7890.');
      if (pw.length < AUTH_LIMITS.passMin) return fail('weak_pass', `Sandi minimal ${AUTH_LIMITS.passMin} karakter.`);
      if (pw.length > AUTH_LIMITS.passMax || id.length > AUTH_LIMITS.idMax) return fail('bad_login', MSG.badLogin);
      const acc = await find(id);
      const good = acc ? await verifyPw(acc, pw) : (await derive(pw, new Uint8Array(16), iters), false); // waktu serupa walau akun tidak ada
      if (!good) { const w = guard.fail(); return w.ok ? fail('bad_login', MSG.badLogin) : fail('locked', MSG.locked(w.waitSec), { waitSec: w.waitSec }); }
      if (acc.twoFA && acc.phone) return { ok: false, need2fa: true, phone: acc.phone, demoCode: issue('login', acc.uid) };
      return startSession(acc);
    },
    async resend2fa() { if (!chal || chal.kind !== 'login') return fail('no_challenge', 'Tidak ada proses masuk yang berjalan.'); return { ok: true, demoCode: issue('login', chal.uid) }; },
    async verifyLogin2fa(code) {
      if (!chal || chal.kind !== 'login') return fail('no_challenge', 'Tidak ada proses masuk yang berjalan.');
      const uid = chal.uid, bad = checkCode('login', uid, code); if (bad) { if (bad.code !== 'bad_code') guard.fail(); return bad; }
      return startSession(await store.get(uid));
    },

    // ---- profil ----
    async updateProfile({ fullName, username }) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      if (fullName !== undefined) { const n = cleanName(fullName); if (!n) return fail('invalid_name', 'Nama lengkap tidak boleh kosong.'); a.fullName = n; }
      if (username !== undefined) {
        const u = String(username).trim().toLowerCase();
        if (!validUsername(u)) return fail('invalid_id', 'Username 3–24 karakter: huruf kecil, angka, titik, garis bawah.');
        if (u !== a.username && (await all()).some((x) => x.username === u)) return fail('exists', 'Username ini sudah dipakai.');
        a.username = u;
      }
      await store.put(a); return { ok: true, user: pub(a) };
    },
    async setAvatar(dataUrl) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      if (dataUrl !== null && !validAvatar(dataUrl)) return fail('bad_avatar', 'Foto tidak valid atau terlalu besar (maks. ' + Math.round(AUTH_LIMITS.avatarMax / 1000) + ' KB).');
      a.avatar = dataUrl; await store.put(a); return { ok: true, user: pub(a) };
    },

    // ---- keamanan: nomor HP (kode DEMO tampil di layar) ----
    async startLinkPhone(raw) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      if (!validPhone(raw)) return fail('invalid_phone', 'Nomor HP tidak valid. Contoh: 0812 3456 7890.');
      const p = e164(raw);
      if ((await all()).some((x) => x.phone === p && x.uid !== a.uid)) return fail('exists', 'Nomor ini sudah tertaut ke akun lain.');
      return { ok: true, phone: p, demoCode: issue('link', a.uid, { phone: p }) };
    },
    async confirmLinkPhone(code) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      const bad = checkCode('link', a.uid, code); if (bad) return bad;
      a.phone = chal.phone; chal = null; await store.put(a); return { ok: true, user: pub(a) };
    },
    async unlinkPhone(password) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      if (!a.phone) return fail('no_phone', 'Belum ada nomor tertaut.');
      const g = guard.check(); if (!g.ok) return fail('locked', MSG.locked(g.waitSec), { waitSec: g.waitSec });
      if (!(await verifyPw(a, password))) { const w = guard.fail(); return fail(w.ok ? 'bad_pass' : 'locked', w.ok ? 'Sandi salah.' : MSG.locked(w.waitSec)); }
      a.phone = null; a.twoFA = false; await store.put(a); guard.ok(); return { ok: true, user: pub(a) };
    },

    // ---- keamanan: verifikasi 2 langkah (kode ke nomor tertaut — DEMO) ----
    async start2fa() {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      if (!a.phone) return fail('no_phone', 'Tautkan nomor HP dulu untuk memakai verifikasi 2 langkah.');
      if (a.twoFA) return fail('already', 'Verifikasi 2 langkah sudah aktif.');
      return { ok: true, phone: a.phone, demoCode: issue('2fa', a.uid) };
    },
    async confirm2fa(code) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      const bad = checkCode('2fa', a.uid, code); if (bad) return bad;
      a.twoFA = true; chal = null; await store.put(a); return { ok: true, user: pub(a) };
    },
    async disable2fa(password) {
      const a = await me(); if (!a) return fail('auth', 'Belum masuk.');
      if (!a.twoFA) return fail('not_on', 'Verifikasi 2 langkah belum aktif.');
      const g = guard.check(); if (!g.ok) return fail('locked', MSG.locked(g.waitSec), { waitSec: g.waitSec });
      if (!(await verifyPw(a, password))) { const w = guard.fail(); return fail(w.ok ? 'bad_pass' : 'locked', w.ok ? 'Sandi salah.' : MSG.locked(w.waitSec)); }
      a.twoFA = false; await store.put(a); guard.ok(); return { ok: true, user: pub(a) };
    },
  };
}
