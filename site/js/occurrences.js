// Rural fires and burns from the public list of open occurrences of ANEPC, the Portuguese civil protection authority (DATA.md).
// Nothing here touches the page. The list comes from another server, so every value is checked.
import { fetchJson } from './net.js';

export const SERVICE = 'https://services-eu1.arcgis.com/VlrHb7fn5ewYhX6y/arcgis/rest/services/OcorrenciasSite/FeatureServer/0/query';
export const STALE_MS = 30 * 60_000; // the list is renewed every few minutes: older than this, the page says that it stopped
const AHEAD_MS = 5 * 60_000; // a list from further in the future than this has a wrong clock: its age is not known
const MAX_RECORDS = 2000; // the most the service gives in one answer
// The fields asked for. The list has street addresses too (Endereco): they are never requested.
export const FIELDS = Object.freeze(['Numero', 'EstadoOcorrencia', 'EstadoAgrupado', 'CodNatureza', 'Natureza', 'Concelho', 'Freguesia', 'Localidade', 'DataOcorrencia',
  'Operacionais', 'MeiosTerrestres', 'MeiosAereos', 'Latitude', 'Longitude', 'DataDosDados']);

// Codes of NOP 3101 (classification of occurrences). 3101 to 3112 are "Incêndios Rurais"; names and sources: DATA.md.
// A code of the family without a known name is 'other': shown, but not as a wildfire.
const NATURES = Object.freeze({
  3101: { kind: 'fire', name: 'Povoamento florestal' }, 3103: { kind: 'fire', name: 'Mato' }, 3105: { kind: 'fire', name: 'Agrícola' },
  3107: { kind: 'mopup', name: 'Consolidação de rescaldo' },
  3109: { kind: 'burn', name: 'Gestão de combustível' }, 3111: { kind: 'burn', name: 'Queima' }, 4335: { kind: 'burn', name: 'Prevenção a queimadas' },
});
export const NATURE_CODES = Object.freeze(Object.keys(NATURES).map(Number));
const inFamily = (code) => (code >= 3101 && code <= 3112) || code === 4335;

// States as the list writes them, without accents and dots, and the end of their locale key.
const STATES = Object.freeze({
  'despacho': 'dispatch', 'despacho de 1o alerta': 'first_alert', 'chegada ao to': 'arrival', 'em curso': 'ongoing',
  'em resolucao': 'resolving', 'em conclusao': 'finishing', 'conclusao': 'finishing', 'vigilancia': 'watch',
});
export const STATE_KEYS = Object.freeze([...new Set(Object.values(STATES))]);
const CALM = new Set(['resolving', 'finishing', 'watch']);

const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f.]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const text = (v, longest = 80) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, longest) : '');
const count = (v) => (Number.isInteger(v) && v >= 0 && v <= 20000 ? v : null);
const time = (v) => (Number.isFinite(v) && v > Date.UTC(2020, 0, 1) && v < Date.UTC(2100, 0, 1) ? v : null);

const address = (query) => `${SERVICE}?${new URLSearchParams({ f: 'json', ...query })}`;
export const listUrl = () => address({
  where: '(CodNatureza >= 3101 AND CodNatureza <= 3112) OR CodNatureza = 4335', outFields: FIELDS.join(','), returnGeometry: 'false', resultRecordCount: String(MAX_RECORDS),
});
/** The time of the whole list, every kind of occurrence: known even when no fire is open. */
export const ageUrl = () => address({
  where: '1=1', outStatistics: JSON.stringify([{ statisticType: 'max', onStatisticField: 'DataDosDados', outStatisticFieldName: 'updated' }]),
});

function records(json) {
  if (json?.error) throw new Error(`the service answered ${text(String(json.error.message ?? json.error.code)) || 'an error'}`);
  if (!Array.isArray(json?.features)) throw new Error('the answer is not a list');
  return json.features.map((f) => f?.attributes);
}

/** One record as { id, kind, code, nature, state, stateText, calm, place, start, people, vehicles, aircraft, lon, lat, updated }, or null when it cannot be read. */
export function parseRecord(r, bbox) {
  if (!r || typeof r !== 'object') return null;
  const id = text(r.Numero, 24), code = r.CodNatureza;
  if (!id || !Number.isInteger(code) || !inFamily(code)) return null;
  const nature = text(r.Natureza).replace(/^\d{4}\s*-\s*/, ''), stateText = text(r.EstadoOcorrencia);
  const state = STATES[plain(stateText)] ?? null;
  const [w, s, e, n] = bbox, lon = r.Longitude, lat = r.Latitude;
  const placed = Number.isFinite(lon) && Number.isFinite(lat) && lon >= w && lon <= e && lat >= s && lat <= n;
  const known = NATURES[code];
  return {
    // Words that no longer fit the code: the code may have a new meaning, so the record is not called a wildfire.
    id, code, nature, kind: known && (!nature || plain(nature) === plain(known.name)) ? known.kind : 'other',
    state, stateText, calm: CALM.has(state),
    place: { town: text(r.Concelho), parish: text(r.Freguesia), locality: text(r.Localidade) },
    start: time(r.DataOcorrencia), people: count(r.Operacionais), vehicles: count(r.MeiosTerrestres), aircraft: count(r.MeiosAereos),
    lon: placed ? lon : null, lat: placed ? lat : null, updated: time(r.DataDosDados),
  };
}

const RANK = { fire: 0, other: 1, burn: 2, mopup: 3 };
/** Wildfires first, those still spreading before the calm ones, then by the number of people. */
const order = (a, b) => RANK[a.kind] - RANK[b.kind] || a.calm - b.calm || (b.people ?? 0) - (a.people ?? 0) || a.id.localeCompare(b.id);

/** list, age: the two answers. Returns { fires, unread, partial, updated }. Throws when an answer is not the list. */
export function parseList(list, age, bbox) {
  const fires = new Map(), rows = records(list);
  let unread = 0;
  for (const row of rows) {
    const fire = parseRecord(row, bbox);
    if (fire) fires.set(fire.id, fire); else unread += 1;
  }
  const all = [...fires.values()].sort(order);
  const updated = Math.max(0, ...all.map((f) => f.updated ?? 0)); // 0: no fire, or none that says it
  const whole = time(records(age)[0]?.updated);
  if (!updated && whole === null) throw new Error('the list does not say how old it is');
  return { fires: all, unread, partial: list.exceededTransferLimit === true, updated: updated || whole };
}

/** An empty list is asked for a second time after `again` ms: the service empties and refills its table, and "no fire" must not come from that moment. */
export async function getOccurrences({ bbox, signal, fetchImpl, again = 5000 } = {}) {
  const ask = async () => {
    const [list, age] = await Promise.all([listUrl(), ageUrl()].map((url) => fetchJson(url, { signal, fetchImpl, timeoutMs: 20000, maxBytes: 3_000_000 })));
    return parseList(list, age, bbox);
  };
  const first = await ask();
  if (first.fires.length || first.unread) return first;
  await new Promise((r) => { setTimeout(r, again); });
  return ask();
}

/** 'loading', 'failed' (nothing to show), 'kept' (the last try failed, an earlier list is shown), 'clock' (the list says it comes from the
 * future), 'stale' (the list is not being renewed) or 'ok'. */
export function condition({ list, error }, now) {
  if (!list) return error ? 'failed' : 'loading';
  if (list.updated - now > AHEAD_MS) return 'clock';
  if (now - list.updated > STALE_MS) return 'stale';
  return error ? 'kept' : 'ok';
}

/** Day and hour in mainland Portugal; the hour alone for today. */
export function when(ms, now, locale) {
  const zone = { timeZone: 'Europe/Lisbon' }, day = (t) => new Intl.DateTimeFormat('en-CA', zone).format(t);
  const hour = new Intl.DateTimeFormat(locale, { ...zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
  return day(ms) === day(now) ? hour : `${new Intl.DateTimeFormat(locale, { ...zone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(ms)} ${hour}`;
}

/** The kind of occurrence and the state in the language of the page; ANEPC's own words where there is no translation. */
export const natureWord = (fire, t) => (fire.kind !== 'other' ? t(`fires.nature.${fire.code}`) : t('fires.unclassified', { what: fire.nature || fire.code }));
export const stateWord = (fire, t) => (fire.state ? t(`fires.state.${fire.state}`) : fire.stateText || t('fires.unknown'));

export const placeName = ({ place }) => [place.town, place.parish].filter((p, i, all) => p && all.indexOf(p) === i).join(', ');

/** Lines [{ label, value, hint? }] of the box of a fire. */
export function describeFire(fire, { t, locale, now }) {
  const lines = [], add = (label, value, hint) => lines.push({ label: t(`fires.label.${label}`), value, ...(hint && { hint }) });
  const number = (v) => new Intl.NumberFormat(locale).format(v);
  add('type', natureWord(fire, t).toUpperCase(), fire.nature);
  add('state', stateWord(fire, t).toUpperCase(), fire.stateText);
  add('place', [placeName(fire), fire.place.locality].filter((p, i, all) => p && all.indexOf(p) === i).join(', ').toUpperCase() || t('fires.unknown').toUpperCase());
  if (fire.start) add('start', when(fire.start, now, locale));
  for (const what of ['people', 'vehicles', 'aircraft']) if (fire[what] !== null) add(what, number(fire[what]));
  add('src', fire.updated ? `ANEPC, ${when(fire.updated, now, locale)}` : 'ANEPC');
  return lines;
}

/** The fires with a known position, as points for the map. */
export const toPoints = (fires) => ({
  type: 'FeatureCollection',
  features: fires.filter((f) => f.lon !== null).map((f) => ({
    type: 'Feature', properties: { id: f.id, fire: f.kind === 'fire', calm: f.calm, rank: -RANK[f.kind] * 2 - (f.calm ? 1 : 0) }, geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
  })),
});
