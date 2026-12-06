/**
 * KOPE STUDIO - version.js : versi aplikasi (SemVer) + info build.
 * BUILD ditimpa oleh tools/build.mjs pada folder dist/ (hardened:true, csp:'enforce'|'report-only', antiDevtools).
 * Pada pohon sumber (dev): hardened=false → tanpa pemeriksaan integritas / anti-DevTools.
 */
export const APP_VERSION = '0.12.0';
export const BUILD = { hardened: true, csp: 'enforce', antiDevtools: true, commit: '48aaf87', date: '2026-12-06T10:25:01.055Z' };
