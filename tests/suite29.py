import sys, re, os, json, time, subprocess; sys.path.insert(0,'.')
from lib import *
# Patch 24: Clients. A Super Admin creates clients and assigns admins; an admin and everyone the admin adds sees only their own client.
# Needs the dev server on port 3000 (run.sh starts it). Uses the web pages and forms only, the way a person would.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
def clean(t): return t.replace('<!-- -->','')
def blocked(r): return r.status_code in (302,303,307,308,403,404) and (r.status_code in (403,404) or 'forbidden' in r.headers.get('location','') or 'login' in r.headers.get('location',''))
PW='Client@12345'

sa=C(); sa.login('superadmin@eventora.test')
dflt=C(); dflt.login('admin@eventora.test')      # admin of the Default client (the demo data)
DEMO_TITLE='Eventora Demo Summit 2027'

# ---------------------------------------------------------------- 1. The Super Admin creates two clients
T('Super Admin opens Clients', sa.get('/admin/clients').status_code==200)
T('the Default client exists and holds the demo events', 'Default client' in clean(sa.get('/admin/clients').text))
r=sa.post('/admin/clients',['name','contact_name'],{'name':'Acme Corp','contact_name':'Ann Acme'}); T('create Acme', 'added' in sa.loc(r).lower() or 'acme' in sa.loc(r).lower(), sa.loc(r))
r=sa.post('/admin/clients',['name','contact_name'],{'name':'Bravo Ltd'}); T('create Bravo', 'bravo' in sa.loc(r).lower(), sa.loc(r))
r=sa.post('/admin/clients',['name','contact_name'],{'name':'Acme Corp'}); T('a second client with the same name still gets its own slug', 'Acme' in sa.loc(r) or sa.loc(r).startswith('/admin/clients'), sa.loc(r))
lst=sa.get('/admin/clients').text
ids=dict()
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',lst):
    ids.setdefault(name,cid)
T('clients are listed', 'Acme Corp' in ids and 'Bravo Ltd' in ids, ids)
ACME,BRAVO=ids['Acme Corp'],ids['Bravo Ltd']
r=sa.post('/admin/clients/'+ACME,['client_id','email','full_name'],{'full_name':'Ann Admin','email':'acme.admin@eventora.test','password':PW}); T('assign the Acme admin', 'Admin of Acme' in sa.loc(r), sa.loc(r))
r=sa.post('/admin/clients/'+BRAVO,['client_id','email','full_name'],{'full_name':'Ben Admin','email':'bravo.admin@eventora.test','password':PW}); T('assign the Bravo admin', 'Admin of Bravo' in sa.loc(r), sa.loc(r))
T('a bad email is refused', 'valid email' in sa.loc(sa.post('/admin/clients/'+ACME,['client_id','email','full_name'],{'email':'nope'})))
a=C(); la0=a.login('acme.admin@eventora.test',PW); T('Acme admin can log in', not la0.startswith('/login'), la0)
b=C(); b.login('bravo.admin@eventora.test',PW)

# ---------------------------------------------------------------- 2. Each admin creates an event of their own
r=a.post('/admin/events',['title','capacity'],{'title':'Acme Launch','capacity':'50'}); la=a.loc(r)
T('Acme admin creates an event', '/admin/events/acme-launch' in la, la)
r=b.post('/admin/events',['title','capacity'],{'title':'Bravo Gala','capacity':'80'}); lb=b.loc(r)
T('Bravo admin creates an event', '/admin/events/bravo-gala' in lb, lb)
EA='/admin/events/acme-launch'; EB='/admin/events/bravo-gala'
idA=re.search(r'name="event_id" value="([0-9a-f-]{36})"',a.get(EA).text).group(1)
idB=re.search(r'name="event_id" value="([0-9a-f-]{36})"',b.get(EB).text).group(1)
T('a new event goes to the creator\'s client (shown on the Clients page)', 'Acme Launch' in clean(sa.get('/admin/clients/'+ACME).text) and 'Bravo Gala' not in clean(sa.get('/admin/clients/'+ACME).text))
T('the client select is not asked of an admin with one client', 'name="client_id"' in a.get('/admin/events').text and 'Choose the client' not in a.get('/admin/events').text)

# ---------------------------------------------------------------- 3. What each admin sees
ea=clean(a.get('/admin/events').text); eb=clean(b.get('/admin/events').text); ed=clean(dflt.get('/admin/events').text); es=clean(sa.get('/admin/events').text)
T('Acme admin sees only the Acme event', 'Acme Launch' in ea and 'Bravo Gala' not in ea and DEMO_TITLE not in ea, [t for t in ('Acme Launch','Bravo Gala',DEMO_TITLE) if t in ea])
T('Bravo admin sees only the Bravo event', 'Bravo Gala' in eb and 'Acme Launch' not in eb and DEMO_TITLE not in eb)
T('the Default admin sees the demo events but neither new client', DEMO_TITLE in ed and 'Acme Launch' not in ed and 'Bravo Gala' not in ed)
T('Super Admin sees every client\'s events', all(t in es for t in ('Acme Launch','Bravo Gala',DEMO_TITLE)), [t for t in ('Acme Launch','Bravo Gala',DEMO_TITLE) if t not in es])
T('the Super Admin\'s list names the client on each event', 'Acme Corp' in es and 'Bravo Ltd' in es)
ova=clean(a.get('/admin').text)
T('Acme overview shows no other client\'s events', 'Bravo Gala' not in ova and DEMO_TITLE not in ova and 'Acme Launch' in ova)
T('Acme sees its client name in the sidebar', 'Acme Corp' in ova)
for tab in ('','/guests','/registrations','/setup','/plan','/checklist','/email','/hosts','/contacts','/budget','/documents','/export','/itinerary'):
    r=a.get(EB+tab)
    T(f'Acme admin cannot open Bravo\'s event{tab or " page"}', r.status_code!=200 and 'Bravo Gala' not in r.text, (r.status_code,r.headers.get('location')))
    r=b.get(EA+tab)
    T(f'Bravo admin cannot open Acme\'s event{tab or " page"}', r.status_code!=200 and 'Acme Launch' not in r.text, (r.status_code,r.headers.get('location')))
    r=sa.get(EB+tab)
    T(f'Super Admin opens Bravo\'s event{tab or " page"}', r.status_code in (200,302,303,307) and r.status_code!=404, r.status_code)
T('Acme admin cannot open the demo event of the Default client', a.get('/admin/events/demo-summit-2027').status_code!=200)
T('the Default admin cannot open Acme\'s event', dflt.get(EA).status_code!=200)

# ---------------------------------------------------------------- 4. Trying to change another client's data by sending its id
r=a.post(EA,['event_id','title','status'],{'event_id':idB,'title':'HACKED by Acme'}); T('Acme cannot edit the Bravo event by id', blocked(r), a.loc(r))
T('the Bravo event kept its title', 'Bravo Gala' in clean(sa.get(EB).text) and 'HACKED' not in clean(sa.get(EB).text))
r=a.post(EA+'/guests',['full_name','company','email'],{'event_id':idB,'full_name':'Intruder','email':'intruder@example.test'}); T('Acme cannot add a guest to the Bravo event', blocked(r), a.loc(r))
T('no guest appeared on Bravo', 'Intruder' not in clean(sa.get(EB+'/guests').text))
r=a.post(EA+'/registrations',['full_name','email','job_title'],{'event_id':idB,'full_name':'Intruder Two','email':'intruder2@example.test'}); T('Acme cannot register someone for the Bravo event', blocked(r), a.loc(r))
T('no registration appeared on Bravo', 'Intruder Two' not in clean(sa.get(EB+'/registrations').text))
r=a.post('/admin/events',['title','capacity'],{'title':'Sneaky','client_id':BRAVO}); T('Acme cannot create an event inside Bravo by sending its client id', 'Sneaky' not in clean(sa.get('/admin/events').text), a.loc(r))
T('and the error says so', 'your clients' in a.loc(r) or 'choose' in a.loc(r).lower(), a.loc(r))

# ---------------------------------------------------------------- 5. Pages only the Super Admin has
for p in ('/admin/clients','/admin/roles','/admin/platform'):
    T(f'Acme admin cannot open {p}', blocked(a.get(p)), a.get(p).status_code)
    T(f'Super Admin opens {p}', sa.get(p).status_code==200, sa.get(p).status_code)
T('the Clients link is only in the Super Admin\'s menu', 'href="/admin/clients"' in sa.get('/admin').text and 'href="/admin/clients"' not in a.get('/admin').text)
T('Roles & access is not in an admin\'s menu', 'href="/admin/roles"' not in a.get('/admin').text and 'href="/admin/roles"' in sa.get('/admin').text)
T('an admin cannot change email wording', 'Save template' not in a.get('/admin/emails').text and 'Save template' in sa.get('/admin/emails').text)
forms=[x for x in sa.forms('/admin/emails') if 'key' in x[1] and 'subject' in x[1]]
if forms:
    k,fl,_=forms[0]
    # the admin has no form, so call the same action with the Super Admin's action id
    r=a.s.post(B+'/admin/emails',files={k:(None,''),**{n:(None,str(v)+(' X' if n=='subject' else '')) for n,v in fl.items()}},allow_redirects=False)
    T('an admin cannot save an email template by calling the action', blocked(r) or 'saved' not in a.loc(r).lower(), a.loc(r))
    T('the template is unchanged', ' X' not in sa.get('/admin/emails').text.split(fl['key'])[1][:400] if 'key' in fl else True)

# ---------------------------------------------------------------- 6. Team members an admin adds stay in that client
r=a.post('/admin/users',['full_name','email','role'],{'full_name':'Dina Desk','email':'acme.desk@eventora.test','role':'reception','event_id':idA,'password':PW}); T('Acme admin adds a registration desk person', 'now has the' in a.loc(r), a.loc(r))
d=C(); d.login('acme.desk@eventora.test',PW)
T('the desk person opens the Acme desk', d.get('/reception/acme-launch').status_code==200, d.get('/reception/acme-launch').status_code)
T('and cannot open the Bravo desk', d.get('/reception/bravo-gala').status_code!=200)
T('nor the Bravo event in the admin', d.get(EB).status_code!=200 and d.get(EB+'/guests').status_code!=200)
r=a.post('/admin/users',['full_name','email','role'],{'full_name':'Evil Desk','email':'evil.desk@eventora.test','role':'reception','event_id':idB,'password':PW}); T('Acme admin cannot give a role on a Bravo event', 'not found' in a.loc(r) or blocked(r), a.loc(r))
T('no such person was made', 'evil.desk' not in clean(sa.get('/admin/users').text))
r=a.post('/admin/users',['full_name','email','role'],{'full_name':'Phil Photo','email':'acme.photo@eventora.test','role':'photographer','password':PW}); T('Acme admin adds a photographer (organisation role)', 'now has the' in a.loc(r), a.loc(r))
ph=C(); ph.login('acme.photo@eventora.test',PW)
T('the photographer opens the photo page', ph.get('/photographer').status_code in (200,),ph.get('/photographer').status_code)
r=a.post('/admin/users',['full_name','email','role'],{'full_name':'Adam Admin','email':'adam.admin@eventora.test','role':'admin','password':PW}); T('an admin cannot create another admin', 'Only an owner' in a.loc(r) or 'Only' in a.loc(r), a.loc(r))
r=a.post('/admin/users',['full_name','email','role'],{'full_name':'Sue Super','email':'sue.super@eventora.test','role':'super_admin','password':PW}); T('an admin cannot create a Super Admin', 'Only a Super Admin' in a.loc(r), a.loc(r))
ua=clean(a.get('/admin/users').text); ub=clean(b.get('/admin/users').text); us=clean(sa.get('/admin/users').text)
T('Acme sees its own people', 'acme.desk@eventora.test' in ua and 'acme.photo@eventora.test' in ua and 'acme.admin@eventora.test' in ua)
T('Acme does not see the Bravo people, the Default team or the platform team', all(x not in ua for x in ('bravo.admin@eventora.test','>admin@eventora.test<','superadmin@eventora.test','owner@eventora.test','>photographer@eventora.test<')), [x for x in ('bravo.admin@eventora.test','superadmin@eventora.test','owner@eventora.test','photographer@eventora.test') if x in ua])
T('Bravo does not see Acme\'s people', 'acme.' not in ub and 'bravo.admin@eventora.test' in ub)
T('Super Admin sees everyone', all(x in us for x in ('acme.desk@eventora.test','bravo.admin@eventora.test','superadmin@eventora.test','owner@eventora.test')))
T('the Super Admin\'s list names each person\'s client', 'Acme Corp' in us and 'Bravo Ltd' in us and 'Client</th>' in us)
T('an admin\'s add-person form has no event of another client', 'Bravo Gala' not in a.get('/admin/users').text and DEMO_TITLE not in a.get('/admin/users').text)

# Opening or changing someone from another client
def uid(c,email):
    m=re.search(r'href="/admin/users/([0-9a-f-]{36})"><b>[^<]*</b></a><div class="muted small">%s<'%re.escape(email),clean(c.get('/admin/users').text))
    return m.group(1) if m else None
bid=uid(sa,'bravo.admin@eventora.test'); did=uid(sa,'acme.desk@eventora.test'); sid=uid(sa,'superadmin@eventora.test'); oid=uid(sa,'owner@eventora.test')
T('found the ids', all((bid,did,sid,oid)), (bid,did,sid,oid))
T('Acme cannot open a Bravo person', a.get('/admin/users/'+bid).status_code==404, a.get('/admin/users/'+bid).status_code)
T('Acme cannot open the Super Admin or Owner', a.get('/admin/users/'+sid).status_code==404 and a.get('/admin/users/'+oid).status_code==404)
T('Acme opens its own desk person', a.get('/admin/users/'+did).status_code==200)
T('Super Admin opens anyone', sa.get('/admin/users/'+bid).status_code==200)
pf=[x for x in a.forms('/admin/users/'+did) if 'full_name' in x[1] and 'phone' in x[1]][0]
def forge(c,form,**over):
    k,fl,_=form; payload={**fl,**over}
    return c.s.post(B+'/admin/users/'+did,files={k:(None,''),**{n:(None,str(v)) for n,v in payload.items()}},allow_redirects=False)
r=forge(a,pf,id=bid,full_name='Pwned Ben'); T('Acme cannot rename a Bravo person by sending his id', 'only manage' in a.loc(r) or blocked(r), a.loc(r))
T('he kept his name', 'Pwned' not in clean(sa.get('/admin/users/'+bid).text))
pw=[x for x in a.forms('/admin/users/'+did) if 'confirm' in x[1]][0]
r=forge(a,pw,id=bid,password='Hacked12345',confirm='Hacked12345'); T('Acme cannot set a Bravo person\'s password', 'only manage' in a.loc(r) or blocked(r), a.loc(r))
T('the Bravo admin still logs in with the old password', not C().login('bravo.admin@eventora.test',PW).startswith('/login'))
st=[x for x in a.forms('/admin/users/'+did) if x[1].get('status')][0]
r=forge(a,st,id=bid); T('Acme cannot deactivate a Bravo person', 'only manage' in a.loc(r) or blocked(r), a.loc(r))
T('he is still active', not C().login('bravo.admin@eventora.test',PW).startswith('/login'))
r=a.post('/admin/users',['full_name','email','role'],{'full_name':'Ben','email':'bravo.admin@eventora.test','role':'photographer'}); T('Acme cannot pull a Bravo person into its team by email', 'cannot be added' in a.loc(r), a.loc(r))
T('Bravo\'s admin gained no role', 'Photographer' not in clean(sa.get('/admin/users/'+bid).text).split('Add a role')[0])
rm=[x for x in a.forms('/admin/users/'+did) if x[1].get('id') and len(x[1])==1][0]
mid=[x for x in sa.forms('/admin/users/'+bid) if x[1].get('id') and len(x[1])==1][0][1]['id']
r=a.s.post(B+'/admin/users/'+did,files={rm[0]:(None,''),'id':(None,mid)},allow_redirects=False); T('Acme cannot remove a Bravo person\'s role', 'only manage' in a.loc(r) or blocked(r), a.loc(r))
T('Bravo\'s admin still has the Admin role', 'Admin' in clean(sa.get('/admin/users/'+bid).text))

# ---------------------------------------------------------------- 7. Guests and their registrations
r=a.post(EA+'/registrations',['full_name','email','job_title'],{'full_name':'Gia Guest','email':'gia.guest@example.test','company':'GiaCo'}); T('Acme registers a guest', 'Registration added' in a.loc(r), a.loc(r))
T('Acme sees the guest', 'Gia Guest' in clean(a.get(EA+'/registrations').text))
T('Bravo cannot see that guest in Users', 'gia.guest@example.test' not in clean(b.get('/admin/users').text))
T('Acme sees the guest in Users', 'gia.guest@example.test' in clean(a.get('/admin/users').text))
r=b.post(EB+'/registrations',['full_name','email','job_title'],{'full_name':'Gia Guest','email':'gia.guest@example.test','company':'GiaCo'}); T('Bravo registers the same person', 'Registration added' in b.loc(r), b.loc(r))
T('a person who joined two clients is no longer managed by either admin', 'gia.guest@example.test' not in clean(a.get('/admin/users').text) and 'gia.guest@example.test' not in clean(b.get('/admin/users').text))
T('but the Super Admin still manages that person', 'gia.guest@example.test' in clean(sa.get('/admin/users').text))
T('each client\'s event shows only its own registrations', 'Gia Guest' in clean(b.get(EB+'/registrations').text) and 'Intruder' not in clean(b.get(EB+'/registrations').text))

# ---------------------------------------------------------------- 8. Emails and the audit log
ema=clean(a.get('/admin/emails').text); emb=clean(b.get('/admin/emails').text); ems=clean(sa.get('/admin/emails').text)
T('Acme sees the emails sent to its people', 'acme.desk@eventora.test' in ema or 'acme.photo@eventora.test' in ema or 'gia.guest@example.test' in ema)
T('Acme sees no email sent for Bravo', 'bravo.admin@eventora.test' not in ema)
T('Bravo sees no email sent for Acme', 'acme.desk@eventora.test' not in emb and 'acme.photo@eventora.test' not in emb and 'acme.admin@eventora.test' not in emb)
T('Super Admin sees every email', 'bravo.admin@eventora.test' in ems and 'acme.admin@eventora.test' in ems, [x for x in ('bravo.admin@eventora.test','acme.admin@eventora.test') if x not in ems])
au_a=clean(a.get('/admin/audit').text); au_b=clean(b.get('/admin/audit').text); au_s=clean(sa.get('/admin/audit?q=Bravo').text)
T('the audit log opens for an admin', a.get('/admin/audit').status_code==200)
T('Acme\'s audit log shows its own work', 'Acme Launch' in au_a or 'acme.desk' in au_a or 'Dina Desk' in au_a, au_a[:300])
T('Acme\'s audit log shows nothing of Bravo', 'bravo' not in au_a.lower(), [m for m in re.findall(r'(?i)bravo[^<]{0,30}',au_a)][:3])
T('Bravo\'s audit log shows nothing of Acme', 'Acme Launch' not in au_b and 'acme.desk' not in au_b and 'Dina Desk' not in au_b)
T('the Super Admin\'s audit log has the Bravo entries', 'Bravo' in au_s)
T('the Acme "Who" filter lists only Acme people', 'Ben Admin' not in au_a and 'Sam Superadmin' not in au_a and 'Olivia Owner' not in au_a)
ova2=clean(a.get('/admin').text)
T('Acme\'s recent activity names nobody from Bravo', 'Ben Admin' not in ova2)

# ---------------------------------------------------------------- 9. Archive and restore
r=sa.post('/admin/clients/'+BRAVO,{'status':'archived'},None); T('Super Admin archives Bravo', 'archived' in sa.loc(r).lower(), sa.loc(r))
T('Bravo admin loses the event list', 'Bravo Gala' not in clean(b.get('/admin/events').text))
T('and cannot open the event', b.get(EB).status_code!=200)
T('the Super Admin still sees the Bravo event', 'Bravo Gala' in clean(sa.get('/admin/events').text))
r=b.post('/admin/events',['title','capacity'],{'title':'Bravo Secret'}); T('an archived client\'s admin cannot create events', 'Bravo Secret' not in clean(sa.get('/admin/events').text), b.loc(r))
r=sa.post('/admin/clients/'+BRAVO,{'status':'active'},None); T('Super Admin restores Bravo', 'active again' in sa.loc(r), sa.loc(r))
T('Bravo\'s admin has the event back', 'Bravo Gala' in clean(b.get('/admin/events').text) and b.get(EB).status_code==200)
T('the Default client cannot be archived', 'cannot be archived' in sa.loc(sa.post('/admin/clients/'+re.search(r'href="/admin/clients/([0-9a-f-]{36})"><b>Default client',sa.get('/admin/clients').text).group(1),{'status':'archived'},None)))

# ---------------------------------------------------------------- 10. A person with two clients (one admin for two clients) sees both
r=sa.post('/admin/clients/'+BRAVO,['client_id','email','full_name'],{'full_name':'Ann Admin','email':'acme.admin@eventora.test'}); T('one person can admin two clients', 'also an Admin of Bravo' in sa.loc(r), sa.loc(r))
ea2=clean(a.get('/admin/events').text)
T('that admin now sees both clients\' events', 'Acme Launch' in ea2 and 'Bravo Gala' in ea2 and DEMO_TITLE not in ea2, [t for t in ('Acme Launch','Bravo Gala',DEMO_TITLE) if t in ea2])
T('and must choose a client when creating an event', 'Choose the client this event is for' in a.get('/admin/events').text)
r=a.post('/admin/events',['title','capacity'],{'title':'No Client Event','client_id':''}); T('creating without a client is refused', 'choose the client' in a.loc(r).lower() or 'No Client Event' not in clean(sa.get('/admin/events').text), a.loc(r))
r=a.post('/admin/events',['title','capacity'],{'title':'Both Clients Event','client_id':BRAVO}); T('and can create one for Bravo', '/admin/events/both-clients-event' in a.loc(r), a.loc(r))
T('that event belongs to Bravo', 'Both Clients Event' in clean(sa.get('/admin/clients/'+BRAVO).text) and 'Both Clients Event' not in clean(sa.get('/admin/clients/'+ACME).text))

print(f'\nPASSED {P} FAILED {F}')
