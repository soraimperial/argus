// Quiet hours: hours of the day, chosen by the user, in which a fire does not spread (SPREAD_MODEL.md, 9.7).
// The fire waits where it is and goes on afterwards. Pure calculation.

const HOUR = 60; // minutes
const LISBON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', hourCycle: 'h23' });

/** Typed hours as { from, to } (whole hours of the day, 0 to 23), or null if one is missing, not valid, or both are the same. */
export function ownQuiet(typed) {
  if (!typed || typeof typed !== 'object') return null;
  const [from, to] = [typed.from, typed.to].map((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v));
  return [from, to].every((v) => Number.isInteger(v) && v >= 0 && v <= 23) && from !== to ? { from, to } : null;
}

/** An hour of the day as the page writes it. */
export const clockHour = (h) => `${String(h).padStart(2, '0')}:00`;

/** The hour of the day in mainland Portugal at a time in ms. */
export const portugalHour = (ms) => Number(LISBON.format(ms));

/** For each hour that begins at these times (ms): is it quiet? The hour of `to` is not; the hours may go past midnight. */
export function quietList({ from, to }, times) {
  return times.map((ms) => {
    const h = portugalHour(ms);
    return from < to ? h >= from && h < to : h >= from || h < to;
  });
}

/**
 * The time a fire has had for spreading, for a list of quiet hours (true or false) from the start of the run.
 *   burnt(t): minutes of spreading up to minute t. real(b): the minute at which b minutes of spreading are over, Infinity if the hours end before.
 *   nextHour(t): the hour whose weather drives a fire that leaves at minute t (after a quiet hour, the first one that is not), or -1 if there is none.
 */
export function burningClock(quiet) {
  const n = quiet.length, before = new Float64Array(n + 1), next = new Int32Array(n + 1).fill(-1);
  for (let h = 0; h < n; h++) before[h + 1] = before[h] + (quiet[h] ? 0 : HOUR);
  for (let h = n - 1; h >= 0; h--) next[h] = quiet[h] ? next[h + 1] : h;
  return {
    burnt(t) {
      const h = Math.min(n - 1, Math.floor(t / HOUR));
      return before[h] + (quiet[h] ? 0 : Math.min(HOUR, t - h * HOUR));
    },
    real(b) {
      if (!(b > 0)) return 0;
      for (let h = 0; h < n; h++) if (before[h + 1] >= b) return h * HOUR + (b - before[h]);
      return Infinity;
    },
    nextHour: (t) => next[Math.min(n, Math.floor(t / HOUR))],
  };
}
