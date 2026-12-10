import sys, re, os, json, time, base64, datetime; sys.path.insert(0,'.')
from zoneinfo import ZoneInfo
from lib import *
# Patch 30, the Resend path: run with `bash tests/run.sh suite35`. The runner starts a pretend Resend (tests/fakeresend.py) and the app with RESEND_API_KEY and
# RESEND_API_URL pointing at it, a 3 second sending budget and MAIL_GAP_MS=0. Covers what is sent to Resend, how each answer is understood
# (sent, refused, busy, daily limit), the time budget, retries without sending twice, and the daily job. Uses the web pages and forms only.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:400])
def clean(t): return t.replace('<!-- -->','')
PW='Client@12345'
LOG='/tmp/resend.jsonl'
def reqs():
    out=[]
    try:
        for line in open(LOG):
            line=line.strip()
            if line: out.append(json.loads(line))
    except FileNotFoundError: pass
    return out
def to(addr): return [r for r in reqs() if (r['body'].get('to') or [''])[0]==addr.lower()]
H={'Authorization':'Bearer testcronsecret-0123456789'}
KEY=re.compile(r'^eventora-[0-9a-f-]{36}-(\d+)$')
IST=ZoneInfo('Asia/Kolkata'); now=datetime.datetime.now(IST)
def D(n): return now.date()+datetime.timedelta(days=n)
def at(n,h,m=0): return f'{D(n).isoformat()}T{h:02d}:{m:02d}'

sa=C(); sa.login('superadmin@eventora.test')
# ---------------------------------------------------------------- 0. A client with an admin and an event
sa.post('/admin/clients',['name','contact_name'],{'name':'Resend Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
RC=ids['Resend Co']
sa.post('/admin/clients/'+RC,['client_id','email','full_name'],{'full_name':'Rita Resend','email':'r.admin@eventora.test','password':PW})
al=C(); al.login('r.admin@eventora.test',PW)
def mk(title):
    r=al.post('/admin/events',['title','starts_at'],{'title':title,'starts_at':at(10,10),'ends_at':at(11,18),'venue':'Grand Hotel Jaipur'}); return re.search(r'/admin/events/([a-z0-9-]+)',al.loc(r)).group(1)
S1=mk('Resend Offsite'); S2=mk('Resend Second'); S3=mk('Resend Third'); E='/admin/events/'+S1; E2='/admin/events/'+S2; E3='/admin/events/'+S3
EID=[x for x in al.forms(E+'/email') if 'subject' in x[1]][0][1]['event_id']
def send(path,subject,body,**kw):
    d={'subject':subject,'body':body,'mode':'send','group':'none','extra':'','template':''}; d.update(kw)
    return al.post(path+'/email',['event_id','subject'],d)
def card(path=None): return clean(al.get((path or E)+'/email').text)
def press(word,path=None):
    path=path or E
    f=[x for x in al.forms(path+'/email') if set(x[1])=={'event_id'} and word in x[2]]
    if not f: return None
    return al.s.post(B+path+'/email',files={f[0][0]:(None,''),**{k:(None,str(v)) for k,v in f[0][1].items()}},allow_redirects=False)

# ---------------------------------------------------------------- 1. What the pages say
ep=clean(sa.get('/admin/emails').text)
T('the Emails page says sending is on, through Resend, from the address',('Email sending is on' in ep) and 'Resend' in ep and 'events@eventora.test' in ep,re.findall(r'Email sending.{0,300}',ep)[:1])
T('there is no warning about the test sender (MAIL_FROM is set)','onboarding@resend.dev' not in ep)
T('the key is never shown anywhere','re_test_key' not in ep and 're_test_key' not in card() and 're_test_key' not in clean(sa.get('/admin/platform').text))
T('the platform page names the service','Resend' in clean(sa.get('/admin/platform').text))
T('the Email tab names it too','Resend' in card())

# ---------------------------------------------------------------- 2. A test email: exactly what Resend is asked
n0=len(reqs())
f=[x for x in sa.forms('/admin/emails') if 'Send me a test email' in x[2]][0]
r=sa.s.post(B+'/admin/emails',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()}},allow_redirects=False)
T('the test email says it was sent','superadmin@eventora.test' in sa.loc(r) and 'rror' not in sa.loc(r),sa.loc(r))
T('one request reached Resend',len(reqs())==n0+1,len(reqs())-n0)
if len(reqs())>n0:
    q=reqs()[-1]; b=q['body']; h=q['headers']
    T('with the API key as a Bearer token',h.get('authorization')=='Bearer re_test_key_123')
    T('as JSON',h.get('content-type','').startswith('application/json'),h.get('content-type'))
    T('from the sender, to one person, with a subject and plain text',b.get('from')=='Eventora <events@eventora.test>' and b.get('to')==['superadmin@eventora.test'] and b.get('subject') and b.get('text'),b)
    T('no reply-to when none is set','reply_to' not in b)
    k=KEY.match(h.get('idempotency-key','') or '')
    T('with an idempotency key made from the email, ending in 0',bool(k) and k.group(1)=='0',h.get('idempotency-key'))
T('it is listed as sent on the Emails page',re.search(r'superadmin@eventora\.test.{0,400}?sent',clean(sa.get('/admin/emails').text),re.S) is not None)

# ---------------------------------------------------------------- 3. A calendar invite travels as an attachment
def add_reg(name,mail,status):
    f=al.find(E+'/registrations',['event_id','email','full_name']); d=dict(f[1]); d.update({'full_name':name,'email':mail,'status':status})
    return al.post(E+'/registrations',['event_id','email','full_name'],d)
add_reg('Cal Guest','cal.r@example.test','pending')
row=[x for x in al.forms(E+'/registrations') if x[1].get('full_name')=='Cal Guest' and x[1].get('id')][0]
r=al.s.post(B+E+'/registrations',files={row[0]:(None,''),**{k:(None,str(v)) for k,v in {**row[1],'status':'confirmed'}.items()}},allow_redirects=False)
T('accepting the registration says so',('Accepted' in al.loc(r)),al.loc(r))
acc=[x for x in to('cal.r@example.test') if x['body'].get('attachments')]
T('the acceptance email carries a calendar invite',len(acc)==1,[(x['body'].get('subject'),bool(x['body'].get('attachments'))) for x in to('cal.r@example.test')])
if acc:
    at_=acc[0]['body']['attachments'][0]
    T('the attachment is named .ics and carries the invite as base64',at_.get('filename','').endswith('.ics') and 'BEGIN:VCALENDAR' in base64.b64decode(at_['content']).decode(),at_.get('filename'))
    T('with the calendar content type',str(at_.get('content_type','')).startswith('text/calendar'),at_.get('content_type'))

# ---------------------------------------------------------------- 4. A refusal, a hiccup, and what each does
n0=len(reqs())
r=send(E,'Mixed','Hello {{name}}',extra='ok1@example.test, bad@example.test, boom@example.test, ok2@example.test')
nt=al.loc(r)
T('two sent, one refused, one waiting - and the notice says so',('Sent 2 emails' in nt) and '1 failed' in nt and '1 still waiting' in nt,nt)
order=[x['body']['to'][0] for x in reqs()[n0:]]
T('every address was tried once, in the order given',order==['ok1@example.test','bad@example.test','boom@example.test','ok2@example.test'],order)
c=card()
T('the page shows why it was refused, in plain words','not verified' in c and 'bad@example.test' in c,re.findall(r'Waiting and failed.{0,600}',c)[:1])
r=press('Send waiting emails')
T('Send waiting emails delivers the one that hiccuped',r is not None and '1 sent' in al.loc(r),r is not None and al.loc(r))
bm=to('boom@example.test'); k1=[x['headers'].get('idempotency-key') for x in bm]
T('it was asked twice with the same idempotency key, so Resend cannot send it twice',len(bm)==2 and k1[0]==k1[1] and bool(KEY.match(k1[0] or '')),k1)
r=press('Retry failed')
T('Retry failed tries the refused one again (and it fails again)',r is not None and 'Tried 1 failed email again' in al.loc(r) and '1 failed' in al.loc(r),r is not None and al.loc(r))
bd=[x['headers'].get('idempotency-key') for x in to('bad@example.test')]
T('a manual retry uses a new idempotency key',len(bd)==2 and bd[0]!=bd[1] and KEY.match(bd[0]).group(1)=='0' and KEY.match(bd[1]).group(1)=='1',bd)

# ---------------------------------------------------------------- 5. The sending budget (3 seconds here)
t0=time.time()
r=send(E,'Slow','Hello',extra='slow1@example.test slow2@example.test slow3@example.test slow4@example.test slow5@example.test')
nt=al.loc(r)
T('only some went out before the time ran out, and the notice says to press Send waiting emails',re.search(r'Sent [345] emails',nt) is not None and 'still waiting' in nt and 'no time left' in nt and 'Send waiting emails' in nt,nt)
T('the request stayed within the budget plus one email',time.time()-t0<7,time.time()-t0)
sent_first=sum(len(to(f'slow{i}@example.test')) for i in range(1,6))
r=press('Send waiting emails')
T('Send waiting emails sends the rest, each person exactly once',r is not None and all(len(to(f'slow{i}@example.test'))==1 for i in range(1,6)) and sent_first<5,(sent_first,r is not None and al.loc(r)))
T('nothing is left waiting',press('Send waiting emails') is None,card()[:0])

# ---------------------------------------------------------------- 6. The daily job sends what is waiting
send(E,'For the job','Hello',extra='boom2@example.test')
T('(an email waits after the service hiccuped)',any(set(x[1])=={'event_id'} and 'Send waiting emails' in x[2] for x in al.forms(E+'/email')))
T('the job refuses a call with no secret',requests.get(B+'/api/cron/mail').status_code==401)
r=requests.get(B+'/api/cron/mail',headers=H); j=r.json() if r.status_code==200 else {}
T('with the secret it sends the waiting email',r.status_code==200 and j.get('sent')==1 and j.get('still_waiting')==0 and len(to('boom2@example.test'))==2,(r.status_code,j))
T('and the waiting card is gone',press('Send waiting emails') is None)

# ---------------------------------------------------------------- 7. A second event: the daily limit and "too many requests"
n0=len(reqs())
r=send(E2,'Limit','Hello',extra='quota1@example.test ok3@example.test ok4@example.test')
nt=al.loc(r)
T('at the daily limit the first request stops everything: one request, three waiting, and the notice says why',len(reqs())==n0+1 and 'Sent 0 emails' in nt and '3 still waiting' in nt and 'sending limit' in nt,(len(reqs())-n0,nt))
T('the daily limit does not count as the email failing',re.search(r'<b>\d+</b> failed',card(E2)) is None and re.search(r'<b>3</b> waiting',card(E2)) is not None,re.findall(r'Waiting and failed.{0,400}',card(E2))[:1])
# empty the queue of the limit emails: the pretend service lets them through if the address is changed - so use Retry on a fresh event instead
n0=len(reqs())
r=send(E3,'Busy','Hello',extra='busy1@example.test busy2@example.test busy3@example.test busy4@example.test')
nt=al.loc(r)
T('"too many requests" stops it after a few tries in a row and says the service is not answering',len(reqs())-n0<=4 and 'not answering' in nt,(len(reqs())-n0,nt))
T('the busy ones stay waiting (none failed) and go out by themselves later',re.search(r'<b>4</b> waiting',card(E3)) is not None and re.search(r'<b>\d+</b> failed',card(E3)) is None,re.findall(r'Waiting and failed.{0,400}',card(E3))[:1])
T('the first event is untouched by all of it',press('Send waiting emails') is None and re.search(r'<b>\d+</b> waiting',card(E)) is None)

# ---------------------------------------------------------------- 8. Pages stay healthy
T('the Super Admin sees the platform-wide buttons (emails are waiting)','across all events' in clean(sa.get('/admin/emails').text))
for p in ('/admin/emails','/admin/platform',E+'/email',E2+'/email'):
    T('opens: '+p,sa.get(p).status_code==200,sa.get(p).status_code)
print('PASSED',P,'FAILED',F)
