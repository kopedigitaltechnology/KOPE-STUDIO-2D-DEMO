/* KOPE STUDIO - autorig/ai_worker.js : Web Worker klasik yang menjalankan ONNX Runtime Web di luar thread UI (UI tidak membeku saat inferensi).
 * Protokol pesan: {id,type:'init'|'load'|'run'|'dispose'|'ping', ...} -> balasan {id, ok, ...} atau {id, ok:false, error}.
 * Gambar pengguna hanya diproses di sini (lokal); worker tidak melakukan fetch jaringan apa pun kecuali memuat skrip runtime dari URL yang diberikan. */
let ort = null; const sessions = new Map();
const reply = (id, o, tr) => self.postMessage({ id, ok: true, ...o }, tr || []);
self.onmessage = async (e) => {
  const m = e.data || {}; const id = m.id;
  try {
    switch (m.type) {
      case 'ping': reply(id, { pong: true }); break;
      case 'init': {
        if (!self.ort) importScripts(m.ortUrl); ort = self.ort; if (!ort) throw new Error('ONNX Runtime tidak termuat dari ' + m.ortUrl);
        const w = ort.env.wasm; w.proxy = false; w.numThreads = Math.max(1, m.threads || 1); if (m.simd !== undefined) w.simd = !!m.simd; if (m.wasmPaths) w.wasmPaths = m.wasmPaths;
        reply(id, { version: ort.env?.versions?.common || ort.version || 'tidak diketahui' }); break;
      }
      case 'load': {
        if (!ort) throw new Error('Runtime belum diinisialisasi'); sessions.get(m.model)?.release?.();
        const s = await ort.InferenceSession.create(new Uint8Array(m.buffer), { executionProviders: m.providers || ['wasm'], graphOptimizationLevel: 'all' }); sessions.set(m.model, s);
        reply(id, { inputNames: s.inputNames, outputNames: s.outputNames }); break;
      }
      case 'run': {
        const s = sessions.get(m.model); if (!s) throw new Error('Model belum dimuat: ' + m.model); const feeds = {};
        for (const [k, t] of Object.entries(m.inputs)) feeds[k] = new ort.Tensor(t.type || 'float32', t.data, t.dims);
        const out = await s.run(feeds); const res = {}, tr = [];
        for (const k of Object.keys(out)) { const d = out[k].data; const copy = d.slice ? d.slice() : new d.constructor(d); res[k] = { data: copy, dims: Array.from(out[k].dims), type: out[k].type }; tr.push(copy.buffer); }
        reply(id, { outputs: res }, tr); break;
      }
      case 'dispose': sessions.get(m.model)?.release?.(); sessions.delete(m.model); reply(id, {}); break;
      default: throw new Error('Pesan tidak dikenal: ' + m.type);
    }
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.message ? err.message : err) }); }
};
