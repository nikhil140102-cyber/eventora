import sys, re, os, json, time, subprocess; sys.path.insert(0,'.')
from lib import *
# Patch 16: a guest's login stops working 15 days after the event, whichever way the guest was registered; the team can give it back; a postponed event moves the date.
# Needs the dev server on port 3000 (run.sh starts it). This suite stops and restarts it once, to move a guest's end date into the past in the database.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
ROOT=os.path.abspath('..')
def stop(): subprocess.run(['pkill','-f','next dev']); time.sleep(3)
def start():
    env={**os.environ,'AUTH_SECRET':'testsecretlongenoughtestsecretlongenough'}
    subprocess.Popen(['npx','next','dev','-p','3000'],cwd=ROOT,env=env,stdout=open('/tmp/eventora-test2.log','a'),stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(90):
        try:
            requests.get(B+'/login',timeout=2); return
        except Exception: time.sleep(1)
def sql(q,params=()):
    r=subprocess.run(['node','tests/expiry_db.mjs',q,json.dumps(list(params))],cwd=ROOT,capture_output=True,text=True)
    return json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else r.stderr[:300]
E='demo-summit-2027'; D=f'/admin/events/{E}'; REGS=D+'/registrations'; BOARDS=D+'/boards'
assert no_review(E), 'could not put the demo event into the no-review state'  # older-event sign-up path (patch 35: new events always review)
sa=C(); sa.login('superadmin@eventora.test')
def row(email):
    t=sa.get(REGS).text.replace('<!-- -->','').split('<tr>'); return next((x for x in t if f'title="{email}"' in x),'')
def rowpost(email,**ov):
    rid=re.search(r'form="r-([0-9a-f-]{36})"',row(email)).group(1)
    f=next(x for x in sa.forms(REGS) if x[1].get('id')==rid and 'full_name' in x[1])
    return sa.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**ov}.items()}},allow_redirects=False)
def board_until(name):
    t=sa.get(BOARDS).text.replace('<!-- -->',''); i=t.find(name)
    m=re.search(r'Valid until</dt><dd>(.*?)</dd>',t[i:],re.S) if i>=0 else None
    return re.sub('<[^>]+>','',m.group(1)).strip() if m else None
def mails(to):
    import html
    t=requests.get(B+'/dev/mailbox').text
    return [html.unescape(m.group(3)) for m in re.finditer(r'<b>(.*?)</b><span class="badge[^>]*>[^<]*</span></div><p class="muted small">To <!-- -->(.*?)<!-- -->.*?</p><pre class="mail">(.*?)</pre>',t,re.S) if m.group(2)==to]

# ---------- phase 1: three ways to become a guest, and a team member who registers
S='f25.self@example.test'; U='f25.own@example.test'; T1='f25.team@example.test'; Q='f25.pending@example.test'
an=C(); an.post(f'/e/{E}',['full_name','email'],{'full_name':'Self Signup','email':S})
T('self-registered guest (public form, no approval) has an end date on their board', (board_until('Self Signup') or '').startswith('2 Apr 2027'), board_until('Self Signup'))
an2=C(); an2.post(f'/e/{E}',['full_name','email'],{'full_name':'Own Chooser','email':U})
tmp=re.search(r'Temporary password: (\S+)',mails(U)[0]).group(1)
g=C(); g.login(U,tmp); g.post('/change-password',['next','confirm'],{'next':'OwnChosen2027pw','confirm':'OwnChosen2027pw'})
T('a guest who chose their own password has an end date too', (board_until('Own Chooser') or '').startswith('2 Apr 2027'), board_until('Own Chooser'))
f=sa.find(REGS,['event_id','email','full_name'])
sa.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'full_name':'Typed Guest','email':T1,'password':'TypedGuest2027'}.items()}},allow_redirects=False)
T('a guest added with a typed password has an end date', (board_until('Typed Guest') or '').startswith('2 Apr 2027'), board_until('Typed Guest'))
tmpS=re.search(r'Temporary password: (\S+)',mails(S)[0]).group(1)
sess=C(); T('guest signs in before the end date', sess.login(S,tmpS) in ('/portal','/change-password'))
sess.post('/change-password',['next','confirm'],{'current':tmpS,'next':'SelfChosen2027pw','confirm':'SelfChosen2027pw'})
T('their portal opens', sess.get('/portal').status_code==200)
rc,_=(C(),None); rc.post(f'/e/{E}',['full_name','email'],{'full_name':'Rita Reception','email':'reception@eventora.test'})
rows=sql("select email, access_until is not null as has from users where email in ($1,$2,$3,$4,'reception@eventora.test','attendee@eventora.test') order by email",[S,U,T1,Q])
T('database: the three guests have an end date and the team account does not', isinstance(rows,list) and all(r['has'] for r in rows if r['email'] in (S,U,T1)) and not any(r['has'] for r in rows if r['email']=='reception@eventora.test'), rows)

# ---------- phase 2: the end date passes
stop()
sql("update users set access_until = now() - interval '1 day' where email in ($1,$2,$3,'reception@eventora.test')",[S,U,T1])
start()
sa=C(); sa.login('superadmin@eventora.test')

# ---------- phase 3: after the end date
for email,pw,label in ((S,'SelfChosen2027pw','self-registered'),(U,'OwnChosen2027pw','own-password'),(T1,'TypedGuest2027','typed-password')):
    loc=C().login(email,pw)
    T(f'{label} guest cannot log in after the end date', '/login' in loc and 'access has ended' in loc, loc)
T('a guest who was already signed in is signed out', sess.get('/portal').status_code in (302,307) and '/login' in sess.get('/portal').headers.get('location',''))
T('a team account is never switched off this way', '/login' not in C().login('reception@eventora.test','Eventora@123'))
r=rowpost(S,random_password='on'); T('the team gives the login back with a random password', 'random password' in sa.loc(r).lower(), sa.loc(r))
m=re.search(r'<code[^>]*>([^<]{10})</code>',row(S)); newpw=m.group(1) if m else None
T('the guest can log in again with it', newpw is not None and C().login(S,newpw)=='/portal', newpw)
T('and their end date is 15 days after the event again', (board_until('Self Signup') or '').startswith('2 Apr 2027'), board_until('Self Signup'))
T('the other guests are still switched off', '/login' in C().login(U,'OwnChosen2027pw'))

# ---------- phase 4: the event is postponed
det=next((x for x in sa.forms(D) if 'starts_at' in x[1] and 'ends_at' in x[1] and 'title' in x[1]),None)
T('found the event details form', det is not None)
if det:
    r=sa.s.post(B+D,files={det[0]:(None,''),**{k:(None,str(v)) for k,v in {**det[1],'starts_at':'2027-12-10T10:00','ends_at':'2027-12-10T18:00'}.items()}},allow_redirects=False)
    T('event moved to December', 'Event saved' in sa.loc(r), sa.loc(r))
    T('a guest with an end date gets the later one (25 Dec 2027)', (board_until('Self Signup') or '').startswith('25 Dec 2027'), board_until('Self Signup'))
    T('a guest whose access had already ended gets it back when the event moves', C().login(U,'OwnChosen2027pw')=='/portal' or '/login' not in C().login(U,'OwnChosen2027pw'), C().login(U,'OwnChosen2027pw'))
    # moving the event earlier never shortens anyone's access
    r=sa.s.post(B+D,files={det[0]:(None,''),**{k:(None,str(v)) for k,v in {**det[1],'starts_at':'2027-03-18T10:00','ends_at':'2027-03-18T18:00'}.items()}},allow_redirects=False)
    T('moving the event earlier does not shorten the end date', (board_until('Self Signup') or '').startswith('25 Dec 2027'), board_until('Self Signup'))
print(f'PASSED {P} FAILED {F}')
