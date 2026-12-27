// W5-03 acceptance 3: data.yml runs the deploy-tier site checks on out/data before publishing; and the browser jobs set CHROME_BIN. A broken
// copy of each file fails the pins (known-positives). node --test tests/review/workflows.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataProblems, scriptProblems, testYmlProblems, stepsOf } from './workflows.mjs';

const wf = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows');
const data = fs.readFileSync(path.join(wf, 'data.yml'), 'utf8'), testYml = fs.readFileSync(path.join(wf, 'test.yml'), 'utf8');
const script = fs.readFileSync(path.join(wf, '..', '..', 'tools', 'ci-install-browser.sh'), 'utf8');
const INSTALL = /bash tools\/ci-install-browser\.sh/;

test('data.yml: the deploy-tier site tests run on out/data after Validate and before the publish', () => assert.deepEqual(dataProblems(data), []));
test('data.yml: the site tests sit between Validate and the publish in the step order', () => {
  const heads = stepsOf(data, 'data').map((s) => s.head);
  assert.ok(heads.indexOf('Validate') < heads.indexOf('Site tests on the built data (deploy tier)') && heads.indexOf('Site tests on the built data (deploy tier)') < heads.indexOf('Publish to the data branch'));
});
test('known-positive: the site-test step removed fails the pin', () => {
  const broken = data.replace(/node tests\/site\/run\.mjs --tier deploy --data out\/data --reads-data/g, 'echo skipped');
  assert.match(dataProblems(broken).join(), /runs no `node tests\/site\/run\.mjs --tier deploy --data out\/data --reads-data` step/);
});
test('known-positive: the tests moved after the publish fail the pin', () => {
  const i = data.indexOf('      - name: Site tests on the built data'), j = data.indexOf('      - name: Publish to the data branch');
  const moved = data.slice(0, i) + data.slice(j) + '\n' + data.slice(i, j);
  assert.match(dataProblems(moved).join(), /before the publish/);
});
test('known-positive: the step without its idle-slot guard fails the pin', () => {
  const broken = data.replace(/(- name: Site tests on the built data \(deploy tier\)\n)        if: steps\.decide\.outputs\.build == 'true'\n/, '$1');
  assert.match(dataProblems(broken).join(), /lacks `if: steps\.decide\.outputs\.build == 'true'`/);
});
test('the install script puts the pinned browser in CHROME_BIN', () => assert.deepEqual(scriptProblems(script), []));
test('known-positive: no browser install, or no CHROME_BIN export in the script, fails the pin', () => {
  assert.match(dataProblems(data.replace(INSTALL, 'true')).join(), /CHROME_BIN/);
  assert.match(scriptProblems(script.replace('echo "CHROME_BIN=$shell"', 'echo "X=$shell"')).join(), /CHROME_BIN/);
});
test('known-positive: an unpinned Playwright fails the pin', () => {
  assert.match(dataProblems(data.replace(/PLAYWRIGHT_VERSION: "1\.64\.1"/, 'PLAYWRIGHT_VERSION: "latest"')).join(), /not pinned/);
});
test('test.yml: the suite and the mutation job set CHROME_BIN before they run, carry the guard, and the mutation job runs the whole gate', () => assert.deepEqual(testYmlProblems(testYml), []));
test('known-positive: the suite without the browser install fails the pin', () => {
  assert.match(testYmlProblems(testYml.replace(INSTALL, 'true')).join(), /job suite: CHROME_BIN/);
});
test('known-positive: a mutation job limited with --only fails the pin', () => {
  assert.match(testYmlProblems(testYml.replace('run: node tests/mutations/run.mjs', 'run: node tests/mutations/run.mjs --only audit-1')).join(), /does not run the whole gate/);
});
test('known-positive: an unguarded job fails the pin', () => {
  assert.match(testYmlProblems(testYml.replace(/  mutations:\n    if: [^\n]*\n/, '  mutations:\n')).join(), /job mutations lacks the repository guard/);
});
