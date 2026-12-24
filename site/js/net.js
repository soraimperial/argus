// Network helper: every request has a timeout, a size cap and a type check.
export class NetError extends Error {
  constructor(code, detail) { super(`${code}: ${detail}`); this.name = 'NetError'; this.code = code; this.detail = detail; }
}

/**
 * How the browser may use a copy it kept. Argus's own files are always checked with the server first ('no-cache': an unchanged
 * file is not sent again), or a new version of the page could run with the old lists and texts. Other services set their own rules.
 */
export function cacheFor(url, page = globalThis.location?.href) {
  try { return new URL(url, page).origin === new URL(page).origin ? 'no-cache' : 'default'; } catch { return 'default'; }
}

/** The text of an answer, given up as soon as it is larger than maxBytes. */
async function readUpTo(res, maxBytes) {
  if (!res.body?.getReader) return res.text();
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let text = '', bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) { reader.cancel().catch(() => {}); throw new NetError('TOO_LARGE', `more than ${maxBytes} bytes`); }
    text += decoder.decode(value, { stream: true });
  }
}

/** Fetch JSON safely. Throws NetError with code TIMEOUT, HTTP, TOO_LARGE, NOT_JSON or NETWORK. */
export async function fetchJson(url, { timeoutMs = 15000, maxBytes = 5_000_000, signal, fetchImpl = globalThis.fetch } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new NetError('TIMEOUT', 'no answer in time')), timeoutMs);
  const onOuterAbort = () => ctrl.abort(signal.reason);
  if (signal) { if (signal.aborted) ctrl.abort(signal.reason); else signal.addEventListener('abort', onOuterAbort, { once: true }); }
  try {
    let res;
    try {
      res = await fetchImpl(url, { signal: ctrl.signal, cache: cacheFor(url), credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (err) {
      if (ctrl.signal.aborted) throw ctrl.signal.reason instanceof Error ? ctrl.signal.reason : new NetError('ABORTED', 'cancelled');
      throw new NetError('NETWORK', String((err && err.message) || err));
    }
    if (!res.ok) throw Object.assign(new NetError('HTTP', `server answered ${res.status}`), { status: res.status });
    const len = Number(res.headers.get('content-length'));
    if (len && len > maxBytes) throw new NetError('TOO_LARGE', `${len} bytes`);
    const text = await readUpTo(res, maxBytes);
    if (text.length > maxBytes) throw new NetError('TOO_LARGE', `${text.length} bytes`);
    try { return JSON.parse(text); } catch { throw new NetError('NOT_JSON', 'answer is not valid JSON'); }
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}
