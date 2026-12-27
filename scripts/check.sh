#!/bin/bash
# All checks. Fails if one fails. Usage: TEST_DATABASE_URL=postgresql+psycopg://…@127.0.0.1:…/… scripts/check.sh [quick]
# `quick` leaves out the server tests and the browser tests. The database must be a throwaway on this computer: tests write to it.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
bad=0; out=$(mktemp -d)
step() { local n=$1; shift; if "$@" > "$out/$n" 2>&1; then echo "ok    $n"; else echo "FAIL  $n (see $out/$n)"; tail -15 "$out/$n"; bad=1; fi; }
in_dir() { (cd "$1" && shift && "$@"); }
step ruff in_dir backend .venv/bin/ruff check .
step types in_dir frontend npm run -s typecheck
step eslint in_dir frontend npm run -s lint
step vitest in_dir frontend npm -s test
[ "$1" = quick ] && exit $bad
case "$TEST_DATABASE_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "FAIL  TEST_DATABASE_URL must be a throwaway database on this computer"; exit 1;; esac
step pytest env DATABASE_URL="$TEST_DATABASE_URL" bash -c 'cd backend && .venv/bin/alembic upgrade head && .venv/bin/python -m pytest -q'
step build in_dir frontend npm run -s build
# the browser tests fake the API; the two live specs need a login and the live database, so they are not part of this
(cd frontend && exec node node_modules/next/dist/bin/next start -p 3100 > "$out/server" 2>&1) & server=$!
trap 'kill $server 2>/dev/null' EXIT
for _ in $(seq 40); do curl -sf -o /dev/null http://localhost:3100/signin && break; sleep .5; done
step browser env E2E_BASE_URL=http://localhost:3100 bash -c 'cd frontend && npx playwright test $(ls e2e/*.spec.ts | grep -vE "/live(-erp)?\.spec" | xargs -n1 basename)'
exit $bad
