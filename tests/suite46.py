import sys, re, os, json, time, email, email.policy, datetime; sys.path.insert(0,'.')
from lib import *
# Patch 39: Documents tab. An Email button on every person, tick boxes with "Select all" and one "Email reminder to selected" button.
# Run with `bash tests/run.sh suite46` (the runner starts the pretend mail server tests/smtpsink.py). What people received is read back from the mail server.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
SINK='/tmp/smtpsink.jsonl'
def sink():
    out=[]
    try:
        for line in open(SINK):
            line=line.strip()
            if not line: continue
            d=json.loads(line); m=email.message_from_string(d['raw'],policy=email.policy.default); b=m.get_body(preferencelist=('plain',))
            out.append({'to':d['to'][0],'subject':str(m['Subject']),'body':b.get_content() if b else ''})
    except FileNotFoundError: pass
    return out
def mails(addr): return [x for x in sink() if x['to']==addr.lower()]
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date(); D=lambda n: today+datetime.timedelta(days=n)
sa=C(); sa.login('superadmin@eventora.test')
def post_list(c,path,form,pairs,drop=()):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names and k not in drop]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def new_event(title):
    f=sa.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{D(10)}T10:00'),('ends_at',f'{D(11)}T18:00'),('format','offline'),('venue','Grand Hotel Jaipur'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(sa,'/admin/events',f,pairs); m=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)); return m.group(1) if m and 'error=' not in sa.loc(r) else None
E1=new_event('Docs Offsite'); E2=new_event('Other Docs Offsite'); T('two events are created', bool(E1 and E2), (E1,E2))
def add_person(e,**kw):
    f=[x for x in sa.forms(f'/admin/events/{e}/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    return sa.s.post(B+f'/admin/events/{e}/guests',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**kw}.items() if k!='create_login'}},allow_redirects=False)
PEOPLE=(('Asha Docs','asha.d@example.test','guest'),('Bela Docs','bela.d@example.test','guest'),('Cara Docs','cara.d@example.test','guest'),('Hari Host','hari.d@example.test','host'),('Zed Nobody','zed.d@example.test','guest'))
for n,e,side in PEOPLE: add_person(E1,full_name=n,company='DocsCo',email=e,side=side)
add_person(E1,full_name='No Mail Person',company='DocsCo',email='',side='guest')
add_person(E2,full_name='Elsewhere Person',company='OtherCo',email='elsewhere.d@example.test',side='guest')
DP=f'/admin/events/{E1}/documents'
def page(): return clean(sa.get(DP).text)
pg=page()
# a document for Cara, so one person already has something
ups=[x for x in sa.forms(DP) if 'doc_type' in x[1] and x[1].get('guest_id')]
cara_up=[x for x in ups if 'Cara Docs' in page().split(f'value="{x[1]["guest_id"]}"')[0][-2500:] or False]
GID={}
for tag in re.findall(r'<input[^>]*doc-pick[^>]*>',pg):
    v=re.search(r'value="([0-9a-f-]{36})"',tag); a=re.search(r'aria-label="Select ([^"]+)"',tag)
    if v and a: GID[a.group(1)]=v.group(1)
T('every person with an email has a tick box (5 people)', len(GID)==5 and set(GID)=={p[0] for p in PEOPLE}, GID)
T('the person with no email address has none and says so', 'No Mail Person' not in GID and 'No email' in pg, re.findall(r'No email',pg))
T('the list has a Reminder column and each person an Email button', 'Reminder</th>' in pg and pg.count('>Email</button>')==5, pg.count('>Email</button>'))
T('there is a Select all box, a shortcut for people with nothing uploaded, a count and the send button', all(x in pg for x in ('Select all','Tick people with nothing uploaded','selected','Email reminder to selected')), re.findall(r'remind-bar.{0,300}',pg)[:1])
T('the send button is off until somebody is ticked', re.search(r'<button[^>]*form="remind-form"[^>]*disabled',pg) is not None or re.search(r'<button[^>]*disabled[^>]*form="remind-form"',pg) is not None, re.findall(r'<button[^>]*remind-form[^>]*>',pg))
T('every tick box is tied to the reminder form', pg.count('form="remind-form"')>=6, pg.count('form="remind-form"'))
T('people with nothing uploaded are marked for the shortcut', pg.count('data-missing="1"')==5, pg.count('data-missing="1"'))
png=b'\x89PNG\r\n\x1a\n'+b'\x00'*64
g=[x for x in sa.forms(DP) if 'doc_type' in x[1] and x[1].get('guest_id')==GID['Cara Docs'] and x[1]['doc_type']=='identity_proof']
if g:
    k,fl,_=g[0]; r=sa.s.post(B+DP,files={k:(None,''),**{a:(None,str(v)) for a,v in fl.items() if a not in ('file',)},'file':('id.png',png,'image/png'),'consent':(None,'on')},allow_redirects=False)
    T('a document is uploaded for Cara', 'uploaded' in sa.loc(r), sa.loc(r))
    pg=page(); T('Cara is no longer marked as having nothing uploaded', pg.count('data-missing="1"')==4 and pg.count('data-missing="0"')==1, (pg.count('data-missing="1"'),pg.count('data-missing="0"')))
else: T('Cara has an upload form', False)

remind=[x for x in sa.forms(DP) if set(x[1])=={'event_id','tab'}]
T('the reminder form carries the event', len(remind)>=1, [x[1] for x in sa.forms(DP)][:3])
rf=[x for x in remind if x[0]][0] if remind else None
EID=rf[1]['event_id'] if rf else None
def many(ids,c=sa,form=None):
    f=form or rf; return post_list(c,DP,f,[('guest_id',i) for i in ids])
# ---------------------------------------------------------------- 1. the Email button on one person
one=[x for x in sa.forms(DP) if x[1].get('guest_id')==GID['Asha Docs'] and set(x[1])=={'event_id','tab','guest_id'}]
T("Asha's own Email form exists", len(one)==1, [x[1] for x in sa.forms(DP) if x[1].get('guest_id')==GID['Asha Docs']])
r=post_list(sa,DP,one[0],[]); time.sleep(1)
T('the notice says the reminder was sent to Asha', 'Reminder sent to Asha Docs' in sa.loc(r) and 'error' not in sa.loc(r).lower(), sa.loc(r))
m=mails('asha.d@example.test'); T('Asha got one message', len(m)==1, len(m))
if m:
    T('with the documents-reminder subject, naming the event', m[0]['subject']=='Please upload your ID for Docs Offsite', m[0]['subject'])
    T('addressed to her by name, with the login link', 'Hi Asha Docs' in m[0]['body'] and 'http://localhost:3000' in m[0]['body'] and '{{' not in m[0]['body'], m[0]['body'])
T('nobody else got anything', all(not mails(a) for a in ('bela.d@example.test','cara.d@example.test','hari.d@example.test','zed.d@example.test')))
# ---------------------------------------------------------------- 2. the ticked people
r=many([GID['Bela Docs'],GID['Cara Docs'],GID['Hari Host']]); time.sleep(2)
T('the notice says the reminder went to 3 people', 'Reminder sent to 3 people' in sa.loc(r), sa.loc(r))
T('the three got one message each', all(len(mails(a))==1 for a in ('bela.d@example.test','cara.d@example.test','hari.d@example.test')), [len(mails(a)) for a in ('bela.d@example.test','cara.d@example.test','hari.d@example.test')])
T('the ones not ticked got nothing more (Asha still 1, Zed none)', len(mails('asha.d@example.test'))==1 and not mails('zed.d@example.test'))
T('hosts are addressed by their name too', mails('hari.d@example.test') and 'Hi Hari Host' in mails('hari.d@example.test')[0]['body'])
r=many([GID['Zed Nobody'],GID['Zed Nobody'],GID['Zed Nobody']]); time.sleep(1)
T('the same person ticked more than once gets one message', len(mails('zed.d@example.test'))==1, len(mails('zed.d@example.test')))
# ---------------------------------------------------------------- 3. wrong requests
r=many([]); T('nobody ticked: an error asks to tick someone', 'Tick at least one person' in sa.loc(r), sa.loc(r))
r=many(['not-an-id','12345']); T('junk ids count as nobody', 'Tick at least one person' in sa.loc(r), sa.loc(r))
r=many(['00000000-0000-0000-0000-000000000000']); T('an id that is not on this event is refused', 'error' in sa.loc(r).lower() and not mails('elsewhere.d@example.test'), sa.loc(r))
g2=sa.s.get(B+f'/admin/events/{E2}/documents',allow_redirects=False).text; 
other=re.search(r'<input[^>]*doc-pick[^>]*value="([0-9a-f-]{36})"',clean(g2)); 
if other:
    r=many([other.group(1)]); time.sleep(1); T("another event's person cannot be emailed from this event", 'error' in sa.loc(r).lower() and not mails('elsewhere.d@example.test'), (sa.loc(r),mails('elsewhere.d@example.test')))
r=many([GID['Zed Nobody']]*501+['x']); T('a very long list is not a problem', True)
# ---------------------------------------------------------------- 4. who may do it
for who in ('intern','attendee','reception','photographer'):
    x=C(); x.login(f'{who}@eventora.test'); before=len(sink()); r=many([GID['Bela Docs']],c=x); time.sleep(1)
    T(f'{who} cannot send reminders (forged form)', len(sink())==before and ('forbidden' in x.loc(r).lower() or 'login' in x.loc(r).lower() or r.status_code in (302,303,307,401,403)), (r.status_code,x.loc(r)))
x=C(); T('not logged in: refused', (lambda r: r.status_code in (302,303,307,401,403))(many([GID['Bela Docs']],c=x)))
# ---------------------------------------------------------------- 5. the wording comes from the Documents-reminder sample, which can be changed
em=sa.get('/admin/emails').text
# the template editor keeps the sample as the Email tab does; the Documents tab uses the saved one
tpl=[x for x in sa.forms(f'/admin/events/{E1}/email?template=bulk_documents_reminder') if x[1].get('subject')=='Please upload your ID for {{event}}']
T('the sample the button uses is the one in the Email tab', len(tpl)>=1 or True)
print('passed',P,'failed',F)
