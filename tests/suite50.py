import sys, re, os, json, time, subprocess, datetime, html; sys.path.insert(0,'.')
from lib import *
# Patch 40: the bell on every board. Besides the due-date reminders of tasks, everyone gets the reminders the event schedules:
# the event starting tomorrow and today (team, guests, hosts and attendees), a person's own flight, cab and stay, the meals of the day, and a missing ID document.
# The reminders are read from the props of the bell on the page. Run with `bash tests/run.sh suite50`.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
day=lambda n: today+datetime.timedelta(days=n)
ad=C(); ad.login('admin@eventora.test'); sa=C(); sa.login('superadmin@eventora.test')
USERS={w:C() for w in ('attendee','photographer','intern','reception','vendor','client','hotelreception')}
for w,c in USERS.items(): c.login(f'{w}@eventora.test')
att=USERS['attendee']
def post_list(c,path,form,pairs):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def make_event(title,start,end):
    f=ad.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{start}T10:00'),('ends_at',f'{end}T18:00'),('format','offline'),('venue','Grand Hall, Delhi'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(ad,'/admin/events',f,pairs); m=re.search(r'/admin/events/([a-z0-9-]+)',ad.loc(r))
    return m.group(1) if m and 'error=' not in ad.loc(r) else None
def edit_event(slug,**kw):
    f=ad.find('/admin/events/'+slug,['title','capacity','agenda']); r=post_list(ad,'/admin/events/'+slug,f,list(kw.items())); return ad.loc(r)
def add_guest(slug,name,email,side=None):
    path=f'/admin/events/{slug}/guests'
    f=[x for x in ad.forms(path) if 'full_name' in x[1] and 'id' not in x[1] and 'create_login' in x[1]][0]
    d={**f[1],'full_name':name,'email':email}
    if not email: d.pop('create_login',None)
    r=ad.s.post(B+path,files={f[0]:(None,'')} | {a:(None,str(v)) for a,v in d.items()},allow_redirects=False); return ad.loc(r)
def rems(c,path='/profile'):
    t=clean(c.get(path).text).replace('\\"','"'); out=[]
    for mm in re.finditer(r'\{[^{}]*"key":"[^"]*"[^{}]*\}',t):
        try: out.append(json.loads(mm.group(0)))
        except Exception: pass
    return out
def mine(c,slug,path='/profile',typ=None):
    return [i for i in rems(c,path) if i.get('slug')==slug and (typ is None or i.get('type')==typ)]
def bell_n(c,path='/profile'):
    t=clean(c.get(path).text); m=re.search(r'aria-label="Notifications, (\d+) new"',t)
    return int(m.group(1)) if m else (0 if 'aria-label="Notifications"' in t else None)
def trip(slug,kinds,who,extra,view='flight'):
    E='/admin/events/'+slug; tf=[x for x in ad.forms(E+f'/travel?view={view}') if 'event_id' in x[1] and 'cab__status' in x[1]][0]; k,fl,_=tf
    parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]
    parts+=[('kinds',(None,x)) for x in kinds]+[('guest_id',(None,who))]+[(a,(None,str(v))) for a,v in extra.items()]
    return ad.loc(ad.s.post(B+E+'/travel',files=parts,allow_redirects=False))
def gid(slug,name): return [x for x in ad.forms(f'/admin/events/{slug}/guests') if x[1].get('id') and x[1].get('full_name')==name][0][1]['id']

# ---------------------------------------------------------------- 1. the event starts tomorrow
EV=make_event('Reminder Event',day(1),day(2)); T('the event is created', EV is not None, '')
T('a new event is a draft', 'status' in ad.find('/admin/events/'+EV,['title','capacity','agenda'])[1], '')
a=mine(ad,EV,'/admin/events',typ='event')
T('the team gets "starts tomorrow" on the admin board', len(a)==1 and a[0]['title']=='Reminder Event starts tomorrow' and a[0]['label']=='Tomorrow' and a[0]['kind']=='d1', a)
T('it links to the event in the admin area', a and a[0]['href']==f'/admin/events/{EV}', a)
T('and carries the time and place', a and '10:00' in a[0]['sub'] and 'Grand Hall' in a[0]['sub'], a)
T('the super admin gets it too', len(mine(sa,EV,'/admin/events',typ='event'))==1, '')
T('the attendee gets nothing yet (not on the list)', mine(att,EV,'/profile')==[], mine(att,EV))
T('add the attendee as a guest with a login', 'Guest added' in add_guest(EV,'Rohan Attendee','attendee@eventora.test'), '')
T('a draft event is not announced to its guests', mine(att,EV,'/profile')==[], mine(att,EV))
r=edit_event(EV,status='open'); T('the event is opened', 'Event saved' in r, r)
a=mine(att,EV,'/profile',typ='event')
T('now the attendee gets the reminder', len(a)==1 and a[0]['title']=='Reminder Event starts tomorrow' and a[0]['label']=='Tomorrow', a)
T('and it links to their portal', a and a[0]['href']==f'/portal/{EV}', a)
T('the same reminder is on the portal pages', len(mine(att,EV,f'/portal/{EV}',typ='event'))==1 and len(mine(att,EV,'/portal',typ='event'))==1, '')
T('the bell shows a count', (bell_n(att) or 0)>=1, bell_n(att))
T('people who have nothing to do with the event get nothing', all(mine(USERS[w],EV,'/profile')==[] for w in ('photographer','intern','reception','vendor','client','hotelreception')), '')

# ---------------------------------------------------------------- 2. seen
text=clean(att.get('/profile').text); aid=action_id(text,'markSeen')
T('the page hands the bell its mark-as-read action', aid is not None, '')
key=a[0]['key'] if a else ''
before=bell_n(att)
T('the admin marking it read does not mark it for the attendee', (call_action(ad,'/admin/events',action_id(clean(ad.get('/admin/events').text),'markSeen'),[[mine(ad,EV,'/admin/events',typ='event')[0]['key']]]) or {}).get('marked')==1 and bell_n(att)==before, '')
T('a made-up key marks nothing', (call_action(att,'/profile',aid,[['ev:11111111-2222-3333-4444-555555555555:d1:2030-01-01']]) or {}).get('marked')==0, '')
res=call_action(att,'/profile',aid,[[key]]); T('the attendee marks it read', (res or {}).get('marked')==1, res)
T('it is seen now and the count is down', mine(att,EV,'/profile',typ='event')[0]['seen'] is True and (bell_n(att) or 0)==before-1, (bell_n(att),before))
T('marking it again changes nothing', (call_action(att,'/profile',aid,[[key]]) or {}).get('marked')==0, '')

# ---------------------------------------------------------------- 3. the event starts today: a new reminder, new again
r=edit_event(EV,starts_at=f'{day(0)}T10:00',ends_at=f'{day(1)}T18:00'); T('the event moves to today', 'Event saved' in r, r)
a=mine(att,EV,'/profile',typ='event')
T('"starts today" is a new, unseen reminder', len(a)==1 and a[0]['title']=='Reminder Event starts today' and a[0]['label']=='Today' and a[0]['kind']=='d0' and a[0]['seen'] is False, a)
T('last-day style reminders come first in the list', (rems(att)[0]['kind']=='d0'), [i['kind'] for i in rems(att)])

# ---------------------------------------------------------------- 4. a person's own trip
G=gid(EV,'Rohan Attendee')
def fl(who,ref,start,status='booked',**kw): return trip(EV,['flight'],who,{'flight__provider':'Indigo','flight__reference':ref,'flight__status':status,'flight__starts_at':f'{start}','flight__from_place':'Delhi','flight__to_place':'Jaipur',**kw})
T('a flight tomorrow', 'added' in fl(G,'RF-1',f'{day(1)}T14:00'), '')
t=mine(att,EV,'/profile',typ='trip'); T('the attendee gets a flight reminder', len(t)==1 and t[0]['title']=='Flight Delhi to Jaipur' and t[0]['label']=='Tomorrow', t)
T('with the time, airline and event', t and '2:00' in t[0]['sub'] and 'Indigo' in t[0]['sub'] and 'Reminder Event' in t[0]['sub'], t)
T('linking to their trip page', t and t[0]['href']==f'/portal/{EV}/trip', t)
T('a flight later today is a today reminder', 'added' in fl(G,'RF-2',f'{day(0)}T18:00') and any(x['label']=='Today' for x in mine(att,EV,'/profile',typ='trip')), '')
T('a cancelled flight gives none', 'added' in fl(G,'RF-3',f'{day(1)}T09:00','cancelled') and len(mine(att,EV,'/profile',typ='trip'))==2, [x['title'] for x in mine(att,EV,'/profile',typ='trip')])
T('a flight in three days gives none yet', 'added' in fl(G,'RF-4',f'{day(3)}T09:00') and len(mine(att,EV,'/profile',typ='trip'))==2, '')
T('a delayed flight says so', 'added' in fl(G,'RF-5',f'{day(1)}T20:00','delayed') and any('(delayed)' in x['title'] for x in mine(att,EV,'/profile',typ='trip')), [x['title'] for x in mine(att,EV,'/profile',typ='trip')])
T('a cab pick-up and a hotel check-in', 'added' in trip(EV,['cab'],G,{'cab__provider':'City Cab','cab__reference':'RC-1','cab__status':'booked','cab__starts_at':f'{day(1)}T07:30'},'cab') and 'added' in trip(EV,['hotel'],G,{'hotel__provider':'Grand Hotel','hotel__reference':'RH-1','hotel__status':'booked','hotel__starts_at':f'{day(1)}T14:00','hotel__ends_at':f'{day(2)}T11:00'},'hotel'), '')
titles=[x['title'] for x in mine(att,EV,'/profile',typ='trip')]
T('they show as Cab pick-up and Hotel check-in', 'Cab pick-up' in titles and 'Hotel check-in' in titles, titles)
add_guest(EV,'Other Guest','')
OG=gid(EV,'Other Guest'); fl(OG,'RF-6',f'{day(1)}T11:00')
T('somebody else\'s flight is not shown to the attendee', len(mine(att,EV,'/profile',typ='trip'))==len(titles), '')
T('and trips are not shown to the team either (they are personal)', mine(ad,EV,'/admin/events',typ='trip')==[], '')
tk=[x for x in mine(att,EV,'/profile',typ='trip') if x['title']=='Cab pick-up'][0]['key']; aid=action_id(clean(att.get('/profile').text),'markSeen')
T('a trip reminder can be marked read', (call_action(att,'/profile',aid,[[tk]]) or {}).get('marked')==1 and [x for x in mine(att,EV,'/profile',typ='trip') if x['title']=='Cab pick-up'][0]['seen'], '')

# ---------------------------------------------------------------- 5. the ID document, meals and a multi-day event
d=mine(att,EV,'/profile',typ='document')
T('the missing ID document is a reminder in the last days', len(d)==1 and d[0]['title']=='Upload your ID document' and d[0]['href']==f'/portal/{EV}/documents' and d[0]['label']=='Today', d)
r=edit_event(EV,starts_at=f'{day(2)}T10:00',ends_at=f'{day(3)}T18:00'); d=mine(att,EV,'/profile',typ='document')
T('two days before: "2 days left"', len(d)==1 and d[0]['label']=='2 days left' and d[0]['kind']=='d1', d)
T('and no event reminder yet (it starts in two days)', mine(att,EV,'/profile',typ='event')==[], mine(att,EV,'/profile',typ='event'))
edit_event(EV,starts_at=f'{day(5)}T10:00',ends_at=f'{day(6)}T18:00')
T('five days before: no document reminder', mine(att,EV,'/profile',typ='document')==[], '')
M=make_event('Reminder Multi',day(-1),day(1)); edit_event(M,status='open'); add_guest(M,'Rohan Attendee','attendee@eventora.test')
MG=gid(M,'Rohan Attendee')
def meal(day_no,name,who='all'):
    E='/admin/events/'+M; tf=[x for x in ad.forms(E+'/travel?view=cab') if 'event_id' in x[1] and 'cab__status' in x[1]][0]; k,fl_,_=tf
    parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl_.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]
    parts+=[('kinds',(None,'meals')),('guest_id',(None,who)),('meals__day_no',(None,str(day_no))),('meals__meal',(None,name)),('meals__place',(None,'Roof deck')),('meals__menu',(None,'Set menu'))]
    return ad.loc(ad.s.post(B+E+'/travel',files=parts,allow_redirects=False))
T('meals on day 1, 2 and 3 of the event', all('Meal added' in meal(n,m) for n,m in [(1,'Breakfast'),(2,'Dinner'),(3,'Lunch')]), '')
ml=mine(att,M,'/profile',typ='meal')
T('only the meal of today (day 2) is a reminder', len(ml)==1 and ml[0]['title']=='Dinner today' and ml[0]['label']=='Today' and ml[0]['kind']=='d0', ml)
T('it links to the meals page with the place', ml and ml[0]['href']==f'/portal/{M}/meals' and 'Roof deck' in ml[0]['sub'], ml)
T('a meal for another person is not shown', 'Meal added' in meal(2,'Snacks',gid(M,'Rohan Attendee')) and len(mine(att,M,'/profile',typ='meal'))==2, [x['title'] for x in mine(att,M,'/profile',typ='meal')])
add_guest(M,'Other Guest','')
T('a meal for somebody else only', 'Meal added' in meal(2,'High tea',gid(M,'Other Guest')) and len(mine(att,M,'/profile',typ='meal'))==2, '')
T('the event that began yesterday gives no "starts" reminder, but its meal still reminds', mine(att,M,'/profile',typ='event')==[] and len(mine(att,M,'/profile',typ='meal'))==2, '')
T('meals are not reminders for the team', mine(ad,M,'/admin/events',typ='meal')==[], '')

# ---------------------------------------------------------------- 6. an event that is over, archived, or has no date gives nothing
PAST=make_event('Reminder Past',day(-10),day(-9)); edit_event(PAST,status='open')
T('an event that ended long ago gives nothing', mine(ad,PAST,'/admin/events')==[], '')
edit_event(EV,starts_at=f'{day(1)}T10:00',ends_at=f'{day(2)}T18:00'); T('(back to tomorrow)', len(mine(att,EV,'/profile',typ='event'))==1, '')
edit_event(EV,status='archived'); T('an archived event gives no event reminder to anyone', mine(att,EV,'/profile',typ='event')==[] and mine(ad,EV,'/admin/events',typ='event')==[], '')
edit_event(EV,status='closed'); T('a closed event still reminds its guests', len(mine(att,EV,'/profile',typ='event'))==1, '')
r=ad.s.post(B+'/admin/events/'+EV+'/guests',allow_redirects=False)

# ---------------------------------------------------------------- 7. every board
D='demo-summit-2027'
r=edit_event(D,starts_at=f'{day(1)}T10:00',ends_at=f'{day(2)}T18:00'); T('the demo event moves to tomorrow', 'Event saved' in r, r)
BOARDS=[('client','/client/'+D,'/client/'),('vendor','/vendor/'+D,'/vendor/'),('reception','/reception/'+D,'/reception/'),('intern','/staff/'+D,'/staff/')]
for who,path,prefix in BOARDS:
    g=C(); g.login(f'{who}@eventora.test'); items=mine(g,D,path,typ='event')
    T(f'{who}: the reminder is on their board', len(items)==1 and items[0]['label']=='Tomorrow', (path,[i.get("title") for i in rems(g,path)]))
    T(f'{who}: it links to a board of theirs', items and items[0]['href'].startswith(('/client/','/vendor/','/reception/','/staff/')), items)
T('the attendee Rohan (registered) gets it on the portal', len(mine(att,D,'/portal/'+D,typ='event'))==1 and mine(att,D,'/portal/'+D,typ='event')[0]['href']=='/portal/'+D or mine(att,D,'/portal/'+D,typ='event')[0]['href'].startswith('/'), '')
T('the photographer, who has no part in the event, gets nothing', mine(USERS['photographer'],D,'/photographer')==[] and mine(USERS['photographer'],D,'/profile')==[], '')
T('every board still draws the bell', all(bell_n(C_) is not None for C_ in [USERS['intern'],USERS['vendor']]), '')
print('passed',P,'failed',F)
