// The mutation gate's tree-wide rules (W5-03): a known-survivor, a package with no mutant and an orphan mutant each fail it.
// node --test tests/mutations/lib/rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ruleProblems as rules, REQUIRED_PACKAGES } from './rules.mjs';
import { loadMutants, checkCommand } from './mutate.mjs';

// the pure cases name their own required packages (every key they give); the real-tree test below uses REQUIRED_PACKAGES
const ruleProblems = (mutants, packages, required = Object.keys(packages)) => rules(mutants, packages, required);
const m = (id, o = {}) => ({ id, expect: 'killed', note: 'n', ...o });
test('every mutant killed, every package with a mutant, nothing orphaned: no problem', () => {
  assert.deepEqual(ruleProblems([m('a'), m('b')], { P1: ['a'], P2: ['b'] }), []);
});
test('a known-survivor fails the rules', () => {
  const p = ruleProblems([m('a', { expect: 'known-survivor' })], { P1: ['a'] });
  assert.equal(p.length, 1); assert.match(p[0], /no known-survivor is allowed/);
});
test('a package with no mutant fails the rules, naming the package', () => {
  const p = ruleProblems([m('a')], { P1: ['a'], P2: [] });
  assert.equal(p.length, 1); assert.match(p[0], /package P2 has no mutant/);
});
test('a package that lists a mutant that is not in the tree fails', () => {
  assert.match(ruleProblems([m('a')], { P1: ['a', 'gone'] }).join(), /lists mutant gone/);
});
test('a mutant that belongs to no package fails', () => {
  assert.match(ruleProblems([m('a'), m('orphan')], { P1: ['a'] }).join(), /mutant orphan belongs to no package/);
});
test('an empty package map fails', () => assert.match(ruleProblems([m('a')], {}).join(), /lists no package/));
test('a package deleted from the map (with its mutant) fails, because the required list still names it', () => {
  // the map before: P1 and P2, each with a mutant. After: P2's key and its mutant file are gone, nothing else changed.
  const p = ruleProblems([m('a')], { P1: ['a'] }, ['P1', 'P2']);
  assert.equal(p.length, 1); assert.match(p[0], /package P2 is required but is not in tests\/mutations\/packages.json/);
});
test('a package that is not on the required list fails, so a new package cannot skip the list', () => {
  assert.match(ruleProblems([m('a'), m('b')], { P1: ['a'], P2: ['b'] }, ['P1']).join(), /package P2 is not in REQUIRED_PACKAGES/);
});
test('REQUIRED_PACKAGES has no duplicates and covers W0-01 to W4-10 and W5-03', () => {
  assert.equal(new Set(REQUIRED_PACKAGES).size, REQUIRED_PACKAGES.length);
  for (const id of ['W0-01', 'W1-01', 'W2-01', 'W3-01', 'W4-01', 'W4-10', 'W5-03']) assert.ok(REQUIRED_PACKAGES.includes(id), id);
});
test('the real map, with one package key removed, fails the rules (a package cannot drop out silently)', () => {
  const packages = JSON.parse(fs.readFileSync(path.join(dir, 'packages.json'), 'utf8'));
  const { mutants } = loadMutants(dir);
  const { 'W4-03': _gone, ...without } = packages;
  assert.match(rules(mutants.filter((x) => !(packages['W4-03'] || []).includes(x.id) || (Object.values(without).flat()).includes(x.id)), without).join(), /package W4-03 is required/);
});

// the real tree, held to the same rules
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
test('the mutants in the tree: none is a known-survivor, every package has one, none is orphaned', () => {
  const { mutants, problems } = loadMutants(dir);
  assert.deepEqual(problems, []);
  const packages = JSON.parse(fs.readFileSync(path.join(dir, 'packages.json'), 'utf8'));
  assert.deepEqual(rules(mutants, packages), []);
});
test('check kinds: S-, unit: and py: are understood, anything else is not', () => {
  const root = path.join(dir, '..', '..');
  assert.equal(checkCommand('S-HOME', root).kind, 'site');
  assert.equal(checkCommand('unit:wp16.state.test.mjs', root).kind, 'unit');
  assert.equal(checkCommand('py:tests/pipeline/test_gate.py', root).kind, 'py');
  assert.equal(checkCommand('py:tests/pipeline/nope.py', root).kind, 'missing');
  assert.equal(checkCommand('nonsense', root), null);
});
test('every mutant still finds its line exactly once, so a moved line shows here and not only in the slow gate', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'), bad = [];
  for (const x of loadMutants(dir).mutants) {
    const n = fs.readFileSync(path.join(root, x.file), 'utf8').split(x.find).length - 1;
    if (n !== 1) bad.push(`${x.id}: ${n} times in ${x.file}`);
  }
  assert.deepEqual(bad, []);
});
