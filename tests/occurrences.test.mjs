// The list of ANEPC with made-up records: what is a fire, bad values, an old list, a failed one, and no fire at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIELDS, NATURE_CODES, SERVICE, STALE_MS, STATE_KEYS, ageUrl, condition, describeFire, getOccurrences, listUrl, natureWord, parseList, parseRecord, toPoints, when } from '../site/js/occurrences.js';
import { makeT } from '../site/js/i18n.js';

const BBOX = [-9.6, 36.9, -6.1, 42.2];
const NOW = Date.UTC(2026, 7, 14, 14, 40); // 15:40 in Portugal, summer time
const locale = (l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8'));
const [en, pt] = ['en', 'pt'].map((l) => makeT(locale(l)));
const record = (more = {}) => ({
  Numero: '20260000001', EstadoOcorrencia: 'Em Curso', EstadoAgrupado: 'Em Curso', CodNatureza: 3103, Natureza: '3103 - Mato', Concelho: 'Arganil', Freguesia: 'Piódão', Localidade: 'Chãs',
  DataOcorrencia: Date.UTC(2026, 7, 14, 5, 0), Operacionais: 1240, MeiosTerrestres: 380, MeiosAereos: 12, Latitude: 40.23, Longitude: -7.83, DataDosDados: NOW - 120000, ...more,
});
const answer = (...rows) => ({ features: rows.map((attributes) => ({ attributes })) });
const age = (updated = NOW - 120000) => answer({ updated });
const read = (...rows) => parseList(answer(...rows), age(), BBOX);

test('the request asks for fires and burns only, and never for street addresses', () => {
  const q = new URL(listUrl()).searchParams;
  assert.ok(listUrl().startsWith(`${SERVICE}?`));
  assert.match(q.get('where'), /3101.*3112.*4335/);
  assert.equal(q.get('outFields'), FIELDS.join(','));
  assert.ok(!FIELDS.includes('Endereco') && !listUrl().includes('*'));
  assert.equal(JSON.parse(new URL(ageUrl()).searchParams.get('outStatistics'))[0].onStatisticField, 'DataDosDados');
});

test('codes: wildfires, burns, mop-up, and nothing else', () => {
  const kind = (code, Natureza) => parseRecord(record({ CodNatureza: code, Natureza }), BBOX)?.kind;
  for (const [code, name] of [[3101, 'Povoamento Florestal'], [3103, 'Mato'], [3105, 'Agrícola']]) assert.equal(kind(code, `${code} - ${name}`), 'fire');
  for (const [code, name] of [[3109, 'Gestão de Combustível'], [3111, 'Queima'], [4335, 'Prevenção a queimadas']]) assert.equal(kind(code, `${code} - ${name}`), 'burn');
  assert.equal(kind(3107, '3107 - Consolidação de Rescaldo'), 'mopup');
  assert.equal(kind(3104, '3104 - Something new'), 'other');
  assert.equal(kind(3103, '3103 - Something new'), 'other', 'the words changed: not called a wildfire');
  assert.equal(kind(3103, null), 'fire');
  for (const code of [2101, 2301, 3201, 3113, 3100, '3103', null, NaN]) assert.equal(kind(code, 'Mato'), undefined, String(code));
});

test('states: accents and dots do not matter, an unknown one keeps its own words', () => {
  const state = (EstadoOcorrencia) => parseRecord(record({ EstadoOcorrencia }), BBOX);
  assert.equal(state('Despacho de 1º Alerta').state, 'first_alert');
  assert.equal(state('Despacho de 1.º Alerta').state, 'first_alert');
  assert.equal(state('Em Resolução').state, 'resolving');
  assert.deepEqual(['Em Curso', 'Em Resolução', 'Em Conclusão', 'Vigilância'].map((s) => state(s).calm), [false, true, true, true]);
  const odd = state('Estado Novo');
  assert.equal(odd.state, null);
  assert.equal(odd.calm, false, 'unknown is shown as still burning');
  assert.equal(describeFire(odd, { t: en, locale: 'en-GB', now: NOW })[1].value, 'ESTADO NOVO');
});

test('bad records are counted, bad values left out, a bad position keeps the fire in the list', () => {
  const list = read(record(), null, record({ Numero: '' }), record({ Numero: 7 }), record({ Numero: 'b', Latitude: 0, Longitude: 0, Operacionais: -3, MeiosAereos: '4', DataOcorrencia: 'x' }));
  assert.equal(list.fires.length, 2);
  assert.equal(list.unread, 3);
  const b = list.fires.find((f) => f.id === 'b');
  assert.deepEqual([b.lon, b.lat, b.people, b.aircraft, b.start], [null, null, null, null, null]);
  assert.deepEqual(toPoints(list.fires).features.map((f) => f.properties.id), ['20260000001']);
});

test('order: wildfires first, the spreading ones before the calm, then by people; a repeated number is one fire', () => {
  const list = read(record({ Numero: 'burn', CodNatureza: 3111, Natureza: '3111 - Queima', Operacionais: 5000 }), record({ Numero: 'calm', EstadoOcorrencia: 'Em Conclusão', Operacionais: 900 }),
    record({ Numero: 'small', Operacionais: 5 }), record({ Numero: 'big' }), record({ Numero: 'big' }));
  assert.deepEqual(list.fires.map((f) => f.id), ['big', 'small', 'calm', 'burn']);
  const rank = Object.fromEntries(toPoints(list.fires).features.map((f) => [f.properties.id, f.properties.rank]));
  assert.ok(rank.big > rank.calm && rank.calm > rank.burn, 'the more important is drawn on top');
});

test('no fire at all is a good list, with its age', () => {
  const list = read();
  assert.deepEqual([list.fires.length, list.unread, list.updated], [0, 0, NOW - 120000]);
  assert.equal(condition({ list }, NOW), 'ok');
});

test('an answer that is not the list is refused', () => {
  for (const bad of [null, {}, [], { error: { code: 400, message: 'Invalid' } }, { features: 'x' }]) {
    assert.throws(() => parseList(bad, age(), BBOX), Error);
    assert.throws(() => parseList(answer(), bad, BBOX), Error);
  }
  for (const none of [null, 'x', 0]) assert.throws(() => parseList(answer(), age(none), BBOX), /how old/);
  assert.throws(() => parseList(answer(), answer(), BBOX), /how old/);
  assert.equal(parseList({ ...answer(record()), exceededTransferLimit: true }, age(), BBOX).partial, true);
});

test('condition: loading, failed, kept, stale, ok', () => {
  const list = { updated: NOW - 60000 }, old = { updated: NOW - STALE_MS - 1 }, error = new Error('x');
  assert.deepEqual([{}, { error }, { list, error }, { list }, { list: old }, { list: old, error }].map((s) => condition(s, NOW)), ['loading', 'failed', 'kept', 'ok', 'stale', 'stale']);
});

test('two requests, and one that fails fails the whole', async () => {
  const reply = (body, status = 200) => ({ ok: status === 200, status, headers: new Headers(), text: async () => JSON.stringify(body) });
  const good = async (url) => reply(url.includes('outStatistics') ? age() : answer(record()));
  assert.equal((await getOccurrences({ bbox: BBOX, again: 0, fetchImpl: good })).fires.length, 1);
  await assert.rejects(getOccurrences({ bbox: BBOX, fetchImpl: async (url) => (url.includes('outStatistics') ? reply({}, 500) : good(url)) }), /500/);
});

test('hours are those of Portugal, summer time included, with the day when it is not today', () => {
  assert.equal(when(Date.UTC(2026, 7, 14, 5, 0), NOW, 'pt-PT'), '06:00');
  assert.equal(when(Date.UTC(2026, 7, 13, 5, 0), NOW, 'en-GB'), '13/08/2026 06:00');
  assert.equal(when(Date.UTC(2026, 11, 24, 14, 38), Date.UTC(2026, 11, 24, 15), 'en-GB'), '14:38');
  assert.equal(when(Date.UTC(2026, 7, 13, 23, 30), NOW, 'en-GB'), '00:30', 'half past midnight in Portugal is already today');
});

test('the box: words of the page, ANEPC\'s own as the hint, source and hour', () => {
  const lines = (t, l) => describeFire(parseRecord(record(), BBOX), { t, locale: l, now: NOW });
  assert.deepEqual(lines(en, 'en-GB').map((x) => x.value), ['SHRUBLAND', 'ONGOING', 'ARGANIL, PIÓDÃO, CHÃS', '06:00', '1,240', '380', '12', 'ANEPC, 15:38']);
  assert.deepEqual(lines(pt, 'pt-PT').slice(0, 2).map((x) => x.value), ['MATO', 'EM CURSO']);
  assert.deepEqual(lines(en, 'en-GB').slice(0, 2).map((x) => x.hint), ['Mato', 'Em Curso']);
  assert.equal(natureWord(parseRecord(record({ CodNatureza: 3104, Natureza: '' }), BBOX), en), 'Unclassified: 3104');
});

test('every code, state and label has its text in both languages', () => {
  const [a, b] = ['en', 'pt'].map((l) => locale(l).fires);
  const paths = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? paths(v, `${at}${k}.`) : [at + k])).sort();
  assert.deepEqual(paths(a), paths(b));
  assert.deepEqual(Object.keys(a.nature).map(Number), [...NATURE_CODES]);
  assert.deepEqual(Object.keys(a.state).sort(), [...STATE_KEYS].sort());
});

test('an empty list is asked for twice: a table being refilled is not "no fire"', async () => {
  let n = 0;
  const reply = (body) => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(body) });
  const fetchImpl = async (url) => (url.includes('outStatistics') ? reply(age()) : reply((n += 1) === 1 ? answer() : answer(record())));
  assert.equal((await getOccurrences({ bbox: BBOX, again: 0, fetchImpl })).fires.length, 1);
  assert.equal(n, 2);
});

test('a list from the future has a wrong clock, a few minutes are allowed', () => {
  assert.equal(condition({ list: { updated: NOW + 4 * 60000 } }, NOW), 'ok');
  assert.equal(condition({ list: { updated: NOW + 60 * 60000 } }, NOW), 'clock');
});
