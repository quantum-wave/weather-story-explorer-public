// The coverage probe credits only what is on screen (W5-03 review round 1): a card, a note or a toast that the page holds below the fold,
// inside a clipped box or off the viewport is not a state the tour showed. Each known-positive here builds a small page, reads PROBE
// and checks the tags. A real browser (CHROME_BIN or Playwright's cache, tests/site/lib/chrome.mjs): node --test tests/visual/lib/probe.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from '../../site/lib/cdp.mjs';
import { PROBE } from './coverage.mjs';

const CSS = 'body{margin:0;font:16px/20px system-ui}#sec-week{display:block}.strip-frame{height:120px}.daytable{display:block;width:900px;height:120px}';
const card = (extra = '') => `<section id=sec-week><h2 class=sec-title>Your next 15 days</h2><div class=strip-frame><div class=daytable></div></div>${extra}</section>`;
const page = (body, css = '') => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><meta charset=utf-8><style>${CSS}${css}</style><div id=app>${body}</div>`);

async function tagsOf(url) {
  const b = await Browser.launch({ baseUrl: 'http://127.0.0.1:1/' });
  try {
    const p = await b.newPage();
    try { await p.setViewport(390, 844, 1); await p.goto(url); return await p.eval(PROBE); } finally { await p.close(); }
  } finally { await b.close(); }
}
const has = (t, k) => t.includes(k);

test('a card on screen with its end-cell note is credited live, range15 and end-cell', async () => {
  const t = await tagsOf(page(card('<p class="card-note end-cell">Later days are not in this run.</p>')));
  for (const k of ['card:live', 'card:range15', 'card:end-cell']) assert.ok(has(t, k), `${k} in ${t}`);
});
test('a card without the note is not credited an end-cell', async () => {
  const t = await tagsOf(page(card()));
  assert.ok(has(t, 'card:live') && has(t, 'card:range15'));
  assert.ok(!has(t, 'card:end-cell'), `an end-cell was credited without its note: ${t}`);
});
test('a card below the fold of the viewport is credited nothing', async () => {
  const t = await tagsOf(page(`<div style="height:2000px"></div>${card('<p class="card-note end-cell">x</p>')}`));
  assert.deepEqual(t.filter((k) => k.startsWith('card:')), [], String(t));
});
test('a card inside a box that clips it (a scrolled-out panel) is credited nothing', async () => {
  const t = await tagsOf(page(`<div style="height:300px;overflow:hidden"><div style="height:500px"></div>${card('<p class="card-note end-cell">x</p>')}</div>`));
  assert.deepEqual(t.filter((k) => k.startsWith('card:')), [], String(t));
});
test('a card translated below the viewport (a sheet at its peek) is credited nothing', async () => {
  const t = await tagsOf(page(`<div style="transform:translateY(900px)">${card('<p class="card-note end-cell">x</p>')}</div>`));
  assert.deepEqual(t.filter((k) => k.startsWith('card:')), [], String(t));
});
test('a note held below the fold is not credited while the day table above it is', async () => {
  const off = await tagsOf(page(card(`<div style="height:1500px"></div><p class="card-note">Rain isn't in this run.</p><p>No clear signal</p>`)));
  assert.ok(has(off, 'card:live'));
  assert.ok(!has(off, 'card:rain-missing') && !has(off, 'card:no-clear-signal'), String(off));
  const on = await tagsOf(page(card(`<p class="card-note">Rain isn't in this run.</p><p>No clear signal</p>`)));
  assert.ok(has(on, 'card:rain-missing') && has(on, 'card:no-clear-signal'), String(on));
});
test('a toast and a trip card off screen are not credited, on screen they are', async () => {
  const off = await tagsOf(page(`<div style="height:2000px"></div><div class=wse-toast>Saved</div><div id=sec-trips><div data-state=detail>Trip</div></div>`));
  assert.ok(!has(off, 'toast:shown') && !has(off, 'trip:detail'), String(off));
  const on = await tagsOf(page(`<div class=wse-toast>Saved</div><div id=sec-trips><div data-state=detail>Trip</div></div>`));
  assert.ok(has(on, 'toast:shown') && has(on, 'trip:detail'), String(on));
});
test("the strip's 'more days' control is not the end-cell note", async () => {
  const t = await tagsOf(page(card('<button class="strip-end">More days</button>')));
  assert.ok(has(t, 'card:live') && !has(t, 'card:end-cell'), String(t));
});
test('a tip, a panel, a menu, a guide or a reading that is transparent, unplaced or off screen is not credited', async () => {
  const all = (css) => tagsOf(page('<div id=coach-hint>Tip</div><div id=layers-panel>Layers</div><div id=display-menu>Display</div><div class=gd-pop>Guide</div><div id=readout>Reading</div>', css));
  const TAGS = ['coach:hint', 'menu:layers', 'menu:display', 'guide:open', 'readout:open'], got = (t) => TAGS.filter((k) => has(t, k));
  const Q = '#coach-hint,#layers-panel,#display-menu,.gd-pop,#readout';
  assert.deepEqual(got(await all('')), TAGS);
  for (const css of ['visibility:hidden', 'opacity:0', 'position:relative;top:3000px']) assert.deepEqual(got(await all(`${Q}{${css}}`)), [], css);
});
