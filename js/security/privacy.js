/** KOPE STUDIO - security/privacy.js : "Memory Protection" — hapus data dokumen yang tertinggal di penyimpanan peramban. Semua proses tetap lokal; tidak ada yang dikirim ke mana pun. */
const KEEP_DB = new Set(['kope-sec']); const KEEP_CACHE = new Set(['kope-sec-v1']); // catatan blokir TIDAK ikut terhapus (agar "hapus data" bukan jalan pintas)
/** hapus IndexedDB (proyek, aset, autosave, model), Cache Storage, sessionStorage, localStorage (preferensi UI). @returns {Promise<{db:string[],caches:string[]}>} */
export async function wipeLocalData() {
  const out = { db: [], caches: [] };
  try {
    const dbs = (await indexedDB.databases?.()) || [{ name: 'kope-studio' }];
    for (const d of dbs) { if (!d.name || KEEP_DB.has(d.name)) continue; await new Promise((res) => { const r = indexedDB.deleteDatabase(d.name); r.onsuccess = r.onerror = r.onblocked = () => res(); }); out.db.push(d.name); }
  } catch { /* tidak didukung */ }
  try { for (const k of await caches.keys()) if (!KEEP_CACHE.has(k)) { await caches.delete(k); out.caches.push(k); } } catch { /* tidak didukung */ }
  try { sessionStorage.clear(); } catch { /* abaikan */ }
  try { localStorage.clear(); } catch { /* abaikan */ }
  return out;
}
