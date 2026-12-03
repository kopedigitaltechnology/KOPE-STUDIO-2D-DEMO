/* KOPE STUDIO - boot.js : skrip KLASIK pertama (bukan modul). Berkas luar agar CSP tanpa 'unsafe-inline'.
 * 1) pencegah clickjacking cadangan (header frame-ancestors tetap yang utama)  2) penangkap galat awal tanpa innerHTML  3) wadah pelanggaran CSP sejak awal
 * 4) ANTI-COOKIE: aplikasi TIDAK memakai cookie (proyek = IndexedDB, preferensi tampilan = penyimpanan lokal peramban). Cookie yang sudah ada dihapus, lalu skrip di halaman tidak bisa
 *    membaca/menulis cookie lagi (document.cookie & cookieStore dikunci). Batas jujur: cookie HttpOnly dari server tak terlihat skrip; peramban/ekstensi tetap berkuasa atas cookie. */
(function () {
  var ck = { found: 0, ok: false };
  try {
    (document.cookie || '').split(';').forEach(function (c) { var n = c.split('=')[0].trim(); if (!n) return; ck.found++; document.cookie = n + '=; Max-Age=0; Path=/; SameSite=Strict'; });
    Object.defineProperty(Document.prototype, 'cookie', { get: function () { return ''; }, set: function () { /* dibuang */ }, configurable: false });
    try { if ('cookieStore' in window) Object.defineProperty(window, 'cookieStore', { get: function () { return undefined; }, configurable: false }); } catch (e) { /* tidak ada */ }
    ck.ok = document.cookie === '' && Object.getOwnPropertyDescriptor(Document.prototype, 'cookie').configurable === false;
  } catch (e) { /* peramban menolak: ck.ok tetap false, dilaporkan di Diagnostik */ }
  window.__kopeCookie = ck;
  window.__kopeCSP = window.__kopeCSP || [];
  document.addEventListener('securitypolicyviolation', function (e) { var a = window.__kopeCSP; a.push({ t: Date.now(), d: e.violatedDirective, u: String(e.blockedURI).slice(0, 160), s: String(e.sample || '').slice(0, 80), mode: e.disposition }); if (a.length > 50) a.shift(); });
  try { if (window.top !== window.self) { document.documentElement.style.display = 'none'; try { window.top.location = window.self.location; } catch (x) { /* dibatasi sandbox */ } } } catch (e) { document.documentElement.style.display = 'none'; }
  window.addEventListener('error', function (e) {
    var b = document.getElementById('boot'); if (!b || window.__kopeReady) return;
    var card = document.createElement('div'); card.className = 'boot-card err';
    var t = document.createElement('b'); t.textContent = 'Gagal memuat aplikasi';
    var m = document.createElement('span'); m.textContent = String((e && (e.message || e.error)) || 'galat tidak diketahui');
    var s = document.createElement('small'); s.textContent = 'Gunakan Chrome / Edge / Firefox / Safari terbaru. Buka lewat server (http://) bila memakai berkas terpisah. Jika berkas diubah, pemeriksaan integritas peramban akan menolak memuatnya.';
    card.append(t, m, s); b.replaceChildren(card);
  });
})();
