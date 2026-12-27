// The app icon (site/icons/, site/app-manifest.json, the link tags in site/index.html): every file the page and the manifest
// name exists at its stated size, the SVGs are plain, the tab icon is a fixed file, and no colour in either SVG is more
// saturated than the soft map family allows (Josh, DECISIONS.md D11: "the colours too saturated").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICON_SOURCES } from '../../../tools/make_icons.mjs';
import { bandRGBs } from '../../../site/js/render/palette.js';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'site');
const read = (p) => fs.readFileSync(path.join(SITE, p));
/** [width, height] from a PNG's IHDR. */
export const pngSize = (buf) => (buf.toString('latin1', 1, 4) === 'PNG' ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null);

/** OKLCH chroma of a #rrggbb colour. */
export function chroma(hex) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return Math.hypot(A, B);
}
const hexOf = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
/** The ceiling: the highest chroma in the map's default (soft) z500a colours, both grounds (about 0.170 on 2026-12-19).
 *  Derived from site/js/render/palette.js, so it follows the palette. No icon colour may exceed it. */
export const CHROMA_MAX = Math.max(...['paper', 'night'].flatMap((g) => bandRGBs('z500a', g, 'soft').map((c) => chroma(hexOf(c)))));
/** Every colour in the icons is written as #hex (so the ceiling sees it): a fill, stroke or stop-color of any other form fails. */
export const NON_HEX = /(?:fill|stroke|stop-color|color)\s*=\s*"(?!#[0-9a-f]{3,6}"|none"|url\(#[\w-]+\)"|currentColor")[^"]*"|rgba?\(|hsla?\(|oklch\(/i;
/** Hex colours in an SVG's text (#rgb expanded). */
export const hexes = (svg) => [...svg.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map(([, h]) => '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h).toLowerCase());
/** Constructs the icons must not use: styles, scripts, rasters, links, animation, text, filters. */
export const FORBIDDEN = /<style|style=|<script|<image|href=|<animate|<set\b|<text|<filter|<foreignObject|@import/i;

test('chroma: the measure flags the reference colours and passes the soft ones (known positive and negative)', () => {
  assert.ok(chroma('#fe1400') > CHROMA_MAX, 'reference red is over the ceiling');
  assert.ok(chroma('#000bfe') > CHROMA_MAX, 'reference blue is over the ceiling');
  assert.ok(chroma('#4a79e4') <= CHROMA_MAX + 1e-3, 'the soft family maximum is at the ceiling');
  assert.ok(chroma('#1a1d21') < 0.02, 'ink is near neutral');
  assert.ok(CHROMA_MAX > 0.15 && CHROMA_MAX < 0.2, `the derived ceiling is the soft z500a maximum: ${CHROMA_MAX}`);
  for (const bad of ['<circle fill="red"/>', '<path stroke="rgb(255,0,0)"/>', '<stop stop-color="hsl(0 100% 50%)"/>']) assert.match(bad, NON_HEX, bad);
  for (const ok of ['<circle fill="#74ade3"/>', '<g fill="none"/>', '<rect fill="url(#g)"/>']) assert.doesNotMatch(ok, NON_HEX, ok);
});

for (const f of ['icons/icon.svg', 'icons/favicon.svg']) {
  test(`${f}: plain SVG, no colour over chroma ${CHROMA_MAX}`, () => {
    const svg = read(f).toString('utf8');
    assert.match(svg, /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/, 'starts with <svg>');
    assert.doesNotMatch(svg, FORBIDDEN);
    assert.doesNotMatch(svg, NON_HEX, 'every colour is #hex');
    const cs = hexes(svg);
    assert.ok(cs.length > 0, 'has colours');
    for (const c of cs) assert.ok(chroma(c) <= CHROMA_MAX, `${c} chroma ${chroma(c).toFixed(3)} is over ${CHROMA_MAX}`);
  });
}

test('the plain-SVG rule rejects a style, an animation and a raster (known positive)', () => {
  for (const bad of ['<svg><style>x{}</style></svg>', '<svg><animate/></svg>', '<svg><image href="x.png"/></svg>']) assert.match(bad, FORBIDDEN);
});

test('every rasterised icon exists at its size', () => {
  for (const [out, [, size]] of Object.entries(ICON_SOURCES)) assert.deepEqual(pngSize(read('icons/' + out)), [size, size], out);
});

test('the manifest names icons that exist at their stated sizes, maskable included', () => {
  const m = JSON.parse(read('app-manifest.json'));
  assert.equal(m.start_url, './'); assert.equal(m.scope, './');
  assert.ok(m.name && m.short_name);
  for (const i of m.icons) {
    assert.ok(!/^(\/|[a-z]+:)/i.test(i.src), `${i.src} is relative`);
    const buf = read(i.src);
    if (i.type === 'image/png') assert.equal(pngSize(buf).join('x'), i.sizes, i.src);
  }
  assert.ok(m.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'), 'a 512 maskable icon');
  assert.ok(m.icons.some((i) => i.purpose === 'any' && i.sizes === '192x192'), 'a 192 icon');
});

test('index.html links the tab icon, the touch icon and the manifest, all relative and present', () => {
  const html = read('index.html').toString('utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const links = [...head.matchAll(/<link rel="(icon|apple-touch-icon|manifest)" href="([^"]+)"/g)].map(([, rel, href]) => ({ rel, href }));
  assert.deepEqual(links.map((l) => l.rel).sort(), ['apple-touch-icon', 'icon', 'icon', 'manifest']);
  for (const { href } of links) { assert.ok(!/^(\/|[a-z]+:)/i.test(href), `${href} is relative`); assert.ok(fs.existsSync(path.join(SITE, href)), href); }
});

test('no script repaints the tab icon: it is one fixed mark, like the home-screen icon', () => {
  const offenders = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (p.endsWith('.js') && /rel=["']?icon|rel = 'icon'|\.rel = ['"]icon/.test(fs.readFileSync(p, 'utf8'))) offenders.push(p); } };
  walk(path.join(SITE, 'js'));
  assert.deepEqual(offenders, []);
});

test('how.html carries the same tab and touch icons', () => {
  const head = read('how.html').toString('utf8').split('</head>')[0];
  for (const href of ['icons/favicon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png']) assert.ok(head.includes(`href="${href}"`), href);
});
