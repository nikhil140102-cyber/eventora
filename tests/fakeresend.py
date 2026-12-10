"""A pretend Resend (https://api.resend.com) for the email tests. POST /emails is recorded in /tmp/resend.jsonl with its headers and body.
The answer depends on the recipient:
  bad@...      403 validation_error (domain not verified)      quota@...   429 daily_quota_exceeded
  busy@...     429 rate_limit_exceeded                          boom@...    500 (once), then fine
  slow@...     fine, after 1.2 seconds                          anything else: 200 {"id": "..."}
Run:  python3 tests/fakeresend.py 2526
"""
import json, sys, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG = '/tmp/resend.jsonl'
lock = threading.Lock()
boomed = set()

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj, headers=None):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b)))
        for k, v in (headers or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0); body = json.loads(self.rfile.read(n) or b'{}')
        if self.path != '/emails': return self.reply(404, {'name': 'not_found', 'message': 'no such route'})
        with lock:
            with open(LOG, 'a') as f: f.write(json.dumps({'headers': {k.lower(): v for k, v in self.headers.items()}, 'body': body}) + '\n')
        if self.headers.get('Authorization') != 'Bearer re_test_key_123': return self.reply(401, {'name': 'validation_error', 'message': 'API key is invalid.', 'statusCode': 401})
        to = (body.get('to') or [''])[0].lower()
        if to.startswith('bad'): return self.reply(403, {'name': 'validation_error', 'message': 'The example.test domain is not verified. Please verify your domain.', 'statusCode': 403})
        if to.startswith('quota'): return self.reply(429, {'name': 'daily_quota_exceeded', 'message': 'You have reached your daily email sending quota.', 'statusCode': 429})
        if to.startswith('busy'): return self.reply(429, {'name': 'rate_limit_exceeded', 'message': 'Too many requests.', 'statusCode': 429}, {'retry-after': '1'})
        if to.startswith('boom'):
            with lock:
                first = to not in boomed; boomed.add(to)
            if first: return self.reply(500, {'name': 'application_error', 'message': 'Something went wrong on our side.', 'statusCode': 500})
        if to.startswith('slow'): time.sleep(1.2)
        self.reply(200, {'id': str(uuid.uuid4())})

if __name__ == '__main__':
    open(LOG, 'w').close()
    ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 2526), H).serve_forever()
