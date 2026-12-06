/**
 * KOPE STUDIO - _worker.js (DIHASILKAN oleh tools/build.mjs dari tools/templates/worker.js).
 * Lapisan tipis di tepi Cloudflare Pages (mode "advanced"): menambah header keamanan + menolak "unduh/lihat sumber".
 * Bukan backend: tidak menyimpan apa pun, tidak memanggil layanan lain, tidak membaca variabel lingkungan selain ASSETS, dan membuang cookie (masuk & keluar). Bila terjadi galat apa pun, jatuh kembali ke penyajian statis biasa.
 *
 * Aturan sumber (berkas .js/.css/.json/… dan folder /js, /css):
 *   - dibuka lewat navigasi/ketik URL/iframe (Sec-Fetch-Dest: document|iframe|… atau Sec-Fetch-Mode: navigate)  → 404
 *   - dimuat dari situs LAIN (Sec-Fetch-Site: cross-site, mis. hotlink / skrip situs lain)                      → 403
 *   - tanpa header Sec-Fetch-* tetapi User-Agent alat unduh (curl, wget, python-requests, httrack, …)             → 403
 * BATAS JUJUR: header Sec-Fetch-* dan User-Agent bisa dipalsukan oleh alat yang sengaja; ini menghalangi cara kasual, bukan penyalin yang bertekad.
 * Peramban tetap harus bisa mengunduh modul agar aplikasi jalan — jadi kode klien selalu bisa dilihat lewat DevTools.
 */
const P = {"common":{"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Resource-Policy":"same-origin","Permissions-Policy":"camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=(), interest-cohort=(), fullscreen=(self), clipboard-write=(self)","X-Permitted-Cross-Domain-Policies":"none","Cache-Control":"no-cache"},"hsts":"max-age=63072000; includeSubDomains","cspHeader":"Content-Security-Policy","docCSP":"default-src 'none'; script-src 'self' 'sha512-mF5w3u/CPnYE1fWi9xSVNGHDa2xXixcq72MHYWvCh0OyiNBUHOyeWKQ2zMhpDMyt3rAGjUrgpYoOP8uLKyPm4w=='; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self'; connect-src 'self' blob: data: https://cdn.jsdelivr.net https://github.com https://*.githubusercontent.com https://huggingface.co https://*.huggingface.co https://*.hf.co; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; require-trusted-types-for 'script'; trusted-types kope kope-inert","workerCSP":"default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; connect-src 'self' blob: data: https://cdn.jsdelivr.net https://github.com https://*.githubusercontent.com https://huggingface.co https://*.huggingface.co https://*.hf.co; worker-src 'self' blob:","workerPaths":["/js/engine/autorig/ai_worker.js"],"mime":{"html":"text/html; charset=utf-8","js":"text/javascript; charset=utf-8","mjs":"text/javascript; charset=utf-8","css":"text/css; charset=utf-8","json":"application/json; charset=utf-8","sig":"text/plain; charset=utf-8","svg":"image/svg+xml","png":"image/png","jpg":"image/jpeg","jpeg":"image/jpeg","webp":"image/webp","gif":"image/gif","ico":"image/x-icon","wasm":"application/wasm","txt":"text/plain; charset=utf-8","webmanifest":"application/manifest+json"},"sourceRe":"\\.(m?js|css|json|map|dat|md|txt|webmanifest|sig)$","sourceDirs":"^\\/(js|css|docs|tests|tools|\\.github|node_modules)(\\/.*)?$","botUA":"curl|wget|python-requests|python-urllib|aiohttp|httpx|go-http-client|libwww|httrack|scrapy|node-fetch|undici|axios|aria2|powershell|java\\/|apache-httpclient|postmanruntime|insomnia|httpie"};
const SRC = new RegExp(P.sourceRe, 'i'), DIRS = new RegExp(P.sourceDirs, 'i'), BOT = new RegExp(P.botUA, 'i');
const NAV = new Set(['document', 'iframe', 'frame', 'embed', 'object', 'fencedframe']);
const plain = (status, extra = {}) => new Response(status === 404 ? 'Not found' : 'Forbidden', { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra } });
const ext = (p) => (/\.([a-z0-9]+)$/i.exec(p) || [])[1]?.toLowerCase() || '';

function decorate(res, url, path) {
  const r = new Response(res.body, res); const h = r.headers;
  h.delete('set-cookie'); // situs ini tidak memakai cookie sama sekali
  for (const k in P.common) h.set(k, P.common[k]);
  const https = url.protocol === 'https:'; if (https) h.set('Strict-Transport-Security', P.hsts);
  const isDoc = path === '/' || path === '/index.html' || path.endsWith('.html');
  if (isDoc) h.set(P.cspHeader, https ? P.docCSP + '; upgrade-insecure-requests' : P.docCSP);
  else if (P.workerPaths.includes(path)) h.set('Content-Security-Policy', P.workerCSP);
  const t = P.mime[ext(path)] || (isDoc ? P.mime.html : null); if (t && res.status === 200) h.set('content-type', t);
  return r;
}
export default {
  async fetch(request, env) {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, { allow: 'GET, HEAD' });
      const url = new URL(request.url); const path = decodeURIComponent(url.pathname); const h = request.headers;
      if (SRC.test(path) || DIRS.test(path)) {
        const dest = h.get('sec-fetch-dest'), mode = h.get('sec-fetch-mode'), site = h.get('sec-fetch-site');
        if (mode === 'navigate' || NAV.has(dest)) return plain(404);
        if (site === 'cross-site') return plain(403);
        if (!dest && BOT.test(h.get('user-agent') || '')) return plain(403);
      }
      const clean = new Headers(h); clean.delete('cookie'); // cookie milik pihak lain tidak ikut ke penyaji aset
      return decorate(await env.ASSETS.fetch(new Request(request, { headers: clean })), url, path);
    } catch (e) { return env.ASSETS.fetch(request); }
  },
};
