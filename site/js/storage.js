// Small per-browser settings. Storage can be missing or full; failures are ignored.
export function load(key, fallback) {
  try { const v = globalThis.localStorage?.getItem('argus.' + key); return v === null || v === undefined ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function save(key, value) {
  try { globalThis.localStorage?.setItem('argus.' + key, JSON.stringify(value)); } catch { /* not available */ }
}
export function remove(key) {
  try { globalThis.localStorage?.removeItem('argus.' + key); } catch { /* not available */ }
}
