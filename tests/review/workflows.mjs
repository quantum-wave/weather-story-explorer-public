// Pins on the workflow files the QA gate depends on (W5-03), as pure functions of the file text so the tests can feed them a broken copy:
//   data.yml  runs `node tests/site/run.mjs --tier deploy --data out/data --reads-data` after Validate and before the publish, only when something was built,
//             with Node 24 and a pinned Playwright browser whose path is put in CHROME_BIN (the runner presets it to its own Google Chrome);
//   test.yml  sets CHROME_BIN the same way before it runs the suite, and runs the mutation gate in a guarded job.
// No YAML parser is available to the node tests, so these read the step headers ("- name:" / "- uses:") and the lines under them.

/** The steps of the first job (or of `job`): [{ head, text }] in order. */
export function stepsOf(text, job) {
  const lines = text.split('\n');
  let from = 0, to = lines.length;
  if (job) {
    from = lines.findIndex((l) => l === `  ${job}:`);
    if (from < 0) return [];
    to = lines.findIndex((l, i) => i > from && /^  [A-Za-z0-9_-]+:\s*$/.test(l));
    if (to < 0) to = lines.length;
  }
  const out = [];
  for (let i = from; i < to; i++) {
    const m = lines[i].match(/^      - (name|uses): (.*)$/);
    if (m) out.push({ head: m[2].trim().replace(/^"|"$/g, ''), start: i });
  }
  return out.map((s, k) => ({ ...s, text: lines.slice(s.start, k + 1 < out.length ? out[k + 1].start : to).join('\n') }));
}

/** The step that installs the pinned browser. tools/ci-install-browser.sh puts its path in CHROME_BIN for the later steps (scriptProblems). */
const installsBrowser = (s) => /^\s+(?:run: )?bash tools\/ci-install-browser\.sh "\$\{?PLAYWRIGHT_VERSION\}?"\s*$/m.test(s.text);

export function scriptProblems(text) {
  const p = [];
  if (!/^if \[ -n "\$\{GITHUB_ENV:-\}" \]; then echo "CHROME_BIN=\$shell" >> "\$GITHUB_ENV"; fi$/m.test(text)) p.push('the install script does not put the pinned browser in CHROME_BIN');
  if (!/playwright@\$v" install chromium-headless-shell/.test(text)) p.push('the install script does not install the version it is given');
  return p;
}

const BUILT = "if: steps.decide.outputs.build == 'true'";

export function dataProblems(text) {
  const p = [];
  const st = stepsOf(text, 'data');
  const idx = (re) => st.findIndex((s) => re.test(s.head));
  const validate = idx(/^Validate$/), publish = idx(/^Publish to the data branch$/), site = st.findIndex((s) => /node tests\/site\/run\.mjs --tier deploy --data out\/data --reads-data/.test(s.text));
  if (site < 0) return ['data.yml runs no `node tests/site/run.mjs --tier deploy --data out/data --reads-data` step'];
  if (!(validate >= 0 && validate < site)) p.push('the deploy-tier site tests do not run after Validate');
  if (!(publish >= 0 && site < publish)) p.push('the deploy-tier site tests do not run before the publish');
  if (!st[site].text.includes(BUILT)) p.push(`the site-test step lacks \`${BUILT}\` (an idle slot must skip it)`);
  const node = st.findIndex((s) => /^actions\/setup-node@/.test(s.head) && /node-version: "24"/.test(s.text));
  if (!(node >= 0 && node < site)) p.push('Node 24 is not set up before the site tests');
  const chrome = st.findIndex(installsBrowser);
  if (!(chrome >= 0 && chrome < site)) p.push('the pinned Playwright browser is not installed and put in CHROME_BIN before the site tests');
  for (const i of [node, chrome]) if (i >= 0 && !st[i].text.includes(BUILT)) p.push(`step "${st[i].head}" lacks \`${BUILT}\``);
  if (/playwright@(latest|\$\{|\s)/.test(text) || !/PLAYWRIGHT_VERSION: "\d+\.\d+\.\d+"/.test(text)) p.push('the Playwright version is not pinned');
  return p;
}

export function testYmlProblems(text) {
  const p = [];
  for (const job of ['suite', 'mutations']) {
    const st = stepsOf(text, job);
    if (!st.length) { p.push(`test.yml has no job ${job}`); continue; }
    const jobText = st.map((s) => s.text).join('\n');
    const runIdx = st.findIndex((s) => /bash tests\/run_all\.sh|node tests\/mutations\/run\.mjs/.test(s.text));
    const chrome = st.findIndex(installsBrowser);
    if (!(chrome >= 0 && runIdx > chrome)) p.push(`job ${job}: CHROME_BIN is not set to the pinned browser before the tests run`);
    const header = text.split('\n').slice(text.split('\n').findIndex((l) => l === `  ${job}:`), text.split('\n').findIndex((l) => l === `  ${job}:`) + 3).join('\n');
    if (!/if: github\.repository == 'quantum-wave\/weather-story-explorer-public'/.test(header)) p.push(`job ${job} lacks the repository guard`);
    if (job === 'mutations' && !/node tests\/mutations\/run\.mjs\s*$/m.test(jobText)) p.push('job mutations does not run the whole gate (node tests/mutations/run.mjs, no --only)');
  }
  return p;
}
