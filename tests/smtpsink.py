"""A tiny mail server for the email tests. It keeps every accepted message in /tmp/smtpsink.jsonl (one JSON object per line).
Behaviour is chosen by the recipient address:
  reject@...   refused at once (550, a permanent failure)
  flaky@...    refused the first time (451, "try again"), accepted afterwards
  slow@...     accepted after 1.5 seconds
And while the file /tmp/smtpsink.quota exists, every message is refused with a "daily sending quota exceeded" answer.
While the file /tmp/smtpsink.auth exists the server asks for a login: its content is "user:password" (only that login is accepted), or the word
"msblock" (every login is refused the way Microsoft 365 does when basic authentication is off) or "gblock" (refused the way Gmail does without an app password).
Each saved message records the login that was used ("auth").
Run:  python3 tests/smtpsink.py 2525
"""
import json, os, socketserver, sys, threading, time

LOG = '/tmp/smtpsink.jsonl'
QUOTA = '/tmp/smtpsink.quota'
AUTHF = '/tmp/smtpsink.auth'
import base64
seen_flaky = set()
lock = threading.Lock()

class H(socketserver.StreamRequestHandler):
    def send(self, s): self.wfile.write((s + '\r\n').encode()); self.wfile.flush()
    def handle(self):
        self.send('220 sink ESMTP')
        mail_from, rcpts = '', []
        authed = None
        while True:
            line = self.rfile.readline()
            if not line: return
            cmd = line.decode('utf-8', 'replace').strip(); up = cmd.upper()
            need = open(AUTHF).read().strip() if os.path.exists(AUTHF) else ''
            if up.startswith(('EHLO', 'HELO')):
                if need: self.send('250-sink'); self.send('250 AUTH PLAIN LOGIN')
                else: self.send('250 sink')
            elif up.startswith('AUTH') and need:
                parts = cmd.split()
                if parts[1].upper() == 'PLAIN':
                    raw = base64.b64decode(parts[2] if len(parts) > 2 else (self.send('334 ') or self.rfile.readline().strip())).split(b'\0')
                    user, pw = raw[1].decode(), raw[2].decode()
                else:
                    self.send('334 VXNlcm5hbWU6'); user = base64.b64decode(self.rfile.readline().strip()).decode()
                    self.send('334 UGFzc3dvcmQ6'); pw = base64.b64decode(self.rfile.readline().strip()).decode()
                if need == 'msblock': self.send('535 5.7.139 Authentication unsuccessful, basic authentication is disabled.')
                elif need == 'gblock': self.send('535 5.7.8 Username and Password not accepted. For more information, go to https://support.google.com/mail/?p=BadCredentials')
                elif need == user + ':' + pw: authed = user; self.send('235 2.7.0 Authentication successful')
                else: self.send('535 5.7.8 Authentication credentials invalid')
            elif need and not authed and up.startswith(('MAIL FROM', 'RCPT TO', 'DATA')): self.send('530 5.7.0 Authentication required')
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
                    with open(LOG, 'a') as f: f.write(json.dumps({'from': mail_from, 'to': rcpts, 'raw': raw, 'auth': authed}) + '\n')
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
