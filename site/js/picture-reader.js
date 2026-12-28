// The exact pixels of a PNG or lossless WebP picture, decoded here from the bytes of the file.
// Reading them through a canvas is not safe: some browsers alter what a page reads from one, to hinder fingerprinting,
// and heights or land cover classes carried in the colours would then be wrong.
// PNG: W3C PNG specification (3rd edition). WebP: "Specification for WebP Lossless Bitstream" (RFC 9649).

export const MAX_SIDE = 4096;
function bad(msg) { throw new RangeError(`picture not readable: ${msg}`); }

/** { width, height, data } of a picture given as a Blob: data is RGBA, one byte each, not multiplied by the alpha. */
export async function readPicture(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length > 8 && bytes[0] === 0x89 && text(bytes, 1, 3) === 'PNG') return readPng(bytes);
  if (bytes.length > 12 && text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') return readWebp(bytes);
  return bad('it is neither PNG nor WebP');
}

/** Only the pixels, as the grid readers want them. */
export const readPixels = async (blob) => (await readPicture(blob)).data;

const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
function checkSize(width, height) { if (!(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE)) bad(`size ${width} x ${height}`); }

// ---------- PNG ----------

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

async function inflate(parts, size) {
  const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const out = new Uint8Array(size);
  let n = 0;
  for (;;) {
    let step;
    try { step = await reader.read(); } catch { return bad('damaged data'); }
    if (step.done) break;
    if (n + step.value.length > size) { reader.cancel().catch(() => {}); bad('more data than its size allows'); }
    out.set(step.value, n);
    n += step.value.length;
  }
  if (n !== size) bad('data missing');
  return out;
}

async function readPng(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let head = null, palette = null, clear = null, ended = false;
  const parts = [];
  for (let at = 8; at + 12 <= b.length && !ended;) {
    const size = view.getUint32(at), kind = text(b, at + 4, 4), from = at + 8;
    if (from + size + 4 > b.length) bad('cut short');
    const body = b.subarray(from, from + size);
    if (kind === 'IHDR' && size === 13) head = { width: view.getUint32(from), height: view.getUint32(from + 4), depth: body[8], type: body[9], interlace: body[12] };
    else if (kind === 'PLTE') palette = body;
    else if (kind === 'tRNS') clear = body;
    else if (kind === 'IDAT') parts.push(body);
    else if (kind === 'IEND') ended = true;
    at = from + size + 4;
  }
  if (!head || !parts.length || !ended) bad('parts missing');
  const { width, height, depth, type } = head, channels = CHANNELS[type];
  checkSize(width, height);
  if (!channels || !(depth === 8 || (channels === 1 && [1, 2, 4].includes(depth))) || head.interlace) bad(`PNG of a kind not used here (type ${type}, depth ${depth})`);
  if (type === 3 && !palette) bad('no palette');
  const row = Math.ceil((width * channels * depth) / 8), step = Math.max(1, (channels * depth) >> 3);
  const raw = await inflate(parts, (row + 1) * height);
  const lines = unfilter(raw, row, height, step), data = new Uint8ClampedArray(width * height * 4);
  const most = (1 << depth) - 1, grey = type === 0, see = clear && type !== 3 ? [...clear].filter((_, i) => i % 2) : null; // one colour that is see-through
  for (let y = 0, o = 0; y < height; y++) {
    for (let x = 0; x < width; x++, o += 4) {
      const i = y * row + x * channels;
      if (channels === 1) {
        const v = depth === 8 ? lines[i] : (lines[y * row + ((x * depth) >> 3)] >> (8 - depth - ((x * depth) & 7))) & most;
        if (grey) {
          data[o] = data[o + 1] = data[o + 2] = (v * 255) / most;
          data[o + 3] = see && see[0] === v ? 0 : 255;
        } else {
          if (3 * v + 2 >= palette.length) bad('colour outside the palette');
          data[o] = palette[3 * v]; data[o + 1] = palette[3 * v + 1]; data[o + 2] = palette[3 * v + 2];
          data[o + 3] = clear && v < clear.length ? clear[v] : 255;
        }
      } else if (channels === 2) {
        data[o] = data[o + 1] = data[o + 2] = lines[i];
        data[o + 3] = lines[i + 1];
      } else {
        data[o] = lines[i]; data[o + 1] = lines[i + 1]; data[o + 2] = lines[i + 2];
        data[o + 3] = channels === 4 ? lines[i + 3] : see && see[0] === lines[i] && see[1] === lines[i + 1] && see[2] === lines[i + 2] ? 0 : 255;
      }
    }
  }
  return { width, height, data };
}

// Each row is stored as the difference from its neighbours, in one of five ways.
function unfilter(raw, row, height, step) {
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1), kind = raw[from], at = y * row;
    if (kind > 4) bad('unknown filter');
    for (let i = 0; i < row; i++) {
      const left = i >= step ? out[at + i - step] : 0, up = y ? out[at + i - row] : 0;
      let guess = 0;
      if (kind === 1) guess = left;
      else if (kind === 2) guess = up;
      else if (kind === 3) guess = (left + up) >> 1;
      else if (kind === 4) {
        const corner = i >= step && y ? out[at + i - row - step] : 0, p = left + up - corner;
        const a = Math.abs(p - left), c = Math.abs(p - up), d = Math.abs(p - corner);
        guess = a <= c && a <= d ? left : c <= d ? up : corner;
      }
      out[at + i] = raw[from + 1 + i] + guess;
    }
  }
  return out;
}

// ---------- lossless WebP ----------

function readWebp(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 12; at + 8 <= b.length;) {
    const kind = text(b, at, 4), size = view.getUint32(at + 4, true);
    if (at + 8 + size > b.length) bad('cut short');
    if (kind === 'VP8L') return readLossless(b.subarray(at + 8, at + 8 + size));
    if (kind === 'VP8 ' || kind === 'ANIM') bad('WebP is not lossless');
    at += 8 + size + (size & 1);
  }
  return bad('no picture in the WebP file');
}

/** Bits of the file, the lowest of each byte first. Past the end it gives zeros and remembers it. */
class Bits {
  constructor(bytes) { this.b = bytes; this.at = 0; this.held = 0; this.n = 0; }
  fill() { while (this.n <= 24) { this.held = (this.held | ((this.at < this.b.length ? this.b[this.at] : 0) << this.n)) >>> 0; this.at += 1; this.n += 8; } }
  read(n) {
    if (!n) return 0;
    this.fill();
    const v = this.held & ((1 << n) - 1);
    this.held >>>= n; this.n -= n;
    return v;
  }
  check() { if (this.at * 8 - this.n > this.b.length * 8) bad('data missing'); }
}

const FAST = 9; // codes up to this many bits are found in one look
/** A prefix code from the length of the code of each symbol. */
class Code {
  constructor(lengths) {
    const used = [];
    for (let s = 0; s < lengths.length; s++) if (lengths[s]) used.push(s);
    if (!used.length) bad('empty code');
    this.only = used.length === 1 ? used[0] : -1;
    if (this.only >= 0) return;
    this.count = new Uint16Array(16);
    for (const s of used) this.count[lengths[s]] += 1;
    let left = 1;
    for (let l = 1; l < 16; l++) { left = 2 * left - this.count[l]; if (left < 0) bad('impossible code'); }
    if (left) bad('incomplete code');
    this.symbols = new Uint16Array(used.length);
    const next = new Uint32Array(16), place = new Uint32Array(16);
    for (let l = 1; l < 16; l++) { next[l] = (next[l - 1] + this.count[l - 1]) << 1; place[l] = place[l - 1] + this.count[l - 1]; }
    this.fast = new Uint32Array(1 << FAST);
    for (const s of used) {
      const l = lengths[s], code = next[l]++;
      this.symbols[place[l]++] = s;
      if (l > FAST) continue;
      let turned = 0;
      for (let i = 0; i < l; i++) turned |= ((code >> i) & 1) << (l - 1 - i);
      for (let i = turned; i < 1 << FAST; i += 1 << l) this.fast[i] = (l << 16) | s;
    }
  }

  read(bits) {
    if (this.only >= 0) return this.only;
    if (bits.n < 15) bits.fill();
    const quick = this.fast[bits.held & ((1 << FAST) - 1)];
    if (quick) { const l = quick >>> 16; bits.held >>>= l; bits.n -= l; return quick & 0xffff; }
    let code = 0, first = 0, index = 0;
    for (let l = 1; l < 16; l++) {
      code |= (bits.held >>> (l - 1)) & 1;
      const n = this.count[l];
      if (code - first < n) { bits.held >>>= l; bits.n -= l; return this.symbols[index + code - first]; }
      index += n; first = (first + n) << 1; code <<= 1;
    }
    return bad('unknown code');
  }
}

const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function readCode(bits, size) {
  const lengths = new Uint8Array(size);
  if (bits.read(1)) { // one or two symbols, given outright
    const two = bits.read(1), first = bits.read(bits.read(1) ? 8 : 1), second = two ? bits.read(8) : first;
    if (first >= size || second >= size) bad('symbol out of range');
    lengths[first] = 1; lengths[second] = 1;
    return new Code(lengths);
  }
  const small = new Uint8Array(19), n = 4 + bits.read(4);
  for (let i = 0; i < n; i++) small[LENGTH_ORDER[i]] = bits.read(3);
  const code = new Code(small);
  let most = size;
  if (bits.read(1)) { most = 2 + bits.read(2 + 2 * bits.read(3)); if (most > size) bad('too many code lengths'); }
  for (let s = 0, last = 8; s < size && most > 0; most--) {
    const l = code.read(bits);
    if (l < 16) { lengths[s++] = l; if (l) last = l; continue; }
    const times = l === 16 ? 3 + bits.read(2) : l === 17 ? 3 + bits.read(3) : 11 + bits.read(7);
    if (s + times > size) bad('code lengths out of range');
    if (l === 16) lengths.fill(last, s, s + times);
    s += times;
  }
  return new Code(lengths);
}

// Short distances are given as a place near the pixel: high half, rows up; low half, 8 minus columns to the left.
const NEAR = Uint8Array.from((
  '180717192806272916 1a262a3805373915 1b363a252b480447 49141c353b464a24 2c58454b343c0357 59131d565a232d44 4c555b333d680267 69121e666a222e54 5c434d656b323e78 0177795 35d111f646c424e76 7a212f757b313f63 6d525e00747c414f 1020626e30737d51 5f40727e616f5071 7f6070'
).replaceAll(' ', '').match(/../g), (h) => parseInt(h, 16));

const across = (n, bits) => (n + (1 << bits) - 1) >>> bits;
const stretch = (bits, symbol) => { // lengths and distances: a few symbols, then extra bits
  if (symbol < 4) return symbol + 1;
  const extra = (symbol - 2) >> 1;
  return ((2 + (symbol & 1)) << extra) + bits.read(extra) + 1;
};

/** One coded picture, as numbers 0xAARRGGBB. The main one may use different codes in different squares of it. */
function readCoded(bits, width, height, main) {
  const cacheBits = bits.read(1) ? bits.read(4) : 0;
  if (cacheBits > 11) bad('colour store too large');
  const cache = cacheBits ? new Uint32Array(1 << cacheBits) : null, shift = 32 - cacheBits;
  let squares = null, squareBits = 0, squareRow = 0, groups = 1;
  if (main && bits.read(1)) {
    squareBits = bits.read(3) + 2;
    squareRow = across(width, squareBits);
    squares = readCoded(bits, squareRow, across(height, squareBits), false);
    for (let i = 0; i < squares.length; i++) { squares[i] = (squares[i] >>> 8) & 0xffff; if (squares[i] >= groups) groups = squares[i] + 1; }
    if (groups > squares.length) bad('too many groups of codes');
  }
  const codes = [];
  for (let g = 0; g < groups; g++) {
    codes.push([280 + (cache ? cache.length : 0), 256, 256, 256, 40].map((size) => readCode(bits, size)));
    bits.check();
  }
  const out = new Uint32Array(width * height), total = out.length;
  const keep = (v) => { cache[Math.imul(0x1e35a7bd, v) >>> shift] = v; };
  let group = codes[0];
  for (let i = 0, x = 0, y = 0; i < total;) {
    if (squares) group = codes[squares[(y >> squareBits) * squareRow + (x >> squareBits)]];
    const s = group[0].read(bits);
    if (s < 256) {
      const red = group[1].read(bits), blue = group[2].read(bits), alpha = group[3].read(bits);
      const v = ((alpha << 24) | (red << 16) | (s << 8) | blue) >>> 0;
      out[i++] = v;
      if (cache) keep(v);
      x += 1;
    } else if (s < 280) {
      const n = stretch(bits, s - 256), code = stretch(bits, group[4].read(bits));
      const back = code > 120 ? code - 120 : Math.max(1, (NEAR[code - 1] >> 4) * width + 8 - (NEAR[code - 1] & 15));
      if (back > i || i + n > total) bad('copy from outside the picture');
      for (const end = i + n; i < end; i++) { const v = out[i - back]; out[i] = v; if (cache) keep(v); }
      x += n;
    } else {
      out[i++] = cache[s - 280];
      x += 1;
    }
    if (x >= width) { y += Math.floor(x / width); x %= width; bits.check(); }
  }
  bits.check();
  return out;
}

const mean = (a, b) => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0;
const sum = (a, b) => ((((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0)) & 0xff00ff00 | ((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff) >>> 0;
const within = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const each = (f) => ((f(24) << 24) | (f(16) << 16) | (f(8) << 8) | f(0)) >>> 0;
const part = (v, s) => (v >>> s) & 255;
function nearer(left, up, corner) {
  let a = 0, b = 0;
  for (let s = 0; s < 32; s += 8) { a += Math.abs(part(up, s) - part(corner, s)); b += Math.abs(part(left, s) - part(corner, s)); }
  return a < b ? left : up;
}
const BLACK = 0xff000000;
const GUESS = [
  () => BLACK, (l) => l, (_l, t) => t, (_l, _t, tr) => tr, (_l, _t, _tr, tl) => tl,
  (l, t, tr) => mean(mean(l, tr), t), (l, _t, _tr, tl) => mean(l, tl), (l, t) => mean(l, t), (_l, t, _tr, tl) => mean(tl, t), (_l, t, tr) => mean(t, tr),
  (l, t, tr, tl) => mean(mean(l, tl), mean(t, tr)), (l, t, _tr, tl) => nearer(l, t, tl),
  (l, t, _tr, tl) => each((s) => within(part(l, s) + part(t, s) - part(tl, s))),
  (l, t, _tr, tl) => { const m = mean(l, t); return each((s) => within(part(m, s) + Math.trunc((part(m, s) - part(tl, s)) / 2))); },
  () => BLACK, () => BLACK,
];

function undoGuess(px, width, height, { bits, codes }) {
  const row = across(width, bits);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      let g;
      if (!y) g = x ? px[i - 1] : BLACK;
      else if (!x) g = px[i - width];
      else g = GUESS[(codes[(y >> bits) * row + (x >> bits)] >>> 8) & 15](px[i - 1], px[i - width], px[i - width + 1], px[i - width - 1]);
      px[i] = sum(px[i], g);
    }
  }
}

const signed = (v) => (v << 24) >> 24;
const share = (a, b) => (signed(a) * signed(b)) >> 5;
function undoMix(px, width, height, { bits, codes }) {
  const row = across(width, bits);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const c = codes[(y >> bits) * row + (x >> bits)], v = px[i], green = part(v, 8);
      const red = (part(v, 16) + share(c & 255, green)) & 255;
      const blue = (part(v, 0) + share(part(c, 8), green) + share(part(c, 16), red)) & 255;
      px[i] = ((v & 0xff00ff00) | (red << 16) | blue) >>> 0;
    }
  }
}

function undoGreen(px) {
  for (let i = 0; i < px.length; i++) { const v = px[i], g = part(v, 8); px[i] = ((v & 0xff00ff00) | (((v & 0x00ff00ff) + ((g << 16) | g)) & 0x00ff00ff)) >>> 0; }
}

function undoPalette(px, height, { bits, codes, width }) {
  const row = across(width, bits), depth = 8 >> bits, out = new Uint32Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const v = part(px[y * row + (x >> bits)], 8) >> ((x & ((1 << bits) - 1)) * depth);
      out[i] = codes[v & ((1 << depth) - 1)] ?? 0;
    }
  }
  return out;
}

function readLossless(b) {
  const bits = new Bits(b);
  if (bits.read(8) !== 0x2f) bad('not a lossless WebP');
  const width = bits.read(14) + 1, height = bits.read(14) + 1;
  bits.read(1); // whether the alpha is used: only a hint
  if (bits.read(3)) bad('unknown WebP version');
  checkSize(width, height);
  const steps = [];
  let coded = width; // a palette puts several pixels in one
  while (bits.read(1)) {
    const kind = bits.read(2);
    if (steps.some((s) => s.kind === kind)) bad('the same step twice');
    if (kind === 2) steps.push({ kind });
    else if (kind === 3) {
      const n = bits.read(8) + 1, codes = readCoded(bits, n, 1, false);
      for (let i = 1; i < n; i++) codes[i] = sum(codes[i], codes[i - 1]);
      const pack = n <= 2 ? 3 : n <= 4 ? 2 : n <= 16 ? 1 : 0;
      steps.push({ kind, bits: pack, codes, width: coded });
      coded = across(coded, pack);
    } else {
      const size = bits.read(3) + 2;
      steps.push({ kind, bits: size, width: coded, codes: readCoded(bits, across(coded, size), across(height, size), false) });
    }
  }
  let px = readCoded(bits, coded, height, true);
  for (const s of steps.reverse()) {
    if (s.kind === 0) undoGuess(px, s.width, height, s);
    else if (s.kind === 1) undoMix(px, s.width, height, s);
    else if (s.kind === 2) undoGreen(px);
    else px = undoPalette(px, height, s);
  }
  const data = new Uint8ClampedArray(4 * px.length);
  for (let i = 0, o = 0; i < px.length; i++, o += 4) { const v = px[i]; data[o] = part(v, 16); data[o + 1] = part(v, 8); data[o + 2] = part(v, 0); data[o + 3] = v >>> 24; }
  return { width, height, data };
}
