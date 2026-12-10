"""A tiny mail server for the email tests. It keeps every accepted message in /tmp/smtpsink.jsonl (one JSON object per line).
Behaviour is chosen by the recipient address:
  reject@...   refused at once (550, a permanent failure)
  flaky@...    refused the first time (451, "try again"), accepted afterwards
  slow@...     accepted after 1.5 seconds
And while the file /tmp/smtpsink.quota exists, every message is refused with a "daily sending quota exceeded" answer.
Run:  python3 tests/smtpsink.py 2525
"""
import json, os, socketserver, sys, threading, time

LOG = '/tmp/smtpsink.jsonl'
QUOTA = '/tmp/smtpsink.quota'
seen_flaky = set()
lock = threading.Lock()

class H(socketserver.StreamRequestHandler):
    def send(self, s): self.wfile.write((s + '\r\n').encode()); self.wfile.flush()
    def handle(self):
        self.send('220 sink ESMTP')
        mail_from, rcpts = '', []
        while True:
            line = self.rfile.readline()
            if not line: return
            cmd = line.decode('utf-8', 'replace').strip(); up = cmd.upper()
            if up.startswith(('EHLO', 'HELO')): self.send('250 sink')
            elif up.startswith('MAIL FROM'): mail_from, rcpts = cmd[10:].strip(), []; self.send('250 ok')
            elif up.startswith('RCPT TO'):
                to = cmd[8:].strip().strip('<>').lower()
                if os.path.exists(QUOTA): self.send('550 5.4.5 Daily user sending quota exceeded'); continue
                if to.startswith('reject'): self.send('550 5.1.1 Mailbox unavailable'); continue
                rcpts.append(to); self.send('250 ok')
            elif up == 'DATA':
                if not rcpts: self.send('554 no valid recipients'); continue
                self.send('354 go')
                data = []
                while True:
                    l = self.rfile.readline()
                    if not l or l in (b'.\r\n', b'.\n'): break
                    data.append(l.decode('utf-8', 'replace').rstrip('\r\n'))
                to = rcpts[0]
                if to.startswith('slow'): time.sleep(1.5)
                if to.startswith('flaky'):
                    with lock:
                        first = to not in seen_flaky; seen_flaky.add(to)
                    if first: self.send('451 4.3.0 Temporary problem, try again later'); continue
                raw = '\n'.join(data)
                with lock:
                    with open(LOG, 'a') as f: f.write(json.dumps({'from': mail_from, 'to': rcpts, 'raw': raw}) + '\n')
                self.send('250 queued')
            elif up == 'RSET': mail_from, rcpts = '', []; self.send('250 ok')
            elif up == 'NOOP': self.send('250 ok')
            elif up == 'QUIT': self.send('221 bye'); return
            else: self.send('502 not implemented')

class S(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

if __name__ == '__main__':
    open(LOG, 'w').close()
    with S(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 2525), H) as s: s.serve_forever()
