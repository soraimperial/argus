// Runs the engine off the page's main thread, so the map stays responsive.
// Page side:
//   const w = new Worker('js/worker.js', { type: 'module' });
//   w.postMessage({ id: 1, kind: 'ensemble', args: { ... } });
//   w.onmessage = (e) => e.data; // { id, ok: true, result } or { id, ok: false, code, detail }
// To cancel a long job, the page calls w.terminate() and starts a new worker.
import { simulate, simulateRothermel, ensemble, ensembleDetail, EngineError } from './engine.js';

const JOBS = Object.freeze({
  simulate: (args) => simulate(args),
  rothermel: (args) => simulateRothermel(args),
  ensemble: (args) => ensemble(args),
  ensembleDetail: (args) => ensembleDetail(args),
});

self.onmessage = (event) => {
  const msg = event.data;
  const id = msg && (typeof msg.id === 'number' || typeof msg.id === 'string') ? msg.id : null;
  try {
    if (!msg || typeof msg !== 'object' || !Object.hasOwn(JOBS, msg.kind)) {
      throw new EngineError('INVALID_INPUT', 'unknown job');
    }
    if (!msg.args || typeof msg.args !== 'object') throw new EngineError('INVALID_INPUT', 'job arguments missing');
    const result = JOBS[msg.kind](msg.args);
    // Hand typed arrays over without copying them.
    const transfer = [];
    const collect = (v) => {
      if (ArrayBuffer.isView(v)) transfer.push(v.buffer);
      else if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === 'object') Object.values(v).forEach(collect);
    };
    collect(result);
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (err) {
    const known = err instanceof EngineError;
    self.postMessage({
      id, ok: false,
      code: known ? err.code : 'INTERNAL',
      detail: known ? err.detail : String((err && err.message) || err),
    });
  }
};
