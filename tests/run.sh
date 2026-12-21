#!/bin/bash
# Runs one test suite against a throw-away local copy of the app (fresh embedded database each time).
#   bash tests/run.sh suite8        (or: all)
# Needs Python 3 with `requests` (pip install requests). Run from the project folder. Stops anything on port 3000.
# suite34, suite35, suite36, suite37, suite38, suite45, suite46 and suite47 are the email suites: each starts a pretend mail server (tests/smtpsink.py, tests/fakeresend.py) and starts the app with the settings it needs.
cd "$(dirname "$0")/.." || exit 1
run_one() {
  pkill -f "next dev" 2>/dev/null; sleep 1; rm -rf data
  local extra=() sinks=()
  case "$1" in
    suite34|suite37|suite38|suite45|suite46)
      extra=("SMTP_URL=smtp://127.0.0.1:2525" "MAIL_FROM=Eventora <events@eventora.test>" "MAIL_REPLY_TO=help@eventora.test" "CRON_SECRET=testcronsecret-0123456789" "MAIL_GAP_MS=0" "APP_URL=http://localhost:3000" "MAIL_TEST_TODAY=$(TZ=Asia/Kolkata date -d '+2 days' +%F)")
      sinks=("tests/smtpsink.py 2525") ;;
    suite35|suite47)
      extra=("RESEND_API_KEY=re_test_key_123" "RESEND_API_URL=http://127.0.0.1:2526" "MAIL_FROM=Eventora <events@eventora.test>" "CRON_SECRET=testcronsecret-0123456789" "MAIL_GAP_MS=0" "MAIL_BUDGET_MS=3000" "APP_URL=http://localhost:3000")
      sinks=("tests/fakeresend.py 2526") ;;
    suite36)
      extra=("SMTP_URL=smtp://127.0.0.1:2525" "MAIL_FROM=Eventora <env@eventora.test>" "MAIL_TEST_HOST=127.0.0.1:2525" "RESEND_API_URL=http://127.0.0.1:2526" "CRON_SECRET=testcronsecret-0123456789" "APP_URL=http://localhost:3000")
      sinks=("tests/smtpsink.py 2525" "tests/fakeresend.py 2526") ;;
  esac
  rm -f /tmp/smtpsink.auth /tmp/smtpsink.quota
  local sinkpids=()
  for sk in "${sinks[@]}"; do (python3 $sk > /tmp/sink.log 2>&1 &) ; sleep 1; sinkpids+=("$(pgrep -f "$sk" | head -1)"); done
  (env AUTH_SECRET=testsecretlongenoughtestsecretlongenough "${extra[@]}" nohup npx next dev -p 3000 > /tmp/eventora-test.log 2>&1 &)
  for i in $(seq 1 60); do curl -s -o /dev/null localhost:3000/login && break; sleep 1; done
  echo "== $1"; (cd tests && python3 "$1.py" 2>&1 | grep -E "FAIL|passed|PASSED|Traceback|Error" | tail -12)
  for sp in "${sinkpids[@]}"; do [ -n "$sp" ] && kill "$sp" 2>/dev/null; done
}
if [ "$1" = "all" ]; then for s in suite suite2 suite3 suite4 suite5 suite7 suite8 suite9 suite10 suite11 suite13 suite14 suite15 suite16 suite17 suite18 suite19 suite20 suite21 suite22 suite23 suite24 suite25 suite26 suite27 suite28 suite29 suite30 suite31 suite32 suite33 suite34 suite35 suite36 suite37 suite38 suite39 suite40 suite41 suite42 suite43 suite44 suite45 suite46 suite47 suite48 suite49 suite50 suite51 suite52 suite53 suite12; do run_one $s; done
else run_one "${1:-suite}"; fi
pkill -f "next dev" 2>/dev/null; rm -rf data
