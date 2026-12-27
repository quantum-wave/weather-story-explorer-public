// W5-01: the polish fixes that are logic, not pixels. Night mutes the rain trace band, the inch legend speaks inches,
// in both colour families.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES, legendSpec } from '../../../site/js/render/palette.js';

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('Night mutes the rain trace band in both colour families: well below the bright Paper beige, still 3:1 on both Night grounds', () => {
  for (const colors of ['reference', 'soft']) {
    const { paper, night } = PALETTES.tp6.tables[colors];
    assert.ok(lum(night[0]) < lum(paper[0]) * 0.6, `${colors}: night trace ${night[0]} must be much dimmer than ${paper[0]}`);
    for (const g of ['#12161B', '#1C2127']) assert.ok(contrast(night[0], g) >= 3, `${colors}: ${night[0]} on ${g}`);
    assert.ok(lum(night[1]) > lum(night[0]), `${colors}: the next band (light rain) still reads stronger than the trace`);
  }
});

test('the rain legend footnote follows the unit, in both colour families', () => {
  for (const colors of ['reference', 'soft']) {
    assert.match(legendSpec('tp6', 'paper', null, null, 'metric', colors).footer, /0\.1 mm/);
    const us = legendSpec('tp6', 'paper', null, null, 'us', colors);
    assert.match(us.footer, /0\.004 in/); assert.doesNotMatch(us.footer, /mm/);
  }
  assert.match(legendSpec('tp6', 'paper', null, null, 'us', 'soft').footer, /softened/);
});
