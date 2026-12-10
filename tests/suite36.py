import sys, re, os, json, time, email, email.policy, datetime; sys.path.insert(0,'.')
from lib import *
# Patch 31: the email settings typed into the app (Platform > Email). Run with `bash tests/run.sh suite36`: the runner starts a pretend mail server (tests/smtpsink.py),
# a pretend Resend (tests/fakeresend.py) and the app with SMTP_URL and MAIL_FROM set on the "server", so what the page saves can be told apart from them.
# Covers: server settings as the fallback, who may save, the checks on the form, Outlook / Gmail / Resend / other server, the password kept encrypted and never shown,
# keeping the password when the box is left empty, hints for login failures, the sending speed, switching sending off and back to the server's settings.
# Uses the web pages and forms only; what was sent is read from the pretend servers.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
def clean(t): return t.replace('<!-- -->','')
PW='Client@12345'
SINK='/tmp/smtpsink.jsonl'; AUTH='/tmp/smtpsink.auth'; RLOG='/tmp/resend.jsonl'
def sink():
    out=[]
    try:
        for line in open(SINK):
            line=line.strip()
            if not line: continue
            d=json.loads(line); m=email.message_from_string(d['raw'],policy=email.policy.default)
            out.append({'to':d['to'][0],'subject':str(m['Subject']),'from':str(m['From']),'reply':str(m['Reply-To'] or ''),'auth':d.get('auth'),'envfrom':d['from']})
    except FileNotFoundError: pass
    return out
def last(addr=None):
    m=[x for x in sink() if addr is None or x['to']==addr.lower()]; return m[-1] if m else None
def rlog():
    out=[]
    try:
        for line in open(RLOG):
            line=line.strip()
            if line: out.append(json.loads(line))
    except FileNotFoundError: pass
    return out
def need(v):
    if v is None:
        if os.path.exists(AUTH): os.remove(AUTH)
    else: open(AUTH,'w').write(v)

sa=C(); sa.login('superadmin@eventora.test')
SECRETS=['Secret-pass1','abcdefghijklmnop','abcd efgh ijkl mnop','custpass-77','re_test_key_123','wrongwrongwrong1','re_wrong_key']

# ---------------------------------------------------------------- 0. A client with an admin and an event
sa.post('/admin/clients',['name','contact_name'],{'name':'Settings Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
sa.post('/admin/clients/'+ids['Settings Co'],['client_id','email','full_name'],{'full_name':'Sam Settings','email':'s.admin@eventora.test','password':PW})
al=C(); al.login('s.admin@eventora.test',PW)
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
r=al.post('/admin/events',['title','starts_at'],{'title':'Settings Offsite','starts_at':f'{today+datetime.timedelta(days=10)}T10:00','ends_at':f'{today+datetime.timedelta(days=11)}T18:00','venue':'Grand Hotel'})
E='/admin/events/'+re.search(r'/admin/events/([a-z0-9-]+)',al.loc(r)).group(1)
def card(c=sa,path='/admin/platform'): return clean(c.get(path).text)
def save(then='save',**kw):
    f=sa.find('/admin/platform',['mail_service','mail_from_email'])
    d=dict(f[1]); d.update({k:v for k,v in kw.items()})
    files={f[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()},'then':(None,then)}
    return sa.s.post(B+'/admin/platform',files=files,allow_redirects=False)
def test_button():
    f=[x for x in sa.forms('/admin/emails') if 'Send me a test email' in x[2]][0]
    return sa.s.post(B+'/admin/emails',files={f[0]:(None,'')},allow_redirects=False)

# ---------------------------------------------------------------- 1. Nothing typed in: the server's settings are used
c=card()
T('the Platform page has the Email card',('Send email through' in c) and 'Save and send me a test email' in c)
T('with nothing typed in, it says sending comes from the server',('Sending is on, through your mail server' in c) and 'come from the server' in c and 'env@eventora.test' in c,re.findall(r'Sending is.{0,300}',c)[:1])
T('the System table agrees','On, through your mail server' in c and '(set on the server)' in c)
n0=len(sink()); r=test_button()
m=last('superadmin@eventora.test')
T('a test email goes out with the server\'s From address and no login',len(sink())==n0+1 and m and 'env@eventora.test' in m['from'] and m['auth'] is None,(sa.loc(r),m))

# ---------------------------------------------------------------- 2. Who may save
r=al.get('/admin/platform'); T('a client Admin cannot open the Platform page','forbidden' in (r.headers.get('location') or '') or r.status_code in (401,403),(r.status_code,r.headers.get('location')))
f=sa.find('/admin/platform',['mail_service','mail_from_email'])
payload={**f[1],'mail_service':'smtp','mail_host':'evil.example.test','mail_from_email':'evil@eventora.test'}
r=al.s.post(B+'/admin/platform',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in payload.items()},'then':(None,'save')},allow_redirects=False)
T('nor save email settings by posting the form themselves','forbidden' in (r.headers.get('location') or '') or r.status_code in (401,403),(r.status_code,r.headers.get('location')))
T('nothing changed','come from the server' in card() and 'evil' not in card())

# ---------------------------------------------------------------- 3. The checks on the form
def bad(label,expect,**kw):
    r=save(**kw); nt=sa.loc(r)
    T(label,expect.lower() in nt.lower() and 'error=' in nt,nt)
bad('a From address is needed','email address the emails are sent from',mail_service='outlook',mail_from_email='',mail_secret='x')
bad('and it must look like one','email address the emails are sent from',mail_service='outlook',mail_from_email='not-an-address',mail_secret='x')
bad('the reply-to must look like one','reply-to',mail_service='outlook',mail_from_email='a@b.test',mail_reply_to='nope',mail_secret='x')
bad('Outlook needs a password','password',mail_service='outlook',mail_from_email='a@b.test',mail_secret='')
bad('Gmail needs an app password','app password',mail_service='gmail',mail_from_email='a@b.test',mail_secret='')
bad('Resend needs an API key','api key',mail_service='resend',mail_from_email='a@b.test',mail_secret='')
bad('a Resend key starts with re_','starts with re_',mail_service='resend',mail_from_email='a@b.test',mail_secret='abc123')
bad('another mail server needs an address','mail server address',mail_service='smtp',mail_from_email='a@b.test',mail_host='',mail_secret='')
bad('which must be a real host name','mail server address',mail_service='smtp',mail_from_email='a@b.test',mail_host='bad host!',mail_secret='')
bad('the port must be a number in range','port',mail_service='smtp',mail_from_email='a@b.test',mail_host='smtp.example.test',mail_port='70000')
bad('a login without a password is refused','password',mail_service='smtp',mail_from_email='a@b.test',mail_host='smtp.example.test',mail_port='587',mail_username='someone',mail_secret='')
bad('emails per minute must be a sane number','per minute',mail_service='outlook',mail_from_email='a@b.test',mail_secret='x',mail_per_minute='5000')
bad('an unknown service is refused','email services',mail_service='carrier-pigeon',mail_from_email='a@b.test')
T('none of that changed anything','come from the server' in card())

# ---------------------------------------------------------------- 4. Outlook / Microsoft 365
need('owner@avadhesh.test:Secret-pass1')
n0=len(sink()); r=save(then='test',mail_service='outlook',mail_from_name='Eventora',mail_from_email='owner@avadhesh.test',mail_secret='Secret-pass1')
nt=sa.loc(r); m=last('superadmin@eventora.test')
T('saving with "send me a test email" says both',('Email settings saved' in nt) and 'Test email sent to superadmin@eventora.test' in nt,nt)
T('the test went through the pretend server with the saved login (the From address is the username)',len(sink())==n0+1 and m and 'owner@avadhesh.test' in m['from'] and m['auth']=='owner@avadhesh.test',m)
c=card()
T('the page now says Outlook, set on this page',('Sending is on, through Outlook / Microsoft 365 (smtp.office365.com)' in c) and 'come from this page' in c,re.findall(r'Sending is.{0,300}',c)[:1])
T('the System table says Outlook, set on this page','On, through Outlook / Microsoft 365 (smtp.office365.com) (set on this page)' in c)
T('the password is never shown, only that one is saved','Secret-pass1' not in c and 'Saved (hidden)' in c,re.findall(r'mail_secret.{0,300}',c)[:1])
T('the Emails page and the event Email tab say Outlook too and show no password',('Outlook / Microsoft 365' in card(sa,'/admin/emails')) and ('Outlook / Microsoft 365' in card(al,E+'/email')) and 'Secret-pass1' not in card(sa,'/admin/emails') and 'Secret-pass1' not in card(al,E+'/email'))
au=card(sa,'/admin/audit')
T('the audit log says the settings changed, without the password or the key',('Changed the email settings (now sending through Outlook / Microsoft 365)' in au) and 'Secret-pass1' not in au,re.findall(r'.{0,60}email settings.{0,80}',au)[:3])
T('and the Platform page lists it under recent activity','platform mail saved' in c)

# ---------------------------------------------------------------- 5. Leaving the password box empty keeps it
n0=len(sink()); r=save(then='test',mail_service='outlook',mail_from_name='Event Desk',mail_from_email='owner@avadhesh.test',mail_secret='',mail_reply_to='help@avadhesh.test')
m=last('superadmin@eventora.test')
T('saved again with the box empty, the old password still works (new name and reply-to used)',len(sink())==n0+1 and m and m['from'].startswith('Event Desk') and m['auth']=='owner@avadhesh.test' and 'help@avadhesh.test' in m['reply'],(sa.loc(r),m))

# ---------------------------------------------------------------- 6. Another service needs its own password; Gmail strips the spaces Google puts in app passwords
bad('changing the service asks for the new password','new service',mail_service='gmail',mail_from_email='owner2@avadhesh.test',mail_secret='',mail_reply_to='')
need('owner2@avadhesh.test:abcdefghijklmnop')
n0=len(sink()); r=save(then='test',mail_service='gmail',mail_from_name='Eventora',mail_from_email='owner2@avadhesh.test',mail_secret='abcd efgh ijkl mnop',mail_reply_to='')
m=last('superadmin@eventora.test')
T('Gmail: an app password typed in four groups works',len(sink())==n0+1 and m and m['auth']=='owner2@avadhesh.test' and 'Test email sent' in sa.loc(r),(sa.loc(r),m))
T('and the page says Gmail','Sending is on, through Gmail / Google Workspace (smtp.gmail.com)' in card())

# ---------------------------------------------------------------- 7. Wrong passwords: the failure says what to check
n0=len(sink()); r=save(then='test',mail_service='gmail',mail_from_email='owner2@avadhesh.test',mail_secret='wrongwrongwrong1')
nt=sa.loc(r)
T('a wrong Gmail password fails at once, with the app-password hint',len(sink())==n0 and 'The test email failed' in nt and 'app password' in nt.lower() and 'Platform > Email' in nt,nt)
T('the failure is listed on the Emails page',re.search(r'Eventora test email.{0,300}failed',card(sa,'/admin/emails'),re.S) is not None)
need('msblock')
r=save(then='test',mail_service='outlook',mail_from_email='owner@avadhesh.test',mail_secret='Secret-pass1')
nt=sa.loc(r)
T('Microsoft refusing basic sign-in gets the Authenticated SMTP hint',('The test email failed' in nt) and 'Authenticated SMTP' in nt and 'Resend is the alternative' in nt,nt)

# ---------------------------------------------------------------- 8. Sending speed: Outlook paces itself under Microsoft's 30 a minute
need('owner@avadhesh.test:Secret-pass1')
save(mail_service='outlook',mail_from_name='Eventora',mail_from_email='owner@avadhesh.test',mail_secret='Secret-pass1',mail_per_minute='')
def bulk(addrs,subject):
    f=al.find(E+'/email',['event_id','subject']); d=dict(f[1]); d.update({'subject':subject,'body':'Hello','mode':'send','group':'none','extra':addrs,'template':''})
    t0=time.time(); r=al.s.post(B+E+'/email',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()}},allow_redirects=False); return r,time.time()-t0
n0=len(sink()); r,dt=bulk('pace1@example.test, pace2@example.test','Pace outlook')
T('two emails through Outlook are spaced about 2.4 seconds apart (25 a minute)',al.loc(r).count('Sent 2 emails')==1 and dt>=4.0 and len(sink())==n0+2,(al.loc(r),dt))
save(mail_service='outlook',mail_from_email='owner@avadhesh.test',mail_secret='',mail_per_minute='120')
n0=len(sink()); r,dt=bulk('fast1@example.test, fast2@example.test, fast3@example.test','Pace custom')
T('with 120 a minute typed in, three emails go out about half a second apart',al.loc(r).count('Sent 3 emails')==1 and 1.2<=dt<5.5 and len(sink())==n0+3,(al.loc(r),dt))
save(mail_service='outlook',mail_from_email='owner@avadhesh.test',mail_secret='',mail_per_minute='')

# The daily job runs in another part of the app than the pages do; it must find the same saved login.
n0=len(sink()); r,dt=bulk('flaky-job@example.test','Waiting for the job')
T('(a first refusal leaves the email waiting)',len(sink())==n0 and 'still waiting' in al.loc(r),al.loc(r))
r=requests.get(B+'/api/cron/mail',headers={'Authorization':'Bearer testcronsecret-0123456789'}); j=r.json() if r.status_code==200 else {}
m=last('flaky-job@example.test')
T('the daily job sends it with the saved login',j.get('sent')==1 and m and m['auth']=='owner@avadhesh.test' and 'owner@avadhesh.test' in m['from'],(r.status_code,j,m))

# ---------------------------------------------------------------- 9. Resend
r=save(then='test',mail_service='resend',mail_from_name='Eventora',mail_from_email='events@eventora.test',mail_secret='re_wrong_key',mail_reply_to='')
nt=sa.loc(r)
T('Resend with a wrong key fails with the hint',('The test email failed' in nt) and 'API key' in nt and 'Platform > Email' in nt,nt)
n0=len(rlog()); r=save(then='test',mail_service='resend',mail_from_name='Event Desk',mail_from_email='events@eventora.test',mail_secret='re_test_key_123',mail_reply_to='help@eventora.test')
q=rlog()[-1] if len(rlog())>n0 else None
T('with the right key the test email goes to Resend as typed in',q and 'Test email sent' in sa.loc(r) and q['headers'].get('authorization')=='Bearer re_test_key_123' and q['body'].get('from')=='Event Desk <events@eventora.test>' and q['body'].get('reply_to')=='help@eventora.test' and q['body'].get('to')==['superadmin@eventora.test'],(sa.loc(r),q))
c=card()
T('the page says Resend, set on this page, and shows no key','Sending is on, through Resend' in c and 'come from this page' in c and 're_test_key_123' not in c)
r=save(then='test',mail_service='resend',mail_from_name='Eventora',mail_from_email='onboarding@resend.dev',mail_secret='',mail_reply_to='')
T('Resend\'s own test sender is allowed, with a warning that it only reaches the account owner',('Test email sent' in sa.loc(r)) and 'test sender only reaches your own Resend account' in sa.loc(r) and 'test sender' in card().lower(),sa.loc(r))
save(mail_service='resend',mail_from_name='Eventora',mail_from_email='events@eventora.test',mail_secret='',mail_reply_to='')

# ---------------------------------------------------------------- 10. Another mail server, typed in completely (no login, then with one)
need(None)
n0=len(sink()); r=save(then='test',mail_service='smtp',mail_from_name='Eventora',mail_from_email='mail@eventora.test',mail_host='127.0.0.1',mail_port='2525',mail_security='plain',mail_username='',mail_secret='',mail_reply_to='')
m=last('superadmin@eventora.test')
T('another mail server with no login: the test goes out',len(sink())==n0+1 and m and 'mail@eventora.test' in m['from'] and m['auth'] is None,(sa.loc(r),m))
T('the page names the server','Sending is on, through Other mail server (SMTP) (127.0.0.1)' in card())
need('custuser:custpass-77')
n0=len(sink()); r=save(then='test',mail_service='smtp',mail_from_email='mail@eventora.test',mail_host='127.0.0.1',mail_port='2525',mail_security='plain',mail_username='custuser',mail_secret='custpass-77')
m=last('superadmin@eventora.test')
T('with a username and password they are used to sign in',len(sink())==n0+1 and m and m['auth']=='custuser',(sa.loc(r),m))
need(None)

# ---------------------------------------------------------------- 11. "Nothing": emails are only saved
r=save(mail_service='off')
T('switching sending off says so','Sending is switched off' in sa.loc(r),sa.loc(r))
c=card(); T('the page says sending is off','Sending is off' in c,re.findall(r'Sending is.{0,200}',c)[:1])
n0=len(sink()); r=test_button()
T('the test email button explains that nothing is switched on',('not switched on' in sa.loc(r)) and len(sink())==n0,sa.loc(r))
r,dt=bulk('offline@example.test','While off')
T('a bulk send only saves',('Saved 1 email' in al.loc(r)) and 'Nothing was sent' in al.loc(r) and not [x for x in sink() if x['to']=='offline@example.test'],al.loc(r))
r=requests.get(B+'/api/cron/mail',headers={'Authorization':'Bearer testcronsecret-0123456789'})
T('the daily job reports that sending is off',r.status_code==200 and r.json().get('off') is True,(r.status_code,r.text[:200]))
save(mail_service='smtp',mail_from_email='mail@eventora.test',mail_host='127.0.0.1',mail_port='2525',mail_security='plain',mail_username='',mail_secret='')
r=requests.get(B+'/api/cron/mail',headers={'Authorization':'Bearer testcronsecret-0123456789'})
T('switched on again, the daily job runs',r.status_code==200 and r.json().get('off') is False,(r.status_code,r.text[:200]))

# ---------------------------------------------------------------- 12. Back to the server's settings
r=save(mail_service='')
T('choosing the server\'s settings clears what was typed in','cleared' in sa.loc(r).lower(),sa.loc(r))
c=card(); T('the page is back to the server\'s settings','come from the server' in c and 'env@eventora.test' in c,re.findall(r'Sending is.{0,300}',c)[:1])
T('and no password is saved any more','Not saved yet' in c and 'Saved (hidden)' not in c)
n0=len(sink()); r=test_button(); m=last('superadmin@eventora.test')
T('a test email goes out with the server\'s From address again',len(sink())==n0+1 and m and 'env@eventora.test' in m['from'] and m['auth'] is None,(sa.loc(r),m))
au=card(sa,'/admin/audit')
T('the audit log shows the changes, including the clearing','Changed the email settings' in au and 'Cleared the email settings' in au,re.findall(r'.{0,60}email settings.{0,80}',au)[:3])

# ---------------------------------------------------------------- 13. No secret ever reached a page
pages=[card(sa,'/admin/platform'),card(sa,'/admin/emails'),card(sa,'/admin/events'),card(al,E+'/email'),card(sa,'/admin/audit') if sa.get('/admin/audit').status_code==200 else '']
T('no password or key typed into the form appears on any page',not any(s in p for s in SECRETS for p in pages),[s for s in SECRETS for p in pages if s in p])
for p in ('/admin/platform','/admin/emails',E+'/email'):
    T('opens: '+p,sa.get(p).status_code==200,sa.get(p).status_code)
print('PASSED',P,'FAILED',F)
