/**
 * KOPE STUDIO - version.js : versi aplikasi (SemVer) + info build.
 * BUILD ditimpa oleh tools/build.mjs pada folder dist/ (hardened:true, csp:'enforce'|'report-only', antiDevtools).
 * Pada pohon sumber (dev): hardened=false → tanpa pemeriksaan integritas / anti-DevTools.
 */
export const APP_VERSION = '0.13.0';
export const BUILD = { hardened: true, csp: 'enforce', antiDevtools: true, commit: 'abbe9e8', date: '2026-12-08T08:00:14.073Z' };
