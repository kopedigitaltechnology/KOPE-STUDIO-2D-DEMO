/**
 * KOPE STUDIO - security/guard.js : penjaga sisi klien.
 *  - pantau pelanggaran CSP (securitypolicyviolation) → tampil di Bantuan → Diagnostik ("mode pemantauan" tanpa server)
 *  - anti-DevTools = PENGHALANG RINGAN, bukan pelindung: blokir pintasan (F12, Ctrl+Shift+I/J/C, Ctrl+U) + deteksi `debugger` berbasis waktu → selimut "tutup DevTools" (bisa ditutup, TIDAK memblokir permanen)
 * Batas jujur: DevTools tidak bisa dicegah (view-source:, peramban lain, curl, remote debugging HP, "nonaktifkan breakpoint"). Tidak pernah dipakai sebagai pemicu blokir (terlalu banyak salah-deteksi).
 */
export const violations = globalThis.__kopeCSP || (globalThis.__kopeCSP = []);
let wired = false;
export function watchCSP() {
  if (wired || typeof document === 'undefined') return; wired = true;
  document.addEventListener('securitypolicyviolation', (e) => { violations.push({ t: Date.now(), d: e.violatedDirective, u: String(e.blockedURI).slice(0, 160), s: String(e.sample || '').slice(0, 80), mode: e.disposition }); if (violations.length > 50) violations.shift(); });
}
const HOT = (e) => { const k = e.key?.toLowerCase(); const c = e.ctrlKey || e.metaKey;
  return e.key === 'F12' || (c && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(k)) || (c && !e.shiftKey && !e.altKey && k === 'u'); };
let timer = null, veil = null, hits = 0;
function trap() { debugger; } // jika DevTools terbuka & breakpoint aktif, eksekusi berhenti di sini → selisih waktu besar
const coarse = () => { try { return matchMedia('(pointer:coarse)').matches; } catch { return false; } };
function setVeil(on) {
  if (on && !veil) { veil = document.createElement('div'); Object.assign(veil.style, { position: 'fixed', inset: '0', zIndex: '2147483000', background: 'rgba(11,17,29,.97)', color: '#e8eefc', font: '16px system-ui,sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '24px' }); veil.textContent = 'Alat pengembang terdeteksi. Tutup DevTools untuk melanjutkan.'; veil.id = 'kope-veil'; document.body.append(veil); }
  else if (!on && veil) { veil.remove(); veil = null; }
}
export function installAntiDevtools({ intervalMs = 1500, thresholdMs = 120 } = {}) {
  if (timer || typeof document === 'undefined') return;
  addEventListener('keydown', (e) => { if (HOT(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
  if (coarse()) return; // layar sentuh: tak ada DevTools lokal, hindari salah-deteksi
  timer = setInterval(() => {
    const t = performance.now(); trap(); const slow = performance.now() - t > thresholdMs;
    if (slow) { hits = 2; setVeil(true); } else if (hits > 0 && --hits === 0) setVeil(false);
  }, intervalMs);
}
export const devtoolsOpen = () => !!veil;
