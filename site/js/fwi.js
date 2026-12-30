// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Hourly Canadian Fire Weather Index (FWI2025), translated into JavaScript from cffdrs-ng (Natural Resources Canada,
// Canadian Forest Service), files FWI/Python/NG_FWI.py and util.py: https://github.com/nrcan-cfs-fire/cffdrs-ng
// The optional grassland indices are left out.

const HOUR_MS = 3600000;
export const START_VALUES = Object.freeze({ ffmc: 85, dmc: 6, dc: 15 });
const FFMC_CONSTANT = 14875 / 101;
const DRYING_HOURS_TO_RESET = 5; // dry hours after which the canopy holds no rain any more

function invalid(msg) { throw new RangeError(msg); }
const round1 = (x) => Math.round(x * 10) / 10;

const mcFromFfmc = (ffmc) => FFMC_CONSTANT * (101 - ffmc) / (59.5 + ffmc);
/** Moisture of fine dead fuel (%) that an FFMC stands for. */
export const ffmcToMoisture = mcFromFfmc;
const ffmcFromMc = (mc) => 59.5 * (250 - mc) / (FFMC_CONSTANT + mc);
const mcFromDmc = (dmc) => 280 / Math.exp(dmc / 43.43) + 20;
const dmcFromMc = (mc) => 43.43 * Math.log(280 / (mc - 20));
const mcFromDc = (dc) => 400 * Math.exp(-dc / 400);
const dcFromMc = (mc) => 400 * Math.log(400 / mc);

// Rain that reaches a fuel layer once the canopy has kept its share (threshold mm) since the rain began.
function effectiveRain(rain, before, threshold, keep, share) {
  if (round1(rain + before) <= threshold) return 0;
  if (round1(before) > threshold) return rain * share;
  return (before + rain) * share - keep;
}

function fineMoisture(mc0, { temp, rh, ws, prec }, before) {
  const rain = effectiveRain(prec, before, 0.5, 0.5, 1);
  let mc = mc0;
  if (rain > 0) {
    mc = mc0 + 42.5 * rain * Math.exp(-100 / (251 - mc0)) * (1 - Math.exp(-6.93 / rain));
    if (mc0 > 150) mc += 1.5e-3 * (mc0 - 150) ** 2 * Math.sqrt(rain);
    mc = Math.min(mc, 250);
  }
  const common = 0.18 * (21.1 - temp) * (1 - Math.exp(-0.115 * rh));
  const wet = 0.618 * rh ** 0.753 + 10 * Math.exp((rh - 100) / 10) + common;
  const dry = 0.942 * rh ** 0.679 + 11 * Math.exp((rh - 100) / 10) + common;
  if (mc >= wet && mc <= dry) return mc;
  const target = mc < wet ? wet : dry;
  const eta = mc < wet ? (100 - rh) / 100 : rh / 100;
  const k0 = 0.424 * (1 - eta ** 1.7) + 0.0694 * Math.sqrt(ws) * (1 - eta ** 8);
  return target + (mc - target) * 10 ** -(0.1158 * Math.exp(0.0365 * temp) * k0);
}

function duffMoisture(mc0, { temp, rh, prec }, day, before) {
  const rain = effectiveRain(prec, before, 1.5, 1.27, 0.92);
  const dmc = dmcFromMc(mc0);
  let b = 6.2 * Math.log(dmc) - 17.2;
  if (dmc <= 33) b = 100 / (0.3 * dmc + 0.5);
  else if (dmc <= 65) b = 14 - 1.3 * Math.log(dmc);
  let mc = Math.min(mc0 + (1000 * rain) / (b * rain + 48.77), 300);
  if (day) {
    const rate = 2.22e-4 * (round1(temp) < 0 ? 0 : temp) * (100 - rh);
    mc = (mc - 20) * Math.exp(-rate / 43.43) + 20;
  }
  return Math.min(mc, 300);
}

function droughtMoisture(mc0, { temp, prec }, day, before) {
  const rain = effectiveRain(prec, before, 2.8, 1.27, 0.83);
  let mc = Math.min(mc0 + 3.937 * rain / 2, 400);
  if (day) {
    const drying = round1(temp) > 0 ? 1.5e-2 * temp + 3 / 16 : 0;
    mc *= Math.exp(-drying / 400);
  }
  return Math.min(mc, 400);
}

/** Initial spread index from the 10 m wind (km/h) and the FFMC; FWI2025 limits the wind effect from 40 km/h. */
export function initialSpreadIndex(ws, ffmc) {
  const mc = mcFromFfmc(ffmc);
  const wind = Math.round(ws) >= 40 ? 12 * (1 - Math.exp(-0.0818 * (ws - 28))) : Math.exp(0.05039 * ws);
  return 0.208 * wind * 91.9 * Math.exp(-0.1386 * mc) * (1 + mc ** 5.31 / 4.93e7);
}

export function buildupIndex(dmc, dc) {
  const bui = dmc === 0 && dc === 0 ? 0 : (0.8 * dc * dmc) / (dmc + 0.4 * dc);
  if (bui >= dmc) return bui;
  return Math.max(0, dmc - (0.92 + (0.0114 * dmc) ** 1.7) * ((dmc - bui) / dmc));
}

export function fireWeatherIndex(isi, bui) {
  const b = bui > 80 ? 0.1 * isi * 1000 / (25 + 108.64 / Math.exp(0.023 * bui)) : 0.1 * isi * (0.626 * bui ** 0.809 + 2);
  return b <= 1 ? b : Math.exp(2.72 * (0.434 * Math.log(b)) ** 0.647);
}

/** Sunrise and sunset (hours, local time at the given UTC offset) on the day of a UTC time in ms. */
export function sunTimes(ms, lat, lon, utcOffset = 0) {
  const date = new Date(ms + utcOffset * HOUR_MS);
  const year = date.getUTCFullYear();
  const dayOfYear = Math.floor((Date.UTC(year, date.getUTCMonth(), date.getUTCDate()) - Date.UTC(year, 0, 1)) / (24 * HOUR_MS)) + 1;
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29;
  const g = 2 * Math.PI * (dayOfYear - 1) / (leap ? 366 : 365);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const rad = Math.PI / 180;
  const x = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl);
  const half = Math.acos(Math.max(-1, Math.min(1, x))) / rad;
  return {
    sunrise: (720 - 4 * (lon + half) - eqTime) / 60 + utcOffset,
    sunset: (720 - 4 * (lon - half) - eqTime) / 60 + utcOffset,
  };
}

const RANGES = { temp: [-80, 60], rh: [0, 100], ws: [0, 250], prec: [0, 500] };

const STATE_KEYS = ['fine', 'duff', 'deep', 'rainBefore', 'dryHours'];

/** True when `s` is a state returned by runFwi (moisture of the three layers and the rain held by the canopy). */
export function isFwiState(s) {
  return !!s && STATE_KEYS.every((k) => Number.isFinite(s[k]) && s[k] >= 0) && s.fine <= 250 && s.duff > 20 && s.duff <= 300
    && s.deep > 0 && s.deep <= 400;
}

/**
 * Hour by hour indices for one place. hours: { time (UTC ms), temp (°C), rh (%), ws (10 m wind, km/h), prec (mm in
 * that hour) }, one per hour with no gaps, oldest first. place: { lat, lon, utcOffset (hours) }. start: codes
 * { ffmc, dmc, dc } or a state returned by an earlier run that ended on the hour before the first one.
 * Returns { rows: one { time, ffmc, dmc, dc, isi, bui, fwi } per hour, state }.
 */
export function runFwi(hours, { lat, lon, utcOffset = 0 } = {}, start = START_VALUES) {
  if (!Array.isArray(hours) || !hours.length) invalid('weather hours missing');
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !(Math.abs(utcOffset) <= 14)) invalid('place is not valid');
  let fine, duff, deep, rainBefore = 0, dryHours = 0, sun = null, sunDay = null;
  if (isFwiState(start)) {
    ({ fine, duff, deep, rainBefore, dryHours } = start);
  } else {
    if (!(start.ffmc >= 0 && start.ffmc <= 101) || !(start.dmc >= 0) || !(start.dc >= 0)) invalid('start values are not valid');
    fine = mcFromFfmc(start.ffmc); duff = mcFromDmc(start.dmc); deep = mcFromDc(start.dc);
  }
  const rows = hours.map((h, i) => {
    if (!Number.isFinite(h?.time) || (i && h.time - hours[i - 1].time !== HOUR_MS)) invalid('weather hours must follow each other');
    for (const [key, [min, max]] of Object.entries(RANGES)) {
      if (!(typeof h[key] === 'number' && h[key] >= min && h[key] <= max)) invalid(`weather value out of range: ${key}`);
    }
    const local = new Date(h.time + utcOffset * HOUR_MS);
    const clock = local.getUTCHours();
    const day = Math.floor(local.getTime() / (24 * HOUR_MS));
    if (day !== sunDay) { sunDay = day; sun = sunTimes(h.time, lat, lon, utcOffset); }
    const daytime = (clock >= sun.sunrise && clock <= sun.sunset) || (clock < 6 && clock + 24 >= sun.sunrise && clock + 24 <= sun.sunset);

    // The rain held by the canopy is forgotten after enough dry hours.
    if (round1(h.prec) > 0 || rainBefore === 0) dryHours = 0;
    else if (++dryHours >= DRYING_HOURS_TO_RESET) { rainBefore = 0; dryHours = 0; }

    fine = fineMoisture(fine, h, rainBefore);
    duff = duffMoisture(duff, h, daytime, rainBefore);
    deep = droughtMoisture(deep, h, daytime, rainBefore);
    rainBefore += h.prec;

    const ffmc = ffmcFromMc(fine), dmc = dmcFromMc(duff), dc = dcFromMc(deep);
    const isi = initialSpreadIndex(h.ws, ffmc), bui = buildupIndex(dmc, dc);
    return { time: h.time, ffmc, dmc, dc, isi, bui, fwi: fireWeatherIndex(isi, bui) };
  });
  return { rows, state: { fine, duff, deep, rainBefore, dryHours } };
}

/** The rows of runFwi alone. */
export function hourlyFwi(hours, place, start) {
  return runFwi(hours, place, start).rows;
}
