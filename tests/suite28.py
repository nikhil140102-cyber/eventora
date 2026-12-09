import sys, re, os, json, time, subprocess; sys.path.insert(0,'.')
from lib import *
# Patch 20: the Admin runs Roles & access and reads the Audit log (Super Admin entries hidden by default), profile pages for everyone,
# the module order, and the registration desk ID check (scan a pass, see the ID picture, confirm the face).
# Needs the dev server on port 3000 (run.sh starts it). This suite stops and restarts it once, to replay migrations 032 and 033 on an "older" database.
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
def clean(t): return t.replace('<!-- -->','')
def blocked(r): return r.status_code in (302,303,307,403) and ('forbidden' in r.headers.get('location','forbidden') or 'login' in r.headers.get('location',''))

E='/admin/events/demo-summit-2027'; SLUG='demo-summit-2027'; RP='/reception/'+SLUG
sa=C(); sa.login('superadmin@eventora.test')
ad=C(); ad.login('admin@eventora.test')

# ---------------------------------------------------------------- Roles & access (Super Admin only since patch 24) and the Audit log for the Admin
T('Admin opens the Audit log', ad.get('/admin/audit').status_code==200, ad.get('/admin/audit').status_code)
T('Roles & access is shared by every client, so an Admin is turned away', blocked(ad.get('/admin/roles')), ad.get('/admin/roles').status_code)
T('Super Admin opens Roles & access', sa.get('/admin/roles').status_code==200)
others={'intern':'intern@eventora.test','photographer':'photographer@eventora.test','reception':'reception@eventora.test'}
for k,em_ in others.items():
    x=C(); x.login(em_)
    T(f'{k} cannot open Roles & access or the Audit log', blocked(x.get('/admin/roles')) and blocked(x.get('/admin/audit')), (x.get('/admin/roles').status_code,x.get('/admin/audit').status_code))
T('Admin still cannot open Platform settings', blocked(ad.get('/admin/platform')))
rp_super=clean(sa.get('/admin/roles').text)
def box(page,name):
    m=re.search(r'<input[^>]*name="%s"[^>]*>'%re.escape(name),page); return m.group(0) if m else ''
T('the Admin column can be edited by the Super Admin', box(rp_super,'p__admin__user.manage') and 'disabled' not in box(rp_super,'p__admin__user.manage'), box(rp_super,'p__admin__user.manage'))
T('the Super Admin column stays locked', 'disabled' in box(rp_super,'p__super_admin__user.manage'), box(rp_super,'p__super_admin__user.manage'))
T('the Admin no longer holds Roles & access or email wording; it keeps the Audit log; the Intern and Photographer have neither', 'checked' not in box(rp_super,'p__admin__role.manage') and 'checked' not in box(rp_super,'p__admin__email.template') and 'checked' in box(rp_super,'p__admin__audit.view') and 'checked' not in box(rp_super,'p__intern__audit.view') and 'checked' not in box(rp_super,'p__photographer__role.manage'), (box(rp_super,'p__admin__role.manage'),box(rp_super,'p__admin__audit.view')))

# The Super Admin changes what the Photographer can do
f=[x for x in sa.forms('/admin/roles') if 'p__photographer__photo.upload' in x[1]][0]
def save_roles(c,data,form=None):
    ff=form or [x for x in c.forms('/admin/roles') if any(k.startswith('p__photographer__') or k.startswith('p__reception__') for k in x[1])][0]
    payload=dict(ff[1]);
    for k,v in data.items():
        if v is None: payload.pop(k,None)
        else: payload[k]=v
    files={ff[0]:(None,''),**{k:(None,str(v)) for k,v in payload.items()}}
    return c.s.post(B+'/admin/roles',files=files,allow_redirects=False)
r=save_roles(sa,{'p__photographer__photo.upload':None}); T('Super Admin switches a Photographer permission off', 'Permissions saved' in sa.loc(r), sa.loc(r))
T('it is saved', 'checked' not in box(clean(sa.get('/admin/roles').text),'p__photographer__photo.upload'), box(clean(sa.get('/admin/roles').text),'p__photographer__photo.upload'))
r=save_roles(sa,{'p__photographer__photo.upload':'on'}); T('and back on', 'Permissions saved' in sa.loc(r) and 'checked' in box(clean(sa.get('/admin/roles').text),'p__photographer__photo.upload'), sa.loc(r))
r=save_roles(sa,{}); T('saving without a change says so', 'Nothing was changed' in sa.loc(r), sa.loc(r))
rp_super=clean(sa.get('/admin/roles').text)
T('the Admin role is unchanged by saving the form', 'checked' in box(rp_super,'p__admin__audit.view') and 'checked' in box(rp_super,'p__admin__user.manage') and 'checked' not in box(rp_super,'p__admin__role.manage'))
# an Admin cannot save roles by calling the action with the Super Admin's form
r=save_roles(ad,{'p__photographer__photo.upload':None},form=f); T('an Admin cannot change a role by calling the action', blocked(r) or 'Permissions saved' not in ad.loc(r), ad.loc(r))
T('the Photographer permission is still on', 'checked' in box(clean(sa.get('/admin/roles').text),'p__photographer__photo.upload'))
# a forged post that tries to give the Admin the platform permission is ignored
fl={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()},'p__admin__user.manage':(None,'on'),'p__admin__platform.manage':(None,'on')}
sa.s.post(B+'/admin/roles',files=fl,allow_redirects=False)
rp_super=clean(sa.get('/admin/roles').text)
T('a forged post cannot give the Admin platform.manage', 'checked' not in box(rp_super,'p__admin__platform.manage'), box(rp_super,'p__admin__platform.manage'))

# ---- the log reads in plain words (read as the Super Admin, who sees every entry)
au=clean(sa.get('/admin/audit').text)
T('the log names who and what', 'Changed what the Photographer role can do' in au and 'Switched off: Upload photos and videos' in au and 'Switched on: Upload photos and videos' in au, re.findall(r'Changed what[^<]{0,160}',au)[:2])
T('old entries without a role name still read well', 'the a role' not in au and 'a role role' not in au, re.findall(r'[^>]{0,40}a role[^<]{0,40}',au)[:2])
T('the log shows the person with a role badge', 'audit-role' in au and 'Super Admin' in au)
T('the log has filters and a Kind column', 'name="who"' in au and 'name="area"' in au and 'name="from"' in au and 'name="q"' in au and 'Kind' in au)
T('the Admin does not see the Super Admin\'s role change (it is not about their client)', 'Changed what the Photographer role can do' not in clean(ad.get('/admin/audit').text))
# Super Admin entries are hidden from the Admin unless the Platform switch is on, and then only the ones about the Admin's own client show
sa.post(E,['event_id','title','status'],{})  # the Super Admin saves the demo event (an entry about the Admin's client)
pf=[x for x in sa.forms('/admin/platform') if 'org_name' in x[1]][0]
def platform(extra):
    fl={pf[0]:(None,''),**{k:(None,str(v)) for k,v in {**pf[1],**extra}.items()}}
    return sa.s.post(B+'/admin/platform',files=fl,allow_redirects=False)
r=platform({'org_name':pf[1]['org_name']}); T('Super Admin saves the platform settings', 'Platform settings saved' in sa.loc(r), sa.loc(r))
au=clean(ad.get('/admin/audit').text); sup=clean(sa.get('/admin/audit').text)
T('the Admin does not see the Super Admin entry by default', 'Saved the platform settings' not in au, '')
T('the Super Admin sees everything, including their own entry', 'Saved the platform settings' in sup)
sup_name=re.search(r'name="full_name"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*name="full_name"',clean(sa.get('/profile').text)); sup_name=(sup_name.group(1) or sup_name.group(2)) if sup_name else ''
who_opts=re.findall(r'<option value="([0-9a-f-]{36})"[^>]*>([^<]*)</option>',au)
T('the Admin cannot pick the Super Admin in the Who list', sup_name and all(sup_name!=n for _,n in who_opts) and len(who_opts)>=1, (sup_name,who_opts[:5]))
r=platform({'audit_show_super':'on'}); T('Super Admin switches the setting on', 'Platform settings saved' in sa.loc(r), sa.loc(r))
au=clean(ad.get('/admin/audit').text)
T('then the Admin sees what the Super Admin did to their own client', f'<b>{sup_name}</b>' in au, re.findall(r'<b>[^<]*</b>',au)[:6])
T('but still not platform-wide entries that are not about their client', 'Saved the platform settings' not in au)
T('the Admin sees the Super Admin in the Who list then', any(sup_name==n for _,n in re.findall(r'<option value="([0-9a-f-]{36})"[^>]*>([^<]*)</option>',au)))
r=platform({}); T('and it can be switched off again', 'Platform settings saved' in sa.loc(r), sa.loc(r))
T('the Admin does not see the Super Admin again', f'<b>{sup_name}</b>' not in clean(ad.get('/admin/audit').text))
T('the home of an Admin hides it too', 'Saved the platform settings' not in clean(ad.get('/admin').text))
# filters
T('filter by area keeps only that kind', 'Changed what the Photographer role can do' in clean(sa.get('/admin/audit?area=team').text) and 'Changed what the Photographer role can do' not in clean(sa.get('/admin/audit?area=media').text))
T('filter by search word', 'Photographer' in clean(sa.get('/admin/audit?q=Photographer').text) and 'Nothing matches' in clean(sa.get('/admin/audit?q=zzzqqqnothing').text))
T('filter by date: today has entries, an old week has none', 'Changed what the Photographer role can do' in clean(sa.get('/admin/audit?from=2020-01-01').text) and 'Nothing matches' in clean(sa.get('/admin/audit?from=2020-01-01&to=2020-01-31').text))
T('a bad date or person is ignored, not an error', ad.get('/admin/audit?from=nonsense&who=x%27%3Bdrop&area=zzz&page=-3').status_code==200)

# ---- paging: more than 50 entries gives an Older link
pc=C(); pc.login('photographer@eventora.test')
pf_form=lambda c: [x for x in c.forms('/profile') if 'full_name' in x[1]][0]
for i in range(55):
    ff=pf_form(pc); pc.s.post(B+'/profile',files={ff[0]:(None,''),**{k:(None,str(v)) for k,v in {**ff[1],'phone':f'98{i:08d}'}.items()}},allow_redirects=False)
pg1=clean(sa.get('/admin/audit').text); pg2=clean(sa.get('/admin/audit?page=2').text)
T('more than 50 entries shows a pager', 'Older' in pg1 and 'Newer' in pg2 and '1–50 of' in pg1, re.findall(r'\d+–\d+ of \d+',pg1))

# ---------------------------------------------------------------- Profile pages
for em_,role in (('superadmin@eventora.test','Super Admin'),('admin@eventora.test','Admin'),('photographer@eventora.test','Photographer'),('reception@eventora.test','Registration desk'),('intern@eventora.test','Intern')):
    x=C(); x.login(em_); r=x.get('/profile'); t=clean(r.text)
    T(f'{em_} opens a profile page with the right role', r.status_code==200 and role in t and 'name="full_name"' in t and '/change-password' in t, (r.status_code, role in t, '/change-password' in t))
anon=C(); T('a profile page needs a login', blocked(anon.get('/profile')) or anon.get('/profile').status_code in (302,307))
T('the sidebar name links to the profile', 'href="/profile"' in clean(ad.get(E).text) or 'href="/profile"' in clean(ad.get('/admin').text))
f=pf_form(ad)
r=ad.s.post(B+'/profile',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'job_title':'Events lead','company':'Locus'}.items()}},allow_redirects=False)
T('saving the profile works', 'profile is saved' in ad.loc(r), ad.loc(r))
t=clean(ad.get('/profile').text)
T('the saved details show', 'Events lead' in t and 'Locus' in t)
T('the saved change is in the log', 'Updated their own profile' in clean(sa.get('/admin/audit?area=team').text) and 'Updated their own profile' in t)
f=pf_form(ad); r=ad.s.post(B+'/profile',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()}},allow_redirects=False)
T('saving the same details says nothing changed', 'Nothing was changed' in ad.loc(r), ad.loc(r))
f=pf_form(ad); r=ad.s.post(B+'/profile',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'full_name':''}.items()}},allow_redirects=False)
T('a blank name is refused', 'enter your name' in ad.loc(r), ad.loc(r))

# ---------------------------------------------------------------- New event form and Setup: modules in a logical order with headings
st=clean(sa.get(E+'/setup').text)
def order(t,keys):
    pos=[t.find('name="f_%s"'%k) for k in keys]; return all(p>=0 for p in pos) and pos==sorted(pos), pos
ok,pos=order(st,['plan','checklist','landing','guest_list','documents','support','itinerary','cab','flight','hotel','meals','stalls','polls','media','wall','feedback'])
T('Setup lists the modules in order: Plan, Checklist first', ok, pos)
T('Setup has the group headings', all(('>%s</h4>'%h) in st for h in ('Plan','Registration and guests','Travel, stay and food','On the event day','After the event')), re.findall(r'<h4[^>]*>([^<]*)</h4>',st))

# ---- turning a module on or off is logged with its name
f=[x for x in sa.forms(E+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
had_poll='f_polls' in f[1]
def setup(extra,drop=()):
    d={**f[1],**extra}
    for k in drop: d.pop(k,None)
    return sa.s.post(B+E+'/setup',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()}},allow_redirects=False)
setup({},drop=['f_polls'] if had_poll else []) if had_poll else setup({'f_polls':'on'})
au=clean(sa.get('/admin/audit?area=events').text)
T('Setup changes are logged with the module names', re.search(r'Saved the setup of[^<]*Switched (on|off): [^<]*(Polls|Live polls)',au) is not None, re.findall(r'Saved the setup[^<]{0,200}',au)[:2])
setup({},drop=['f_polls'] if not had_poll else [])  # put it back
if had_poll: setup({'f_polls':'on'})

# ---------------------------------------------------------------- Registration desk: scan a pass, see the ID, confirm the face
png=open('../tests/_id.png','rb').read() if os.path.exists('../tests/_id.png') else None
if png is None:
    from PIL import Image, ImageDraw
    im=Image.new('RGB',(400,260),'#f4efe2'); d=ImageDraw.Draw(im); d.ellipse([40,60,140,160],fill='#e0b48c'); d.rectangle([160,70,360,90],fill='#333'); d.rectangle([40,200,360,235],fill='#ff0000'); im.save('/tmp/_id.png'); png=open('/tmp/_id.png','rb').read()
pdf=b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'
sp=clean(sa.get(E+'/setup').text)
if not re.search(r'name="f_documents"[^>]*checked',sp):
    f=[x for x in sa.forms(E+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]; setup({'f_documents':'on'})
ups=[x for x in sa.forms(E+'/documents') if x[1].get('guest_id') and x[1].get('doc_type')]
byg={}
for x in ups: byg.setdefault(x[1]['guest_id'],[]).append(x)
gids=list(byg)
T('the documents page lists guests to upload for', len(gids)>=8, len(gids))
def upload(g,slot,kind,name,data,mime):
    fm=[x for x in byg[g] if x[1]['doc_type']==slot][0]
    fl={fm[0]:(None,''),**{a:(None,str(v)) for a,v in fm[1].items() if a!='file'},'kind':(None,kind),'consent':(None,'on'),'file':(name,data,mime)}
    return sa.s.post(B+E+'/documents',files=fl,allow_redirects=False)
G_IMG,G_PDF,G_BILL,G_NONE,G_TWO,G_REJ,G_OTHER=gids[:7]
upload(G_IMG,'identity_proof','Aadhaar','aadhaar.png',png,'image/png')
upload(G_PDF,'identity_proof','Passport','passport.pdf',pdf,'application/pdf')
upload(G_BILL,'address_proof','Utility bill','bill.png',png,'image/png')
upload(G_TWO,'identity_proof','Passport','p.png',png,'image/png'); upload(G_TWO,'address_proof','Driving licence','dl.png',png,'image/png')
upload(G_REJ,'identity_proof','Aadhaar','a.png',png,'image/png')
upload(G_OTHER,'identity_proof','Aadhaar','a.png',png,'image/png')

rowt0=clean(sa.get(E+'/documents').text)
def docs_of(g):
    row=[x for x in re.findall(r'<tr>(.*?)</tr>',rowt0,re.S) if g in x]
    return re.findall(r'href="/documents/([0-9a-f-]{36})"',row[0]) if row else []
FACE={'x':0.07,'y':0.18,'w':0.31,'h':0.5}; NAME={'x':0.4,'y':0.25,'w':0.5,'h':0.1}
def mark(c,doc,face=FACE,name=None):
    return c.post(f'/documents/{doc}/mark',['face','name'],{'face':json.dumps(face) if face else '','name':json.dumps(name) if name else ''})
for g in (G_IMG,G_REJ,G_OTHER):
    for dd in docs_of(g): mark(sa,dd)
for dd in docs_of(G_TWO): mark(sa,dd)
T('the documents of the test guests were found', all(docs_of(g) for g in (G_IMG,G_PDF,G_BILL,G_TWO,G_REJ,G_OTHER)) and len(docs_of(G_TWO))==2, [len(docs_of(g)) for g in (G_IMG,G_PDF,G_BILL,G_TWO)])

rc=C(); rc.login('reception@eventora.test')
pg=rc.get(RP).text
SID=action_id(pg,'scan'); CID=action_id(pg,'confirm')
T('the desk page hands out the scan and confirm actions', SID and CID and SID!=CID, (SID,CID))
T('the desk page explains that the ID is shown blurred, photo and name clear', 'blurred, with only the photo and the name clear' in clean(pg), re.findall(r'When the guest has uploaded[^<]{0,160}',clean(pg)))
def scan(c,g,slug=SLUG,path=RP): return call_action(c,path,SID,[slug,pass_code(g)])
def conf(c,g,decision,slug=SLUG,path=RP): return call_action(c,path,CID,[slug,g,decision])

r=scan(rc,G_IMG)
T('a scan with an ID on file asks for a face check and does not check in', r.get('ok') and r.get('kind')=='verify' and r.get('docs') and r['docs'][0]['label']=='Aadhaar' and r['docs'][0]['mime']=='image/png' and r.get('name'), r)
T('the desk is shown the face view, not the document', r.get('view')=='desk' and r['docs'][0]['view']=='desk' and r['docs'][0]['hasName'] is False, r)
T('the guest is still not checked in', scan(rc,G_IMG).get('kind')=='verify')
doc_img=r['docs'][0]['id']
# the desk gets the face and nothing else: the original is refused, the cut-out is a small JPEG without the red ID-number band
d=rc.get('/documents/'+doc_img); T('the desk cannot open the original ID', d.status_code==403, d.status_code)
d=rc.get('/documents/'+doc_img+'/desk?part=face')
from io import BytesIO
from PIL import Image
im=None
try: im=Image.open(BytesIO(d.content)); im.load()
except Exception: pass
T('the desk gets a JPEG face', d.status_code==200 and d.headers.get('content-type')=='image/jpeg' and im is not None and im.format=='JPEG', (d.status_code,d.headers.get('content-type')))
T('the face is a small cut-out, much smaller than the card', im is not None and im.size[0]<=140 and im.size[1]<=140, im.size if im else None)
red=sum(1 for px in im.convert('RGB').getdata() if px[0]>200 and px[1]<60 and px[2]<60) if im else -1
T('nothing of the red ID-number band is in the face picture', red==0, red)
T('the cut-out carries no metadata', im is not None and not im.info.get('exif') and not im.info.get('icc_profile'))
T('the face picture is not cached', 'no-store' in d.headers.get('cache-control','') and 'private' in d.headers.get('cache-control',''), dict(d.headers))
T('no name strip yet', rc.get('/documents/'+doc_img+'/desk?part=name').status_code==404)
T('the desk gets the blurred card', (lambda c: c.status_code==200 and c.headers.get('content-type')=='image/jpeg')(rc.get('/documents/'+doc_img+'/desk?part=card')))
T('a made-up part is refused', rc.get('/documents/'+doc_img+'/desk?part=all').status_code in (400,404))
o=sa.get('/documents/'+doc_img); T('the event team opens the original', o.status_code==200 and o.content[:4]==b'\x89PNG' and 'no-store' in o.headers.get('cache-control',''), o.status_code)
T('the original may only be framed by our own pages', o.headers.get('x-frame-options')=='SAMEORIGIN' and "frame-ancestors 'self'" in o.headers.get('content-security-policy',''), dict(o.headers))
T('other pages still cannot be framed', requests.get(B+'/login').headers.get('x-frame-options')=='DENY')
# not allowed: people without the permission
x=C(); x.login('photographer@eventora.test'); rr=x.get('/documents/'+doc_img)
T('the photographer cannot open an ID picture', rr.status_code in (401,403,404), rr.status_code)
T('nor the face cut-out', x.get('/documents/'+doc_img+'/desk?part=face').status_code in (401,403,404))
out=call_action(x,RP,SID,[SLUG,pass_code(G_IMG)])
T('the photographer cannot scan a pass', not (isinstance(out,dict) and out.get('kind') in ('verify','arrived')), out)
# the Intern also works the desk, so the ID check applies to them too (it cannot be skipped by scanning as an Intern)
ic=C(); ic.login('intern@eventora.test'); ipg=ic.get(RP); ISID=action_id(ipg.text,'scan')
out=call_action(ic,RP,ISID,[SLUG,pass_code(G_IMG)]) if ISID else None
T('an Intern scanning gets the same ID check, not a straight check-in', isinstance(out,dict) and out.get('kind')=='verify', out)
T('and gets the face cut-out, never the original', ic.get('/documents/'+doc_img+'/desk?part=face').status_code==200 and ic.get('/documents/'+doc_img).status_code==403)
T('no login, no ID picture', requests.get(B+'/documents/'+doc_img,allow_redirects=False).status_code in (401,403))
T('no login, no face cut-out', requests.get(B+'/documents/'+doc_img+'/desk?part=face',allow_redirects=False).status_code in (401,403))
# the desk never gets an address document that has no photo
bill=sa.get(E+'/documents').text
bm=re.search(r'<b class="small">Utility bill</b><a href="/documents/([0-9a-f-]{36})"',sa.get(E+'/documents').text.replace('<!-- -->',''))
T('the utility bill is stored', bm is not None)
rr=rc.get('/documents/'+bm.group(1)); T('the desk cannot open a utility bill', rr.status_code==403, rr.status_code)
T('nor get a face cut from it', rc.get('/documents/'+bm.group(1)+'/desk?part=face').status_code==403)
T('but the event team can', sa.get('/documents/'+bm.group(1)).status_code==200)
# a guest whose only upload is a utility bill has no ID picture: checked in straight away and told so
r=scan(rc,G_BILL); T('no photo ID: checked in straight away with a note', r.get('kind')=='arrived' and r.get('noId') is True and not r.get('matched'), r)
r=scan(rc,G_BILL); T('scanning them again says already arrived', r.get('kind')=='already', r)
r=scan(rc,G_NONE); T('no document at all: checked in with a note', r.get('kind')=='arrived' and r.get('noId') is True, r)
# a PDF cannot be cut, so the desk has nothing to show: checked in with a note
r=scan(rc,G_PDF); T('a PDF ID cannot be shown to the desk: checked in with a note', r.get('kind')=='arrived' and r.get('noPicture') is True and not r.get('noId') and not r.get('matched'), r)
T('the log says why', 'no usable ID picture' in clean(sa.get('/admin/audit?area=registrations').text))
# two pictures: identity first
r=scan(rc,G_TWO); T('two pictures: the identity document comes first, the licence second', r.get('kind')=='verify' and [d['label'] for d in r['docs']]==['Passport','Driving licence'], r)
# a name strip marked by hand is offered too
mark(sa,docs_of(G_TWO)[0],name=NAME)
r=scan(rc,G_TWO); T('a marked name strip is offered', r['docs'][0]['hasName'] is True and r['docs'][1]['hasName'] is False, r)
nm=rc.get('/documents/'+docs_of(G_TWO)[0]+'/desk?part=name'); T('and is a thin JPEG strip', nm.status_code==200 and nm.headers.get('content-type')=='image/jpeg' and Image.open(BytesIO(nm.content)).size[1]<=60, nm.status_code)
# a rejected document is not used
dm=re.search(r'<b class="small">Aadhaar</b><a href="/documents/([0-9a-f-]{36})"',sa.get(E+'/documents').text.replace('<!-- -->',''))
rejid=re.findall(r'<b class="small">Aadhaar</b><a href="/documents/([0-9a-f-]{36})"',sa.get(E+'/documents').text.replace('<!-- -->',''))
# the page lists guests in order, so find the rejected guest's document through the upload form row instead
rowt=sa.get(E+'/documents').text.replace('<!-- -->','')
rejid=[x for x in re.findall(r'<tr>(.*?)</tr>',rowt,re.S) if G_REJ in x]
rej_doc=re.search(r'href="/documents/([0-9a-f-]{36})"',rejid[0]).group(1) if rejid else None
rf=[x for x in sa.forms(E+'/documents') if x[1].get('id')==rej_doc and 'note' in x[1]]
T('the team can reject a document', rf and 'ejected' in sa.loc(sa.s.post(B+E+'/documents',files={rf[0][0]:(None,''),**{k:(None,str(v)) for k,v in {**rf[0][1],'decision':'reject'}.items()}},allow_redirects=False)).replace('rejected','ejected'), rej_doc)
r=scan(rc,G_REJ); T('a rejected ID is not shown, so the guest is checked in with a note', r.get('kind')=='arrived' and r.get('noId') is True, r)
# a mismatch does not check in, and is recorded
r=conf(rc,G_IMG,'mismatch'); T('"does not match" refuses the check-in', r.get('ok') is False and r.get('kind')=='mismatch' and 'not checked in' in r.get('message',''), r)
T('after a mismatch the guest can be scanned again and is not in', scan(rc,G_IMG).get('kind')=='verify')
# a match checks in
r=conf(rc,G_IMG,'matched'); T('"face matches" checks the guest in', r.get('ok') and r.get('kind')=='arrived' and r.get('matched') is True and 'Face matched' in r.get('message',''), r)
T('then scanning says already arrived', scan(rc,G_IMG).get('kind')=='already')
T('confirming twice never undoes or repeats', conf(rc,G_IMG,'matched').get('kind')=='already')
# input checks
T('a made-up decision is refused', conf(rc,G_PDF,'whatever').get('kind')=='invalid')
T('a bad guest id is refused', conf(rc,'not-a-uuid','matched').get('kind')=='invalid')
T('the guest was not checked in by a bad request', scan(rc,G_OTHER).get('kind')=='verify')
T('a guest with no ID cannot be "matched"', conf(rc,G_NONE,'matched').get('kind') in ('already','invalid'))
T('a guest whose ID the desk cannot show cannot be "matched" either', conf(rc,G_BILL,'matched').get('kind') in ('already','invalid'))
# the other event
r=scan(sa,G_TWO,'founders-meetup-2027','/reception/founders-meetup-2027') if sa.get('/reception/founders-meetup-2027').status_code==200 else {}
T('a pass for another event is refused', r.get('kind')=='other_event', r)
T('confirming a guest of another event is refused', call_action(sa,RP,CID,['founders-meetup-2027',G_TWO,'matched']).get('kind')=='invalid')
# forged pass
T('a forged pass is refused', call_action(rc,RP,SID,[SLUG,'EVX1.'+G_TWO.replace('-','')+'.000000000000']).get('kind')=='invalid')
# the audit log tells the story
au=clean(sa.get('/admin/audit?area=registrations').text)
T('the log records the face match with the guest name', 'Matched the face of' in au and 'and checked them in' in au, re.findall(r'Matched[^<]{0,120}',au)[:2])
T('the log records the mismatch', 'does not match their ID picture (not checked in)' in au)
T('the log records a check-in without ID', 'without an ID picture' in au and 'no ID on file' in au)
T('the log records that the desk was shown the blurred card', 'Showed the registration desk a guest ID card, blurred, with only the photo and the name clear' in au, re.findall(r'Showed[^<]{0,120}',au)[:1])
T('the log shows Registration desk as the person', 'Registration desk' in au)
# the Admin reads those entries too
T('the Admin reads them as well', 'Matched the face of' in clean(ad.get('/admin/audit?area=registrations').text))

# ---- turning the permission off: scan checks in straight away
rolesf=[x for x in sa.forms('/admin/roles') if 'p__reception__reception.id_check' in x[1]]
T('Roles & access lists the new permission for the Registration desk', len(rolesf)==1 and 'blurred, with only the photo and name clear' in clean(sa.get('/admin/roles').text).replace("\\'","'").replace('&#x27;',"'"))
rp_super=clean(sa.get('/admin/roles').text)
T('the Admin, Registration desk and Intern have it ticked; the Photographer does not', all('checked' in box(rp_super,'p__%s__reception.id_check'%k) for k in ('admin','reception','intern')) and 'checked' not in box(rp_super,'p__photographer__reception.id_check'), (box(rp_super,'p__admin__reception.id_check'),box(rp_super,'p__intern__reception.id_check')))
ff=rolesf[0]; payload={k:v for k,v in ff[1].items() if k!='p__reception__reception.id_check'}
sa.s.post(B+'/admin/roles',files={ff[0]:(None,''),**{k:(None,str(v)) for k,v in payload.items()}},allow_redirects=False)
T('without the permission the desk checks in straight away', scan(rc,G_OTHER).get('kind')=='arrived')
T('and it cannot get the face cut-out either', rc.get('/documents/'+doc_img+'/desk?part=face').status_code==403)
T('and it cannot confirm', conf(rc,G_TWO,'matched').get('kind')=='invalid')
ff=[x for x in sa.forms('/admin/roles') if 'p__reception__reception.desk' in x[1]][0]
sa.s.post(B+'/admin/roles',files={ff[0]:(None,''),**{k:(None,str(v)) for k,v in {**ff[1],'p__reception__reception.id_check':'on'}.items()}},allow_redirects=False)
T('the permission can be given back', scan(rc,G_TWO).get('kind')=='verify')
# module off: no ID check
f=[x for x in sa.forms(E+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
setup({},drop=['f_documents'])
T('with the Documents module off the scan checks in straight away', scan(rc,G_TWO).get('kind')=='arrived')
f=[x for x in sa.forms(E+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
setup({'f_documents':'on'})

# ---------------------------------------------------------------- an older database: migrations 032 and 033 give the new permissions
stop()
sql("delete from role_permissions p using roles r where r.id=p.role_id and r.key='admin' and p.permission in ('role.manage','audit.view')")
sql("delete from role_permissions where permission='reception.id_check'")
sql("delete from _migrations where name in ('032_eventora_admin_roles_audit','033_eventora_desk_id_check')")
T('the old database really lacks them', sql("select count(*)::int as n from role_permissions where permission in ('reception.id_check','role.manage','audit.view') and role_id in (select id from roles where key in ('admin','reception'))")==[{'n':0}])
start()
ad=C(); ad.login('admin@eventora.test'); sa=C(); sa.login('superadmin@eventora.test')
T('the Admin opens the log again after the update; Roles & access stays the Super Admin\'s', ad.get('/admin/audit').status_code==200 and blocked(ad.get('/admin/roles')), (ad.get('/admin/audit').status_code,ad.get('/admin/roles').status_code))
rp_super=clean(sa.get('/admin/roles').text)
T('migration 033 ticks the desk permission for the Admin, Registration desk and Intern, not for the Photographer', all('checked' in box(rp_super,'p__%s__reception.id_check'%k) for k in ('admin','reception','intern')) and 'checked' not in box(rp_super,'p__photographer__reception.id_check'))
stop()
T('migrations 032 and 033 are recorded and give exactly the right roles', sql("select r.key from role_permissions p join roles r on r.id=p.role_id where p.permission='reception.id_check' order by 1")==[{'key':'admin'},{'key':'event_manager'},{'key':'intern'},{'key':'reception'},{'key':'super_admin'}] and sql("select count(*)::int as n from role_permissions p join roles r on r.id=p.role_id where r.key='admin' and p.permission in ('role.manage','audit.view')")==[{'n':2}] and sql("select count(*)::int as n from _migrations where name in ('032_eventora_admin_roles_audit','033_eventora_desk_id_check')")==[{'n':2}])
start()
print(f'PASSED {P} FAILED {F}')
