/** KOPE STUDIO - bus.js : event emitter sederhana untuk komunikasi antar modul. */
const handlers = new Map();
export const bus = {
  on(ev, fn) { if (!handlers.has(ev)) handlers.set(ev, new Set()); handlers.get(ev).add(fn); return () => bus.off(ev, fn); },
  off(ev, fn) { handlers.get(ev)?.delete(fn); },
  emit(ev, data) {
    const s = handlers.get(ev); if (!s) return;
    for (const fn of [...s]) { try { fn(data); } catch (e) { console.error('[bus]', ev, e); } }
  },
};
