// The page colours in site/css/app.css: every text colour must be readable in both themes, and no colour name may be missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../site/css/app.css', import.meta.url), 'utf8');

function theme(name) {
  const start = css.indexOf(`[data-theme="${name}"] {`);
  assert.ok(start >= 0, `theme ${name} not found`);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of WCAG 2, from 1 (same) to 21 (black on white). */
function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

test('contrast ratio: known ends of the scale', () => {
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 1e-9);
  assert.equal(contrast('#123456', '#123456'), 1);
});

for (const name of ['dark', 'light']) {
  test(`${name} theme: text at least 4.5 to 1, chart lines at least 3 to 1`, () => {
    const c = theme(name);
    for (const ground of ['bg', 'panel']) {
      for (const ink of ['text', 'muted', 'accent', 'cyan', 'threat', 'observed', 'sim']) {
        assert.ok(contrast(c[ink], c[ground]) >= 4.5, `${ink} on ${ground}: ${contrast(c[ink], c[ground]).toFixed(1)}`);
      }
      for (const line of ['s0', 's1', 's2', 's3']) assert.ok(contrast(c[line], c[ground]) >= 3, `${line} on ${ground}`);
    }
    assert.ok(contrast(c['accent-text'], c.accent) >= 4.5);
    assert.ok(contrast(c['warn-text'], c['warn-bg']) >= 4.5);
    assert.ok(contrast(c.text, c.input) >= 4.5);
  });
}

test('both themes define the same colours, and every colour used is defined', () => {
  assert.deepEqual(Object.keys(theme('dark')).sort(), Object.keys(theme('light')).sort());
  const defined = new Set([...css.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));
  const missing = [...css.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]).filter((v) => !defined.has(v));
  assert.deepEqual([...new Set(missing)], []);
});

test('every font file the page asks for is in the repository, with its licence', () => {
  const files = [...css.matchAll(/url\("\.\.\/(fonts\/[^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(files.length > 0);
  for (const f of [...files, 'fonts/OFL.txt']) assert.ok(readFileSync(new URL(`../site/${f}`, import.meta.url)).length > 1000, f);
});

test('boxes over the map are not fully solid: a solid one leaves a mirrored copy of itself on the map', () => {
  for (const box of ['.contour-label', '.building-popup .maplibregl-popup-content', '.map-hint', '.fire-box', '.map-title', '.map-menu', '.map-button', '.syn-bar']) {
    const at = css.indexOf(`\n${box} {`);
    assert.ok(at >= 0, box);
    assert.match(css.slice(at, css.indexOf('}', at)), /background: var\(--glass\)/, box);
  }
});
