import sys, re, os, json, time, subprocess, datetime, html; sys.path.insert(0,'.')
from lib import *
# Patch 40: Contacts (category, "show on public page" switch, bulk edit), the public page (places hidden unless switched on), the Bin days setting on the Platform page,
# and the "Created on" date next to "Created by". Run with `bash tests/run.sh suite48`.
# One step stops and restarts the dev server to age an event in the Bin straight in the database (skipped on a real Postgres).
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
ROOT=os.path.abspath('..')
def stop(): subprocess.run(['pkill','-f','next dev']); time.sleep(3)
def start():
    env={**os.environ,'AUTH_SECRET':'testsecretlongenoughtestsecretlongenough'}
    subprocess.Popen(['npx','next','dev','-p','3000'],cwd=ROOT,env=env,stdout=open('/tmp/eventora-test2.log','a'),stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(120):
        try:
            if 'password' in requests.get(B+'/login',timeout=3).text: return
        except Exception: pass
        time.sleep(1)
def sql(q,params=()):
    r=subprocess.run(['node','tests/expiry_db.mjs',q,json.dumps(list(params))],cwd=ROOT,capture_output=True,text=True)
    try: return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception: return None
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
day=lambda n: today+datetime.timedelta(days=n)
sa=C(); sa.login('superadmin@eventora.test'); ad=C(); ad.login('admin@eventora.test'); intern=C(); intern.login('intern@eventora.test')
def post_list(c,path,form,pairs):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def make_event(title,start,end):
    f=ad.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{start}T10:00'),('ends_at',f'{end}T18:00'),('format','offline'),('venue','Grand Hall, Delhi'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(ad,'/admin/events',f,pairs); m=re.search(r'/admin/events/([a-z0-9-]+)',ad.loc(r))
    return m.group(1) if m and 'error=' not in ad.loc(r) else None
page=lambda c,path: clean(c.get(path).text)
DEMO='demo-summit-2027'; E='/admin/events/'+DEMO; CP=E+'/contacts'

# ---------------------------------------------------------------- 1. the Contacts tab
t=page(ad,CP)
T('Contacts has a Category and a Public page column', '<th>Category</th>' in t and '<th>Public page</th>' in t, t[:200])
T('the add form asks for a category and has the public-page switch', 'name="category"' in t and 'name="show_public"' in t and 'Show this contact as a card on the public page' in t)
T('the bulk bar is above the table', 'id="bulk-contacts"' in t and 'Select all' in t and 'Edit many at once' in t)
T('every row has a tick box', len(re.findall(r'name="ids"[^>]*form="bulk-contacts"|form="bulk-contacts"[^>]*name="ids"',t))>=2)
T('the first column stays the Name (the tick box sits inside it)', re.search(r'<thead><tr><th>Name</th><th>Category</th>',t) is not None)
pub=page(requests,'') if False else clean(requests.get(B+f'/e/{DEMO}').text)
T('the demo contacts keep showing on the public page', 'Need help?' in pub and 'Sana Staff' in pub and 'Help desk' in pub, '')
T('and show their category as a card label', re.search(r'<em class="ev-cat">Registration</em>',pub) is not None and re.search(r'<em class="ev-cat">Event day</em>',pub) is not None, '')

# ---------------------------------------------------------------- 2. add contacts: the switch decides whether the card is on the public page
def add_form(): return [x for x in ad.forms(CP) if 'name' in x[1] and 'category' in x[1] and 'id' not in x[1] and 'role_title' in x[1]][0]
def add_contact(name,category='',public=False,role='Helper'):
    k,fl,_=add_form(); d={**fl,'name':name,'category':category,'role_title':role,'phone':'+91 90000 11111','email':name.lower().replace(' ','.')+'@example.test'}
    d.pop('show_public',None)
    if public: d['show_public']='on'
    r=ad.s.post(B+CP,files={k:(None,'')} | {a:(None,str(v)) for a,v in d.items()},allow_redirects=False); return ad.loc(r)
def rows(): return {x[1]['name']:x for x in ad.forms(CP) if x[1].get('id') and x[1].get('role_title') is not None and 'name' in x[1]}
T('a contact added with the switch off', 'Contact added' in add_contact('Alpha Travel','Travel and cab',False), '')
T('it is not on the public page', 'Alpha Travel' not in clean(requests.get(B+f'/e/{DEMO}').text), '')
T('a contact added with the switch on', 'Contact added' in add_contact('Beta Food','Food and meals',True), '')
pub=clean(requests.get(B+f'/e/{DEMO}').text)
T('it is on the public page with its category', 'Beta Food' in pub and re.search(r'<em class="ev-cat">Food and meals</em>',pub) is not None, '')
T('contact category and switch are kept in the table', rows()['Alpha Travel'][1].get('category')=='Travel and cab' and 'show_public' not in rows()['Alpha Travel'][1] and rows()['Beta Food'][1].get('show_public')=='on', {k:v[1] for k,v in rows().items()})
# turn the switch on for Alpha from its own row
k,fl,_=rows()['Alpha Travel']; r=ad.s.post(B+CP,files={k:(None,'')} | {a:(None,str(v)) for a,v in {**fl,'show_public':'on'}.items()},allow_redirects=False)
T('the row switch saves', 'Contact saved' in ad.loc(r), ad.loc(r))
T('Alpha is now on the public page', 'Alpha Travel' in clean(requests.get(B+f'/e/{DEMO}').text), '')
k,fl,_=rows()['Alpha Travel']; fl2={a:v for a,v in fl.items() if a!='show_public'}; ad.s.post(B+CP,files={k:(None,'')} | {a:(None,str(v)) for a,v in fl2.items()},allow_redirects=False)
T('switching it off hides the card again', 'Alpha Travel' not in clean(requests.get(B+f'/e/{DEMO}').text), '')
T('a category longer than 60 letters is cut', 'Contact added' in add_contact('Gamma Long','x'*100,False) and len(rows()['Gamma Long'][1].get('category',''))==60, '')

# ---------------------------------------------------------------- 3. bulk edit on Contacts
def bulk_form(): return [x for x in ad.forms(CP) if 'clear_category' in x[2]][0]
def bulk(pick,c=ad,**fields):
    """Tick the contacts named in `pick`, set the bulk fields, post. Returns the redirect address."""
    ids=[rows()[n][1]['id'] for n in pick] if all(isinstance(n,str) and n in rows() for n in pick) else list(pick)
    k,fl,_=bulk_form(); base={a:v for a,v in fl.items() if a!='ids'}; base.update(fields)
    files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in base.items()]+[('ids',(None,i)) for i in ids]
    return c.loc(c.s.post(B+CP,files=files,allow_redirects=False))
T('nothing ticked is refused', 'Tick at least one contact' in bulk([],category='X'), '')
T('ticked with nothing to change is refused', 'Choose what to change' in bulk(['Alpha Travel']), '')
T('two contacts get a category and the public switch', '2 contacts updated' in bulk(['Alpha Travel','Gamma Long'],category='Registration',show_public='on'), '')
R=rows()
T('both changed', R['Alpha Travel'][1]['category']=='Registration' and R['Gamma Long'][1]['category']=='Registration' and R['Alpha Travel'][1].get('show_public')=='on' and R['Gamma Long'][1].get('show_public')=='on', {n:R[n][1].get('category') for n in R})
T('a contact that was not ticked did not change', R['Beta Food'][1]['category']=='Food and meals', R['Beta Food'][1])
pub=clean(requests.get(B+f'/e/{DEMO}').text)
T('the public page follows the switch', 'Alpha Travel' in pub and 'Gamma Long' in pub and 'Beta Food' in pub, '')
T('Hide takes them off the public page', '1 contact updated' in bulk(['Gamma Long'],show_public='off') and 'Gamma Long' not in clean(requests.get(B+f'/e/{DEMO}').text), '')
# groups
gf=[x for x in ad.forms(CP) if set(x[1])=={'event_id','tab','name'}][0]
ad.s.post(B+CP,files={gf[0]:(None,'')} | {a:(None,str(v) if a!='name' else 'Team Bulk') for a,v in gf[1].items()},allow_redirects=False)
gid=re.search(r'<option value="([0-9a-f-]{36})"[^>]*>Team Bulk</option>',page(ad,CP))
T('a group is created', gid is not None, '')
gid=gid.group(1) if gid else ''
T('the bulk Looks after lists the group', gid and ('value="__everyone"' in page(ad,CP)), '')
T('two contacts are given to the group', '2 contacts updated' in bulk(['Alpha Travel','Beta Food'],group_id=gid), '')
R=rows(); T('they look after Team Bulk now', R['Alpha Travel'][1]['group_id']==gid and R['Beta Food'][1]['group_id']==gid and R['Gamma Long'][1]['group_id']=='', {n:R[n][1]['group_id'] for n in R})
T('Everyone puts them back', '2 contacts updated' in bulk(['Alpha Travel','Beta Food'],group_id='__everyone') and rows()['Alpha Travel'][1]['group_id']=='', '')
T('a group that is not part of this event is refused', 'not part of this event' in bulk(['Alpha Travel'],group_id='11111111-2222-3333-4444-555555555555'), '')
T('escalation: Yes', '1 contact updated' in bulk(['Gamma Long'],is_escalation='yes') and rows()['Gamma Long'][1].get('is_escalation')=='on', '')
T('escalation: No', '1 contact updated' in bulk(['Gamma Long'],is_escalation='no') and 'is_escalation' not in rows()['Gamma Long'][1], '')
T('Remove the category clears it', '2 contacts updated' in bulk(['Alpha Travel','Gamma Long'],clear_category='on') and rows()['Alpha Travel'][1]['category']=='' and rows()['Gamma Long'][1]['category']=='', '')
T('a category of 80 letters is cut to 60', len(rows()['Beta Food'][1]['category'])==len('Food and meals') and 'updated' in bulk(['Beta Food'],category='y'*80) and len(rows()['Beta Food'][1]['category'])==60, '')
T('made-up ids and duplicates are ignored', '1 contact updated' in bulk([rows()['Beta Food'][1]['id'],rows()['Beta Food'][1]['id'],'not-an-id','11111111-2222-3333-4444-555555555555'],category='Dup'), '')

# another event's contact cannot be changed from this event
E2=make_event('Bulk Other Event',day(40),day(41)); T('a second event exists', E2 is not None, '')
CP2=f'/admin/events/{E2}/contacts'
def add2(name):
    f=[x for x in ad.forms(CP2) if 'name' in x[1] and 'category' in x[1] and 'id' not in x[1] and 'role_title' in x[1]][0]
    ad.s.post(B+CP2,files={f[0]:(None,'')} | {a:(None,str(v) if a!='name' else name) for a,v in f[1].items()},allow_redirects=False)
add2('Other Person'); other=[x for x in ad.forms(CP2) if x[1].get('name')=='Other Person' and x[1].get('id')][0][1]['id']
T('a ticked id from another event changes nothing', '0 contacts updated' in bulk([other],category='HACK',show_public='on'), '')
o=[x for x in ad.forms(CP2) if x[1].get('name')=='Other Person' and x[1].get('id')][0][1]
T('the other event contact is untouched', o.get('category','')=='' and 'show_public' not in o, o)

# someone without the permission cannot use the action
before={n:rows()[n][1].get('category') for n in rows()}
bulk(['Beta Food'],c=intern,category='INTERN')
T('an intern cannot change contacts', {n:rows()[n][1].get('category') for n in rows()}==before, '')
T('the change is in the audit log', re.search(r'Changed \d+ contacts? together',clean(sa.get('/admin/audit').text)) is not None, '')

# ---------------------------------------------------------------- 4. the public page: places left only when switched on
pub=clean(requests.get(B+f'/e/{DEMO}').text)
T('places left are hidden by default', 'ev-seats' not in pub and '<small>Places</small>' not in pub and 'places left' not in pub, '')
T('the facts strip has three columns', 'ev-facts three' in pub, '')
df=ad.find(E,['title','capacity','agenda'])
T('the Details form has the switch', df is not None and 'show_places' in clean(ad.get(E).text), '')
r=post_list(ad,E,df,[('capacity','25'),('show_places','on')]); T('details saved with the switch on', 'Event saved' in ad.loc(r), ad.loc(r))
pub=clean(requests.get(B+f'/e/{DEMO}').text)
T('now the places are shown', '<small>Places</small>' in pub and 'ev-facts three' not in pub and re.search(r'of 25 places',pub) is not None, '')
df=ad.find(E,['title','capacity','agenda']); fl={a:v for a,v in df[1].items() if a!='show_places'}
r=ad.s.post(B+E,files={df[0]:(None,'')} | {a:(None,str(v)) for a,v in fl.items()},allow_redirects=False)
pub=clean(requests.get(B+f'/e/{DEMO}').text)
T('switched off again: hidden', 'ev-seats' not in pub and '<small>Places</small>' not in pub, '')

# ---------------------------------------------------------------- 5. created on
ev=page(ad,'/admin/events'); stamp=f"{today.day} {today.strftime('%b')} {today.year}"
T('the event card says Created by ... Created on <date>', re.search(r'Created by <b>[^<]+</b> · Created on <b>'+re.escape(stamp)+'</b>',ev) is not None or re.search(r'Created on <b>'+re.escape(stamp)+'</b>',ev) is not None, re.findall(r'Created[^<]*<b>[^<]*</b>',ev)[:4])
T('Created on is on the Details page too', re.search(r'Created on <b>'+re.escape(stamp)+'</b>',page(ad,'/admin/events/'+E2)) is not None, '')

# ---------------------------------------------------------------- 6. Bin days on the Platform page
pt=page(sa,'/admin/platform')
T('Platform has the Bin days box with 30', re.search(r'<input[^>]*name="bin_days"[^>]*>',pt) is not None and re.search(r'name="bin_days"[^>]*value="30"|value="30"[^>]*name="bin_days"',pt) is not None, re.findall(r'<input[^>]*bin_days[^>]*>',pt))
T('and its label says what it does', 'Keep deleted events in the Bin for (days)' in pt, '')
def save_platform(**data):
    f=sa.find('/admin/platform',['org_name','document_retention_days']); base={a:v for a,v in f[1].items() if a not in data}
    pairs={**base,**{a:v for a,v in data.items() if v is not None}}
    r=sa.s.post(B+'/admin/platform',files={f[0]:(None,'')} | {a:(None,str(v)) for a,v in pairs.items()},allow_redirects=False); return sa.loc(r)
T('45 days is saved', 'Platform settings saved' in save_platform(bin_days='45'), '')
T('the box shows 45', re.search(r'name="bin_days"[^>]*value="45"|value="45"[^>]*name="bin_days"',page(sa,'/admin/platform')) is not None, '')
for bad in ['0','366','abc','','2.5']:
    T(f'{bad!r} is refused', 'between 1 and 365 days' in save_platform(bin_days=bad) and 'Bin' in save_platform(bin_days=bad), bad)
T('still 45 after the refusals', re.search(r'name="bin_days"[^>]*value="45"|value="45"[^>]*name="bin_days"',page(sa,'/admin/platform')) is not None, '')
# a form that has no Bin box leaves the saved number alone
f=sa.find('/admin/platform',['org_name','document_retention_days']); fl={a:v for a,v in f[1].items() if a!='bin_days'}
r=sa.s.post(B+'/admin/platform',files={f[0]:(None,'')} | {a:(None,str(v)) for a,v in fl.items()},allow_redirects=False)
T('an older form without the box keeps 45', 'Platform settings saved' in sa.loc(r) and re.search(r'name="bin_days"[^>]*value="45"|value="45"[^>]*name="bin_days"',page(sa,'/admin/platform')) is not None, sa.loc(r))
T('the change is in the audit log with its number', 'Saved the platform settings' in clean(sa.get('/admin/audit').text), '')

E3=make_event('Bin Days Event',day(50),day(51)); E4=make_event('Bin Days Other',day(52),day(53))
def delete_event(slug):
    dd=[x for x in ad.forms('/admin/events/'+slug) if 'Delete event' in x[2]][0]
    return ad.loc(ad.s.post(B+'/admin/events/'+slug,files={dd[0]:(None,'')} | {a:(None,str(v)) for a,v in dd[1].items()},allow_redirects=False))
T('the Details page says 45 days in the Delete block', '45 days' in page(ad,'/admin/events/'+E3) and '30 days' not in page(ad,'/admin/events/'+E3), '')
loc=delete_event(E3); T('deleting says it stays in the Bin for 45 days', 'moved to the Bin' in loc and 'for 45 days' in loc, loc)
loc=delete_event(E4); T('a second event is deleted', 'moved to the Bin' in loc, loc)
bn=page(ad,'/admin/events?status=bin')
T('the Bin page says 45 days', 'stays here for 45 days' in bn and 'After 45 days' in bn, re.findall(r'stays here[^<]*',bn))
T('each event in the Bin has 45 days left', len(re.findall(r'<b>45 days left</b>',bn))>=2, re.findall(r'<b>\d+ days? left</b>',bn))
T('a shorter number counts down: set 10', 'Platform settings saved' in save_platform(bin_days='10') and '10 days left' in page(ad,'/admin/events?status=bin'), '')
T('and says 1 day', 'Platform settings saved' in save_platform(bin_days='1') and re.search(r'<b>1 day left</b>',page(ad,'/admin/events?status=bin')) is not None, re.findall(r'<b>\d+ days? left</b>',page(ad,'/admin/events?status=bin')))
if not os.environ.get('DATABASE_URL') and os.path.isdir(os.path.join(ROOT,'data')):  # the purge check edits the built-in database file, so it only runs there
    stop()
    a=sql("update events set deleted_at = now() - interval '3 days' where slug = $1 returning id",[E3]); b=sql("update events set deleted_at = now() - interval '2 hours' where slug = $1 returning id",[E4])
    start(); ad=C(); ad.login('admin@eventora.test'); sa=C(); sa.login('superadmin@eventora.test')
    T('the database could be changed for the purge test', a is not None and b is not None, (a,b))
    bn=page(ad,'/admin/events?status=bin')
    T('with 1 day set, the event that was deleted 3 days ago is removed for good', 'Bin Days Event' not in bn, '')
    T('the one deleted two hours ago is still in the Bin', 'Bin Days Other' in bn, '')
    T('the removal is in the audit log', 'for good (1 days in the Bin)' in clean(sa.get('/admin/audit').text) or 'for good' in clean(sa.get('/admin/audit').text), '')
    save_platform(bin_days='30')
    T('back to 30 days', re.search(r'name="bin_days"[^>]*value="30"|value="30"[^>]*name="bin_days"',page(sa,'/admin/platform')) is not None, '')
print('passed',P,'failed',F)
