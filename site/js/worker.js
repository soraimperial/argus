// Runs the engine off the page's main thread, so the map stays responsive.
// Page side:  const w = new Worker('js/worker.js', { type: 'module' });
//             w.postMessage({ id: 1, kind: 'ensemble', args: {...} });
//             w.onmessage = e => e.data  // { id, ok, result | error }
import { arrivalTimes, ensemble, makeTable } from './engine.js';
self.onmessage = (e) => {
  const { id, kind, args } = e.data;
  try {
    let result;
    if (kind === 'ensemble') result = ensemble(args);
    else if (kind === 'arrival') {
      const tab = makeTable(args.speed, args.wdir, args.rh, args.params);
      result = arrivalTimes({ ...args, tab, slope_c: { slope_c: 2.2, ...args.params }.slope_c });
    } else throw new Error('unknown job ' + kind);
    self.postMessage({ id, ok: true, result });
  } catch (err) { self.postMessage({ id, ok: false, error: String(err) }); }
};
