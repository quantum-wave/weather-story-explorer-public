#!/usr/bin/env bash
# Cross-component entry: lints, pipeline tests, site tests (synthetic fixture, then a live-like copy), script tests, the
# input self-test. Usage: tests/run_all.sh [--data <dir>] [--tier deploy|full|network[,...]]   (flags go to the site tests)
# Output goes under $WSE_ARTIFACTS (default out/test-artifacts, git-ignored), never /tmp. The browser is found by
# tests/site/lib/chrome.mjs (CHROME_BIN, else Playwright's cache); no installed Google Chrome is ever used.
# A fresh clone first runs: python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
set -u
cd "$(dirname "$0")/.."
export WSE_ARTIFACTS="${WSE_ARTIFACTS:-$PWD/out/test-artifacts}"
mkdir -p "$WSE_ARTIFACTS" || exit 1
PY="${WSE_PYTHON:-}"
if [ -z "$PY" ]; then
  if [ -x .venv/bin/python ]; then PY="$PWD/.venv/bin/python"
  else PY=python3; fi
fi
# every step that runs Python uses the same interpreter: the site's fixture-regeneration unit test and the mutation gate's
# py: checks read WSE_PYTHON
export WSE_PYTHON="$PY"
# site/data/ is built locally and git-ignored: in a clean clone or CI it is absent. Say so and skip its checks explicitly.
if [ ! -f site/data/manifest.json ] && [ -z "${WSE_SKIP_SITE_DATA:-}" ]; then
  echo "note: site/data/manifest.json is not built here; checks that read it are skipped explicitly (WSE_SKIP_SITE_DATA=1)"
  export WSE_SKIP_SITE_DATA=1
fi
rc=0
echo "== lint =="; node tests/lint/hygiene.mjs || rc=1; node --test tests/lint/*.test.mjs || rc=1
echo "== pipeline =="; "$PY" -I -m pytest tests/pipeline -q || rc=1
echo "== site =="; node tests/site/run.mjs "$@" || rc=1
# The Pages deploy runs the site tests on the live data (sample:false, no cases). Run every check on a live-like
# copy of the fixture too, so a check that only passes on sample data cannot regress. Skipped when --data is given.
case " $* " in
  *" --data "*) ;;
  *)
    LL="$WSE_ARTIFACTS/livelike/data"
    node tests/site/lib/livelike.mjs "$LL" >/dev/null || rc=1
    # --only ignores tiers, so leave the network-tier checks out of the list here (they run nightly: --tier network)
    ids="$(grep -L "^export const tier = 'network'" tests/site/checks/*.mjs | xargs -n1 basename | sed 's/\.mjs$//' | paste -sd, -)"
    echo "== site (live-like data) =="; node tests/site/run.mjs --data "$LL" --only "$ids" || rc=1
    rm -rf "$WSE_ARTIFACTS/livelike" ;;
esac
if [ -f tests/scripts/bootstrap.test.sh ]; then echo "== scripts =="; bash tests/scripts/bootstrap.test.sh || rc=1; fi
echo "== input self-test =="; node tests/site/lib/input.selftest.mjs || rc=1
# W1-01 and W5-03: the tour runner, layout assertions, completeness gate, mutation runner and review page prove they can fail (self-tests
# and unit tests), then the tour runs: every stop is gated, every required state must be seen at both sizes (tests/visual/lib/coverage.mjs),
# and the morning review page is built from it. The mutation gate itself (minutes: it re-runs browser checks per mutant) runs in CI beside
# the suite (test.yml, job mutations) and here on request: WSE_MUTATIONS=1 bash tests/run_all.sh, or node tests/mutations/run.mjs
echo "== visual and mutation self-tests =="; node tests/visual/lib/selftest.mjs || rc=1; node tests/mutations/run.mjs --selftest || rc=1
echo "== gate and review unit tests =="; node --test tests/visual/lib/*.test.mjs tests/mutations/lib/*.test.mjs tests/review/*.test.mjs || rc=1
# the frame, long-task and memory budgets are measured in a throttled browser (about 3 minutes, and only a quiet machine gives numbers worth
# judging), so the measurement runs on request: WSE_PERF=1 bash tests/run_all.sh, or node tests/perf/run.mjs. Its own tests run every time.
echo "== performance gate unit tests =="; node --test tests/perf/*.test.mjs || rc=1
if [ -n "${WSE_PERF:-}" ]; then echo "== performance gate =="; node tests/perf/run.mjs || rc=1; fi
echo "== visual tour =="; node tests/visual/run.mjs || rc=1
echo "== review page =="; node tests/review/build.mjs --tour "$WSE_ARTIFACTS/visual" --out "$WSE_ARTIFACTS/review" || rc=1
if [ -n "${WSE_MUTATIONS:-}" ]; then echo "== mutation gate =="; node tests/mutations/run.mjs || rc=1; fi
[ $rc -eq 0 ] && echo "ALL: passed" || echo "ALL: FAILED"
exit $rc
