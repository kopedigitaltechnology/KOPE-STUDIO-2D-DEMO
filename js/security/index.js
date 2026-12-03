/** KOPE STUDIO - security/index.js : perakit keamanan sisi klien (gerbang blokir, pemantau integritas, penjaga). */
import { BUILD } from '../core/version.js';
import { SEAL } from './seal.js';
import { supportsTT } from './tt.js';
import { verifyBuild } from './integrity.js';
import { banStore, showBanScreen } from './ban.js';
import { watchCSP, installAntiDevtools, violations, devtoolsOpen } from './guard.js';
export { escapeHTML, safeName, safeJSON, parseSVG, sanitizeSVG } from './sanitize.js';
export { validateFile, checkProjectShape, LIMITS } from './validate.js';
export { trustedHTML, inertHTML, trustedWorkerURL } from './tt.js';
export { wipeLocalData } from './privacy.js';
export { banStore, verifyBuild };

export const state = { integrity: SEAL ? 'belum' : 'dev', checked: 0, lastCheck: 0, bad: [], reason: '', banned: null };
let cfg = {};
/** panggil PALING AWAL di boot: true = perangkat diblokir (layar blokir sudah tampil, jangan lanjut boot) */
export async function gate(opts = {}) {
  cfg = opts; watchCSP();
  const rec = await banStore.get().catch(() => null);
  if (rec) { state.banned = rec; showBanScreen(rec, { onBackup: opts.onBackup, onUnlocked: () => location.reload() }); return true; }
  return false;
}
export async function checkNow() {
  const r = await verifyBuild(); state.integrity = r.state; state.checked = r.checked; state.bad = r.bad; state.reason = r.reason || ''; state.lastCheck = Date.now();
  if (r.state === 'tampered') { try { await cfg.onSave?.(); } catch { /* tetap blokir */ } const rec = await banStore.issue('integritas', { files: r.bad.map((b) => b.path).slice(0, 8) }); state.banned = rec; showBanScreen(rec, { onBackup: cfg.onBackup, onUnlocked: () => location.reload() }); }
  return r;
}
/** mulai penjaga sesudah aplikasi siap */
export function start() {
  if (BUILD.antiDevtools) installAntiDevtools();
  if (!SEAL) return; // dev: tanpa segel
  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 8000 }) : setTimeout(fn, 4000));
  idle(() => { checkNow().catch(() => {}); });
  setInterval(() => { if (!document.hidden && Date.now() - state.lastCheck > 10 * 60 * 1000) checkNow().catch(() => {}); }, 60 * 1000);
}
const cookieInfo = () => { const c = globalThis.__kopeCookie; if (!c) return 'tidak diketahui'; return (c.ok ? 'tidak dipakai & dikunci' : 'TIDAK terkunci (peramban menolak)') + (c.found ? `, ${c.found} cookie lama dihapus` : ''); };
/** baris untuk Bantuan → Diagnostik */
export function securityLines() {
  const L = [`Keamanan: build ${BUILD.hardened ? 'diperketat' : 'dev'} • CSP ${BUILD.csp || 'tidak ada'} • TrustedTypes ${supportsTT() ? 'ada' : 'tidak ada'} • integritas ${state.integrity}${state.reason ? ' (' + state.reason + ')' : ''} • blokir ${state.banned ? state.banned.code : 'tidak'}${devtoolsOpen() ? ' • DevTools terbuka' : ''}`,
    `Cookie: ${cookieInfo()}${SEAL ? ' • kid segel ' + SEAL.kid : ''}`];
  if (violations.length) { L.push(`Pelanggaran CSP (${violations.length}):`); for (const v of violations.slice(-6)) L.push(`  [${v.mode}] ${v.d} ← ${v.u}${v.s ? ' «' + v.s + '»' : ''}`); }
  return L;
}
