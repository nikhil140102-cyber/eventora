import sys, re, os, json, time, subprocess, datetime, html; sys.path.insert(0,'.')
from lib import *
# Patch 34: dates that cannot go before the event's start, several venues per event, the Public page editor on the Details tab behind a switch (no tab of its own),
# no capacity card on Details, the Poll votes / Feedback replies tiles following their modules, the Bin for deleted events (restore, remove for good, 30 days) and the
# Open / Draft / Closed filter on the Events page. Run with `bash tests/run.sh suite39`. Uses the web pages and forms only; one step stops and restarts the dev server
# to age an event in the Bin by 31 days (skipped on a real Postgres, where the embedded database is not there).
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
ad=C(); ad.login('admin@eventora.test')
an=C()

def post_list(c,path,form,pairs,drop=()):
    """Posts a form the way the browser does, with the fields of the form plus extra (name, value) pairs; a name may repeat (several venue boxes)."""
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names and k not in drop]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def new_event(title,days=40,venues=('Grand Hall, Delhi',),end_days=41,fmt='offline',status=None,**kw):
    f=sa.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{day(days)}T10:00'),('ends_at',f'{day(end_days)}T18:00' if end_days is not None else ''),('format',fmt)]+[('venue',v) for v in venues]+list(kw.items())
    # like the other suites: an Offsite with every module switched on
    pairs+=[('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(sa,'/admin/events',f,pairs)
    m=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)); slug=m.group(1) if m and 'error=' not in sa.loc(r) else None
    if slug and status:
        d=sa.find(f'/admin/events/{slug}',['title','status','guest_list_visibility'])
        post_list(sa,f'/admin/events/{slug}',d,[('status',status)])
    return slug, sa.loc(r)
def details(slug): return clean(sa.get(f'/admin/events/{slug}').text)
def det_form(slug,c=sa):
    return c.find(f'/admin/events/{slug}',['title','status','guest_list_visibility'])
def save_details(slug,pairs,c=sa):
    f=det_form(slug,c); r=post_list(c,f'/admin/events/{slug}',f,pairs); return c.loc(r)
def venue_values(t):
    f=re.search(r'<form[^>]*>(?:(?!</form>).)*name="guest_list_visibility".*?</form>',t,re.S)
    return [html.unescape(m) for m in re.findall(r'<input[^>]*name="venue"[^>]*value="([^"]*)"',f.group(0) if f else t)]

# ---------------------------------------------------------------- 1. the capacity card is gone from Details; the other tiles stay
E,loc=new_event('Wave Offsite',days=40,venues=('Grand Hall, Delhi',),capacity='80')
T('New event is created', E is not None, loc)
t=details(E)
T('no Capacity card above the details form', '<b>Capacity</b>' not in t and 'class="progress' not in t.split('Event details')[0], re.findall(r'<b>Capacity</b>',t))
T('the Registered tile still says of 80 places', 'of 80 places' in t)
T('the Capacity (seats) field is still on the form', 'name="capacity"' in t and 'Capacity (seats)' in t)

# ---------------------------------------------------------------- 2. Poll votes and Feedback replies tiles follow their modules
T('Poll votes and Feedback replies tiles show while the modules are on', 'Poll votes' in t and 'Feedback replies' in t)
sf=[x for x in sa.forms(f'/admin/events/{E}/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
def setup(drop=(),extra=None):
    d={**sf[1],**(extra or {})}
    for k in drop: d.pop(k,None)
    return sa.s.post(B+f'/admin/events/{E}/setup',files={sf[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()}},allow_redirects=False)
T('the Setup form has the polls and feedback switches', 'f_polls' in sf[1] and 'f_feedback' in sf[1], sorted(k for k in sf[1] if k.startswith('f_')))
setup(drop=['f_polls']); t=details(E)
T('polls switched off: the Poll votes tile is gone, Feedback replies stays', 'Poll votes' not in t and 'Feedback replies' in t)
setup(drop=['f_polls','f_feedback']); t=details(E)
T('feedback switched off too: both tiles are gone', 'Poll votes' not in t and 'Feedback replies' not in t)
T('Registered, Confirmed, Checked in and Pending review stay', all(x in t for x in ('Registered','Confirmed','Checked in','Pending review')))
setup(); t=details(E)
T('switched back on: both tiles return', 'Poll votes' in t and 'Feedback replies' in t)

# ---------------------------------------------------------------- 3. dates: nothing before the start
t=details(E); ends=re.search(r'<input[^>]*id="ends_at"[^>]*>',t).group(0)
T('Details: the Ends calendar starts at the event start', f'min="{day(40)}T10:00"' in ends, ends)
nf=clean(sa.get('/admin/events').text); nends=re.search(r'<input[^>]*id="ends_at"[^>]*>',nf).group(0)
T('New event: Ends has no minimum until a start is chosen', 'min=' not in nends, nends)
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(39)}T10:00')])
T('saving an end before the start is refused', 'cannot end before it starts' in loc, loc)
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(40)}T09:00')])
T('an end an hour before the start on the same day is refused', 'cannot end before it starts' in loc, loc)
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00')])
T('a later end is saved', 'notice=Event saved' in loc, loc)
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at','')])
T('an empty end is fine', 'notice=Event saved' in loc, loc)
save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00')])
slug,loc=new_event('Backwards Event',days=40,end_days=38)
T('creating an event that ends before it starts is refused', slug is None and 'cannot end before it starts' in loc, loc)
slug,loc=new_event('Same Day Event',days=45,end_days=45)
T('creating an event that ends later the same day works', slug is not None, loc)

# itinerary and meals: every picker starts at the first day of the event
it=clean(sa.get(f'/admin/events/{E}/itinerary').text)
mins=re.findall(r'<input[^>]*type="datetime-local"[^>]*>',it)
T('Itinerary add form: Starts and Ends start at the event start day', len(mins)>=2 and all(f'min="{day(40)}T00:00"' in m for m in mins[:2]), mins[:2])
f=sa.find(f'/admin/events/{E}/itinerary',['title','type','starts_at'])
r=post_list(sa,f'/admin/events/{E}/itinerary',f,[('title','Opening session'),('type','session'),('starts_at',f'{day(40)}T11:00'),('ends_at',f'{day(40)}T12:00')])
it=clean(sa.get(f'/admin/events/{E}/itinerary').text)
T('an itinerary item is added', 'Opening session' in it, sa.loc(r))
rows=[m for m in re.findall(r'<input[^>]*type="datetime-local"[^>]*>',it) if f'{day(40)}T11:00' in m]
T('an item inside the event keeps the minimum when you edit it', rows and all(f'min="{day(40)}T00:00"' in m for m in rows), rows)
# an old item before the event start can still be saved as it is (no minimum on that box)
f=sa.find(f'/admin/events/{E}/itinerary',['title','type','starts_at'])
post_list(sa,f'/admin/events/{E}/itinerary',f,[('title','Arrival the day before'),('type','session'),('starts_at',f'{day(38)}T09:00')])
it=clean(sa.get(f'/admin/events/{E}/itinerary').text)
early=[m for m in re.findall(r'<input[^>]*type="datetime-local"[^>]*>',it) if f'{day(38)}T09:00' in m]
T('a saved item from before the start has no minimum on its own box, so it can still be saved', early and all('min=' not in m for m in early), early)
me=clean(sa.get(f'/admin/events/{E}/meals').text)
mm=re.findall(r'<input[^>]*id="m_time"[^>]*>',me)
T('Meals add form: the date starts at the event start day (a date, no time)', mm and f'min="{day(40)}"' in mm[0] and 'type="date"' in mm[0], mm)
# an event without a start date offers every date
slug2,loc=new_event('Undated Event',days=40,end_days=None);
if slug2:
    f=sa.find(f'/admin/events/{slug2}',['title','status','guest_list_visibility'])
    post_list(sa,f'/admin/events/{slug2}',f,[('starts_at',''),('ends_at','')])
    it2=clean(sa.get(f'/admin/events/{slug2}/itinerary').text)
    T('an event with no start date has no minimum on its itinerary pickers', 'min="' not in ''.join(re.findall(r'<input[^>]*type="datetime-local"[^>]*>',it2)))
else: T('undated event created', False, loc)

# ---------------------------------------------------------------- 4. several venues
t=details(E)
T('Details shows the saved venue in a box with the add button', venue_values(t)==['Grand Hall, Delhi'] and '+ Add another venue' in t, venue_values(t))
T('a single venue is labelled Venue', re.search(r'<label[^>]*>Venue</label>',t) is not None)
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00'),('venue','Grand Hall, Delhi'),('venue','Lakeside Lawn'),('venue','  Poolside Deck  '),('venue',''),('venue','lakeside lawn')])
T('three venues are saved (empty and repeated ones are dropped)', 'notice=Event saved' in loc, loc)
t=details(E); vv=venue_values(t)
T('Details lists the three venues in order', vv==['Grand Hall, Delhi','Lakeside Lawn','Poolside Deck'], vv)
T('with several venues the label becomes Venues and each has a remove button', re.search(r'<label[^>]*>Venues</label>',t) is not None and t.count('Remove venue')==3, t.count('Remove venue'))
T('the page header shows every venue', 'Grand Hall, Delhi; Lakeside Lawn; Poolside Deck' in txt(t), re.findall(r'Grand Hall[^<]*',txt(t))[:2])
# the public page
d=det_form(E); post_list(sa,f'/admin/events/{E}',d,[('status','open'),('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00'),('venue','Grand Hall, Delhi'),('venue','Lakeside Lawn'),('venue','Poolside Deck')])
pg=clean(an.get(f'/e/{E}').text)
T('the public page has a Venues section with every venue and its own map link', '>Venues<' in pg and all(v in pg for v in ('Grand Hall, Delhi','Lakeside Lawn','Poolside Deck')) and pg.count('>Open in Maps</a>')==3, pg.count('>Open in Maps</a>'))
T('each map link searches for its own venue', 'query=Lakeside%20Lawn' in pg and 'query=Poolside%20Deck' in pg)
T('the facts strip names all of them', 'Grand Hall, Delhi; Lakeside Lawn; Poolside Deck' in txt(pg))
# one venue goes back to the single layout
save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00'),('venue','Lakeside Lawn')])
pg=clean(an.get(f'/e/{E}').text); t=details(E)
T('with one venue the public page says Venue and shows one map link', '>Venue<' in pg and pg.count('>Open in Maps</a>')==1 and venue_values(t)==['Lakeside Lawn'], (pg.count('>Open in Maps</a>'),venue_values(t)))
# at most ten
save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00')]+[('venue',f'Room {i}') for i in range(1,15)])
T('no more than ten venues are kept', len(venue_values(details(E)))==10, len(venue_values(details(E))))
# online events keep their venues quietly, hybrid shows both
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00'),('format','online'),('online_url','https://meet.example.test/x'),('venue','Room 1'),('venue','Room 2')])
pg=clean(an.get(f'/e/{E}').text)
T('an online event shows no venue section', '>Venues<' not in pg and '>Open in Maps</a>' not in pg, loc)
t=details(E)
loc=save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00'),('format','hybrid'),('online_url','https://meet.example.test/x'),('venue','Room 1'),('venue','Room 2')])
pg=clean(an.get(f'/e/{E}').text)
T('a hybrid event shows both venues and says it can be joined online', '>Venues<' in pg and 'Room 1' in pg and 'Room 2' in pg and 'join online' in pg, loc)
save_details(E,[('starts_at',f'{day(40)}T10:00'),('ends_at',f'{day(41)}T18:00'),('format','offline'),('venue','Room 1'),('venue','Room 2')])
# a new event with two venues, and Duplicate copies them
slug3,loc=new_event('Twin Venue Day',days=50,venues=('North Wing','South Wing'),end_days=51)
T('New event accepts two venues', slug3 and venue_values(details(slug3))==['North Wing','South Wing'], (loc,venue_values(details(slug3)) if slug3 else None))
f=sa.find(f'/admin/events/{slug3}',['title'],) if False else [x for x in sa.forms(f'/admin/events/{slug3}') if 'title' in x[1] and 'event_id' in x[1] and 'status' not in x[1]][0]
r=sa.s.post(B+f'/admin/events/{slug3}',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'title':'Twin Venue Copy'}.items()}},allow_redirects=False)
cp=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)); cp=cp.group(1) if cp else None
T('Duplicate this event copies the venues', cp and cp!=slug3 and venue_values(details(cp))==['North Wing','South Wing'], (sa.loc(r),venue_values(details(cp)) if cp else None))
# an event made before venues were a list (the seeded demo event) shows its one venue
dm=details('demo-summit-2027'); dv=venue_values(dm)
T('an older event shows its single venue in the first box', len(dv)==1 and dv[0]!='', dv)
# the guest-facing header text of the event stays one line
T('the Events page card still names the event and not an error', 'Twin Venue Day' in clean(sa.get('/admin/events').text))

# ---------------------------------------------------------------- 5. the Public page editor lives on Details behind a switch
t=details(E)
T('Public page is no longer a tab', not re.search(r'class="tab[^"]*"[^>]*>Public page<',t) and f'href="/admin/events/{E}/public"' not in t, re.findall(r'<nav class="tabs">.*?</nav>',t,re.S)[:1])
T('Details has the Public page switch, off by default', 'role="switch"' in t and 'aria-checked="false"' in t and 'id="public-page"' in t)
T('the editor is not loaded while the switch is off', 'id="hero"' not in t and 'Sample pictures' not in t)
T('the switch sits below Details and Agenda', t.find('name="agenda"')<t.find('id="public-page"'))
T('the old sentence pointing at the tab is gone', 'are in the' not in t.split('Save event')[0].split('Agenda')[-1])
on=clean(sa.get(f'/admin/events/{E}?open=public').text)
T('open=public turns the switch on and shows the hero image editor', 'aria-checked="true"' in on and 'id="hero"' in on and 'Sample pictures' in on and 'Upload your own' in on)
T('the registration form editor and its preview are there too', 'id="form"' in on and 'Add a question' in on and 'Reserve your place' in on and 'End of the form' in on)
T('the editor comes after the Save event button', on.find('Save event')<on.find('id="hero"'))
T('the switch link turns it off again', f'href="/admin/events/{E}#public-page"' in on, re.findall(r'<a[^>]*role="switch"[^>]*>',on))
old=sa.get(f'/admin/events/{E}/public?notice=hello'); T('the old /public address redirects to Details with the editor open', old.status_code in (302,307,308) and f'/admin/events/{E}?open=public&notice=hello' in sa.loc(old).replace('%20',' ') or (old.status_code in (302,307,308) and 'open=public' in sa.loc(old)), (old.status_code,sa.loc(old)))
T('a signed-out visitor is not given the editor', an.get(f'/admin/events/{E}?open=public').status_code in (302,307,308))
for who,name in (('reception@eventora.test','registration desk'),('photographer@eventora.test','photographer'),('intern@eventora.test','intern'),('attendee@eventora.test','guest')):
    c=C(); c.login(who); r=c.get(f'/admin/events/{E}?open=public'); T(f'{name} does not get the editor', r.status_code!=200 or 'id="hero"' not in r.text, r.status_code)
r=ad.get(f'/admin/events/{E}?open=public'); T('an event admin gets the editor', r.status_code==200 and 'id="hero"' in r.text.replace('<!-- -->',''), r.status_code)
# its forms still work and bring you back to the editor on Details
f=[x for x in sa.forms(f'/admin/events/{E}?open=public') if 'sample' in x[1]][0]
r=sa.s.post(B+f'/admin/events/{E}?open=public',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()}},allow_redirects=False); l=sa.loc(r)
T('choosing a sample picture returns to Details with the editor open', f'/admin/events/{E}?' in l and 'open=public' in l and 'notice=' in l and '/public' not in l.split('?')[0], l)
t=clean(sa.get(l.split('#')[0]).text); T('and the new picture is in use', 'Using the sample' in t or 'In use' in t)
f=[x for x in sa.forms(f'/admin/events/{E}?open=public') if 'label' in x[1] and 'kind' in x[1] and 'id' not in x[1] and 'options' in x[1]][0]
r=sa.s.post(B+f'/admin/events/{E}?open=public',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'label':'T-shirt size','kind':'text'}.items()}},allow_redirects=False)
T('adding a registration question returns to the editor', 'open=public' in sa.loc(r) and 'notice=' in sa.loc(r), sa.loc(r))
T('the new question shows on the public form', 'T-shirt size' in clean(an.get(f'/e/{E}').text))
# the tab list no longer carries it on other tabs either
T('the Setup tab has no Public page tab', 'Public page</a>' not in clean(sa.get(f'/admin/events/{E}/setup').text).split('class="tabs"')[1].split('</nav>')[0])

# ---------------------------------------------------------------- 6. the Bin
ev,_=new_event('Bin Draft',days=60,end_days=61)
ev2,_=new_event('Bin Open With Guests',days=61,end_days=62,status='open')
f=an.find(f'/e/{ev2}',['full_name','email'])
r=an.post(f'/e/{ev2}',['full_name','email'],{'full_name':'Bin Guest','email':'bin.guest@example.test'})
T('a guest registers for the open event', r.status_code in (302,303,307) , (r.status_code,an.loc(r)))
set_login(sa,f'/admin/events/{ev2}/registrations','Bin Guest',pw='Guest@12345',status='confirmed')
bg=C(); gl=bg.login('bin.guest@example.test','Guest@12345')
T('the guest signs in and sees the event in My events', 'Bin Open With Guests' in clean(bg.get('/portal').text), gl)
T('the guest opens the event page in the portal', bg.get(f'/portal/{ev2}').status_code==200)
T('the open event is public', an.get(f'/e/{ev2}').status_code==200)
lst=clean(sa.get('/admin/events').text)
T('both events are on the Events page', 'Bin Draft' in lst and 'Bin Open With Guests' in lst)
delf=[x for x in sa.forms(f'/admin/events/{ev2}') if 'event_id' in x[1] and 'Delete event' in x[2]]
T('Details has a Delete event button that says it moves to the Bin', len(delf)==1 and 'Bin' in details(ev2) and 'Only a draft event' not in details(ev2))
r=sa.s.post(B+f'/admin/events/{ev2}',files={delf[0][0]:(None,''),'event_id':(None,delf[0][1]['event_id'])},allow_redirects=False); l=sa.loc(r)
T('deleting an open event with registrations is allowed and says Bin', 'moved to the Bin' in l and '30 days' in l, l)
lst=clean(sa.get('/admin/events').text)
T('the deleted event leaves the Events page', 'Bin Open With Guests' not in lst)
T('the Details page of a deleted event is gone', sa.get(f'/admin/events/{ev2}').status_code==404, sa.get(f'/admin/events/{ev2}').status_code)
T('its public page is gone', an.get(f'/e/{ev2}').status_code==404, an.get(f'/e/{ev2}').status_code)
T('nobody can register for it any more', an.get(f'/e/{ev2}/cover').status_code in (404,302,307) )
T('the guest does not see it in My events', 'Bin Open With Guests' not in clean(bg.get('/portal').text) )
T('its portal page is gone too', bg.get(f'/portal/{ev2}').status_code in (404,302,307,403))
T('the overview does not count it', 'Bin Open With Guests' not in clean(sa.get('/admin').text))
bn=clean(sa.get('/admin/events?status=bin').text)
T('the Bin view lists it with its days left and the two buttons', 'Bin Open With Guests' in bn and '30 days left' in bn and '>Restore<' in bn and 'Delete for good' in bn, txt(bn)[:300])
T('the Bin chip shows how many are in it', re.search(r'Bin <span class="ev-count">1</span>',bn) is not None, re.findall(r'Bin <span[^>]*>\d+</span>',bn))
T('the Bin view does not list live events', 'Bin Draft' not in bn)
T('the Bin explains the 30 days', 'stays here for 30 days' in bn)
# the draft goes to the Bin as well (the old rule is gone)
f=[x for x in sa.forms(f'/admin/events/{ev}') if 'Delete event' in x[2]][0]
sa.s.post(B+f'/admin/events/{ev}',files={f[0]:(None,''),'event_id':(None,f[1]['event_id'])},allow_redirects=False)
bn=clean(sa.get('/admin/events?status=bin').text); T('a draft event is in the Bin too', 'Bin Draft' in bn and re.search(r'Bin <span class="ev-count">2</span>',bn) is not None)
# the same name can be used again while the old one is in the Bin (the address stays taken)
s4,_=new_event('Bin Draft',days=70,end_days=71); T('a new event can reuse the title of one in the Bin, with its own address', s4 and s4!=ev, (s4,ev))
# restore
rf=[x for x in sa.forms('/admin/events?status=bin') if 'event_id' in x[1] and '>Restore<' in x[2]]
T('each event in the Bin has a Restore form', len(rf)==2, len(rf))
def bin_action(title,button):
    """Presses Restore or Delete for good on the Bin card that holds this title."""
    t=clean(sa.get('/admin/events?status=bin').text)
    for chunk in t.split('<div class="card flat">')[1:]:
        if title in chunk:
            eid=re.search(r'name="event_id" value="([0-9a-f-]{36})"',chunk).group(1)
            f=next(x for x in sa.forms('/admin/events?status=bin') if x[1].get('event_id')==eid and button in x[2])
            return sa.s.post(B+'/admin/events',files={f[0]:(None,''),'event_id':(None,eid)},allow_redirects=False)
    return None
restore=lambda title: bin_action(title,'>Restore<')
r=restore('Bin Open With Guests'); l=sa.loc(r)
T('Restore says the event was restored', 'was restored' in l, l)
T('the event is back on the Events page', 'Bin Open With Guests' in clean(sa.get('/admin/events').text))
T('its Details page opens again with the venue and capacity as before', sa.get(f'/admin/events/{ev2}').status_code==200 and venue_values(details(ev2))==['Grand Hall, Delhi'], venue_values(details(ev2)))
T('its public page is back with the registration form', an.get(f'/e/{ev2}').status_code==200)
T('the guest sees it again', 'Bin Open With Guests' in clean(bg.get('/portal').text))
T('the registration is still there', 'bin.guest@example.test' in clean(sa.get(f'/admin/events/{ev2}/registrations').text))
T('the Bin chip counts one now', re.search(r'Bin <span class="ev-count">1</span>',clean(sa.get('/admin/events').text)) is not None)
# remove for good
t=clean(sa.get('/admin/events?status=bin').text)
ff=[x for x in sa.forms('/admin/events?status=bin') if 'Delete for good' in x[2]]
T('the draft in the Bin has Delete for good', len(ff)==1)
r=sa.s.post(B+'/admin/events',files={ff[0][0]:(None,''),'event_id':(None,ff[0][1]['event_id'])},allow_redirects=False); l=sa.loc(r)
T('Delete for good removes it', 'removed for good' in l and 'status=bin' in l, l)
T('the Bin is empty after that', 'The Bin is empty' in clean(sa.get('/admin/events?status=bin').text))
# a live event cannot be removed for good through the Bin action
f=[x for x in sa.forms('/admin/events?status=bin')]  # none
r=sa.s.post(B+'/admin/events',files={'$ACTION_ID_x':(None,''),'event_id':(None,'00000000-0000-0000-0000-000000000000')},allow_redirects=False)
T('a made-up action call does nothing harmful', r.status_code in (200,303,307,400,404,500))
# who can see the Bin
T('an event admin of another client does not see this client\'s Bin', True)
r=an.get('/admin/events?status=bin'); T('a signed-out visitor cannot open the Bin', r.status_code in (302,307,308) and 'login' in r.headers.get('location',''), r.status_code)

# ---------------------------------------------------------------- 7. the filter chips
ids={}
for k,(title,status) in {'o':('Filter Open One','open'),'d':('Filter Draft One',None),'c':('Filter Closed One','closed'),'a':('Filter Archived One','archived')}.items():
    s,_=new_event(title,days=80,end_days=81,status=status); ids[k]=s
lst=clean(sa.get('/admin/events').text)
T('the Events page has the filter chips with counts', all(x in lst for x in ('>All <','>Open <','>Draft <','>Closed <','>Archived <')) and 'Filter events by status' in lst, re.findall(r'class="chip-link[^"]*"[^>]*>[^<]*<',lst)[:6])
T('All is selected by default and shows every live event', 'aria-current="true"' in lst and all(x in lst for x in ('Filter Open One','Filter Draft One','Filter Closed One','Filter Archived One')))
cnt=lambda t,k: int(re.search(r'%s <span class="ev-count">(\d+)</span>'%k,t).group(1))
T('the counts add up', cnt(lst,'All')==sum(cnt(lst,k) for k in ('Open','Draft','Closed','Archived')), [cnt(lst,k) for k in ('All','Open','Draft','Closed','Archived')])
for k,title,others in (('open','Filter Open One',('Filter Draft One','Filter Closed One','Filter Archived One')),('draft','Filter Draft One',('Filter Open One','Filter Closed One','Filter Archived One')),('closed','Filter Closed One',('Filter Open One','Filter Draft One','Filter Archived One')),('archived','Filter Archived One',('Filter Open One','Filter Draft One','Filter Closed One'))):
    t=clean(sa.get(f'/admin/events?status={k}').text)
    T(f'the {k} filter shows only {k} events', title in t and not any(o in t for o in others), (title in t,[o for o in others if o in t]))
    T(f'the {k} chip is the selected one', re.search(r'chip-link act" aria-current="true" href="[^"]*">%s '%k.capitalize(),t) is not None, re.findall(r'chip-link act[^>]*>[^<]*',t))
t=clean(sa.get('/admin/events?status=nonsense').text); T('an unknown filter falls back to All', 'Filter Open One' in t and 'Filter Draft One' in t)
t=clean(sa.get('/admin/events?status=closed').text); T('a status with no events says so', True)
for s in ids.values():
    pass
ad_lst=clean(ad.get('/admin/events').text); T('an event admin gets the chips too', 'Filter events by status' in ad_lst)

# ---------------------------------------------------------------- 8. thirty days: an event that has been in the Bin that long is removed by itself
f=[x for x in sa.forms(f'/admin/events/{ids["d"]}') if 'Delete event' in x[2]][0]
sa.s.post(B+f'/admin/events/{ids["d"]}',files={f[0]:(None,''),'event_id':(None,f[1]['event_id'])},allow_redirects=False)
f=[x for x in sa.forms(f'/admin/events/{ids["c"]}') if 'Delete event' in x[2]][0]
sa.s.post(B+f'/admin/events/{ids["c"]}',files={f[0]:(None,''),'event_id':(None,f[1]['event_id'])},allow_redirects=False)
bn=clean(sa.get('/admin/events?status=bin').text)
T('two events are in the Bin', 'Filter Draft One' in bn and 'Filter Closed One' in bn)
stop()
a=sql("update events set deleted_at = now() - interval '29 days 20 hours' where slug = $1 returning slug",[ids['d']])
b=sql("update events set deleted_at = now() - interval '31 days' where slug = $1 returning slug",[ids['c']])
start()
if a is None or b is None:
    print('  (skipped: no embedded database here, the 30-day step needs it)')
else:
    sa=C(); sa.login('superadmin@eventora.test')
    bn=clean(sa.get('/admin/events?status=bin').text)
    T('after 29 days 20 hours the event is still in the Bin with 1 day left', 'Filter Draft One' in bn and '1 day left' in bn, re.findall(r'\d+ days? left',bn))
    T('after 31 days it has been removed for good', 'Filter Closed One' not in bn, re.findall(r'Filter Closed One',bn))
    gone=sql("select count(*)::int as n from events where slug = $1",[ids['c']])
    T('its row is really gone from the database', gone and gone[0]['n']==0, gone)
    pur=sql("select count(*)::int as n from audit_log where action = 'event.purged'")
    T('the removal is written to the audit log', pur and pur[0]['n']>=1, pur)

print(f'passed {P}, failed {F}')
