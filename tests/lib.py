import re, requests, html, urllib.parse, os, json, subprocess, time
B = 'http://localhost:3000'
ATTR = lambda tag, name: (lambda m: html.unescape(m.group(1)) if m else None)(re.search(r'\b' + name + r'="([^"]*)"', tag))

def control(tag_or_block, kind):
    """returns (name, value) for an input/select/textarea element string"""
    if kind == 'input':
        n = ATTR(tag_or_block, 'name'); v = ATTR(tag_or_block, 'value')
        t = ATTR(tag_or_block, 'type')
        if t in ('radio', 'checkbox') and 'checked' not in tag_or_block: return n, None
        if t in ('submit', 'button'): return None, None
        return n, (v if v is not None else ('on' if t == 'checkbox' else ''))
    if kind == 'select':
        n = ATTR(tag_or_block, 'name')
        opts = re.findall(r'<option([^>]*)>(.*?)</option>', tag_or_block, re.S)
        val = ''
        for attrs, text in opts:
            v = ATTR(attrs, 'value'); v = v if v is not None else html.unescape(re.sub('<[^>]+>', '', text))
            if 'selected' in attrs: val = v; break
        else:
            if opts:
                a, t = opts[0]; v = ATTR(a, 'value'); val = v if v is not None else html.unescape(re.sub('<[^>]+>', '', t))
        return n, val
    if kind == 'textarea':
        m = re.match(r'<textarea[^>]*>(.*?)</textarea>', tag_or_block, re.S)
        return ATTR(tag_or_block, 'name'), html.unescape(m.group(1)) if m else ''

# The New event form posts the modules that are ticked for the chosen type. A test that names a type gets that type's recommended set;
# a test that names none gets an Offsite with every module switched on, so it can use plans, polls and the rest.
ALL_MODULES = ['landing', 'plan', 'checklist', 'itinerary', 'cab', 'flight', 'hotel', 'budget', 'guest_list', 'documents', 'support', 'feedback', 'polls', 'meals', 'stalls', 'media', 'wall']
def create_event_fields(payload, data):
    if '_keep' in data:
        return {k: v for k, v in payload.items() if k != '_keep'}
    payload = {k: v for k, v in payload.items() if not k.startswith('f_') and k != 'modules_sent'}
    if 'kind' not in data:
        payload['kind'] = 'mice'; payload['modules_sent'] = '1'
        for k in ALL_MODULES: payload['f_' + k] = 'on'
    return payload

class C:
    def __init__(self): self.s = requests.Session()
    def get(self, path, **kw): return self.s.get(B + path, allow_redirects=False, **kw)
    def forms(self, path, text=None):
        text = text if text is not None else self.get(path).text
        # associated controls: anything with form="id" anywhere in the page
        assoc = {}
        for m in re.finditer(r'<(input|select|textarea)\b[^>]*\bform="([^"]+)"[^>]*>', text):
            kind = m.group(1); fid = m.group(2)
            if kind == 'input': n, v = control(m.group(0), 'input')
            elif kind == 'select':
                end = text.index('</select>', m.start()); n, v = control(text[m.start():end + 9], 'select')
            else:
                end = text.index('</textarea>', m.start()); n, v = control(text[m.start():end + 11], 'textarea')
            if n and v is not None and not re.search(r'\sdisabled(=|\s|/|>)', m.group(0)): assoc.setdefault(fid, {})[n] = v
        out = []
        for m in re.finditer(r'<form([^>]*)>(.*?)</form>', text, re.S):
            attrs, body = m.group(1), m.group(2)
            aid = re.search(r'name="(\$ACTION_ID_[^"]+)"', body)
            fields = {}
            for i in re.finditer(r'<(input|select|textarea)\b[^>]*>', body):
                kind = i.group(1)
                if kind == 'input': n, v = control(i.group(0), 'input')
                elif kind == 'select': n, v = control(body[i.start():body.index('</select>', i.start()) + 9], 'select')
                else: n, v = control(body[i.start():body.index('</textarea>', i.start()) + 11], 'textarea')
                if n and v is not None and not n.startswith('$ACTION') and 'form="' not in i.group(0) and not re.search(r'\sdisabled(=|\s|/|>)', i.group(0)): fields[n] = v
            fid = ATTR('<form' + attrs + '>', 'id')
            if fid: fields.update(assoc.get(fid, {}))
            out.append((aid.group(1) if aid else None, fields, body))
        return out
    def find(self, path, match, text=None):
        for f in self.forms(path, text):
            if isinstance(match, dict):
                if all(f[1].get(k) == v for k, v in match.items()): return f
            elif all(k in f[1] for k in match): return f
        return None
    def post(self, path, match, data=None):
        f = self.find(path, match)
        assert f, f'no form {match} on {path}'
        payload = dict(f[1]); payload.update(data or {})
        if path == '/admin/events' and 'modules_sent' in payload: payload = create_event_fields(payload, data or {})
        files = {f[0]: (None, '')}
        for k, v in payload.items(): files[k] = (None, str(v))
        return self.s.post(B + path, files=files, allow_redirects=False)
    def loc(self, r):
        return urllib.parse.unquote_plus(r.headers.get('location', '')) if r.status_code in (301, 302, 303, 307, 308) else f'[{r.status_code}]'
    def login(self, email, pw='Eventora@123'):
        return self.loc(self.post('/login', ['email', 'password'], {'email': email, 'password': pw}))


def set_login(adm, path, full_name, pw='', **extra):
    """Registrations tab: save a registration row with a typed password (or random_password='on'), the way the team does it now that guests are not asked for a password."""
    rows=[x for x in adm.forms(path) if x[1].get('id') and x[1].get('full_name')==full_name]
    if not rows: return None
    k,fl,_=rows[0]
    data={**fl,**({'new_password':pw} if pw else {}),**extra}
    return adm.s.post(B+path,files={k:(None,''),**{a:(None,str(v)) for a,v in data.items()}},allow_redirects=False)


def action_id(text, prop):
    """The id of a server action that a page hands to a client component as a prop (the way the QR scanner gets scan and confirm)."""
    m = re.search(r'\\"%s\\":\\"\$h([0-9a-z]+)\\"' % re.escape(prop), text)
    if not m: return None
    r = re.search(r'\n%s:\{\\?"id\\?":\\?"([0-9a-f]{40,})' % re.escape(m.group(1)), text) or re.search(r'%s:\{\\"id\\":\\"([0-9a-f]{40,})' % re.escape(m.group(1)), text)
    return r.group(1) if r else None


def call_action(c, path, aid, args):
    """Call a server action the way the browser does and give back the value it returned (a dict), or None."""
    import json
    r = c.s.post(B + path, data=json.dumps(args), headers={'Next-Action': aid, 'Content-Type': 'text/plain;charset=UTF-8', 'Accept': 'text/x-component'}, allow_redirects=False)
    for line in r.text.split('\n'):
        m = re.match(r'^1:(.*)$', line)
        if m:
            try: return json.loads(m.group(1))
            except Exception: continue
    return {'_status': r.status_code, '_loc': r.headers.get('location'), '_text': r.text[:200]}


def pass_code(guest_id, secret='testsecretlongenoughtestsecretlongenough'):
    """The signed code on a guest's QR pass (same as lib/qrpass.js)."""
    import hmac, hashlib
    h = guest_id.replace('-', '').lower()
    return 'EVX1.%s.%s' % (h, hmac.new(secret.encode(), ('pass:' + h).encode(), hashlib.sha256).hexdigest()[:12])


def no_review(slug='demo-summit-2027'):
    """Puts one event into the state events had before patch 35: registrations confirmed at once, with no review.
    Every event made, duplicated or saved in Setup now reviews registrations, so only an older event can be like this; a few suites still test that sign-up path
    on the demo event. Stops the dev server, changes the row, starts the server again. Returns True when the row was changed."""
    root = os.path.abspath('..')
    for _ in range(60):  # the first page that reads the database also creates and fills it, so wait for that
        try:
            if requests.get(B + f'/e/{slug}', timeout=60).status_code == 200: break
        except Exception: pass
        time.sleep(1)
    subprocess.run(['pkill', '-f', 'next dev']); time.sleep(3)
    r = subprocess.run(['node', 'tests/expiry_db.mjs', 'update events set approval_required = false where slug = $1 returning id', json.dumps([slug])], cwd=root, capture_output=True, text=True)
    ok = False
    try: ok = len(json.loads(r.stdout.strip().splitlines()[-1])) == 1
    except Exception: pass
    env = {**os.environ, 'AUTH_SECRET': 'testsecretlongenoughtestsecretlongenough'}
    subprocess.Popen(['npx', 'next', 'dev', '-p', '3000'], cwd=root, env=env, stdout=open('/tmp/eventora-test2.log', 'a'), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(90):
        try:
            requests.get(B + '/login', timeout=2); break
        except Exception: time.sleep(1)
    return ok
