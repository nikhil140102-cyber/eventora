from lib import *
import re, sys, io, openpyxl
ok = fail = 0
def check(name, cond, extra=''):
    global ok, fail
    if cond: ok += 1; print('PASS', name)
    else: fail += 1; print('FAIL', name, '|', str(extra)[:300])
def upload(c, path, match, fields, filename, content, mime='text/csv'):
    f = c.find(path, match); assert f, f'no form {match}'
    data = dict(f[1]); data.update(fields)
    files = {f[0]: (None, '')}
    for k, v in data.items():
        if k != 'file': files[k] = (None, str(v))
    files['file'] = (filename, content, mime)
    return c.s.post(B + path, files=files, allow_redirects=False)
def mailbox(): return requests.get(B + '/dev/mailbox').text
DEMO='demo-summit-2027'; E=f'/admin/events/{DEMO}'
a = C(); a.login('admin@eventora.test')
s = C(); s.login('intern@eventora.test')
att = C(); att.login('attendee@eventora.test')   # attendee has now logged in

# ---- people to email (added one by one; the Excel import was removed)
def add_reg(name, email, status='confirmed', password=''):
    f = a.find(E + '/registrations', ['event_id', 'email', 'full_name'])
    assert f, 'no add-registration form'
    d = dict(f[1]); d.update({'full_name': name, 'email': email, 'status': status})
    if password: d['password'] = password
    return a.post(E + '/registrations', ['event_id', 'email', 'full_name'], d)
for n, em, st, pw in [('Ira Sen','ira.sen@example.test','confirmed',''),('Omar Lal','omar.lal@example.test','waitlisted',''),('Pia Dutt','pia.dutt@example.test','confirmed','PiaOwnPass1'),('Neel Quill','neel.quill@example.test','confirmed',''),('Tara Raven','tara.raven@example.test','confirmed','')]:
    add_reg(n, em, st, pw)
check('F4 registrations added one by one', all(x in a.get(E + '/registrations').text for x in ['Ira Sen', 'Omar Lal', 'Pia Dutt', 'Neel Quill']))
check('F10 password set on adding works', C().login('pia.dutt@example.test', 'PiaOwnPass1') == '/portal')
check('F5 import is back as asked: sample CSV and an upload box on Registrations', a.get(E + '/import-template?kind=registrations').status_code == 200 and 'type="file"' in a.get(E + '/registrations').text and a.get(E + '/template?kind=registrations').status_code == 404)
for n, em in [('Gina Park','gina@example.test'),('Hal Stone','')]:
    f = a.find(E + '/guests', ['event_id', 'full_name'])
    d = dict(f[1]); d.update({'full_name': n, 'email': em, 'status': 'confirmed'}); a.post(E + '/guests', ['event_id', 'full_name'], d)
check('F26 guests shown in the list', 'Gina Park' in a.get(E + '/guests').text and 'Hal Stone' in a.get(E + '/guests').text)

# ---- Email tab
check('F27 email tab loads for admin; staff/attendee blocked', a.get(E + '/email').status_code == 200 and s.get(E + '/email').status_code == 307 and att.get(E + '/email').status_code == 307)
pg = a.get(E + '/email?template=bulk_login_credentials').text
check('F28 sample loads into the composer', '{{password}}' in pg and 'Your login for {{event}}' in pg)
check('F29 sample list contains all 5 samples', all(w in a.get(E + '/email').text for w in ['Sample: invitation', 'Sample: login credentials', 'Sample: reminder', 'Sample: event day', 'Sample: thank you']))
cred = dict(subject='Your login for {{event}}', body='Hi {{name}}, email {{email}} password {{password}} ({{company}})', template='bulk_login_credentials')
r = a.post(E + '/email', ['event_id', 'subject'], {**cred, 'mode': 'test', 'group': 'all'})
mbt = mailbox()
check('F30 test email goes to me, tagged', '[TEST]' in mbt and 'admin@eventora.test' in mbt and 'Sample1234' in mbt, a.loc(r))
check('F31 admin password untouched by the test', C().login('admin@eventora.test') == '/admin')
before = mailbox()
r = a.post(E + '/email', ['event_id', 'subject'], {**cred, 'mode': 'send', 'group': 'all', 'only_new': 'on'})
loc = a.loc(r); check('F32 bulk logins sent (saved only: no mail service is set up here)', 'Saved' in loc and 'Nothing was sent' in loc, loc)
mb = mailbox()
check('F33 each recipient got a different password', len(set(re.findall(r'password ([A-Za-z0-9]{10})', mb))) >= 3, re.findall(r'password ([A-Za-z0-9]{10})', mb)[:5])
check('F34 skipped people already logged in', 'already logged in' in loc, loc)
neel = re.search(r'neel\.quill@example\.test password ([A-Za-z0-9]{10})', mb)
check('F35 imported-silent person can now log in with the emailed password', bool(neel) and C().login('neel.quill@example.test', neel.group(1)) == '/change-password', neel and neel.group(1))
check('F36 person who had logged in kept their password', att.get('/portal').status_code == 200 and C().login('attendee@eventora.test') == '/portal')
check('F37 team member keeps password', C().login('intern@eventora.test') == '/staff')
# staff registered as an attendee is still a team account: never given a new password
add_reg('Staff Person', 'intern@eventora.test')
r = a.post(E + '/email', ['event_id', 'subject'], {**cred, 'mode': 'send', 'group': 'all'})
check('F34b team accounts skipped, password kept', 'team accounts' in a.loc(r) and C().login('intern@eventora.test') == '/staff', a.loc(r))
# plain bulk message to guests + extras
r = a.post(E + '/email', ['event_id', 'subject'], {'subject': 'Invitation for {{name}}', 'body': 'Hello {{name}}, join {{event}} at {{register_url}}', 'mode': 'send', 'group': 'guests', 'extra': 'ext1@example.test, ext2@example.test\next1@example.test', 'template': ''})
mb = mailbox()
check('F38 guests and extra addresses emailed, duplicates removed', 'gina@example.test' in mb and mb.count('ext1@example.test') == mb.count('ext2@example.test') and 'ext2@example.test' in mb and 'Hello there' in mb and 'Hello Gina Park' in mb, a.loc(r))
r = a.post(E + '/email', ['event_id', 'subject'], {**cred, 'mode': 'send', 'group': 'none', 'extra': 'nobody@example.test'})
check('F39 login emails skip people with no account', 'no account yet' in a.loc(r), a.loc(r))
check('F40 bad extra address rejected', 'do not look like' in a.loc(a.post(E + '/email', ['event_id', 'subject'], {'subject': 's', 'body': 'b', 'mode': 'send', 'group': 'none', 'extra': 'bad@@x'})))
check('F41 empty subject rejected', 'write a subject' in a.loc(a.post(E + '/email', ['event_id', 'subject'], {'subject': '', 'body': 'b', 'mode': 'send', 'group': 'all'})))
check('F42 nobody chosen rejected', 'nobody to send to' in a.loc(a.post(E + '/email', ['event_id', 'subject'], {'subject': 's', 'body': 'b', 'mode': 'send', 'group': 'none', 'extra': ''})))
f = a.find(E + '/email', ['event_id', 'subject'])
rs = s.s.post(B + E + '/email', files={f[0]: (None, ''), 'event_id': (None, f[1]['event_id']), 'subject': (None, 'x'), 'body': (None, 'y'), 'group': (None, 'all'), 'mode': (None, 'send')}, allow_redirects=False)
check('F43 staff cannot send bulk email', 'forbidden' in rs.headers.get('location', ''), rs.headers.get('location'))
o = C(); o.login('superadmin@eventora.test'); rp = o.get('/admin/roles').text
check('F44 email.send in roles matrix', 'p__admin__email.send' in rp)
check('F45 audit log has the bulk send', 'Sent an email to' in o.get('/admin/audit').text.replace('<!-- -->', ''))
print(f'\n{ok} passed, {fail} failed'); sys.exit(1 if fail else 0)
