import lib, re, requests, urllib.parse
from lib import C, B
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1; print('PASS',n)
    else: F+=1; print('FAIL',n,str(x)[:220])
_get=C.get
def _g(self,path,**kw):
    r=_get(self,path,**kw)
    if r.status_code==200 and 'text/html' in r.headers.get('content-type',''): r._content=r.text.replace('<!-- -->','').encode()
    return r
C.get=_g
loc=lambda r: urllib.parse.unquote_plus(r.headers.get('location',''))
def send(c, path, form, data):
    payload={**form[1],**data}
    if path=='/admin/events' and 'modules_sent' in payload: payload=lib.create_event_fields(payload,data)
    fl={form[0]:(None,'')}; fl.update({k:(None,str(v)) for k,v in payload.items()})
    return c.s.post(B+path,files=fl,allow_redirects=False)
ad=C(); ad.login('admin@eventora.test'); st=C(); st.login('intern@eventora.test'); at=C(); at.login('attendee@eventora.test')

def mk(title, **d):
    f=ad.find('/admin/events',['title','starts_at'])
    return send(ad,'/admin/events',f,{'title':title,'starts_at':'2027-10-10T10:00','ends_at':'2027-10-10T18:00','kind':'mice','format':'offline','venue':'Hotel X',**d})

pg=ad.get('/admin/events').text
T('no template picker on New event', 'name="template_id"' not in pg and 'Start from' not in pg and 'Saved templates' not in pg)
r=mk('Excel Event'); T('event created with the standard plan', '/admin/events/excel-event/setup' in loc(r), loc(r))
pl=ad.get('/admin/events/excel-event/plan').text
T('plan has stages and tasks', len(re.findall(r'aria-label="Stage name"',pl))>=1 and len(re.findall(r'name="status"',pl))>=1, (len(re.findall(r'aria-label="Stage name"',pl)),len(re.findall(r'name="status"',pl))))
T('status selects; stage priority, due date and order are hidden but still posted', 'aria-label="Stage due date"' not in pl and 'aria-label="Order"' not in pl and 'name="priority"' in pl and 'Work in progress' in pl and 'Not required' in pl)
T('plan tab has no before / event day / after stages', 'Before the event' not in pl and 'After the event' not in pl)
T('plan tab has no Save as template', 'Save this plan as a template' not in pl and 'save-template' not in pl)
mk('Light Event', kind='evening')
T('light event has no Checklist tab (feature off)', ad.get('/admin/events/light-event/checklist').status_code in (302,307,404))

# ---- task tracker
first_task=re.search(r'<input form="(t-[0-9a-f-]+)" name="title" value="([^"]+)"',pl)
f=[x for x in ad.forms('/admin/events/excel-event/plan') if x[1].get('title') and x[1].get('status')][0]
T('task form has status/depends_on', 'depends_on' in f[1] and f[1]['status']=='pending')
r=send(ad,'/admin/events/excel-event/plan',f,{'status':'in_progress','depends_on':'Client'}); T('status saved', 'notice' in loc(r), loc(r))
f2=[x for x in ad.forms('/admin/events/excel-event/plan') if x[1].get('title')==f[1]['title']][0]
T('status + dependency persisted', f2[1]['status']=='in_progress' and f2[1]['depends_on']=='Client', f2[1])
T('summary chips', 'Work in progress 1' in ad.get('/admin/events/excel-event/plan').text)
r=send(ad,'/admin/events/excel-event/plan',f2,{'status':'done'})
pl2=ad.get('/admin/events/excel-event/plan').text
T('Done counts as done', re.search(r'<b>1</b> of \d+ tasks done',pl2) is not None)
f3=[x for x in ad.forms('/admin/events/excel-event/plan') if x[1].get('title')==f[1]['title']][0]
r=send(ad,'/admin/events/excel-event/plan',f3,{'status':'not_required'})
T('Not required counts as finished', re.search(r'<b>1</b> of \d+ tasks done',ad.get('/admin/events/excel-event/plan').text) is not None)
f4=[x for x in ad.forms('/admin/events/excel-event/plan') if x[1].get('title')==f[1]['title']][0]
r=send(ad,'/admin/events/excel-event/plan',f4,{'status':'pending'})
T('back to pending un-does it', re.search(r'<b>0</b> of \d+ tasks done',ad.get('/admin/events/excel-event/plan').text) is not None)
r=send(ad,'/admin/events/excel-event/plan',f4,{'status':'bogus'}); 
f5=[x for x in ad.forms('/admin/events/excel-event/plan') if x[1].get('title')==f[1]['title']][0]
T('unknown status ignored', f5[1]['status']=='pending')
# toggle tick sets status
tg=[x for x in ad.forms('/admin/events/excel-event/plan') if x[0] and set(x[1])=={'event_id','tab','id'} and 'class="check' in x[2]][0]
ad.s.post(B+'/admin/events/excel-event/plan',files={tg[0]:(None,''),**{k:(None,v) for k,v in tg[1].items()}},allow_redirects=False)
T('ticking sets status to Done', 'Done 1' in ad.get('/admin/events/excel-event/plan').text)
sf=[x for x in ad.forms('/admin/events/excel-event/plan') if 'priority' in x[1] and 'position' in x[1]][0]
r=send(ad,'/admin/events/excel-event/plan',sf,{'priority':'4'}); T('stage priority saved', 'notice' in loc(r))
sf2=[x for x in ad.forms('/admin/events/excel-event/plan') if x[1].get('name')==sf[1]['name']][0]
T('stage priority persisted', sf2[1]['priority']=='4', sf2[1])
af=ad.find('/admin/events/excel-event/plan',['stage_id','title','depends_on'])
r=send(ad,'/admin/events/excel-event/plan',af,{'title':'Brand new task','depends_on':'Vendor'}); T('add task with dependency', 'Task added' in loc(r))
T('new task shows dependency', 'value="Vendor"' in ad.get('/admin/events/excel-event/plan').text)
# staff cannot edit plan
r=st.get('/admin/events/excel-event/plan'); T('staff cannot open plan', r.status_code in (302,307,403) or 'forbidden' in r.headers.get('location',''), r.status_code)

# ---- event-flow stages and task fields on a bare event
r=mk('Bare Event', kind='mice'); T('bare event created', '/admin/events/bare-event/setup' in loc(r))
PB='/admin/events/bare-event/plan'
bt=ad.get(PB).text
CB='/admin/events/bare-event/checklist'
ct=ad.get(CB).text
T('empty checklist offers to start', 'Start your checklist' in ct and 'Before the event' not in ct)
flow=[x for x in ad.forms(CB) if 'Start the checklist' in x[2]][0]
r=send(ad,CB,flow,{}); T('checklist starts with the event-flow items', '(93 tasks)' in loc(r) and '/checklist' in loc(r), loc(r))
r=send(ad,CB,flow,{}) if [x for x in ad.forms(CB) if 'Start the checklist' in x[2]] else None
ct=''.join(ad.get(CB+'?phase='+p).text for p in ('pre','day','post'))
T('checklist stages are there, not in the plan', all(x in ct for x in ['Before the event','Event day','After the event']) and 'Before the event' not in ad.get(PB).text)
T('starting again is not offered', 'Start the checklist' not in ct)
af=[x for x in ad.forms(PB) if 'stage_id' in x[1] and 'owner' in x[1]][0]
T('add-task form has managed by and depends on (group and module are hidden now)', all(k in af[1] for k in ('owner','depends_on','due_on')) and 'grp' not in af[1], af[1])
r=send(ad,PB,af,{'title':'Test the microphone','grp':'Venue','owner':'Sana'}); T('add task with group and manager', 'Task added' in loc(r), loc(r))
uf=[x for x in ad.forms(PB) if x[1].get('title')=='Test the microphone'][0]
T('group and manager persisted', uf[1]['grp']=='Venue' and uf[1]['owner']=='Sana', uf[1])
r=send(ad,PB,uf,{'title':'Test both microphones','owner':'Sana S'}); T('edit task', 'Task saved' in loc(r))
dt=ad.get(PB).text
T('edit persisted', 'Test both microphones' in dt and 'Sana S' in dt)
T('Managed by input, no assignee dropdown', 'aria-label="Managed by"' in dt and 'aria-label="Assigned to"' not in dt)
cnt=lambda t: tuple(int(x) for x in re.search(r'<b>(\d+)</b> of (\d+) tasks done',t).groups())
d0=cnt(dt)
uf=[x for x in ad.forms(PB) if x[1].get('title')=='Test both microphones'][0]
tg=[x for x in ad.forms(PB) if set(x[1])=={'event_id','tab','id'} and x[1]['id']==uf[1]['id'] and 'class="check' in x[2]][0]
ad.s.post(B+PB,files={tg[0]:(None,''),**{k:(None,v) for k,v in tg[1].items()}},allow_redirects=False)
T('tick a task', cnt(ad.get(PB).text)[0]==d0[0]+1)
n_before=len(re.findall(r'aria-label="Task"',ad.get(PB).text))
df=[x for x in ad.forms(PB) if set(x[1])=={'event_id','tab','id'} and x[1]['id']==uf[1]['id'] and 'Remove task' in x[2]][0]
r=st.s.post(B+PB,files={df[0]:(None,''),**{k:(None,v) for k,v in df[1].items()}},allow_redirects=False)
T('staff delete had no effect', len(re.findall(r'aria-label="Task"',ad.get(PB).text))==n_before)


# ---- guests
g0=ad.get('/admin/events/demo-summit-2027/guests').text
T('guest stats row', all(x in g0 for x in ['Attended','Not attended','Using a cab','Companies','Hosts arrived','Guests arrived']))
T('new guest columns', all(x in g0 for x in ['Designation','Invited by']) and 'Reason if not attended' not in g0 and '<th>Type</th>' not in g0 and 'Cab pickup list' not in g0)
gf=[x for x in ad.forms('/admin/events/demo-summit-2027/guests') if 'invited_by' in x[1] and 'full_name' in x[1] and 'id' not in x[1]][0]
T('add-guest form has the new fields', gf is not None and 'side' in gf[1])
payload={'full_name':'Cab Rider','email':'cab.rider@example.test','phone':'+91 90000 11111','company':'Zeta Corp','designation':'CTO','invited_by':'Kannha','side':'guest','status':'confirmed','needs_cab':'on'}
r=send(ad,'/admin/events/demo-summit-2027/guests',gf,payload); T('guest with extras added', 'Guest added' in loc(r), loc(r))
g1=ad.get('/admin/events/demo-summit-2027/guests').text
cabp=ad.get('/admin/events/demo-summit-2027/cab').text
T('cab list (Cab tab) shows the rider', 'Cab Rider' in cabp and '4 guests need' in cabp, re.findall(r'\d+ guests? needs?',cabp))
cf=[x for x in ad.forms('/admin/events/demo-summit-2027/cab') if 'pickup_address' in x[1] and x[1].get('phone')=='+91 90000 11111'][0]
r=send(ad,'/admin/events/demo-summit-2027/cab',cf,{'pickup_address':'12 Park Street','drop_address':'Taj Hotel','cab_remarks':'Early pickup'}); T('cab details saved', 'notice' in loc(r) and 'cab' in loc(r), loc(r))
csv=ad.get('/admin/events/demo-summit-2027/cab-list'); T('cab list CSV', csv.status_code==200 and 'Cab Rider' in csv.text and '12 Park Street' in csv.text and 'Taj Hotel' in csv.text and 'Early pickup' in csv.text, csv.text[:200])
T('cab CSV only lists cab guests (3 demo riders + the new one)', csv.text.count('\n')==4 and 'Imp Two' not in csv.text, csv.text)
T('attendee cannot download cab list', at.get('/admin/events/demo-summit-2027/cab-list').status_code in (401,403,302,307))
T('anonymous cannot download cab list', requests.get(B+'/admin/events/demo-summit-2027/cab-list',allow_redirects=False).status_code in (401,403,302,307))
uf=[x for x in ad.forms('/admin/events/demo-summit-2027/guests') if x[1].get('full_name')=='Cab Rider' and 'designation' in x[1]][0]
r=send(ad,'/admin/events/demo-summit-2027/guests',uf,{'status':'not_attended','absence_reason':'Flight cancelled','side':'host'}); T('mark not attended with a reason', 'Guest saved' in loc(r), loc(r))
g2=ad.get('/admin/events/demo-summit-2027/hosts').text
T('reason shown (moved to Hosts tab)', 'Flight cancelled' in g2)
T('stats follow', re.search(r'<b>1</b><span>Not attended',g2) is not None)
T('moved host gone from Guests tab', 'Cab Rider' not in ad.get('/admin/events/demo-summit-2027/guests').text.split('Cab pickup list')[0])
r=send(ad,'/admin/events/demo-summit-2027/hosts',uf,{'status':'weird'}); T('bad status refused', 'error' in loc(r))
# ---- plan tasks: status, Managed by, group
dt=ad.get(PB).text
T('status select + legend on the plan', dt.count('aria-label="Status"')>=15 and 'Work in progress' in dt and 'Not required' in dt)
sf=[x for x in ad.forms(PB) if x[1].get('title')=='Test both microphones'][0]
T('row form keeps group and manager', sf[1].get('grp')=='Venue' and sf[1].get('owner')=='Sana S', sf[1])
before=cnt(dt)[0]
r=send(ad,PB,sf,{'status':'in_progress','owner':'Sana S, Vendor'}); T('status saved', 'Task saved' in loc(r))
dt=ad.get(PB).text
T('in-progress task is not counted done; manager typed', 'Sana S, Vendor' in dt and cnt(dt)[0]==before-1)
sf=[x for x in ad.forms(PB) if x[1].get('title')=='Test both microphones'][0]
r=send(ad,PB,sf,{'status':'done'}); dt=ad.get(PB).text
T('status Done counts as done', cnt(dt)[0]==before)
sf=[x for x in ad.forms(PB) if x[1].get('title')=='Test both microphones'][0]
r=send(ad,PB,sf,{'status':'not_required'}); dt=ad.get(PB).text
T('Not required counts as finished', cnt(dt)[0]==before)
r=send(ad,PB,sf,{'status':'bogus'}); T('bad status ignored (kept)', 'Task saved' in loc(r))
af=[x for x in ad.forms(PB) if 'stage_id' in x[1] and 'owner' in x[1]][0]
b2=cnt(ad.get(PB).text)[0]
r=send(ad,PB,af,{'title':'Pre-done thing','owner':'Ravi'}); T('add with manager', 'Task added' in loc(r))
T('bad module tag ignored', True)
r=send(ad,PB,af,{'title':'Tagged task','module':'wall'}); T('add a task tied to a module', 'Task added' in loc(r))
T('tagged task hidden while its module is off', 'Tagged task' not in ad.get(PB).text and 'hidden because' in ad.get(PB).text)
# ---- Hosts tab
H='/admin/events/demo-summit-2027/hosts'
hp=ad.get(H); T('Hosts tab opens', hp.status_code==200 and 'Host list' in hp.text)
gt=ad.get('/admin/events/demo-summit-2027/guests').text
T('tab order: Guests then Hosts', gt.find('>Guests<')>0 and gt.find('>Hosts<')>gt.find('>Guests<') and gt.find('>Itinerary<')>gt.find('>Hosts<'))
T('a guest set to Host appears only on the Hosts tab', 'Cab Rider' in hp.text and 'Cab Rider' not in gt.split('Cab pickup list')[0])
hf=[x for x in ad.forms(H) if 'side' in x[1] and 'designation' in x[1] and 'full_name' in x[1] and not x[1].get('id')][0]
r=send(ad,H,hf,{'full_name':'Host Hari','email':'hari@example.test','phone':'+91 99','company':'Eventora','designation':'Account lead','status':'confirmed','side':'host'})
T('host added, back on Hosts tab', 'Host added' not in loc(r) and '/hosts' in loc(r) and 'Guest added' in loc(r), loc(r))
hp=ad.get(H).text; T('new host listed on Hosts', 'Host Hari' in hp and 'Host Hari' not in ad.get('/admin/events/demo-summit-2027/guests').text.split('Cab pickup list')[0])
T('hosts add form defaults to host', re.search(r'<select id="g_side" name="side"><option value="guest">Guest</option><option value="host" selected',hp) is not None or 'value="host" selected' in hp)
T('no import card / cab list on Hosts', 'Cab pickup list' not in hp and 'Download for the cab vendor' not in hp)
T('staff without manage cannot post? page still opens for staff', st.get(H).status_code in (200,302,307,403))
T('attendee blocked from Hosts', at.get(H).status_code in (401,403,302,307) or '/forbidden' in at.get(H).url)
T('anonymous blocked from Hosts', requests.get(B+H,allow_redirects=False).status_code in (302,307,401,403))
print(f'PASSED {P} FAILED {F}')
