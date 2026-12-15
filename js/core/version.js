/**
 * KOPE STUDIO - version.js : versi aplikasi (SemVer) + info build.
 * BUILD ditimpa oleh tools/build.mjs pada folder dist/ (hardened:true, csp:'enforce'|'report-only', antiDevtools).
 * Pada pohon sumber (dev): hardened=false → tanpa pemeriksaan integritas / anti-DevTools.
 */
export const APP_VERSION = '0.14.0';
export const BUILD = { hardened: true, csp: 'enforce', antiDevtools: true, commit: '5abe0c5', date: '2026-12-15T00:40:38.946Z' };
