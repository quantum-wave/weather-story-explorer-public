// The rules the mutation gate holds the whole tree to (W5-03; DESIGN-SPEC 14.2 TEST-13, W5-03 acceptance 2), on top of the runner's own
// (a `find` that does not occur exactly once fails; a killed mutant that survives fails; a check red on the unmutated code is an error):
//   - no mutant is a `known-survivor`: a check that cannot see a bug is fixed, never recorded;
//   - every package in packages.json has at least one mutant, and every mutant belongs to a package (so a mutant is not orphaned and a
//     package cannot be added without one).
//   - every package in REQUIRED_PACKAGES is listed, so deleting a package's key (and its mutants) from packages.json cannot make the package
//     drop out silently (the same closure REQUIRED_STOPS gives the tour's stops).
// packages.json maps a package id to the mutant ids that exercise it. Pure functions of data, so the gate's own tests can feed them.

/** Every package that has mutants. Deleting one from packages.json fails the gate until this list is changed on purpose; a new
 *  package is added here in the commit that gives it a mutant. */
export const REQUIRED_PACKAGES = [
  'W0-01', 'W1-01', 'W1-02', 'W2-01', 'W2-02', 'W2-03', 'W2-04', 'W2-05', 'W2-06', 'W2-07', 'W2-08', 'W2-09',
  'W3-01', 'W3-02', 'W3-03', 'W3-04', 'W3-05', 'W3-06', 'W3-07', 'W3-08', 'W3-09', 'W3-10', 'W3-11',
  'W4-01', 'W4-02', 'W4-03', 'W4-04', 'W4-05', 'W4-06', 'W4-07', 'W4-08', 'W4-09', 'W4-10', 'W5-01', 'W5-02', 'W5-03',
  'C1-01', 'C1-02', 'C1-04', 'C1-05', 'C2-01', 'C2-02', 'C2-03', 'C1-03',
  'N24-DATE', 'N24-ANIM', 'N24-ROTATE', 'N24-LOOK', 'N24-TABLE', 'N24-SEARCH',
];

/** Problems with the mutant set against the package map. `mutants`: loadMutants()'s list; `packages`: { pkg: [mutantId] };
 *  `required`: the packages that must be listed (REQUIRED_PACKAGES; a test passes its own). */
export function ruleProblems(mutants, packages, required = REQUIRED_PACKAGES) {
  const problems = [];
  for (const pkg of required) if (!Object.prototype.hasOwnProperty.call(packages || {}, pkg)) problems.push(`package ${pkg} is required but is not in tests/mutations/packages.json (a package cannot drop out of the mutation gate; remove it from REQUIRED_PACKAGES in tests/mutations/lib/rules.mjs on purpose)`);
  for (const pkg of Object.keys(packages || {})) if (!required.includes(pkg)) problems.push(`package ${pkg} is not in REQUIRED_PACKAGES (tests/mutations/lib/rules.mjs): add it there so it cannot be dropped later`);
  const ids = new Set(mutants.map((m) => m.id));
  for (const m of mutants) if (m.expect !== 'killed') problems.push(`mutant ${m.id} is ${m.expect}: no known-survivor is allowed in the tree; make a check kill it or delete the mutant (${m.note || 'no note'})`);
  const listed = new Set();
  for (const [pkg, list] of Object.entries(packages || {})) {
    if (!Array.isArray(list) || !list.length) { problems.push(`package ${pkg} has no mutant (every package needs at least one in tests/mutations/packages.json)`); continue; }
    for (const id of list) { listed.add(id); if (!ids.has(id)) problems.push(`package ${pkg} lists mutant ${id}, which is not in tests/mutations/`); }
  }
  for (const m of mutants) if (!listed.has(m.id)) problems.push(`mutant ${m.id} belongs to no package: list it under its package in tests/mutations/packages.json`);
  if (!Object.keys(packages || {}).length) problems.push('tests/mutations/packages.json lists no package');
  return problems;
}
