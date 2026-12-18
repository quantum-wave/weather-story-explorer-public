// C2-02: the 'brief' token of the deep-link grammar. Pure: no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HASH_RE, isReservedHash } from '../../../site/js/contract.js';
import { buildHash, parseHash } from '../../../site/js/share/hashgrammar.js';

const GOLDEN = ['#np-zj-2026112212-sf', '#wm-z-2026112212-sf', '#nh-0-2026112200', '#gl-c-2026112206-c123456', '#np-t-2026112212', '#np-zj-2026112212-sf-debug'];

test('round trip with and without brief, over every view, lens and place form', () => {
  for (const view of ['np', 'nh', 'gl', 'wm']) for (const lens of ['z', 'j', 's', 'a', 'r', 'c']) for (const place of [null, 'sf', 'c5391959', 'c123456789']) for (const brief of [false, true]) {
    const h = buildHash({ view, lens, jetline: lens !== 'j', validTime: '2026112212', place, brief });
    assert.match(h.slice(1), HASH_RE);
    assert.ok(!isReservedHash(h.slice(1)));
    assert.ok(h.length - 1 <= 64, `${h} is within 64 characters`);
    assert.equal(h.endsWith('-brief'), brief, h);
    const p = parseHash(h);
    assert.equal(p.view, view); assert.equal(p.lens, lens); assert.equal(p.place, place); assert.equal(p.validTime, '2026112212');
    if (brief) assert.equal(p.brief, true); else assert.ok(!('brief' in p), `${h}: no brief key on a plain link`);
  }
});

test('the example in the brief parses: #np-z-2026112212-c5391959-brief', () => {
  const p = parseHash('#np-z-2026112212-c5391959-brief');
  assert.deepEqual({ view: p.view, lens: p.lens, place: p.place, brief: p.brief }, { view: 'np', lens: 'z', place: 'c5391959', brief: true });
  assert.equal(parseHash('#np-z-2026112212-c5391959-brief-debug').brief, true, 'the debug readout may still ride along');
});

test('every existing golden hash parses exactly as before (no brief key)', () => {
  for (const h of GOLDEN) {
    const p = parseHash(h);
    assert.ok(p, h);
    assert.ok(!('brief' in p), h);
  }
});

test('brief is only a final token: in any other position, or doubled, the hash is not ours', () => {
  assert.equal(parseHash('#np-brief-2026112212-sf'), null);
  assert.equal(parseHash('#np-z-brief-sf'), null);
  assert.equal(parseHash('#np-z-2026112212-brief-sf'), null);
  assert.equal(parseHash('#np-z-2026112212-sf-brief-brief'), null);
});
