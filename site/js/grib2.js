// Reads one GRIB2 message (the file format of the weather services) holding one field on a regular latitude/longitude grid.
// Pure: bytes in, numbers out. Only what the ECMWF open data and NCEP's GFS files use is read; anything else is refused with a clear error.
// Formats: WMO Manual on Codes, FM 92 GRIB edition 2, templates 3.0 (grid), 5.0 (simple packing), 5.3 (groups
// of differences, GFS) and 5.42 (CCSDS packing, ECMWF);
// CCSDS 121.0-B, Lossless Data Compression (the adaptive Rice coder of 5.42).

export const MAX_POINTS = 2_000_000; // a 0.25 degree globe has 1 038 240

const fail = (what) => { throw new Error(`GRIB: ${what}`); };
// GRIB writes negative whole numbers as a sign bit and a size.
const signed16 = (x) => (x & 0x8000 ? -(x & 0x7fff) : x);
const signed32 = (x) => (x & 0x80000000 ? -(x & 0x7fffffff) : x);

/** Reads bits from the most significant end. Past the end of the data it throws. */
class Bits {
  constructor(bytes) { this.b = bytes; this.at = 0; this.end = bytes.length * 8; }
  get(n) {
    if (this.at + n > this.end) fail('the packed data end too early');
    let v = 0;
    while (n > 0) {
      const free = 8 - (this.at & 7), take = Math.min(free, n);
      v = v * (1 << take) + ((this.b[this.at >> 3] >> (free - take)) & ((1 << take) - 1));
      this.at += take; n -= take;
    }
    return v;
  }
  /** Number of 0 bits before the next 1, which is read too. */
  zeros() {
    let n = 0;
    for (;;) {
      if (this.at >= this.end) fail('the packed data end too early');
      const free = 8 - (this.at & 7), rest = this.b[this.at >> 3] & ((1 << free) - 1);
      if (rest === 0) { n += free; this.at += free; continue; }
      const lead = Math.clz32(rest) - (32 - free);
      this.at += lead + 1;
      return n + lead;
    }
  }
  align() { this.at = (this.at + 7) & ~7; }
}

/** The whole numbers of a CCSDS 121.0-B stream. o: { count, bits, block, rsi, preprocess, padded }. */
export function decodeCcsds(bytes, { count, bits, block, rsi, preprocess, padded }) {
  if (!(bits >= 1 && bits <= 32) || ![8, 16, 32, 64].includes(block) || !(rsi >= 1 && rsi <= 4096)) fail('unknown packing settings');
  if (!Number.isInteger(count) || count < 0 || count > MAX_POINTS) fail('too many points');
  const out = new Float64Array(count), r = new Bits(bytes);
  const idBits = bits > 16 ? 5 : bits > 8 ? 4 : 3, raw = 2 ** idBits - 1;
  const max = 2 ** bits - 1, half = 2 ** (bits - 1);
  const buf = new Float64Array(block * rsi);
  let done = 0;
  while (done < count) {
    // One reference interval: up to `rsi` blocks, the first value stored as it is when the data were turned into differences.
    const blocks = Math.min(rsi, Math.ceil((count - done) / block));
    let b = 0;
    while (b < blocks) {
      const start = b * block, ref = preprocess && b === 0 ? 1 : 0, id = r.get(idBits);
      if (id === raw) {
        for (let i = 0; i < block; i++) buf[start + i] = r.get(bits);
        b++;
      } else if (id === 0) {
        const pairs = r.get(1);
        if (ref) buf[start] = r.get(bits);
        if (pairs) {
          for (let i = ref; i < block; i++) {
            const m = r.zeros();
            const k = Math.floor((Math.sqrt(8 * m + 1) - 1) / 2), second = m - (k * (k + 1)) / 2;
            if ((i & 1) === 0) buf[start + i++] = k - second;
            buf[start + i] = second;
          }
          b++;
        } else {
          let n = r.zeros() + 1;
          if (n === 5) n = Math.min(rsi - b, 64 - (b % 64)); // "the rest of the segment"
          else if (n > 5) n--;
          if (b + n > rsi) fail('a run of zeros is too long');
          buf.fill(0, start + ref, start + n * block);
          b += n;
        }
      } else {
        const k = id - 1, size = 2 ** k;
        if (ref) buf[start] = r.get(bits);
        for (let i = ref; i < block; i++) buf[start + i] = r.zeros() * size;
        if (k) for (let i = ref; i < block; i++) buf[start + i] += r.get(k);
        b++;
      }
    }
    const n = Math.min(count - done, blocks * block);
    if (!preprocess) out.set(buf.subarray(0, n), done);
    else {
      let x = buf[0];
      out[done] = x;
      for (let i = 1; i < n; i++) {
        const d = buf[i], odd = d % 2, size = (d + odd) / 2;
        // Small differences alternate in sign; beyond the nearer limit only one direction is left.
        const low = x < half;
        if (size <= (low ? x : max - x)) x += odd ? -size : size;
        else x = low ? d : max - d;
        if (!(x >= 0 && x <= max)) fail('a packed value is outside its limits');
        out[done + i] = x;
      }
    }
    done += n;
    if (padded) r.align();
  }
  return out;
}

/** The whole numbers of template 5.3: groups with their own lowest value and width, holding first or second differences. */
export function decodeGroups(bytes, { count, bits, groups, widthBase, widthBits, lengthBase, lengthStep, lastLength, lengthBits, order, extra }) {
  if (!Number.isInteger(count) || count < 3 || count > MAX_POINTS || !(groups >= 1 && groups <= count)) fail('too many points');
  if (bits > 32 || widthBits > 8 || lengthBits > 32 || (order !== 1 && order !== 2) || !(extra >= 1 && extra <= 4)) fail('unknown packing settings');
  const r = new Bits(bytes), out = new Float64Array(count);
  const signed = () => { const minus = r.get(1), size = r.get(8 * extra - 1); return minus ? -size : size; };
  const first = Array.from({ length: order }, signed), least = signed();
  const list = (n) => { const a = new Float64Array(groups); if (n) for (let i = 0; i < groups; i++) a[i] = r.get(n); r.align(); return a; };
  const low = list(bits), width = list(widthBits), length = list(lengthBits);
  let at = 0;
  for (let g = 0; g < groups; g++) {
    const w = widthBase + width[g], n = g === groups - 1 ? lastLength : lengthBase + lengthStep * length[g];
    if (w > 32 || at + n > count) fail('the groups do not fit the grid');
    for (let i = 0; i < n; i++) out[at++] = low[g] + (w ? r.get(w) : 0);
  }
  if (at !== count) fail('the groups do not fit the grid');
  for (let i = 0; i < order; i++) out[i] = first[i];
  for (let i = order; i < count; i++) out[i] += least + (order === 1 ? out[i - 1] : 2 * out[i - 1] - out[i - 2]);
  return out;
}

/**
 * One field: { nx, ny, west, north, dx, dy (degrees), values: Float32Array } with rows from north to south and columns from
 * west to east. `west` is between -180 and 180.
 */
export function readField(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 40) fail('not a message');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) !== 0x47524942 || bytes[7] !== 2) fail('not a GRIB2 message');
  if (v.getUint32(8) !== 0 || v.getUint32(12) !== bytes.length) fail('the message is not complete');
  let grid = null, pack = null, data = null, at = 16;
  while (at < bytes.length - 4) {
    if (at + 5 > bytes.length) fail('a section is cut');
    const len = v.getUint32(at), section = bytes[at + 4];
    if (len < 5 || at + len > bytes.length - 4) fail('a section is cut');
    if (section === 3) {
      if (len < 72 || v.getUint16(at + 12) !== 0) fail('unknown grid');
      const nx = v.getUint32(at + 30), ny = v.getUint32(at + 34), unit = v.getUint32(at + 38);
      if (unit !== 0 && unit !== 1) fail('unknown unit of the grid');
      const dx = v.getUint32(at + 63) / 1e6, dy = v.getUint32(at + 67) / 1e6;
      const north = signed32(v.getUint32(at + 46)) / 1e6, first = signed32(v.getUint32(at + 50)) / 1e6;
      if (bytes[at + 71] !== 0) fail('unknown order of the points');
      if (!(nx >= 2 && ny >= 2 && nx * ny <= MAX_POINTS && dx > 0 && dy > 0 && Math.abs(north) <= 90 && north - (ny - 1) * dy >= -90.001)) fail('the grid is not valid');
      grid = { nx, ny, west: first >= 180 ? first - 360 : first, north, dx, dy };
    } else if (section === 5) {
      const template = v.getUint16(at + 9);
      if (![0, 3, 42].includes(template) || len < { 0: 21, 3: 49, 42: 25 }[template]) fail(`unknown packing ${template}`);
      pack = { template, count: v.getUint32(at + 5), base: v.getFloat32(at + 11), scale: 2 ** signed16(v.getUint16(at + 15)), ten: 10 ** -signed16(v.getUint16(at + 17)), bits: bytes[at + 19] };
      if (template === 42) Object.assign(pack, { flags: bytes[at + 21], block: bytes[at + 22], rsi: v.getUint16(at + 23) });
      if (template === 3) {
        if (bytes[at + 22] !== 0) fail('fields with missing points are not read');
        Object.assign(pack, { groups: v.getUint32(at + 31), widthBase: bytes[at + 35], widthBits: bytes[at + 36], lengthBase: v.getUint32(at + 37), lengthStep: bytes[at + 41],
          lastLength: v.getUint32(at + 42), lengthBits: bytes[at + 46], order: bytes[at + 47], extra: bytes[at + 48] });
      }
      if (pack.bits > 32 || !Number.isFinite(pack.base)) fail('unknown packing settings');
    } else if (section === 6) {
      if (bytes[at + 5] !== 255) fail('fields with missing points are not read');
    } else if (section === 7) data = bytes.subarray(at + 5, at + len);
    at += len;
  }
  if (!grid || !pack || !data) fail('a section is missing');
  const n = grid.nx * grid.ny;
  if (pack.count !== n) fail('the number of values does not fit the grid');
  const values = new Float32Array(n);
  if (pack.bits === 0 && pack.template !== 3) return { ...grid, values: values.fill(pack.base * pack.ten) };
  if (pack.template === 0) {
    const r = new Bits(data);
    for (let i = 0; i < n; i++) values[i] = (pack.base + r.get(pack.bits) * pack.scale) * pack.ten;
    return { ...grid, values };
  }
  if (pack.template === 42 && (pack.flags & 1 || pack.flags & 16)) fail('unknown packing settings'); // signed or restricted coding
  const whole = pack.template === 3 ? decodeGroups(data, { ...pack, count: n }) : decodeCcsds(data, { count: n, bits: pack.bits, block: pack.block, rsi: pack.rsi, preprocess: !!(pack.flags & 8), padded: !!(pack.flags & 32) });
  for (let i = 0; i < n; i++) values[i] = (pack.base + whole[i] * pack.scale) * pack.ten;
  return { ...grid, values };
}
