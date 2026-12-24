// The opening screen: a line for each part of the page that has loaded, then a short account of what Argus is.
// It follows the real start of the page and can never hold it back: any click skips it, and it goes on by itself.

/** The lines, in the order in which they are shown. The last one comes by itself after the map. */
export const STEPS = Object.freeze(['languages', 'region', 'fuels', 'land', 'map', 'eyes']);
export const ROWS = Object.freeze(['function', 'area', null, 'vigil', 'ignis', null, 'visitor', 'status']); // null: a thin line
export const BEAT_MS = 400; // the shortest time between two lines
export const LIMIT_MS = 10_000; // whatever has not loaded by then is not waited for

/**
 * dom: { dialog, boot, list, bar, percent, skip, welcome, rows, warning, note, go, lang }; t: () => translate; place: () => name of the region;
 * still: () => true when less motion is wanted; onLang: change the language; onClose: called when it was closed by the reader.
 */
export function createOpening({ dom, t, place, onLang, onClose = () => {}, still = () => false, beat = BEAT_MS, limit = LIMIT_MS, doc = globalThis.document }) {
  const came = new Map(); // step: { ok, values }
  let phase = 'shut', shown = 0, next = null, end = null;

  const node = (tag, text, cls) => { const e = doc.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const line = (label, value) => { const d = node('div', '', 'opening-line'); d.append(node('dt', label), node('dd', value)); return d; };
  const stepLine = (id) => {
    const { ok, values } = came.get(id);
    return line(t()(`opening.step.${id}`), ok ? t()(`opening.done.${id}`, { ...values, place: place() }) : t()('opening.failed'));
  };

  function render() {
    if (phase === 'shut') return;
    const percent = Math.round((100 * shown) / STEPS.length);
    dom.list.replaceChildren(...STEPS.slice(0, shown).map(stepLine));
    dom.bar.value = percent;
    dom.percent.textContent = `${percent} %`;
    dom.skip.textContent = t()('opening.skip');
    dom.rows.replaceChildren(...ROWS.map((id) => (id ? line(t()(`opening.row.${id}`), t()(`opening.is.${id}`, { place: place() })) : node('div', '', 'opening-rule'))));
    dom.warning.textContent = t()('app.simulation_warning');
    dom.note.textContent = `${t()('app.independent')} ${t()('app.emergency')}`;
    dom.go.textContent = t()('opening.go');
    dom.lang.textContent = t()('opening.lang');
  }

  function stopClocks() { clearTimeout(next); clearTimeout(end); next = null; end = null; }

  function welcome() {
    if (phase !== 'boot') return;
    stopClocks();
    phase = 'welcome';
    dom.boot.hidden = true;
    dom.welcome.hidden = false;
    render();
    dom.go.focus();
  }

  /** Shows the next line if it has come, never two within a beat. */
  function advance() {
    if (phase !== 'boot' || next !== null) return;
    if (shown === STEPS.length) { welcome(); return; }
    if (!came.has(STEPS[shown])) return;
    shown += 1;
    render();
    next = setTimeout(() => { next = null; advance(); }, beat);
  }

  function open() {
    if (phase !== 'shut') return;
    phase = 'boot';
    shown = 0;
    dom.boot.hidden = false;
    dom.welcome.hidden = true;
    dom.dialog.showModal();
    render();
    if (still() && came.has('region')) { welcome(); return; }
    end = setTimeout(welcome, limit);
    advance();
  }

  /** A part of the page has loaded, or (ok false) could not be. */
  function done(id, values = {}, ok = true) {
    came.set(id, { ok, values });
    if (id === 'map') came.set('eyes', { ok: true, values: {} });
    if (still() && came.has('region')) welcome(); else advance();
  }

  /** The page could not start: out of the way of its message, and not counted as seen. */
  function abandon() {
    stopClocks();
    if (phase === 'shut') return;
    phase = 'shut';
    dom.dialog.close();
  }

  dom.dialog.addEventListener('click', () => { if (phase === 'boot' && came.has('region')) welcome(); });
  dom.dialog.addEventListener('cancel', (e) => { if (phase === 'boot') { e.preventDefault(); if (came.has('region')) welcome(); } }); // the Escape key
  dom.dialog.addEventListener('close', () => { if (phase === 'shut') return; stopClocks(); phase = 'shut'; onClose(); });
  dom.go.addEventListener('click', () => dom.dialog.close());
  dom.lang.addEventListener('click', () => onLang());

  return { open, done, abandon, render };
}
