#!/bin/bash
# Runs one test suite against a throw-away local copy of the app (fresh embedded database each time).
#   bash tests/run.sh suite8        (or: all)
# Needs Python 3 with `requests` (pip install requests). Run from the project folder. Stops anything on port 3000.
cd "$(dirname "$0")/.." || exit 1
run_one() {
  pkill -f "next dev" 2>/dev/null; sleep 1; rm -rf data
  (AUTH_SECRET=testsecretlongenoughtestsecretlongenough nohup npx next dev -p 3000 > /tmp/eventora-test.log 2>&1 &)
  for i in $(seq 1 60); do curl -s -o /dev/null localhost:3000/login && break; sleep 1; done
  echo "== $1"; (cd tests && python3 "$1.py" 2>&1 | grep -E "FAIL|passed|PASSED|Traceback|Error" | tail -12)
}
if [ "$1" = "all" ]; then for s in suite suite2 suite3 suite4 suite5 suite7 suite8 suite9 suite10 suite11 suite13 suite14 suite15 suite16 suite17 suite18 suite19 suite20 suite21 suite22 suite23 suite24 suite25 suite26 suite27 suite28 suite29 suite30 suite31 suite32 suite33 suite12; do run_one $s; done
else run_one "${1:-suite}"; fi
pkill -f "next dev" 2>/dev/null; rm -rf data
