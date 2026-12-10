import sys, re, os, json, time, email, email.policy, datetime; sys.path.insert(0,'.')
from lib import *
# Patch 32: guests and hosts added by hand get event emails. Run with `bash tests/run.sh suite37` (same pretend mail server and settings as suite34).
# Covers: the new "Everyone" and "Hosts only" choices on the Email tab (default, counts, no duplicates, nobody without an email), the guest list choice still
# including hosts, a guest or host whose email matches an account getting a login while the others are skipped with a clear reason, scheduling for everyone.
# Uses the web pages and forms only; what people received is read from the pretend mail server.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
def clean(t): return t.replace('<!-- -->','')
PW='Client@12345'
SINK='/tmp/smtpsink.jsonl'
def sink():
    out=[]
    try:
        for line in open(SINK):
            line=line.strip()
            if not line: continue
            d=json.loads(line); m=email.message_from_string(d['raw'],policy=email.policy.default)
            body=m.get_body(preferencelist=('plain',))
            out.append({'to':d['to'][0],'subject':str(m['Subject']),'body':body.get_content() if body else ''})
    except FileNotFoundError: pass
    return out
def got(addr,subject=None): return [x for x in sink() if x['to']==addr.lower() and (subject is None or x['subject']==subject)]

IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
sa=C(); sa.login('superadmin@eventora.test')
sa.post('/admin/clients',['name','contact_name'],{'name':'Everyone Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
sa.post('/admin/clients/'+ids['Everyone Co'],['client_id','email','full_name'],{'full_name':'Eve Admin','email':'e.admin@eventora.test','password':PW})
al=C(); al.login('e.admin@eventora.test',PW)
def mk(title,days):
    r=al.post('/admin/events',['title','starts_at'],{'title':title,'starts_at':f'{today+datetime.timedelta(days=days)}T10:00','ends_at':f'{today+datetime.timedelta(days=days+1)}T18:00','venue':'Grand Hotel'})
    return '/admin/events/'+re.search(r'/admin/events/([a-z0-9-]+)',al.loc(r)).group(1)
E=mk('Everyone Offsite',10); E2=mk('Second Offsite',20)

def add_reg(path,name,mail,status='confirmed'):
    f=al.find(path+'/registrations',['event_id','email','full_name']); d=dict(f[1]); d.update({'full_name':name,'email':mail,'status':status})
    return al.post(path+'/registrations',['event_id','email','full_name'],d)
def add_person(path,**kw):
    f=[x for x in al.forms(path+'/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    # since patch 33 the form's "Create an attendee login" box is ticked; these tests are about people with no account, so leave it out
    return al.s.post(B+path+'/guests',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**kw}.items() if k!='create_login'}},allow_redirects=False)
def send(subject,body,path=E,**kw):
    d={'subject':subject,'body':body,'mode':'send','group':'everyone','extra':'','template':''}; d.update(kw)
    return al.post(path+'/email',['event_id','subject'],d)
def sel():
    pg=clean(al.get(E+'/email').text)
    m=re.search(r'<select[^>]*id="group".*?</select>',pg,re.S); return pg,(m.group(0) if m else '')

# ---------------------------------------------------------------- 1. People: three registered, two added by hand (a guest and a host), one with no email, one who already has an account
add_reg(E,'Rita Registered','rita.g@example.test','confirmed')
add_reg(E,'Wendy Waiting','wendy.g@example.test','waitlisted')
add_reg(E,'Pete Pending','pete.g@example.test','pending')
add_reg(E2,'Ann Account','ann.g@example.test','confirmed')           # an account, but not registered for E
for n,m,side in (('Gus Guest','gus.g@example.test','guest'),('Hana Host','hana.g@example.test','host'),('Nomail Guest','','guest'),('Ann Account','ann.g@example.test','guest')):
    r=add_person(E,full_name=n,company='EveCo',email=m,side=side)
    T('added by hand: '+n,'error' not in al.loc(r).lower(),al.loc(r))

# ---------------------------------------------------------------- 2. The Email tab: new choices, default, counts
pg,s=sel()
T('Everyone is the first choice and the one selected',re.search(r'<option[^>]*value="everyone"[^>]*selected',s) is not None or re.search(r'<option[^>]*selected[^>]*value="everyone"',s) is not None,s[:400])
T('Everyone counts each address once: 3 registered + Gus, Hana and Ann = 6','Everyone: registered people, guests and hosts (6)' in clean(s),re.findall(r'Everyone[^<]*',s))
T('Hosts only is offered, with 1','Hosts only (1)' in clean(s),re.findall(r'Hosts only[^<]*',s))
T('the guest list choice keeps its wording, counts Rita (listed automatically), Gus, Hana and Ann, and says hosts are included','Guest list, people with an email (4), hosts included' in clean(s),re.findall(r'Guest list[^<]*',s))
T('the registered-only choice is no longer called "everyone"','Registered people only (not cancelled or rejected) (3)' in clean(s) and 'Everyone registered' not in pg,re.findall(r'Registered people only[^<]*',s))
T('the page says guests and hosts are included and what a password message does','are included in' in pg and 'only reaches people who have an account' in pg)
T('another choice in the address still wins over the default',re.search(r'<option[^>]*value="confirmed"[^>]*selected',clean(al.get(E+'/email?group=confirmed').text)) is not None)

# ---------------------------------------------------------------- 3. Send to everyone
n0=len(sink()); r=send('Hello {{name}}','Welcome to {{event}}.')
nt=al.loc(r)
T('the notice says 6 went out and nobody was skipped','Sent 6 emails' in nt and 'Skipped' not in nt,nt)
for who in ('rita.g','wendy.g','pete.g','gus.g','hana.g','ann.g'):
    T(f'{who} got exactly one email',len(got(who+'@example.test','Hello '+{'rita.g':'Rita Registered','wendy.g':'Wendy Waiting','pete.g':'Pete Pending','gus.g':'Gus Guest','hana.g':'Hana Host','ann.g':'Ann Account'}[who]))==1,[x['subject'] for x in sink()][-8:])
T('the guest added by hand and the host are in it, and nobody else was emailed',len(sink())==n0+6)

# ---------------------------------------------------------------- 4. Hosts only and the guest list
n0=len(sink()); r=send('Hosts briefing','Hi {{name}}',group='hosts')
T('Hosts only reaches just the host','Sent 1 email' in al.loc(r) and len(sink())==n0+1 and len(got('hana.g@example.test','Hosts briefing'))==1,al.loc(r))
n0=len(sink()); r=send('Guest list note','Hi {{name}}',group='guests')
T('the guest list choice reaches Rita, Gus, Hana and Ann (hosts included)','Sent 4 emails' in al.loc(r) and len(sink())==n0+4 and not got('wendy.g@example.test','Guest list note'),al.loc(r))
n0=len(sink()); r=send('Registered note','Hi {{name}}',group='all')
T('Registered people only still reaches just the three registered','Sent 3 emails' in al.loc(r) and not got('gus.g@example.test','Registered note') and not got('hana.g@example.test','Registered note'),al.loc(r))

# ---------------------------------------------------------------- 5. A message with {{password}}: accounts get one, guests and hosts without an account are skipped and told so
n0=len(sink()); r=send('Your login','Email: {{email}}\nPassword: {{password}}')
nt=al.loc(r)
T('the notice says 4 logins went out and 2 were skipped for having no account','Sent 4 emails' in nt and 'Skipped 2: 2 no account yet' in nt,nt)
pw={}
for who in ('rita.g','wendy.g','pete.g','ann.g'):
    m=got(who+'@example.test','Your login')
    mm=re.search(r'Password: (\S+)',m[-1]['body']) if m else None
    pw[who]=mm.group(1) if mm else ''
    T(f'{who} got a real temporary password',bool(mm) and '{{' not in pw[who] and len(pw[who])>=8,m and m[-1]['body'])
T('Gus and Hana (no account) got nothing',not got('gus.g@example.test','Your login') and not got('hana.g@example.test','Your login'))
c=C(); lo=c.login('ann.g@example.test',pw['ann.g']) if pw['ann.g'] else '[no password]'
T('Ann, who is only on the guest list, can sign in with the emailed password (it must be changed at first sign-in)',pw['ann.g']!='' and not lo.split('?')[0].endswith('/login'),lo)
bad=C().login('ann.g@example.test','Wrong-pass-123')
T('(and a wrong password still fails)',bad.split('?')[0].endswith('/login'),bad)

# ---------------------------------------------------------------- 6. Scheduling for everyone, and bad choices
r=send('Later for all','Hi {{name}}',mode='schedule',sched='date',send_on=str(today+datetime.timedelta(days=3)))
T('a message for everyone can be scheduled and the notice names who gets it','Scheduled for' in al.loc(r) and 'everyone: registered people, guests and hosts' in al.loc(r),al.loc(r))
T('the scheduled list shows who it goes to','everyone: registered people, guests and hosts' in clean(al.get(E+'/email').text))
r=send('Bad group','x',group='nobody')
T('an unknown choice is refused','Please choose who to send to' in al.loc(r),al.loc(r))
r=send('Only extras','x',group='none',extra='')
T('"only the extra addresses" with none typed is still refused','nobody to send to' in al.loc(r),al.loc(r))

print('suite37: %d passed, %d failed'%(P,F))
