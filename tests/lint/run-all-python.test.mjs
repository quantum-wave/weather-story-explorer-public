// P11: tests/run_all.sh picks one Python (WSE_PYTHON, else .venv/bin/python, else python3) and hands it to every step that runs
// Python, the site's fixture-regeneration unit test included (tests/site/unit/wp10.fixtures.test.mjs reads WSE_PYTHON). Runs the
// script's own selection block with WSE_PYTHON unset and with it set.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const src = fs.readFileSync(path.join(root, 'tests/run_all.sh'), 'utf8');

function block() {
  const from = src.indexOf('PY="${WSE_PYTHON:-}"');
  const to = src.indexOf('export WSE_PYTHON="$PY"');
  assert.ok(from >= 0, 'run_all.sh starts from WSE_PYTHON');
  assert.ok(to > from, 'run_all.sh exports the Python it picked as WSE_PYTHON');
  return src.slice(from, to + 'export WSE_PYTHON="$PY"'.length);
}
const run = (env) => execFileSync('bash', ['-c', `${block()}\nnode -e 'process.stdout.write(process.env.WSE_PYTHON || "")'`], { cwd: root, env, encoding: 'utf8' });

test('with WSE_PYTHON unset, the child steps see the interpreter run_all.sh picked, as an absolute path or python3', () => {
  const env = { ...process.env }; delete env.WSE_PYTHON;
  const got = run(env);
  const venv = path.join(root, '.venv/bin/python');
  assert.equal(got, fs.existsSync(venv) ? venv : 'python3');
});

test('a WSE_PYTHON already set is passed through unchanged', () => {
  assert.equal(run({ ...process.env, WSE_PYTHON: '/opt/some/python' }), '/opt/some/python');
});
