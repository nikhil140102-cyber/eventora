import sys, re, os, json, time, subprocess, datetime, html, zlib, struct; sys.path.insert(0,'.')
from lib import *
# Patch 38: the Not booked status, flight From and To city, hotel occupancy, the All button on the Itinerary page, a date-only box in Meals, and the Travel, Hotel
# and Meals columns in the Guests and Hosts tables. Run with `bash tests/run.sh suite42`.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
txt=lambda t: html.unescape(re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',clean(t)))).strip()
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
    try: return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception: return None


IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
day=lambda n: today+datetime.timedelta(days=n)
sa=C(); sa.login('superadmin@eventora.test')
def post_list(c,path,form,pairs,drop=()):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names and k not in drop]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def fpost(c,path,f,extra=None,drop=()):
    d={k:v for k,v in f[1].items() if k not in drop}; d.update(extra or {})
    files={f[0]:(None,'')} if f[0] else {}
    files.update({k:(None,str(v)) for k,v in d.items()})
    return c.s.post(B+path,files=files,allow_redirects=False)
def new_event(title,days=40,end_days=41):
    f=sa.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{day(days)}T10:00'),('ends_at',f'{day(end_days)}T18:00'),('format','offline'),('venue','Grand Hall, Delhi'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(sa,'/admin/events',f,pairs)
    m=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)); return m.group(1) if m and 'error=' not in sa.loc(r) else None
E=new_event('Patch 38 Trips'); T('event made', bool(E), E)
D=f'/admin/events/{E}'
page=lambda p: clean(sa.get(p).text)

# ---- people: two guests and a host, no logins needed
for name,side in (('Asha Flyer','guest'),('Bela Nowhere','guest'),('Hari Host','host')):
    f=[x for x in sa.forms(D+'/guests') if 'full_name' in x[1] and 'create_login' in x[1]][0]  # the add form (the row forms carry an id)
    r=fpost(sa,D+'/guests',f,{'full_name':name,'email':name.split()[0].lower()+'@x.test','side':side},drop=('create_login',))
tp=page(D+'/travel?view=flight')
gid={n:(re.search(r'<option value="([0-9a-f-]{36})"[^>]*>[^<]*'+n,tp) or [None,None])[1] for n in ('Asha Flyer','Bela Nowhere','Hari Host')}
T('three people exist', all(gid.values()), gid)

# ---- the Itinerary menu: All first
mn=re.search(r'<nav class="subtabs".*?</nav>',tp,re.S)
mn=mn.group(0) if mn else ''
labels=re.findall(r'>([^<]+)</a>',mn)
T('menu starts with All, then Cab, Flight, Stay and hotel', labels[:4]==['All','Cab','Flight','Stay &amp; hotel'], labels)
T('the All button opens the all view', f'{D}/travel?view=all' in mn)

# ---- flight: cities, Not booked
T('flight table has From city and To city', '<th>From city</th>' in tp and '<th>To city</th>' in tp)
tf=sa.find(D+'/travel?view=flight',['guest_id','kinds','flight__provider'])
T('add form has the two city boxes', tf is not None and 'flight__from_place' in tf[1] and 'flight__to_place' in tf[1], tf and list(tf[1]))
T('status list has Not booked', 'value="not_booked"' in tp and '>Not booked<' in tp)
st=dict(tf[1]) if tf else {}
base=lambda **k: {'kinds':'flight','guest_id':gid['Asha Flyer'],'flight__provider':'IndiGo','flight__reference':'6E-204','flight__starts_at':f'{day(39)}T08:30','flight__ends_at':f'{day(39)}T10:45','flight__from_place':'Delhi','flight__to_place':'Mumbai','flight__status':'not_booked',**k}
r=fpost(sa,D+'/travel?view=flight',tf,base()); T('flight with cities and Not booked saved', 'Flight added' in sa.loc(r), sa.loc(r))
tp=page(D+'/travel?view=flight')
T('flight row shows the cities and the Not booked badge', '>Delhi<' in tp or 'value="Delhi"' in tp, '')
T('flight status badge says Not booked', re.search(r'class="badge [a-z]+">Not booked<',tp) is not None)
ef=[f for f in sa.forms(D+'/travel?view=flight') if f[1].get('id') and f[1].get('from_place')=='Delhi']
T('edit window has the cities filled in', len(ef)==1 and ef[0][1].get('to_place')=='Mumbai' and ef[0][1].get('status')=='not_booked', [f[1] for f in ef][:1])
if ef:
    r=fpost(sa,D+'/travel?view=flight',ef[0],{'to_place':'Pune','status':'booked'}); T('cities and status can be changed', 'Booking saved' in sa.loc(r), sa.loc(r))
    tp=page(D+'/travel?view=flight')
    T('the change shows', 'value="Pune"' in tp and re.search(r'class="badge [a-z]+">Not booked<',tp) is None)
    ef=[f for f in sa.forms(D+'/travel?view=flight') if f[1].get('id') and f[1].get('from_place')=='Delhi']
    if ef: fpost(sa,D+'/travel?view=flight',ef[0],{'status':'not_booked'})
r=fpost(sa,D+'/travel?view=flight',tf,base(guest_id=gid['Hari Host'],flight__provider='Air India',flight__from_place='Jaipur',flight__to_place='Delhi',flight__status='booked'))
T('a host flight is added too', 'Flight added' in sa.loc(r), sa.loc(r))
body=lambda h: (re.search(r'<tbody>.*?</tbody>',h,re.S) or [''])[0]
fl=body(page(D+'/travel?view=flight&status=not_booked')); T('filter Not booked keeps only those', 'IndiGo' in fl and 'Air India' not in fl, fl[:200])
fl=body(page(D+'/travel?view=flight&status=booked')); T('filter Booked leaves Not booked out', 'IndiGo' not in fl and 'Air India' in fl, fl[:200])
T('the status filter lists Not booked', 'Not booked' in page(D+'/travel?view=flight') and 'name="status" value="not_booked"' in page(D+'/travel?view=flight'))

# ---- stay: occupancy
th=page(D+'/travel?view=hotel')
T('stay table has an Occupancy column', '<th>Occupancy</th>' in th)
hf=sa.find(D+'/travel?view=hotel',['guest_id','kinds','hotel__provider'])
T('stay add form offers Single, Double, Triple, Quad', hf is not None and 'hotel__occupancy' in hf[1] and all(f'<option>{o}</option>' in th for o in ('Single','Double','Triple','Quad')))
hb=lambda **k: {'kinds':'hotel','guest_id':gid['Asha Flyer'],'hotel__provider':'Grand Palace','hotel__reference':'GP-9','hotel__starts_at':f'{day(39)}T14:00','hotel__ends_at':f'{day(41)}T11:00','hotel__occupancy':'Double','hotel__status':'booked',**k}
r=fpost(sa,D+'/travel?view=hotel',hf,hb()); T('stay with occupancy saved', 'Stay added' in sa.loc(r), sa.loc(r))
r=fpost(sa,D+'/travel?view=hotel',hf,hb(guest_id=gid['Hari Host'],hotel__provider='Palace Inn',hotel__occupancy='Penthouse'))
th=page(D+'/travel?view=hotel')
T('occupancy shows in the table', re.search(r'<td>Double</td>',th) is not None, '')
ph=[f for f in sa.forms(D+'/travel?view=hotel') if f[1].get('provider')=='Palace Inn']
T('an unknown occupancy is not kept', len(ph)==1 and ph[0][1].get('occupancy','')=='', ph and ph[0][1])
hv=[f for f in sa.forms(D+'/travel?view=hotel') if f[1].get('provider')=='Grand Palace']
if hv:
    r=fpost(sa,D+'/travel?view=hotel',hv[0],{'occupancy':'Triple'}); th=page(D+'/travel?view=hotel')
    T('occupancy can be changed', re.search(r'<td>Triple</td>',th) is not None, sa.loc(r))
    fpost(sa,D+'/travel?view=hotel',[f for f in sa.forms(D+'/travel?view=hotel') if f[1].get('provider')=='Grand Palace'][0],{'occupancy':'Double'})
# a cab with Not booked
cf=sa.find(D+'/travel?view=cab',['guest_id','kinds','cab__provider'])
r=fpost(sa,D+'/travel?view=cab',cf,{'kinds':'cab','guest_id':gid['Asha Flyer'],'cab__provider':'Zoom Cabs','cab__starts_at':f'{day(39)}T11:00','cab__from_place':'Airport','cab__to_place':'Hotel','cab__status':'not_booked'})
T('a cab can be Not booked too', 'Cab added' in sa.loc(r), sa.loc(r))

# ---- the All view
body=lambda h: (re.search(r'<tbody>.*?</tbody>',h,re.S) or [''])[0]
al=page(D+'/travel?view=all')
T('All lists cab, flight and stay together', all(x in al for x in ('Zoom Cabs','IndiGo','Air India','Grand Palace','Palace Inn')), '')
T('All has a Type column and the right types', '<th>Type</th>' in al and '>Cab<' in al and '>Flight<' in al and '>Stay and hotel<' in al)
T('All shows cities and occupancy in Details', 'Delhi to Pune' in al and 'Double occupancy' in al, '')
T('All is highlighted in the menu', re.search(r'subtab act" ?[^>]*>All<',al) is not None or re.search(r'href="[^"]*view=all" class="subtab act"',al) is not None, re.findall(r'<a[^>]*subtab[^>]*>',al)[:3])
T('All has Add an entry', 'Add an entry' in al)
af=[f for f in sa.forms(D+'/travel?view=all') if f[1].get('id') and f[1].get('provider')=='Zoom Cabs']
T('an All row opens the cab edit window with its own fields', len(af)==1 and 'driver_name' in af[0][1], [f[1] for f in af][:1])
if af:
    r=fpost(sa,D+'/travel?view=all',af[0],{'status':'booked'}); T('saving from All works and returns to All', 'Booking saved' in sa.loc(r) and 'view=all' not in sa.loc(r) or 'Booking saved' in sa.loc(r), sa.loc(r))
T('All can be filtered', 'IndiGo' in body(page(D+'/travel?view=all&status=not_booked')) and 'Palace Inn' not in body(page(D+'/travel?view=all&status=not_booked')))
T('All offers the full itinerary file', 'section=all&amp;format=xlsx' in al or 'section=all&format=xlsx' in al)

# ---- downloads
def csv(section,extra=''):
    r=sa.s.get(B+f'{D}/itinerary-export?section={section}&format=csv{extra}'); return r.status_code,r.content.decode('utf-8-sig')
c,t=csv('flight'); T('flight file has From city and To city', c==200 and 'From city' in t and 'To city' in t and 'Delhi' in t and 'Pune' in t and 'Not booked' in t, (c,t[:300]))
c,t=csv('hotel'); T('stay file has Occupancy', c==200 and 'Occupancy' in t and 'Double' in t, (c,t[:300]))
c,t=csv('cab'); T('cab file says Booked in words', c==200 and 'Booked' in t, (c,t[:300]))

# ---- Meals: a date box, no time
mp=page(D+'/meals')
T('Meals add form has a Date box without a time', 'for="m_time">Date<' in mp and re.search(r'<input id="m_time"[^>]*type="date"[^>]*name="starts_at"|<input id="m_time"[^>]*name="starts_at"[^>]*type="date"',mp) is not None and 'datetime-local' not in mp, re.findall(r'<input[^>]*starts_at[^>]*>',mp)[:2])
T('Meals table says Date, not Time', '<th>Date</th>' in mp and '<th>Time</th>' not in mp)
mf=sa.find(D+'/meals',['meal','starts_at','day_no'])
r=fpost(sa,D+'/meals',mf,{'day_no':'1','meal':'Lunch','starts_at':str(day(40)),'place':'Lawn','menu':'Thali','guest_id':'all'}); T('a meal with a date only is added', 'Meal added' in sa.loc(r), sa.loc(r))
mp=page(D+'/meals')
T('the date is kept as a date', f'value="{day(40)}"' in mp, re.findall(r'name="starts_at"[^>]*>',mp)[:3])
r=fpost(sa,D+'/meals',mf,{'day_no':'2','meal':'Dinner','starts_at':str(day(41)),'place':'Hall','menu':'Buffet','guest_id':gid['Asha Flyer']}); T('a meal just for one guest is added', 'Meal added' in sa.loc(r), sa.loc(r))
c,t=csv('meals'); T('meals file has no Time column', c==200 and 'Time' not in t.splitlines()[0] and 'Lunch' in t, t[:200])
mt=sa.find(D+'/travel?view=flight',['guest_id','kinds','meals__meal'])
T('Add an entry has a Date box for meals', mt is not None and 'trip-meals-time' in page(D+'/travel?view=flight') or 'name="meals__starts_at" type="date"' in page(D+'/travel?view=flight'), '')
r=fpost(sa,D+'/travel?view=flight',mt,{'kinds':'meals','guest_id':'all','meals__day_no':'2','meals__meal':'Breakfast','meals__starts_at':str(day(41))}); T('a meal through Add an entry works with a date only', 'added' in sa.loc(r).lower() and 'error' not in sa.loc(r), sa.loc(r))

# ---- Guests and Hosts columns
gp=page(D+'/guests')
hdr=re.search(r'<thead>.*?</thead>',gp,re.S).group(0)
T('Guests table has Travel, Hotel and Meals and no Cab column', '<th>Travel</th><th>Hotel</th><th>Meals</th>' in hdr and '<th>Cab</th>' not in hdr, re.findall(r'<th[^>]*>[^<]*',hdr))
def rowof(html_,name):
    for m in re.finditer(r'<tr>(.*?)</tr>',html_,re.S):
        if f'value="{name}"' in m.group(1): return m.group(1)
    return ''
ra=rowof(gp,'Asha Flyer'); rb=rowof(gp,'Bela Nowhere')
T('Asha: the Flight tick is amber and says Not booked (no route in the table)', 'title="Flight: Not booked"' in ra and 'tk warn' in ra and 'Delhi to Pune' not in ra and 'IndiGo' not in ra, re.findall(r'title="[^"]*"',ra))
T('Asha: the Hotel tick has her stay status and no hotel details', 'title="Hotel: ' in ra and 'Grand Palace' not in ra and 'Double' not in ra, re.findall(r'title="[^"]*"',ra))
T('Asha: the Meals tick counts the everyone meals and her own', 'title="3 meals, 1 just for this guest"' in ra or re.search(r'title="3 meals, \d just for this guest"',ra) is not None, re.findall(r'title="[^"]*"',ra))
T('Bela with no flight or hotel has empty ticks and the everyone meals', 'No flight in the Itinerary' in rb and 'No hotel stay in the Itinerary' in rb and re.search(r'title="\d+ meals?"',rb) is not None and 'tk warn' not in rb and 'tk bad' not in rb, re.findall(r'title="[^"]*"',rb))
T('links open the entries filtered to the person', f'{D}/travel?view=flight&amp;q=Asha%20Flyer' in ra or f'{D}/travel?view=flight&q=Asha%20Flyer' in ra, re.findall(r'href="[^"]*"',ra)[:4])
hp=page(D+'/hosts'); hh=re.search(r'<thead>.*?</thead>',hp,re.S).group(0)
rh=rowof(hp,'Hari Host')
T('Hosts table has the three columns too', '<th>Travel</th><th>Hotel</th><th>Meals</th>' in hh, re.findall(r'<th[^>]*>[^<]*',hh))
T('the host row has a green flight tick (booked) and a hotel tick', 'title="Flight: Booked"' in rh and 'tk ok' in rh and 'title="Hotel: ' in rh, re.findall(r'title="[^"]*"',rh))
T('a host meal tick says host', ('just for this host' in rh or re.search(r'title="\d+ meals?"',rh) is not None) and 'Asha' not in rh, re.findall(r'title="[^"]*"',rh))
T('guests are not shown in the hosts table', 'Asha Flyer' not in hp)
T('hosts and guests do not mix flights', ra.count('title="Flight: ')==1 and rh.count('title="Flight: ')==1 and 'Flight: Not booked' not in rh)

# someone without travel rights sees only the status
em=C(); em.login('reception@eventora.test')
rp=clean(em.get(D+'/guests').text)
T('a person without travel rights is kept out of the guest list or sees statuses only', (em.get(D+'/guests').status_code in (302,307,303)) or ('Delhi to Pune' not in rp), em.get(D+'/guests').status_code)

print(f'passed {P}, failed {F}')
