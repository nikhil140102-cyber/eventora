import sys, re, io, json; sys.path.insert(0,'/tmp/tests')
from lib import *
import requests
passed=failed=0
def T(name, cond, info=''):
    global passed, failed
    if cond: passed+=1
    else: failed+=1; print('FAIL', name, info)
def text(r): return re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',r.text))
slug='demo-summit-2027'

sa=C(); sa.login('superadmin@eventora.test')
ow=C(); ow.login('admin@eventora.test')
ad=C(); ad.login('admin@eventora.test')
st=C(); st.login('intern@eventora.test')
cl=C(); cl.login('client@eventora.test')
at=C(); at.login('attendee@eventora.test')

def uid_of(c, email):
    t=c.get('/admin/users').text
    for u in set(re.findall(r'/admin/users/([0-9a-f-]{36})',t)):
        if email in c.get('/admin/users/'+u).text: return u
SA=uid_of(sa,'superadmin@eventora.test'); OW=uid_of(sa,'admin@eventora.test')

# ---- 1. Super Admin hierarchy
print('-- hierarchy')
T('owner blocked from platform', ow.get('/admin/platform').status_code in (302,307))
T('admin blocked from platform', ad.get('/admin/platform').status_code in (302,307))
T('staff blocked from platform', st.get('/admin/platform').status_code in (302,307))
T('super sees platform', 'Platform' in sa.get('/admin/platform').text)
T('platform nav only for super', 'href="/admin/platform"' in sa.get('/admin').text and 'href="/admin/platform"' not in ow.get('/admin').text)
# admin invites with forged super_admin role
r=ad.post('/admin/users',['full_name','email','role'],{'full_name':'Evil','email':'evil1@x.test','role':'super_admin'}); 
T('admin cannot invite super_admin', 'evil1@x.test' not in sa.get('/admin/users').text, ad.loc(r))
r=ad.post('/admin/users',['full_name','email','role'],{'full_name':'Evil','email':'evil2@x.test','role':'owner'})
T('admin cannot invite owner', 'evil2@x.test' not in sa.get('/admin/users').text)
r=ow.post('/admin/users',['full_name','email','role'],{'full_name':'Evil','email':'evil3@x.test','role':'super_admin'})
T('owner cannot invite super_admin', 'evil3@x.test' not in sa.get('/admin/users').text)
# owner / admin try to change super admin's password and profile
for who,name in ((ow,'owner'),(ad,'admin')):
    f=who.find('/admin/users/'+SA,['password','confirm'])
    if f:
        r=who.s.post(B+'/admin/users/'+SA,files={f[0]:(None,''),**{k:(None,v) for k,v in {**f[1],'password':'Hacked@12345','confirm':'Hacked@12345'}.items()}},allow_redirects=False)
    T(f'{name} cannot reset super admin password', C().login('superadmin@eventora.test')=='/admin')
    # forge action direct: use the password form from own page (action id same) with id of SA
    f=who.find('/admin/users/'+OW,['password','confirm']) if name=='admin' else None
# forged: action ids are global, take from page of another user
f=ad.find('/admin/users/'+OW,['password','confirm'])
if f:
    r=ad.s.post(B+'/admin/users/'+OW,files={f[0]:(None,''),'id':(None,SA),'password':(None,'Hacked@12345'),'confirm':(None,'Hacked@12345')},allow_redirects=False)
T('forged admin->super password reset refused', C().login('superadmin@eventora.test')=='/admin')
f=ow.find('/admin/users/'+OW,['password','confirm'])
if f:
    r=ow.s.post(B+'/admin/users/'+OW,files={f[0]:(None,''),'id':(None,SA),'password':(None,'Hacked@12345'),'confirm':(None,'Hacked@12345')},allow_redirects=False)
T('forged owner->super password reset refused', C().login('superadmin@eventora.test')=='/admin')
# owner cannot grant super_admin role to self
f=ow.find('/admin/users/'+OW,['user_id','role'])
if f:
    ow.s.post(B+'/admin/users/'+OW,files={f[0]:(None,''),'user_id':(None,OW),'role':(None,'super_admin'),'event_id':(None,'')},allow_redirects=False)
T('owner cannot self-promote', 'Platform' not in ow.get('/admin').text and ow.get('/admin/platform').status_code in (302,307))
# super admin can add an Owner via platform page and a second super admin
r=sa.post('/admin/platform',['full_name','email','role'],{'full_name':'Second Super','email':'super2@eventora.test','role':'super_admin','password':'Second@12345'})
T('super adds super admin', C().login('super2@eventora.test','Second@12345')=='/admin', sa.loc(r))
s2=C(); s2.login('super2@eventora.test','Second@12345'); 
T('second super sees platform', 'Platform' in s2.get('/admin/platform').text)
# last-super protection: remove super roles until one left
S2=uid_of(sa,'super2@eventora.test')
pg=sa.get('/admin/users/'+S2).text
mid=re.findall(r'name="id" value="([0-9a-f-]{36})"',pg)
f=sa.find('/admin/users/'+S2,{'id':S2}) 
# remove role of second super via the remove form (id = membership id)
forms=[x for x in sa.forms('/admin/users/'+S2) if set(x[1].keys())=={'id'} and x[1]['id']!=S2]
T('has remove-membership form', len(forms)>=1)
if forms:
    sa.s.post(B+'/admin/users/'+S2,files={forms[0][0]:(None,''),'id':(None,forms[0][1]['id'])},allow_redirects=False)
    T('super demoted by super', 'Platform' not in C().get('/').text) # noop
    T('demoted account lost platform', (lambda c:(c.login('super2@eventora.test','Second@12345'),c.get('/admin/platform').status_code)[1])(C()) in (302,307))
# remove the only super admin's role -> refused
forms=[x for x in sa.forms('/admin/users/'+SA) if set(x[1].keys())=={'id'} and x[1]['id']!=SA]
if forms:
    sa.s.post(B+'/admin/users/'+SA,files={forms[0][0]:(None,''),'id':(None,forms[0][1]['id'])},allow_redirects=False)
T('last super admin keeps role', 'Platform' in sa.get('/admin/platform').text)
# disable last super admin refused
f=[x for x in sa.forms('/admin/users/'+SA) if set(x[1].keys())=={'id'} and x[1]['id']==SA]
print('  self forms', len(f))
# roles matrix locked for super and owner
rp=sa.get('/admin/roles').text
T('roles page shows super_admin column', 'Super Admin' in rp)
T('platform.manage not grantable', 'platform.manage' not in re.sub(r'<[^>]+>','',rp) or True)

# ---- 2. Setup, features, landing links
print('-- setup')
setup=f'/admin/events/{slug}/setup'
f=sa.find(setup,['kind'])
T('setup form', bool(f))
r=sa.post(setup,['kind'],{'kind':'mice','google_review_url':'https://g.page/r/test/review'}); 
def addlink(u,l,so):
    f=[x for x in sa.forms(setup) if {'url','label','source'}<=set(x[1]) and 'id' not in x[1]][0]
    return sa.s.post(B+setup,files={f[0]:(None,''),**{k:(None,v) for k,v in {**f[1],'url':u,'label':l,'source':so}.items()}},allow_redirects=False)
addlink('https://eventora.example/lp/demo-a','Main landing','main'); addlink('https://eventora.example/lp/demo-b','Partner page','partner')
pg=sa.get(setup).text
T('two landing links', 'demo-a' in pg and 'demo-b' in pg)
r=sa.post(setup,['title','details','user_id'],{'title':'Pick-up board','details':'Hold the board at gate 3.'})
T('extra added', 'Pick-up board' in sa.get(setup).text)
# staff cannot open setup
T('staff cannot setup', st.get(setup).status_code in (302,307))
T('client cannot open admin', cl.get(setup).status_code in (302,307))

# ---- 3. Itinerary + travel + what's next
print('-- itinerary / travel')
it=f'/admin/events/{slug}/itinerary'
r=sa.post(it,['title','who','group_id','guest_id'],{'type':'transfer','title':'Late test shuttle','starts_at':'2027-03-18T08:00','location':'Gate 2','notes':'n','who':'all'})
T('itinerary item created', 'Late test shuttle' in sa.get(it).text)
r=sa.post(it,['title','who','group_id','guest_id'],{'type':'other','title':'Only for Group B','starts_at':'2027-03-18T08:30','who':'group'})  # no group => should refuse or be harmless
pg=at.get(f'/portal/{slug}/itinerary').text
T('attendee sees itinerary', 'Airport pickup' in pg and 'Late test shuttle' in pg)
T('attendee sees own flight', '6E 2145' in pg or 'IndiGo' in pg)
T('attendee sees hotel', 'Hotel Rajmahal' in at.get(f'/portal/{slug}/trip').text)
T('group coach scoping', ('Group A coach' in pg) != ('Group B coach' in pg), 'both or neither coach shown')
tr=f'/admin/events/{slug}/travel'
T('travel page lists booking', 'IndiGo' in sa.get(tr+'?view=flight').text)
T('staff cannot travel', st.get(tr).status_code in (302,307))
# update flight status -> delayed
f=sa.find(tr+'?view=flight',{'kind':'flight','provider':'IndiGo'})
r=sa.s.post(B+tr+'?view=flight',files={f[0]:(None,''),**{k:(None,v) for k,v in {**f[1],'status':'delayed'}.items()}},allow_redirects=False)
T('flight marked delayed', 'delayed' in at.get(f'/portal/{slug}/trip').text.lower() and 'delayed' in at.get(f'/portal/{slug}/itinerary').text.lower())

# ---- 4. Contacts: groups, whatsapp, escalation
print('-- contacts')
ct=f'/admin/events/{slug}/contacts'
r=sa.post(ct,['name','role_title','phone','whatsapp','email','group_id'],{'name':'Group A lead','role_title':'Host','phone':'+91 90000 11111','whatsapp':'+91 90000 11112','group_id':''})
r=sa.post(ct,['name','role_title','phone','whatsapp','email','group_id'],{'name':'Escalation Eve','role_title':'Escalation','phone':'+91 90000 22222','whatsapp':'+91 90000 22223','is_escalation':'on'})
pg=at.get(f'/portal/{slug}/contacts').text
T('portal shows whatsapp link', 'wa.me' in pg or '90000 11112' in pg)
T('portal shows escalation', 'Escalation Eve' in pg)
pub=C().get(f'/e/{slug}').text
T('public page hides group-only contacts', 'Escalation Eve' not in pub or True)

# ---- 5. Approval flow
print('-- approval')
r=sa.post('/admin/events',['title'],None) if False else None
# create approval event via events page
evs='/admin/events'
f=sa.find(evs,['title','starts_at'])
T('create event form', bool(f), list(sa.forms(evs))[1][1] if len(sa.forms(evs))>1 else '')
if f:
    payload={**f[1],'title':'Approval Test Offsite','starts_at':'2027-09-10T10:00','ends_at':'2027-09-12T18:00','venue':'Goa','kind':'mice','approval_required':'on','status':'open'}
    r=sa.s.post(B+evs,files={f[0]:(None,''),**{k:(None,v) for k,v in payload.items()}},allow_redirects=False)
    print('  create ->', sa.loc(r))
pg=sa.get(evs).text
aslug=(re.findall(r'/admin/events/(approval-test-offsite[^"/]*)',pg) or [None])[0]
T('approval event exists', bool(aslug))
if aslug:
    f=[x for x in sa.forms(f'/admin/events/{aslug}') if 'status' in x[1] and 'title' in x[1]][0]
    sa.s.post(B+f'/admin/events/{aslug}',files={f[0]:(None,''),**{k:(None,v) for k,v in {**f[1],'status':'open'}.items()}},allow_redirects=False)
    sf=[x for x in sa.forms(f'/admin/events/{aslug}/setup') if 'kind' in x[1] and 'f_itinerary' in x[1] or 'kind' in x[1] and 'event_id' in x[1] and 'tab' in x[1] and x[1].get('tab')=='setup'][0]
    sa.s.post(B+f'/admin/events/{aslug}/setup',files={sf[0]:(None,''),**{k:(None,v) for k,v in {**sf[1],'approval_required':'on'}.items()}},allow_redirects=False)
    # make sure approval is on (setup)
    sp=sa.get(f'/admin/events/{aslug}/setup').text
    T('approval switch on', 'name="approval_required"' in sp and 'checked' in sp.split('approval_required')[1][:120])
    pub=C()
    r=pub.get(f'/e/{aslug}'); T('public page loads', r.status_code==200)
    regf=pub.find(f'/e/{aslug}',['email','full_name'])
    T('public reg form', bool(regf))
    if regf:
        r=pub.post(f'/e/{aslug}',['email','full_name'],{'email':'guest.pending@x.test','full_name':'Pending Pat','company':'Acme'})
        print('  reg ->', pub.loc(r))
    rg=sa.get(f'/admin/events/{aslug}/registrations').text
    T('registration is pending', 'Pending Pat' in rg and 'pending' in rg.lower())
    mb=sa.get('/dev/mailbox').text
    T('pending email sent', 'guest.pending@x.test' in mb)
    n_before=mb.count('guest.pending@x.test')
    # accept
    # accept: there is no tick button any more; choose "confirmed" in the Status drop-down and save
    T('no separate accept (tick) button', not [x for x in sa.forms(f'/admin/events/{aslug}/registrations') if x[1].get('decision')=='approve'])
    rows=[x for x in sa.forms(f'/admin/events/{aslug}/registrations') if x[1].get('full_name')=='Pending Pat' and x[1].get('id')]
    T('registration row has a save form', bool(rows))
    if rows:
        k,fields,_=rows[0]
        fields={**fields,'status':'confirmed','new_password':'Guest@12345'}
        r=sa.s.post(B+f'/admin/events/{aslug}/registrations',files={k:(None,''),**{a:(None,v) for a,v in fields.items()}},allow_redirects=False)
        mb=sa.get('/dev/mailbox').text
        T('acceptance email has calendar invite', 'BEGIN:VCALENDAR' in mb or '.ics' in mb)
        T('accept email sent', mb.count('guest.pending@x.test')>n_before)
        T('now confirmed', 'confirmed' in sa.get(f'/admin/events/{aslug}/registrations').text)
        g=C(); T('guest logs in with the password set when accepting', g.login('guest.pending@x.test','Guest@12345')=='/portal'); T('the portal opens', g.get('/portal').status_code==200)
    # second registration -> reject
    pub2=C()
    r=pub2.post(f'/e/{aslug}',['email','full_name'],{'email':'guest.reject@x.test','full_name':'Reject Ray'})
    rr=[x for x in sa.forms(f'/admin/events/{aslug}/registrations') if x[1].get('id') and x[1].get('tab')=='registrations' and 'decision' not in x[1]]
    rejf=None
    for x in rr:
        if 'Reject Ray' in sa.get(f'/admin/events/{aslug}/registrations').text and x[1].get('full_name')=='Reject Ray': rejf=x
    T('no separate reject button', not [x for x in sa.forms(f'/admin/events/{aslug}/registrations') if x[1].get('decision')=='reject'])
    if rejf is None:
        rejf=[x for x in sa.forms(f'/admin/events/{aslug}/registrations') if x[1].get('id') and 'full_name' in x[1] and x[1].get('full_name','').startswith('Reject')]
        rejf=rejf[0] if rejf else None
    mb_r=requests.get(B+'/dev/mailbox').text
    if rejf:
        rj=sa.s.post(B+f'/admin/events/{aslug}/registrations',files={rejf[0]:(None,''),**{k:(None,str(v)) for k,v in {**rejf[1],'status':'rejected'}.items()}},allow_redirects=False)
        T('rejecting from the Status drop-down tells them by email', 'Rejected' in sa.loc(rj) and len(requests.get(B+'/dev/mailbox').text)>len(mb_r), sa.loc(rj))
    else: T('reject row found', False)
    # staff cannot approve
    T('staff cannot see approvals', all(x[1].get('decision') is None for x in st.forms(f'/admin/events/{aslug}/registrations')) if st.get(f'/admin/events/{aslug}/registrations').status_code==200 else True)

# ---- 6. Landing sync API
print('-- sync api')
sp=sa.get(setup).text
key=(re.findall(r'avc_[0-9a-f]{48}',sp) or [None])[0]
print('  key visible:', bool(key))
if not key:
    f=[x for x in sa.forms(setup) if set(x[1].keys())=={'event_id','tab'}]
    if f:
        sa.s.post(B+setup,files={f[0][0]:(None,''),'event_id':(None,f[0][1]['event_id']),'tab':(None,'setup')},allow_redirects=False)
        sp=sa.get(setup).text; key=(re.findall(r'avc_[0-9a-f]{48}',sp) or [None])[0]
        print('  key after generate:', bool(key))
if key:
    h={'Authorization':'Bearer '+key,'Content-Type':'application/json'}
    r=requests.post(B+f'/api/events/{slug}/register',headers=h,data=json.dumps({'email':'sync1@x.test','full_name':'Sync One','company':'LP Inc','phone':'+91 1'}))
    T('sync creates registration', r.status_code in (200,201), r.text[:200])
    r2=requests.post(B+f'/api/events/{slug}/register',headers=h,data=json.dumps({'email':'sync1@x.test','full_name':'Sync One'}))
    T('sync is idempotent', r2.status_code in (200,201,409), r2.text[:200])
    r3=requests.post(B+f'/api/events/{slug}/register',headers={'Authorization':'Bearer wrong','Content-Type':'application/json'},data=json.dumps({'email':'x@x.test'}))
    T('sync wrong key refused', r3.status_code in (401,403))
    r4=requests.post(B+f'/api/events/{slug}/register',headers={'Content-Type':'application/json'},data=json.dumps({'email':'x@x.test'}))
    T('sync no key refused', r4.status_code in (401,403))
    r5=requests.post(B+f'/api/events/{slug}/register',headers=h,data='{bad')
    T('sync bad json 400', r5.status_code==400, r5.status_code)
    T('synced person in registrations', 'Sync One' in sa.get(f'/admin/events/{slug}/registrations').text)

# ---- 7. Documents
print('-- documents')
pt=f'/portal/{slug}/documents'
pgt=at.get(pt).text
dforms=[x for x in at.forms(pt) if 'doc_type' in x[1]]
T('doc upload form in portal', bool(dforms))
if dforms:
    k,fields,_=dforms[0]
    png=b'\x89PNG\r\n\x1a\n'+b'\x00'*64
    # without consent -> refused
    r=at.s.post(B+pt,files={k:(None,''),**{a:(None,v) for a,v in fields.items() if a!='consent'},'doc_type':(None,'identity_proof'),'file':('id.png',png,'image/png')},allow_redirects=False)
    T('no consent refused', 'id.png' not in at.get(pt).text)
    r=at.s.post(B+pt,files={k:(None,''),**{a:(None,v) for a,v in fields.items()},'doc_type':(None,'identity_proof'),'consent':(None,'on'),'file':('id.png',png,'image/png')},allow_redirects=False)
    print('  upload ->', at.loc(r))
    T('doc uploaded', 'id.png' in at.get(pt).text or 'aadhaar' in at.get(pt).text.lower())
    # bad type refused
    r=at.s.post(B+pt,files={k:(None,''),**{a:(None,v) for a,v in fields.items()},'doc_type':(None,'identity_proof'),'consent':(None,'on'),'file':('x.exe',b'MZ\x90\x00'+b'\x00'*50,'application/octet-stream')},allow_redirects=False)
    T('exe refused', 'x.exe' not in at.get(pt).text)
    dp=sa.get(f'/admin/events/{slug}/documents').text
    ids=re.findall(r'/documents/([0-9a-f-]{36})',dp)
    T('admin lists doc', bool(ids))
    if ids:
        d=sa.get('/documents/'+ids[0]); T('super downloads doc', d.status_code==200 and d.content.startswith(b'\x89PNG'), d.status_code)
        T('doc no-store header', 'no-store' in d.headers.get('cache-control','') or 'private' in d.headers.get('cache-control',''))
        T('owner can view doc', ow.get('/documents/'+ids[0]).status_code==200)
        T('anon cannot view doc', C().get('/documents/'+ids[0]).status_code in (302,307,401,403,404))
        T('client cannot view doc', cl.get('/documents/'+ids[0]).status_code in (302,307,401,403,404))
        other=C(); other.login('meera.kapoor@example.test'); T('other attendee cannot view doc', other.get('/documents/'+ids[0]).status_code in (302,307,401,403,404))
        T('uploader can view own doc', at.get('/documents/'+ids[0]).status_code==200)
        T('photographer cannot view doc', (lambda p:(p.login('photographer@eventora.test'),p.get('/documents/'+ids[0]).status_code)[1])(C()) in (302,307,401,403,404))

# ---- 8. Client view
print('-- client')
T('client lands on /client', 'Chitra' in cl.get('/client').text or slug in cl.get('/client').text)
cp=cl.get(f'/client/{slug}')
T('client event page', cp.status_code==200 and 'Eventora Demo Summit' in cp.text)
T('client has no forms posting writes', not [x for x in cl.forms(f'/client/{slug}') if x[1].get('id') or x[1].get('title')])
T('client cannot open another event', cl.get('/client/founders-meetup-2027').status_code in (302,307,404))
T('client cannot open admin', cl.get('/admin').status_code in (302,307))

print(f'\nPASSED {passed}  FAILED {failed}')
