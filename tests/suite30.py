import sys, re, os, json, time, subprocess; sys.path.insert(0,'.')
from lib import *
# Patch 25: the Super Admin moves events that already exist into a client (ticking them on the client's page, or one from the event's own page). The client it came from loses them
# at once, and so does the team that worked on them there. Also: the Default client's Admin sees every client; the Owner role is gone.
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
dflt=C(); dflt.login('admin@eventora.test')      # admin of the Default client, where every older event lives
def eid(c,slug): return re.search(r'name="event_id" value="([0-9a-f-]{36})"',c.get('/admin/events/'+slug).text).group(1)

# ---------------------------------------------------------------- 1. Two clients, each with an admin; an older event with a team, a guest and an email
sa.post('/admin/clients',['name','contact_name'],{'name':'Access Corp'}); sa.post('/admin/clients',['name','contact_name'],{'name':'Zeta Ltd'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
ACC,ZET=ids['Access Corp'],ids['Zeta Ltd']
DEF=ids['Default client']
sa.post('/admin/clients/'+ACC,['client_id','email','full_name'],{'full_name':'Ada Access','email':'access.admin@eventora.test','password':PW})
sa.post('/admin/clients/'+ZET,['client_id','email','full_name'],{'full_name':'Zed Zeta','email':'zeta.admin@eventora.test','password':PW})
acc=C(); T('Access admin logs in', not acc.login('access.admin@eventora.test',PW).startswith('/login'))
zet=C(); zet.login('zeta.admin@eventora.test',PW)

r=dflt.post('/admin/events',['title','capacity'],{'title':'Old Co Event','capacity':'40'}); T('the Default admin creates an event', '/admin/events/old-co-event' in dflt.loc(r), dflt.loc(r))
EV='/admin/events/old-co-event'; evid=eid(dflt,'old-co-event')
r=dflt.post('/admin/users',['full_name','email','role'],{'full_name':'Dora Desk','email':'old.desk@eventora.test','role':'reception','event_id':evid,'password':PW}); T('the Default admin gives a desk person that event', 'old.desk' in clean(dflt.get('/admin/users').text), dflt.loc(r))
desk=C(); desk.login('old.desk@eventora.test',PW)
T('the desk person opens the event desk', desk.get('/reception/old-co-event').status_code==200, desk.get('/reception/old-co-event').status_code)
r=sa.post(EV+'/registrations',['full_name','email','job_title'],{'full_name':'Gita Guest','email':'gita.guest@example.test'}); T('a guest is registered', 'Gita Guest' in clean(sa.get(EV+'/registrations').text), sa.loc(r))
mails_before=clean(sa.get('/admin/emails').text)
had_mail='gita.guest@example.test' in mails_before
T('the guest\'s confirmation email exists before the move (so the email checks run)', had_mail)

# ---------------------------------------------------------------- 2. Before the move: the event is the Default client's alone
T('Access admin does not see the event', 'Old Co Event' not in clean(acc.get('/admin/events').text) and acc.get(EV).status_code!=200)
T('Zeta admin does not see the event', 'Old Co Event' not in clean(zet.get('/admin/events').text) and zet.get(EV).status_code!=200)
T('the Default admin sees the event', 'Old Co Event' in clean(dflt.get('/admin/events').text) and dflt.get(EV).status_code==200)
em=C(); em.login('eventmanager@eventora.test')
T('the client page offers it, listed under the client it is in now', 'Old Co Event' in sa.get('/admin/clients/'+ACC).text and 'Now in Default client' in clean(sa.get('/admin/clients/'+ACC).text))
T('the Super Admin\'s event page shows a Client card', 'id="mv_client"' in sa.get(EV).text)
T('an admin\'s event page has no Client card', 'id="mv_client"' not in dflt.get(EV).text)
T('an admin\'s Clients page is closed', blocked(acc.get('/admin/clients/'+ACC)) and blocked(acc.get('/admin/clients')))

# ---------------------------------------------------------------- 3. Nobody but the Super Admin can move an event (even by calling the action)
f=sa.find('/admin/clients/'+ACC,['client_id','back'])
T('the move form exists on the client page', f is not None)
aid=f[0]
def forge(c, path, event_id, client_id, extra=None):
    files={aid:(None,''),'event_id':(None,event_id),'client_id':(None,client_id)}
    for k,v in (extra or {}).items(): files[k]=(None,v)
    return c.s.post(B+path,files=files,allow_redirects=False)
for who,c in (('the Default admin',dflt),('the Access admin',acc),('the Zeta admin',zet)):
    r=forge(c,'/admin/events',evid,ACC); T(who+' cannot move the event by calling the action', blocked(r) or 'now belongs' not in c.loc(r), c.loc(r))
T('nothing moved: still the Default client\'s', 'Old Co Event' in clean(dflt.get('/admin/events').text) and 'Old Co Event' not in clean(acc.get('/admin/events').text))
r=forge(C(),'/login',evid,ACC); T('a stranger who is not logged in cannot call it either', 'now belongs' not in C().loc(r) and 'now belongs' not in r.headers.get('location',''), r.status_code)
T('and the event is still in Default after that', 'Old Co Event' in clean(dflt.get('/admin/events').text))

# ---------------------------------------------------------------- 4. The Super Admin moves it into Access
r=sa.post('/admin/clients/'+ACC,['client_id','back'],{'event_id':evid}); loc=sa.loc(r)
T('the move is confirmed and says who lost it', 'now belongs to Access Corp' in loc and 'Default client can no longer see it' in loc, loc)
T('it says the Default team lost access', '1 person' in loc or 'no longer has access' in loc, loc)
ea=clean(acc.get('/admin/events').text); ed=clean(dflt.get('/admin/events').text)
T('Access admin now sees the event', 'Old Co Event' in ea and acc.get(EV).status_code==200)
T('Access admin can open its tabs', all(acc.get(EV+t).status_code==200 for t in ('/registrations','/guests','/setup')), [acc.get(EV+t).status_code for t in ('/registrations','/guests','/setup')])
T('the guest moved with it', 'Gita Guest' in clean(acc.get(EV+'/registrations').text))
T('the Default admin keeps seeing it (they see every client)', 'Old Co Event' in ed and dflt.get(EV).status_code==200 and 'Gita Guest' in clean(dflt.get(EV+'/registrations').text))
T('the Default team (not an admin) no longer sees it', 'Old Co Event' not in clean(em.get('/admin/events').text) and em.get(EV).status_code!=200 and em.get(EV+'/registrations').status_code!=200, (em.get(EV).status_code,))
T('Zeta admin still cannot see it', 'Old Co Event' not in clean(zet.get('/admin/events').text) and zet.get(EV).status_code!=200)
T('the Default team member who worked on it lost access', desk.get('/reception/old-co-event').status_code!=200 and desk.get(EV).status_code!=200, desk.get('/reception/old-co-event').status_code)
T('Access\'s Clients page lists it, Default\'s no longer does', 'href="/admin/events/old-co-event"' in sa.get('/admin/clients/'+ACC).text.split('Events (')[1].split('+ Add existing events')[0] and 'href="/admin/events/old-co-event"' not in sa.get('/admin/clients/'+DEF).text.split('Events (')[1].split('+ Add existing events')[0])
T('the Super Admin\'s list names the new client on it', re.search(r'Old Co Event.{0,400}?Access Corp',clean(sa.get('/admin/events').text),re.S) is not None)
if had_mail:
    T('the guest\'s email moved to the Access admin\'s Emails', 'gita.guest@example.test' in clean(acc.get('/admin/emails').text))
    T('and is not in the Zeta admin\'s Emails', 'gita.guest@example.test' not in clean(zet.get('/admin/emails').text))
T('the Super Admin still sees every email', 'gita.guest@example.test' in clean(sa.get('/admin/emails').text) or not had_mail)

# ---------------------------------------------------------------- 5. The record of it
au_s=clean(sa.get('/admin/audit').text); au_z=clean(zet.get('/admin/audit').text)
T('the Super Admin\'s audit log records the move', 'Moved the event Old Co Event to the client Access Corp' in au_s, au_s[:200])
T('another client\'s admin does not see the move or the new client\'s name', 'Access Corp' not in au_z and 'Moved the event' not in au_z)
T('nothing of the old client\'s name is shown to the new one', 'Default client' not in clean(acc.get('/admin/audit').text))

# ---------------------------------------------------------------- 6. Edge cases
r=sa.post('/admin/clients/'+ACC,['client_id','back'],{'event_id':evid}); T('moving into the client it is already in just says so', 'already belongs to Access Corp' in sa.loc(r), sa.loc(r))
r=sa.post('/admin/clients/'+ACC,['client_id','back'],{'event_id':'not-an-id'}); T('a made-up event id is refused', 'choose the event' in sa.loc(r).lower(), sa.loc(r))
r=sa.post('/admin/clients/'+ACC,['client_id','back'],{'event_id':'00000000-0000-4000-8000-000000000000'}); T('an event that does not exist is refused', 'choose the event' in sa.loc(r).lower(), sa.loc(r))
r=sa.post('/admin/clients/'+ACC,['client_id','back'],{'client_id':'not-an-id','event_id':evid}); T('a made-up client id is refused', '/admin/clients' in sa.loc(r) and 'now belongs' not in sa.loc(r), sa.loc(r))
sa.post('/admin/clients/'+ZET,{'status':'archived'},None)
f2=sa.find(EV,['client_id','event_id','back'])
T('an archived client is greyed out in the event\'s Client card', re.search(r'<option[^>]*value="%s"[^>]*disabled'%ZET,sa.get(EV).text) is not None or 'Zeta Ltd (archived)' in clean(sa.get(EV).text))
r=sa.s.post(B+EV,files={f2[0]:(None,''),'event_id':(None,evid),'client_id':(None,ZET),'back':(None,'event')},allow_redirects=False); T('an archived client cannot receive an event', 'archived' in sa.loc(r).lower() and 'now belongs' not in sa.loc(r), sa.loc(r))
T('so it stayed with Access', 'Old Co Event' in clean(acc.get('/admin/events').text) and 'Old Co Event' not in clean(zet.get('/admin/events').text))
sa.post('/admin/clients/'+ZET,{'status':'active'},None)

# ---------------------------------------------------------------- 7. Moving from the event's own page, and a client's own team keeps working
r=acc.post('/admin/users',['full_name','email','role'],{'full_name':'Ari Access Desk','email':'access.desk@eventora.test','role':'reception','event_id':evid,'password':PW}); T('the Access admin adds a desk person to the moved event', 'access.desk' in clean(acc.get('/admin/users').text), acc.loc(r))
ad=C(); ad.login('access.desk@eventora.test',PW)
T('that person opens the desk', ad.get('/reception/old-co-event').status_code==200)
f2=sa.find(EV,['client_id','event_id','back'])
r=sa.s.post(B+EV,files={f2[0]:(None,''),'event_id':(None,evid),'client_id':(None,ZET),'back':(None,'event')},allow_redirects=False); loc=sa.loc(r)
T('the Super Admin moves it to Zeta from the event page and lands back on it', loc.startswith(EV) and 'now belongs to Zeta Ltd' in loc and 'Access Corp can no longer see it' in loc, loc)
T('Zeta admin now has it', 'Old Co Event' in clean(zet.get('/admin/events').text) and zet.get(EV+'/registrations').status_code==200 and 'Gita Guest' in clean(zet.get(EV+'/registrations').text))
T('Access admin lost it, the guest and the team', 'Old Co Event' not in clean(acc.get('/admin/events').text) and acc.get(EV).status_code!=200 and 'Gita Guest' not in clean(acc.get(EV+'/registrations').text))
T('the Access desk person lost it too', ad.get('/reception/old-co-event').status_code!=200 and ad.get(EV).status_code!=200)
T('Zeta admin gets no Client card', 'id="mv_client"' not in zet.get(EV).text)
T('the Default admin still sees it after the second move', 'Old Co Event' in clean(dflt.get('/admin/events').text))
T('Access\'s users list no longer holds the desk person\'s event access or the Zeta admin', 'zeta.admin' not in clean(acc.get('/admin/users').text))
T('the Default client\'s and Access\'s other pages are unaffected', dflt.get('/admin/events').status_code==200 and acc.get('/admin/events').status_code==200)

# ---------------------------------------------------------------- 8. Moving a seeded (demo) event, with its many registrations
demo='demo-summit-2027'; did=eid(sa,demo)
T('the Default team sees the demo event first', 'Eventora Demo Summit 2027' in clean(em.get('/admin/events').text))
r=sa.post('/admin/clients/'+ACC,['client_id','back'],{'event_id':did}); T('the Super Admin moves the demo event into Access', 'now belongs to Access Corp' in sa.loc(r), sa.loc(r))
ea=clean(acc.get('/admin/events').text)
T('Access has the demo event with its registrations', 'Eventora Demo Summit 2027' in ea and re.search(r'Eventora Demo Summit 2027.{0,300}?<td>10</td>',clean(sa.get('/admin/clients/'+ACC).text),re.S) is not None, ea[:200])
T('the Default team (not admin) lost it', 'Eventora Demo Summit 2027' not in clean(em.get('/admin/events').text) and em.get('/admin/events/'+demo).status_code!=200)
T('the Default admin still sees it', 'Eventora Demo Summit 2027' in clean(dflt.get('/admin/events').text))
T('Zeta never saw it', 'Eventora Demo Summit 2027' not in clean(zet.get('/admin/events').text))
T('a client that has events has no Delete button', 'Delete client' not in sa.get('/admin/clients/'+ZET).text)
r=sa.post('/admin/clients',['name','contact_name'],{'name':'Empty Co'}); T('a new empty client can be deleted', 'Delete client' in sa.get(sa.loc(r)).text, sa.loc(r))
# ---------------------------------------------------------------- 9. Several events at once
r1=dflt.post('/admin/events',['title','capacity'],{'title':'Multi One','capacity':'10'}); r2=dflt.post('/admin/events',['title','capacity'],{'title':'Multi Two','capacity':'10'})
m1=eid(dflt,'multi-one'); m2=eid(dflt,'multi-two')
f=sa.find('/admin/clients/'+ZET,['client_id','back'])
T('the client page lists events as tick boxes', f is not None and re.search(r'<input[^>]*type="checkbox"[^>]*name="event_id"|<input[^>]*name="event_id"[^>]*type="checkbox"',sa.get('/admin/clients/'+ZET).text) is not None)
r=sa.s.post(B+'/admin/clients/'+ZET,files=[(f[0],(None,'')),('client_id',(None,ZET)),('back',(None,'client')),('event_id',(None,m1)),('event_id',(None,m2)),('event_id',(None,''))],allow_redirects=False)
T('two ticked events move together', '2 events now belong to Zeta Ltd' in sa.loc(r), sa.loc(r))
ez=clean(zet.get('/admin/events').text)
T('Zeta sees both', 'Multi One' in ez and 'Multi Two' in ez and zet.get('/admin/events/multi-one').status_code==200)
T('Access sees neither', 'Multi One' not in clean(acc.get('/admin/events').text) and acc.get('/admin/events/multi-two').status_code!=200)
T('the Default team does not see them either', 'Multi One' not in clean(em.get('/admin/events').text) and em.get('/admin/events/multi-one').status_code!=200)
r=sa.s.post(B+'/admin/clients/'+ZET,files=[(f[0],(None,'')),('client_id',(None,ZET)),('back',(None,'client'))],allow_redirects=False)
T('ticking nothing is refused', 'choose the event' in sa.loc(r).lower(), sa.loc(r))
r=sa.s.post(B+'/admin/clients/'+ZET,files=[(f[0],(None,'')),('client_id',(None,ZET)),('back',(None,'client')),('event_id',(None,m1)),('event_id',(None,m2))],allow_redirects=False)
T('ticking events already there just says so', 'already belong to Zeta Ltd' in sa.loc(r), sa.loc(r))
T('an empty client page opens its picker', 'Delete client' in sa.get(sa.loc(sa.post('/admin/clients',['name','contact_name'],{'name':'Fresh Co'}))).text and '<details open' in sa.get(sa.loc(sa.post('/admin/clients',['name','contact_name'],{'name':'Fresh Two'}))).text)

# ---------------------------------------------------------------- 10. The Default client's Admin sees every client (the company's own team)
ed=clean(dflt.get('/admin/events').text)
T('the Default admin\'s list holds every client\'s events', all(t in ed for t in ('Old Co Event','Multi One','Eventora Demo Summit 2027')), [t for t in ('Old Co Event','Multi One','Eventora Demo Summit 2027') if t not in ed])
T('and names the client on each', 'Zeta Ltd' in ed and 'Access Corp' in ed)
T('the sidebar says All clients', 'All clients' in dflt.get('/admin').text)
T('the Default admin opens another client\'s tabs', all(dflt.get('/admin/events/multi-one'+t).status_code==200 for t in ('','/registrations','/guests','/setup')))
ud=clean(dflt.get('/admin/users').text)
T('the Default admin sees every client\'s people', all(x in ud for x in ('access.admin@eventora.test','zeta.admin@eventora.test','old.desk@eventora.test','Gita Guest')), [x for x in ('access.admin@eventora.test','zeta.admin@eventora.test','old.desk@eventora.test','Gita Guest') if x not in ud])
T('but not the Super Admin', 'superadmin@eventora.test' not in ud and 'Sam Superadmin' not in ud)
sid=re.search(r'href="/admin/users/([0-9a-f-]{36})"[^>]*><b>Sam Superadmin',clean(sa.get('/admin/users').text)) or re.search(r'/admin/users/([0-9a-f-]{36})"[^>]*><b>Sam',sa.get('/admin/users').text)
T('the Default admin cannot open the Super Admin\'s account', dflt.get('/admin/users/'+sid.group(1)).status_code==404 if sid else False)
for pth in ('/admin/clients','/admin/roles','/admin/platform'):
    T(f'the Default admin cannot open {pth}', blocked(dflt.get(pth)), dflt.get(pth).status_code)
T('no Clients link in their menu', 'href="/admin/clients"' not in dflt.get('/admin').text)
T('no Move controls for them', 'id="mv_client"' not in dflt.get('/admin/events/multi-one').text)
r=dflt.post('/admin/users',['full_name','email','role'],{'full_name':'Default Made','email':'dmade.admin@eventora.test','role':'admin','password':PW}); T('the Default admin cannot hand out the Admin role', 'Only a Super Admin' in dflt.loc(r), dflt.loc(r))
T('the New event form offers every client', all(n in dflt.get('/admin/events').text for n in ('Access Corp','Zeta Ltd','Default client')))
r=dflt.post('/admin/events',['title','capacity'],{'title':'Made By Default For Zeta','client_id':ZET}); T('the Default admin creates an event for Zeta', '/admin/events/made-by-default-for-zeta' in dflt.loc(r), dflt.loc(r))
T('it belongs to Zeta', 'Made By Default For Zeta' in clean(zet.get('/admin/events').text) and 'Made By Default For Zeta' not in clean(acc.get('/admin/events').text))
r=dflt.post('/admin/users',['full_name','email','role'],{'full_name':'Zed Desk','email':'zeta.desk@eventora.test','role':'photographer','client_id':ZET,'password':PW}); T('the Default admin adds a person to Zeta', 'zeta.desk@eventora.test' in clean(zet.get('/admin/users').text), dflt.loc(r))
T('and Access does not see that person', 'zeta.desk' not in clean(acc.get('/admin/users').text))
# the other admins are still shut in
T('Access admin still cannot open Zeta\'s event', acc.get('/admin/events/multi-one').status_code!=200)
T('Access admin still cannot open a Default event', acc.get('/admin/events/founders-meetup-2027').status_code!=200)
T('Zeta admin cannot see Access\'s people', 'access.admin' not in clean(zet.get('/admin/users').text) and 'old.desk' not in clean(zet.get('/admin/users').text))
T('the Default team (not admin) sees no other client\'s people', 'zeta.admin' not in clean(em.get('/admin/users').text) if em.get('/admin/users').status_code==200 else True)

# ---------------------------------------------------------------- 11. There is no Owner
T('the old Owner login is gone', 'incorrect' in C().login('owner@eventora.test').lower() or C().login('owner@eventora.test').startswith('/login'))
rp=sa.get('/admin/roles').text; up=sa.get('/admin/users').text; pp=sa.get('/admin/platform').text
T('Roles & access lists no Owner', 'Owner' not in clean(rp) and 'p__owner__' not in rp)
T('Users offers no Owner role', 'value="owner"' not in up and 'Owner' not in clean(up).split('Add a team member')[1][:1500])
T('the Platform page has no Owner', 'Owner' not in clean(pp))
r=sa.post('/admin/users',['full_name','email','role'],{'full_name':'Not Owner','email':'not.owner@eventora.test','role':'owner','password':PW}); T('the Owner role cannot be given', 'choose a role' in sa.loc(r).lower() or 'not.owner' not in clean(sa.get('/admin/users').text), sa.loc(r))
T('the Super Admin sees everything the Owner used to', all(sa.get(p).status_code==200 for p in ('/admin/clients','/admin/roles','/admin/platform','/admin/audit','/admin/emails')))

# ---------------------------------------------------------------- 12. People an admin creates stay inside their client
def uid_of(c,name):
    m=re.search(r'/admin/users/([0-9a-f-]{36})"[^>]*><b>'+re.escape(name)+'<',c.get('/admin/users?q='+name.split()[0]).text.replace('<!-- -->',''))
    return m.group(1) if m else None
def shut(r): return r.status_code!=200
mk=lambda c,name,email,role,event=None,client=None: c.post('/admin/users',['full_name','email','role'],{**{'full_name':name,'email':email,'role':role,'password':PW},**({'event_id':event} if event else {}),**({'client_id':client} if client else {})})
did=eid(sa,'demo-summit-2027')
mk(acc,'Ari Access Photo','access.photo@eventora.test','photographer'); mk(acc,'Ian Access Intern','access.intern@eventora.test','intern',did); mk(acc,'Rae Access Desk','access.rae@eventora.test','reception',did)
ul=clean(acc.get('/admin/users').text)
T('the Access admin\'s new people appear in their own list', all(x in ul for x in ('access.photo@','access.intern@','access.rae@')), ul[:200])
ph=C(); ph.login('access.photo@eventora.test',PW); it=C(); it.login('access.intern@eventora.test',PW); rd=C(); rd.login('access.rae@eventora.test',PW)
OTHERS=('old-co-event','multi-one','multi-two','founders-meetup-2027')   # Zeta's and the Default client's events
T('the new intern works on Access\'s own event', it.get('/staff/demo-summit-2027').status_code==200, it.get('/staff/demo-summit-2027').status_code)
T('the new desk person works on it too', rd.get('/reception/demo-summit-2027').status_code==200, rd.get('/reception/demo-summit-2027').status_code)
T('the new photographer opens the upload page', ph.get('/photographer').status_code==200)
for slug in OTHERS:
    T(f'the new intern cannot open {slug}', shut(it.get('/staff/'+slug)) and shut(it.get('/admin/events/'+slug)))
    T(f'the new desk person cannot open {slug}', shut(rd.get('/reception/'+slug)) and shut(rd.get('/admin/events/'+slug)))
    T(f'the new photographer cannot open {slug}', shut(ph.get('/admin/events/'+slug)) and shut(ph.get('/staff/'+slug)) and shut(ph.get('/reception/'+slug)))
pt=clean(ph.get('/photographer').text)
T('the photographer\'s page never names another client\'s event', not any(t in pt for t in ('Old Co Event','Multi One','Multi Two','Founders')), pt[:200])
for who,c in (('intern',it),('desk person',rd),('photographer',ph)):
    T(f'the new {who} cannot open the people lists, other clients or the audit log', all(shut(c.get(p)) for p in ('/admin/users','/admin/clients','/admin/audit','/admin/emails','/admin/platform')))
# forged attempts by the client's own admin: a user for another client, or a role on another client's event
r=mk(acc,'Forged Zeta','forged.zeta@eventora.test','photographer',None,ZET)
T('the Access admin cannot create a person inside Zeta', 'forged.zeta' not in clean(zet.get('/admin/users?q=forged').text), acc.loc(r))
fz=C(); fzl=fz.login('forged.zeta@eventora.test',PW)
T('if such a person was created they sit in Access and reach nothing of Zeta', shut(fz.get('/admin/events/multi-one')) and shut(fz.get('/staff/multi-one')), fzl)
r=mk(acc,'Forged Desk','forged.desk@eventora.test','reception',evid)
T('the Access admin cannot give a role on Zeta\'s event', 'forged.desk' not in clean(zet.get('/admin/users').text), acc.loc(r))
fd=C(); fdl=fd.login('forged.desk@eventora.test',PW)
T('and nobody called Forged Desk can open Zeta\'s desk', shut(fd.get('/reception/old-co-event')), fdl)
uz=clean(acc.get('/admin/users').text); us=clean(acc.get('/admin/users?q=zeta').text)
T('the Access admin\'s lists and search never show Zeta\'s admin, team or interns', not any(x in uz+us for x in ('zeta.admin','zeta.desk','Zed Zeta')), [x for x in ('zeta.admin','zeta.desk','Zed Zeta') if x in uz+us])
T('and Zeta\'s admin never sees Access\'s people', not any(x in clean(zet.get('/admin/users').text)+clean(zet.get('/admin/users?q=access').text) for x in ('access.photo','access.intern','access.rae','access.admin','Ada Access')))

# ---------------------------------------------------------------- 13. The Super Admin assigns people who already exist
def assign(c, path, uid, cid=None, as_='team'):
    for aid,fields,body in c.forms(path):
        if aid and 'name="as"' in body:
            files={aid:(None,'')}
            for k,v in fields.items(): files[k]=(None,str(v))
            files['user_id']=(None,uid)
            if cid: files['client_id']=(None,cid)
            files['as']=(None,as_)
            return c.s.post(B+path,files=files,allow_redirects=False)
    return None
def of(c,uid): return re.findall(r'data-confirm-title="Remove from ([^"?]+)\?"', c.get('/admin/users/'+uid).text)
def forge_assign(c, uid, cid, as_='team'):
    aid_=next(a for a,fl,b in sa.forms('/admin/clients/'+ACC) if a and 'name="as"' in b)
    return c.s.post(B+'/admin/clients',files={aid_:(None,''),'user_id':(None,uid),'client_id':(None,cid),'as':(None,as_)},allow_redirects=False)
maya=uid_of(sa,'Maya Eventmanager'); pia=uid_of(sa,'Pia Photographer')
T('both seeded people are found', bool(maya) and bool(pia), (maya,pia))
T('the person\'s page shows the Super Admin a Clients card, with the client they work for', '<h2>Clients</h2>' in sa.get('/admin/users/'+maya).text and of(sa,maya)==['Default client'], of(sa,maya))
T('the client page lists people who already exist, with their roles', 'Maya Eventmanager' in sa.get('/admin/clients/'+ACC).text and 'Assign someone who already exists' in clean(sa.get('/admin/clients/'+ACC).text))
T('Maya sees the Default events and not the demo event, which Access has', 'Founders' in clean(em.get('/admin/events').text) and shut(em.get('/admin/events/demo-summit-2027')))
for nm,c in (('the Default admin',dflt),('the Access admin',acc),('the Zeta admin',zet)):
    r=forge_assign(c,maya,ACC); T(nm+' cannot assign people by calling the action', of(sa,maya)==['Default client'] and shut(em.get('/admin/events/demo-summit-2027')), (c.loc(r),of(sa,maya)))
r=assign(sa,'/admin/clients/'+ACC,maya,ACC,'team'); loc=sa.loc(r)
T('the Super Admin adds Maya to Access as a team member', 'now works for Access Corp with the roles they already have' in loc, loc)
T('the notice says she also works for the Default client', 'also work for Default client' in loc, loc)
T('Maya now sees Access\'s event', em.get('/admin/events/demo-summit-2027').status_code==200 and 'Eventora Demo Summit 2027' in clean(em.get('/admin/events').text))
T('and the Default events she had', em.get('/admin/events/founders-meetup-2027').status_code==200)
T('and still nothing of Zeta', shut(em.get('/admin/events/multi-one')) and shut(em.get('/admin/events/old-co-event')))
T('someone who works for two clients is not in the Access admin\'s list', 'Maya' not in clean(acc.get('/admin/users').text) and shut(acc.get('/admin/users/'+maya)))
T('but the Default admin sees her', 'Maya' in clean(dflt.get('/admin/users').text))
r=assign(sa,'/admin/clients/'+ACC,maya,ACC,'team'); T('adding the same person again just says so', 'already works for' in sa.loc(r), sa.loc(r))
r=sa.s.post(B+'/admin/clients/'+ACC,files={next(a for a,fl,b in sa.forms('/admin/clients/'+ACC) if a and 'name="as"' in b):(None,''),'client_id':(None,ACC),'user_id':(None,'nope'),'as':(None,'team')},allow_redirects=False)
T('a made-up person is refused', 'choose a person' in sa.loc(r).lower(), sa.loc(r))
sam=uid_of(sa,'Sam Superadmin'); T('the Super Admin account cannot be assigned', sam is not None and 'is a Super Admin' in sa.loc(assign(sa,'/admin/clients/'+ACC,sam,ACC)))
# from the person's own page: take her out of Default, so Access is her only client
f=[(a,fl,b) for a,fl,b in sa.forms('/admin/users/'+maya) if a and 'Remove from Default client' in b][0]
r=sa.s.post(B+'/admin/users/'+maya,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()}},allow_redirects=False)
T('removing her from Default says so and stays on her page', '/admin/users/'+maya in sa.loc(r) and 'removed from Default client' in sa.loc(r), sa.loc(r))
T('Maya now works for Access alone', of(sa,maya)==['Access Corp'], of(sa,maya))
T('she lost the Default events', shut(em.get('/admin/events/founders-meetup-2027')) and 'Founders' not in clean(em.get('/admin/events').text))
T('she keeps Access\'s event', em.get('/admin/events/demo-summit-2027').status_code==200)
T('the Access admin sees her now, and the Zeta admin does not', 'Maya' in clean(acc.get('/admin/users').text) and 'Maya' not in clean(zet.get('/admin/users').text))
T('the Access admin can open her page but has no Clients card on it', acc.get('/admin/users/'+maya).status_code==200 and '<h2>Clients</h2>' not in acc.get('/admin/users/'+maya).text)
T('the Zeta admin cannot open her page', shut(zet.get('/admin/users/'+maya)))
# a second client: from the person's page this time
r=assign(sa,'/admin/users/'+maya,maya,ZET,'team'); T('adding her to Zeta from her own page works', 'now works for Zeta Ltd' in sa.loc(r) and sorted(of(sa,maya))==['Access Corp','Zeta Ltd'], (sa.loc(r),of(sa,maya)))
T('she now sees Zeta\'s events as well as Access\'s', em.get('/admin/events/multi-one').status_code==200 and em.get('/admin/events/demo-summit-2027').status_code==200)
T('but not the Default client\'s', shut(em.get('/admin/events/founders-meetup-2027')))
T('and neither client\'s admin lists her any more', 'Maya' not in clean(acc.get('/admin/users').text) and 'Maya' not in clean(zet.get('/admin/users').text))
f=[(a,fl,b) for a,fl,b in sa.forms('/admin/clients/'+ZET) if a and 'client_id' in fl and fl.get('user_id')==maya and 'name="as"' not in b]
T('the Zeta page has a Remove button for her', len(f)==1, len(f))
if f:
    r=sa.s.post(B+'/admin/clients/'+ZET,files={f[0][0]:(None,''),**{k:(None,str(v)) for k,v in f[0][1].items()}},allow_redirects=False)
    T('removing her from Zeta says so', 'removed from Zeta Ltd' in sa.loc(r), sa.loc(r))
T('she loses Zeta\'s events and keeps Access\'s', shut(em.get('/admin/events/multi-one')) and em.get('/admin/events/demo-summit-2027').status_code==200)
# a role given on one event goes when the person leaves the client
aid_acc=next(a for a,fl,b in sa.forms('/admin/clients/'+ACC) if a and 'name="as"' in b)
T('Rae (desk person on the demo event) works at the desk', rd.get('/reception/demo-summit-2027').status_code==200)
rae=uid_of(sa,'Rae Access Desk'); T('Rae is found and works for Access', bool(rae) and of(sa,rae)==['Access Corp'], (rae,of(sa,rae)))
f=[(a,fl,b) for a,fl,b in sa.forms('/admin/users/'+rae) if a and 'Remove from Access Corp' in b][0]
r=sa.s.post(B+'/admin/users/'+rae,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()}},allow_redirects=False)
T('removing Rae says her role on the client\'s events was removed too', 'removed from Access Corp' in sa.loc(r) and 'role' in sa.loc(r) and 'removed too' in sa.loc(r), sa.loc(r))
T('Rae can no longer open the desk of that event', shut(rd.get('/reception/demo-summit-2027')) and shut(rd.get('/admin/events/demo-summit-2027')))
T('the Access admin no longer lists her', 'access.rae' not in clean(acc.get('/admin/users').text))
# Admin assignment
pia_admin=assign(sa,'/admin/clients/'+ZET,pia,ZET,'admin')
T('a person who works for the Default client cannot be made the Admin of another client', 'Default client' in sa.loc(pia_admin) and 'sees every client' in sa.loc(pia_admin), sa.loc(pia_admin))
pc=C(); pc.login('photographer@eventora.test')
T('and nothing changed: she is no Admin', shut(pc.get('/admin/events')) and of(sa,pia)==['Default client'], of(sa,pia))
r=sa.post('/admin/clients/'+ZET,['client_id','email','full_name'],{'email':'photographer@eventora.test','full_name':'Pia Photographer'})
T('the same rule holds for adding an admin by email', 'sees every client' in sa.loc(r), sa.loc(r))
r=assign(sa,'/admin/clients/'+ZET,maya,ZET,'admin'); T('Maya (no longer in Default) can be made an Admin of Zeta', 'is now an Admin of Zeta Ltd' in sa.loc(r), sa.loc(r))
T('as an Admin of Access and Zeta she sees both and no other client', em.get('/admin/events/multi-one').status_code==200 and em.get('/admin/events/demo-summit-2027').status_code==200 and shut(em.get('/admin/events/founders-meetup-2027')), [em.get('/admin/events/'+s).status_code for s in ('multi-one','demo-summit-2027','founders-meetup-2027')])
T('and has no way into the Clients or Roles pages', shut(em.get('/admin/clients')) and shut(em.get('/admin/roles')) and shut(em.get('/admin/platform')))
r=assign(sa,'/admin/clients/'+DEF,maya,DEF,'team'); T('an Admin cannot be slipped into the Default client as a team member', 'would let them see every client' in sa.loc(r), sa.loc(r))
T('so she still has no view of Default events', shut(em.get('/admin/events/founders-meetup-2027')))
r=assign(sa,'/admin/clients/'+DEF,maya,DEF,'admin'); T('making her the Default client\'s Admin is possible, on purpose, and says what it means', 'is now an Admin of Default client' in sa.loc(r) and 'see every client' in sa.loc(r), sa.loc(r))
T('then she sees every client', em.get('/admin/events/founders-meetup-2027').status_code==200 and em.get('/admin/events/multi-one').status_code==200)
r=sa.post('/admin/clients',['name','contact_name'],{'name':'Shelf Co'}); shelf=sa.loc(r).split('?')[0].rsplit('/',1)[1]
sa.post('/admin/clients/'+shelf,{'status':'archived'},None)
r=assign(sa,'/admin/clients/'+shelf,pia,shelf,'team') if sa.get('/admin/clients/'+shelf).text.count('name="as"') else None
T('an archived client takes no people (the form is gone)', r is None or 'archived' in sa.loc(r).lower(), sa.loc(r) if r else '')
aid_=next(a for a,fl,b in sa.forms('/admin/clients/'+ACC) if a and 'name="as"' in b)
r=sa.s.post(B+'/admin/clients/'+shelf,files={aid_:(None,''),'client_id':(None,shelf),'user_id':(None,pia),'as':(None,'team')},allow_redirects=False)
T('and calling the action for it is refused', 'archived' in sa.loc(r).lower() and of(sa,pia)==['Default client'], (sa.loc(r),of(sa,pia)))
au=clean(sa.get('/admin/audit').text)
T('the audit log records the assignment and the removal', 'as a team member' in au and 'Added Maya Eventmanager to Access Corp' in au and 'Removed Maya Eventmanager from Zeta Ltd' in au, au[:300])
T('another client\'s admin does not see them in theirs', 'Maya' not in clean(zet.get('/admin/audit').text))

print(f'\nPASSED {P} FAILED {F}')
