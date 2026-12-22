import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the page links the favicon and the file is a plain SVG', () => {
  assert.match(read('../site/index.html'), /<link rel="icon" href="favicon\.svg" type="image\/svg\+xml">/);
  const svg = read('../site/favicon.svg');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64"/);
  assert.match(svg, /<\/svg>\s*$/);
});

test('the favicon holds no script, outside address, event handler or embedded page', () => {
  const svg = read('../site/favicon.svg');
  assert.doesNotMatch(svg, /<script|<foreignObject|<image|<use|https?:\/\/(?!www\.w3\.org\/2000\/svg)|\son\w+=|javascript:/i);
});
