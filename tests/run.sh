#!/bin/bash
# Runs one test suite against a throw-away local copy of the app (fresh embedded database each time).
#   bash tests/run.sh suite8        (or: all)
# Needs Python 3 with `requests` (pip install requests). Run from the project folder. Stops anything on port 3000.
# suite34 and suite35 are the email suites: each starts a pretend mail server (tests/smtpsink.py, tests/fakeresend.py) and starts the app with the settings it needs.
cd "$(dirname "$0")/.." || exit 1
run_one() {
  pkill -f "next dev" 2>/dev/null; sleep 1; rm -rf data
  local extra=() sink=""
  case "$1" in
    suite34)
      extra=("SMTP_URL=smtp://127.0.0.1:2525" "MAIL_FROM=Eventora <events@eventora.test>" "MAIL_REPLY_TO=help@eventora.test" "CRON_SECRET=testcronsecret-0123456789" "MAIL_GAP_MS=0" "APP_URL=http://localhost:3000" "MAIL_TEST_TODAY=$(TZ=Asia/Kolkata date -d '+2 days' +%F)")
      sink="tests/smtpsink.py 2525" ;;
    suite35)
      extra=("RESEND_API_KEY=re_test_key_123" "RESEND_API_URL=http://127.0.0.1:2526" "MAIL_FROM=Eventora <events@eventora.test>" "CRON_SECRET=testcronsecret-0123456789" "MAIL_GAP_MS=0" "MAIL_BUDGET_MS=3000" "APP_URL=http://localhost:3000")
      sink="tests/fakeresend.py 2526" ;;
  esac
  local sinkpid=""
  if [ -n "$sink" ]; then (python3 $sink > /tmp/sink.log 2>&1 &) ; sleep 1; sinkpid=$(pgrep -f "$sink" | head -1); fi
  (env AUTH_SECRET=testsecretlongenoughtestsecretlongenough "${extra[@]}" nohup npx next dev -p 3000 > /tmp/eventora-test.log 2>&1 &)
  for i in $(seq 1 60); do curl -s -o /dev/null localhost:3000/login && break; sleep 1; done
  echo "== $1"; (cd tests && python3 "$1.py" 2>&1 | grep -E "FAIL|passed|PASSED|Traceback|Error" | tail -12)
  if [ -n "$sinkpid" ]; then kill "$sinkpid" 2>/dev/null; fi
}
if [ "$1" = "all" ]; then for s in suite suite2 suite3 suite4 suite5 suite7 suite8 suite9 suite10 suite11 suite13 suite14 suite15 suite16 suite17 suite18 suite19 suite20 suite21 suite22 suite23 suite24 suite25 suite26 suite27 suite28 suite29 suite30 suite31 suite32 suite33 suite34 suite35 suite12; do run_one $s; done
else run_one "${1:-suite}"; fi
pkill -f "next dev" 2>/dev/null; rm -rf data
