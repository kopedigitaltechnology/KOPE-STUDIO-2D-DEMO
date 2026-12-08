/**
 * KOPE STUDIO - version.js : versi aplikasi (SemVer) + info build.
 * BUILD ditimpa oleh tools/build.mjs pada folder dist/ (hardened:true, csp:'enforce'|'report-only', antiDevtools).
 * Pada pohon sumber (dev): hardened=false → tanpa pemeriksaan integritas / anti-DevTools.
 */
export const APP_VERSION = '0.13.1';
export const BUILD = { hardened: true, csp: 'enforce', antiDevtools: true, commit: '038ec4b', date: '2026-12-08T15:00:47.938Z' };
