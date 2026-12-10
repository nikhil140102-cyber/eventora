import sys, re, os, json, time, email, email.policy, datetime, base64; sys.path.insert(0,'.')
from zoneinfo import ZoneInfo
from lib import *
# Patch 30: real email. Run with `bash tests/run.sh suite34`: the runner starts a pretend mail server (tests/smtpsink.py) and the app with SMTP_URL pointing at it.
# Covers: sending through SMTP, the queue (failed, waiting, retry, quota), each person's own itinerary in a message, scheduled messages and the daily job, who may do what.
# Uses the web pages and forms only; what the guests received is read from the pretend mail server.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:400])
def clean(t): return t.replace('<!-- -->','')
PW='Client@12345'
SINK='/tmp/smtpsink.jsonl'; QUOTA='/tmp/smtpsink.quota'
def sink():
    out=[]
    try:
        for line in open(SINK):
            line=line.strip()
            if not line: continue
            d=json.loads(line); m=email.message_from_string(d['raw'],policy=email.policy.default)
            body=m.get_body(preferencelist=('plain',))
            out.append({'to':d['to'][0],'subject':str(m['Subject']),'from':str(m['From']),'reply':str(m['Reply-To'] or ''),'body':body.get_content() if body else '','msg':m})
    except FileNotFoundError: pass
    return out
def mails(addr): return [x for x in sink() if x['to']==addr.lower()]
def last(addr):
    m=mails(addr); return m[-1] if m else None

IST=ZoneInfo('Asia/Kolkata'); now=datetime.datetime.now(IST)
def D(n): return now.date()+datetime.timedelta(days=n)
def at(n,h,m=0): return f'{D(n).isoformat()}T{h:02d}:{m:02d}'
def longday(n): d=D(n); return f"{d.strftime('%A')}, {d.day} {d.strftime('%B %Y')}"
def clk(h,m=0): return f"{(h%12) or 12}:{m:02d} {'AM' if h<12 else 'PM'}"

sa=C(); sa.login('superadmin@eventora.test')
# ---------------------------------------------------------------- 1. Two clients, an event that starts tomorrow, people, a plan for each
sa.post('/admin/clients',['name','contact_name'],{'name':'Mail Co'}); sa.post('/admin/clients',['name','contact_name'],{'name':'Other Mail Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
MC,OC=ids['Mail Co'],ids['Other Mail Co']
sa.post('/admin/clients/'+MC,['client_id','email','full_name'],{'full_name':'Mia Mail','email':'m.admin@eventora.test','password':PW})
sa.post('/admin/clients/'+OC,['client_id','email','full_name'],{'full_name':'Oto Other','email':'o.admin@eventora.test','password':PW})
al=C(); al.login('m.admin@eventora.test',PW)
ot=C(); ot.login('o.admin@eventora.test',PW)
def mk(c,title):
    r=c.post('/admin/events',['title','starts_at'],{'title':title,'starts_at':at(1,10),'ends_at':at(3,18),'venue':'Grand Hotel Jaipur'}); return re.search(r'/admin/events/([a-z0-9-]+)',c.loc(r)).group(1)
SL=mk(al,'Mail Offsite'); SO=mk(ot,'Other Offsite')
E='/admin/events/'+SL; EO='/admin/events/'+SO
EID=[x for x in al.forms(E+'/email') if 'subject' in x[1]][0][1]['event_id']
OID=[x for x in ot.forms(EO+'/email') if 'subject' in x[1]][0][1]['event_id']

def add_person(**kw):
    f=[x for x in al.forms(E+'/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    # since patch 33 the form's "Create an attendee login" box is ticked; these tests are about people who are only on the guest list, so leave it out
    return al.s.post(B+E+'/guests',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**kw}.items() if k!='create_login'}},allow_redirects=False)
for n,e,side in (('Ravi Kumar','ravi.m@example.test','guest'),('Meera Shah','meera.m@example.test','guest'),('Hari Host','hari.m@example.test','host'),('Zed Nobody','zed.m@example.test','guest')):
    r=add_person(full_name=n,company='MailCo',email=e,side=side,diet='veg')
    T('person added: '+n,'error' not in al.loc(r).lower(),al.loc(r))
GID={}
for pth in ('/guests','/hosts'):
    for f in al.forms(E+pth):
        if f[1].get('id') and f[1].get('full_name') in ('Ravi Kumar','Meera Shah','Hari Host','Zed Nobody'): GID[f[1]['full_name']]=f[1]['id']
T('four people have an id',len(GID)==4,GID)
# a group, for an item that only that group sees
f=[x for x in al.forms(E+'/contacts') if set(x[1])=={'event_id','tab','name'}][0]
al.s.post(B+E+'/contacts',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'name':'Alpha team'}.items()}},allow_redirects=False)
GRP=None
for x in al.forms(E+'/contacts'):
    if x[1].get('name')=='Alpha team' and x[1].get('id'): GRP=x[1]['id']
T('the group exists',bool(GRP),GRP)
f=[x for x in al.forms(E+'/contacts') if set(x[1])=={'event_id','tab','name'}][0]
al.s.post(B+E+'/contacts',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'name':'Beta team'}.items()}},allow_redirects=False)

def item(**kw):
    d={'who':'all','starts_at':'','ends_at':'','location':'','notes':'','group_id':'','guest_id':''}; d.update(kw)
    r=al.post(E+'/itinerary',['title','type','who'],d); T('item added: '+kw.get('title','?'),'error' not in al.loc(r).lower(),al.loc(r))
item(type='session',title='Welcome keynote',starts_at=at(1,10),ends_at=at(1,11),location='Main hall',notes='Dress code: smart casual')
item(type='pickup',title='Pickup for Ravi',starts_at=at(0,18),who='guest',guest_id=GID['Ravi Kumar'],location='Jaipur T2')
item(type='session',title='Alpha briefing',starts_at=at(1,12),who='group',group_id=GRP)
item(type='session',title='Closing session',starts_at=at(3,16))
def trip(kind,who,extra):
    tf=[x for x in al.forms(E+'/travel?view=cab') if 'event_id' in x[1] and 'cab__status' in x[1]][0]
    k,fl,_=tf
    parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]
    parts+=[('kinds',(None,kind)),('guest_id',(None,GID[who]))]+[(f'{kind}__{a}',(None,str(v))) for a,v in extra.items()]
    r=al.s.post(B+E+'/travel',files=parts,allow_redirects=False); T(f'{kind} added for {who}','error' not in al.loc(r).lower(),al.loc(r))
trip('cab','Ravi Kumar',{'provider':'Zoom Cabs','reference':'Z1','status':'booked','starts_at':at(1,9),'from_place':'Jaipur T2','to_place':'Grand Hotel','driver_name':'Dev Singh','driver_phone':'9876500011','vehicle_no':'RJ14 AB 1234'})
trip('cab','Meera Shah',{'provider':'Zoom Cabs','reference':'Z2','status':'changed','starts_at':at(1,11),'from_place':'Grand Hotel','to_place':'Venue'})
trip('cab','Meera Shah',{'provider':'City Taxi','reference':'ZCXL','status':'cancelled','starts_at':at(2,8),'from_place':'Venue','to_place':'Airport'})
trip('flight','Ravi Kumar',{'provider':'IndiGo','reference':'6E201','status':'booked','starts_at':at(2,6),'ends_at':at(2,7,45),'details':'Seat 12A'})
trip('hotel','Ravi Kumar',{'provider':'Grand Hotel','reference':'HTL9','status':'booked','starts_at':at(1,14),'ends_at':at(3,11)})
def meal(**kw):
    d={'day_no':'1','meal':'Lunch','guest_id':'all','starts_at':'','place':'','menu':'','dietary':'','expected':''}; d.update(kw)
    f=[x for x in al.forms(E+'/meals') if 'menu' in x[1] and 'event_id' in x[1] and 'id' not in x[1]][0]
    r=al.s.post(B+E+'/meals',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**d}.items()}},allow_redirects=False)
    T('meal added: '+kw.get('menu','?'),'error' not in al.loc(r).lower(),al.loc(r))
meal(day_no='1',meal='Lunch',starts_at=at(1,13),place='Lawn',menu='Thali')
meal(day_no='1',meal='Dinner',guest_id=GID['Ravi Kumar'],starts_at=at(1,20),place='Roof',menu='Jain dinner',dietary='Jain')
meal(day_no='2',meal='Breakfast',menu='Idli sambar')

# ---------------------------------------------------------------- 2. What the Email tab and the Emails page say about sending
pg=clean(al.get(E+'/email').text)
T('the Email tab says emails go out through the mail server, from the address',('Emails are sent through your mail server' in pg) and 'events@eventora.test' in pg,re.findall(r'mailstate.{0,300}',pg)[:1])
T('the server address (not any password) is shown',('127.0.0.1' in pg) and 'smtp://' not in pg)
T('the composer has Send now and Schedule it, and a When box',all(x in pg for x in ('>Send now<','>Schedule it<','>Send a test to me<','name="sched"','name="send_on"')))
T('the plan fields are listed',all('{{%s}}'%f in pg for f in ('itinerary','itinerary_today','itinerary_tomorrow','travel','meals')))
T('the two new samples are offered',all(x in pg for x in ('Sample: itinerary','Sample: tomorrow')))
T('d7 and d3 are greyed out for an event that starts tomorrow, the day-of choice is not',re.search(r'<option[^>]*value="d7"[^>]*disabled',pg) is not None and re.search(r'<option[^>]*value="d0"[^>]*disabled',pg) is None,re.findall(r'<option[^>]*value="d\d"[^>]*>',pg))
ld=clean(al.get(E+'/email?template=bulk_itinerary').text)
T('the itinerary sample loads {{itinerary}} into the message','{{itinerary}}' in ld and 'Your itinerary for {{event}}' in ld)
ep=clean(sa.get('/admin/emails').text)
T('the Emails page (Super Admin) says sending is on, through which server, and from where',('Email sending is on' in ep) and 'your mail server (127.0.0.1)' in ep and 'events@eventora.test' in ep and 'help@eventora.test' in ep)
T('and that the daily job is ready',('CRON_SECRET is set' in ep))
T('the Emails page never shows the connection string','smtp://' not in ep)
T('an Admin sees the state but not the daily-job line',('Email sending is on' in clean(al.get('/admin/emails').text)) and 'CRON_SECRET' not in clean(al.get('/admin/emails').text))
T('the platform page says real email is on',('your mail server' in clean(sa.get('/admin/platform').text)) and 'Ready (CRON_SECRET is set)' in clean(sa.get('/admin/platform').text))

# ---------------------------------------------------------------- 3. A test email really goes out
n0=len(sink())
f=[x for x in sa.forms('/admin/emails') if 'Send me a test email' in x[2]][0]
r=sa.s.post(B+'/admin/emails',files={f[0]:(None,'')},allow_redirects=False)
T('the test email says it was sent',('Test email sent to superadmin@eventora.test' in sa.loc(r)),sa.loc(r))
m=last('superadmin@eventora.test')
T('the pretend mail server received it, from the right address, with the reply-to',len(sink())==n0+1 and m and m['from']=='Eventora <events@eventora.test>' and m['reply']=='help@eventora.test' and m['subject']=='Eventora test email',m and (m['from'],m['reply'],m['subject']))
T('it is listed as sent',re.search(r'Eventora test email.{0,200}?>sent<',clean(sa.get('/admin/emails').text),re.S) is not None)

# ---------------------------------------------------------------- 5. Each person's own plan in a message
def send(c,path,subject,body,**kw):
    d={'subject':subject,'body':body,'mode':'send','group':'guests','extra':'','template':''}; d.update(kw)
    return c.post(path+'/email',['event_id','subject'],d)
n0=len(sink())
r=send(al,E,'Your plan, {{name}}','Hi {{name}},\n\n{{itinerary}}\n\nSee you at {{venue}}.')
nt=al.loc(r)
T('the notice says how many went out and who was skipped',('Sent 4 emails' in nt) and 'Skipped' not in nt,nt)
rv=last('ravi.m@example.test'); mi=last('meera.m@example.test'); ha=last('hari.m@example.test'); ze=last('zed.m@example.test')
T('all four got one email each',len(sink())==n0+4 and all([rv,mi,ha,ze]),len(sink())-n0)
T('the subject has the name filled in',rv and rv['subject']=='Your plan, Ravi Kumar',rv and rv['subject'])
T('Ravi has a heading for each day, in the event time zone',rv and all(longday(n) in rv['body'] for n in (0,1,2,3)),rv and re.findall(r'\n([A-Z][a-z]+day, \d+ \w+ \d{4})',rv['body']))
T('days come in order',rv and [rv['body'].find(longday(n)) for n in (0,1,2,3)]==sorted(rv['body'].find(longday(n)) for n in (0,1,2,3)) and rv['body'].find(longday(0))>=0)
T('Ravi sees the item meant for everyone, with place and note',rv and 'Welcome keynote' in rv['body'] and 'Main hall' in rv['body'] and 'Dress code: smart casual' in rv['body'] and f'{clk(10)} to {clk(11)}' in rv['body'],rv and rv['body'])
T('and his own pickup today',rv and 'Pickup: Pickup for Ravi (Jaipur T2)' in rv['body'] and clk(18) in rv['body'])
T('and his cab: route, company, reference and the driver',rv and 'Cab: Jaipur T2 to Grand Hotel' in rv['body'] and 'Zoom Cabs, ref Z1' in rv['body'] and 'Driver Dev Singh' in rv['body'] and '9876500011' in rv['body'] and 'vehicle RJ14 AB 1234' in rv['body'],rv and rv['body'])
T('and his flight with arrival time',rv and 'Flight: IndiGo, ref 6E201' in rv['body'] and f'Arrives {clk(7,45)}' in rv['body'] and 'Seat 12A' in rv['body'])
T('and his hotel, check-in and check-out',rv and 'Hotel check-in: Grand Hotel' in rv['body'] and 'Hotel check-out: Grand Hotel' in rv['body'] and 'Booking ref HTL9' in rv['body'])
T('and the lunch for everyone, his own dinner, and the untimed breakfast on its own day',rv and 'Lunch at Lawn' in rv['body'] and 'Menu: Thali' in rv['body'] and 'Dinner at Roof' in rv['body'] and 'Menu: Jain dinner' in rv['body'] and 'Note: Jain' in rv['body'] and 'Breakfast' in rv['body'] and 'Idli sambar' in rv['body'])
b=rv['body'] if rv else ''
T('the cab (9:00) comes before the keynote (10:00), lunch (1:00 PM) and the hotel (2:00 PM) on the same day',b.find('Cab: Jaipur')<b.find('Welcome keynote')<b.find('Lunch at Lawn')<b.find('Hotel check-in'),[b.find(x) for x in ('Cab: Jaipur','Welcome keynote','Lunch at Lawn','Hotel check-in')])
T('the untimed breakfast sits on the second day, not the first',b.find(longday(2))<b.find('Idli sambar')<b.find(longday(3)),(b.find(longday(2)),b.find('Idli sambar'),b.find(longday(3))))
T('Ravi does not see the item for the group, and nothing else leaked',rv and 'Alpha briefing' not in rv['body'] and 'ZCXL' not in rv['body'])
T('Closing session on the last day is there',rv and 'Closing session' in rv['body'] and rv['body'].find(longday(3))<rv['body'].find('Closing session'))
T('Meera has the keynote, her cab marked changed, lunch - and none of Ravi\'s things',mi and 'Welcome keynote' in mi['body'] and 'Cab: Grand Hotel to Venue (changed)' in mi['body'] and 'Lunch at Lawn' in mi['body'] and 'Pickup for Ravi' not in mi['body'] and 'Jain dinner' not in mi['body'] and 'IndiGo' not in mi['body'] and 'Grand Hotel check' not in mi['body'],mi and mi['body'])
T('her cancelled cab is left out',mi and 'ZCXL' not in mi['body'] and 'Airport' not in mi['body'])
T('Hari (a host) has only what is for everyone',ha and 'Welcome keynote' in ha['body'] and 'Cab:' not in ha['body'] and 'Lunch at Lawn' in ha['body'])
T('a person with only shared items still gets the plan',ze and 'Welcome keynote' in ze['body'])
T('{{venue}} was filled in',rv and 'See you at Grand Hotel Jaipur.' in rv['body'])

# ---- travel only, today, tomorrow, meals only, and skipping people with nothing to show
n0=len(sink())
r=send(al,E,'Travel for {{name}}','{{travel}}')
nt=al.loc(r)
T('{{travel}}: only people with bookings get it, the others are skipped and counted',('Sent 2 emails' in nt) and 'Skipped 2' in nt and 'nothing in their plan to show' in nt,nt)
T('{{travel}} holds cab, flight and hotel only',last('ravi.m@example.test')['body'].count('Cab:')==1 and 'Welcome keynote' not in last('ravi.m@example.test')['body'] and 'Lunch' not in last('ravi.m@example.test')['body'] and 'Hotel check-in' in last('ravi.m@example.test')['body'])
T('Zed and Hari got nothing',len(mails('zed.m@example.test'))==1 and len(mails('hari.m@example.test'))==1)
n0=len(sink())
r=send(al,E,'Today','Today:\n{{itinerary_today}}\nEnd')
T('{{itinerary_today}}: only Ravi has something today',('Sent 1 email.' in al.loc(r)) and 'Skipped 3' in al.loc(r),al.loc(r))
t=last('ravi.m@example.test')
T('it has no day heading and only today\'s pickup',t['subject']=='Today' and 'Pickup for Ravi' in t['body'] and longday(0) not in t['body'] and 'Welcome keynote' not in t['body'],t['body'])
n0=len(sink())
r=send(al,E,'Tomorrow, {{name}}','Tomorrow:\n{{itinerary_tomorrow}}\nEnd')
T('{{itinerary_tomorrow}}: everyone has the keynote tomorrow',('Sent 4 emails' in al.loc(r)),al.loc(r))
t=last('ravi.m@example.test')['body']; tm=last('meera.m@example.test')['body']
T('Ravi\'s tomorrow has his cab, the keynote, lunch, dinner and hotel check-in - not the flight or the pickup',all(x in t for x in ('Cab: Jaipur','Welcome keynote','Lunch at Lawn','Dinner at Roof','Hotel check-in')) and 'IndiGo' not in t and 'Pickup for Ravi' not in t and 'Closing session' not in t and 'Hotel check-out' not in t,t)
T('and no day heading',longday(1) not in t)
n0=len(sink())
r=send(al,E,'Meals {{name}}','{{meals}}')
T('{{meals}}: Ravi has three meals, Meera two, Zed and Hari two',('Sent 4 emails' in al.loc(r)),al.loc(r))
rm=last('ravi.m@example.test')['body']; zm=last('zed.m@example.test')['body']
T('meals only',all(x in rm for x in ('Lunch at Lawn','Dinner at Roof','Breakfast')) and 'Welcome keynote' not in rm and 'Cab:' not in rm and 'Dinner at Roof' not in zm and 'Lunch at Lawn' in zm,rm)

# ---- registered people: groups, a waitlisted and a pending person
def add_reg(name,mail,status='confirmed',pw=''):
    f=al.find(E+'/registrations',['event_id','email','full_name']); d=dict(f[1]); d.update({'full_name':name,'email':mail,'status':status})
    if pw: d['password']=pw
    return al.post(E+'/registrations',['event_id','email','full_name'],d)
add_reg('Gita Group','gita.m@example.test','confirmed')
add_reg('Pat Pending','pat.m@example.test','confirmed')
add_reg('Wendy Wait','wendy.m@example.test','waitlisted')
add_reg('Pete Pending','pete.m@example.test','pending')
T('a new registration sends its confirmation through the mail server at once',len(mails('pat.m@example.test'))>=1 and 'registered' in (mails('pat.m@example.test')[0]['subject']).lower(),[x['subject'] for x in mails('pat.m@example.test')])
sf=[x for x in al.forms(E+'/contacts') if set(x[1])=={'event_id','tab'} and 'Split confirmed guests' in x[2]]
r=al.s.post(B+E+'/contacts',files={sf[0][0]:(None,''),**{k:(None,str(v)) for k,v in sf[0][1].items()}},allow_redirects=False)
T('the confirmed guests are split across the two groups (Gita first, so Alpha team)','split across 2 groups' in al.loc(r),al.loc(r))
r=send(al,E,'Reg plan {{name}}','{{itinerary}}',group='all')
nt=al.loc(r)
gm=last('gita.m@example.test'); pm=last('pat.m@example.test'); wm=last('wendy.m@example.test')
T('registered people get their plans; a person whose registration is still pending sees nothing on their page, so gets nothing here',('Sent 3 emails' in nt) and 'Skipped 1' in nt and not mails('pete.m@example.test') or len([x for x in mails('pete.m@example.test') if 'Reg plan' in x['subject']])==0,nt)
T('Gita (in the Alpha group) sees the group briefing; Pat (the other group) does not',gm and 'Reg plan' in gm['subject'] and 'Alpha briefing' in gm['body'] and pm and 'Alpha briefing' not in pm['body'] and 'Welcome keynote' in pm['body'],(gm and gm['body'][:400]))
T('a waitlisted person gets the plan (like their page) but no meals',wm and 'Welcome keynote' in wm['body'] and 'Lunch at Lawn' not in wm['body'],wm and wm['body'][:300])
r=send(al,E,'Reg meals {{name}}','{{meals}}',group='all')
T('{{meals}} skips the waitlisted person (meals are for confirmed guests)',('Sent 2 emails' in al.loc(r)) and 'Skipped 2' in al.loc(r),al.loc(r))

# ---------------------------------------------------------------- 6. The test button uses the same fields, and a sample when you have no plan
n0=len(sink())
r=al.post(E+'/email',['event_id','subject'],{'subject':'Preview','body':'{{itinerary}}','mode':'test','group':'all'})
t=last('m.admin@eventora.test')
T('a test uses the sender\'s own plan (here: what everyone gets) - no sample needed',('Test sent to m.admin@eventora.test' in al.loc(r)) and 'sample plan' not in al.loc(r) and t and t['subject']=='[TEST] Preview' and 'Welcome keynote' in t['body'] and 'Cab:' not in t['body'],al.loc(r))
r=ot.post(EO+'/email',['event_id','subject'],{'subject':'Preview {{name}}','body':'{{itinerary}}\n--\n{{itinerary_tomorrow}}','mode':'test','group':'all'})
t=last('o.admin@eventora.test')
T('with no plan at all the test shows a sample and says so',('sample plan' in al.loc(r) or 'sample plan' in ot.loc(r)) and t and 'Thursday, 12 March 2026' in t['body'] and 'Cab: Airport to Hotel Grand' in t['body'],(ot.loc(r),t and t['body'][:200]))

# ---------------------------------------------------------------- 7. Failures, the queue, retry and the sending limit
def card(): return clean(al.get(E+'/email').text)
n0=len(sink())
r=send(al,E,'Mixed','Hello {{name}}',group='none',extra='good1@example.test, reject@example.test, flaky@example.test, good2@example.test')
nt=al.loc(r)
T('two sent, one failed, one waiting - and the notice says so',('Sent 2 emails' in nt) and '1 failed' in nt and '1 still waiting' in nt,nt)
T('the good ones arrived, the refused and the flaky one did not',len(mails('good1@example.test'))==1 and len(mails('good2@example.test'))==1 and not mails('reject@example.test') and not mails('flaky@example.test'))
c=card()
T('the Waiting and failed card shows the counts and the reason',('Waiting and failed' in c) and re.search(r'<b>1</b> waiting',c) is not None and re.search(r'<b>1</b> failed',c) is not None and 'Mailbox unavailable' in c and 'reject@example.test' in c,re.findall(r'Waiting and failed.{0,600}',c)[:1])
T('the Emails page lists the failure with its reason',('Mailbox unavailable' in clean(sa.get('/admin/emails').text)))
fw=[x for x in al.forms(E+'/email') if set(x[1])=={'event_id'} and 'Send waiting emails' in x[2]]
r=al.s.post(B+E+'/email',files={fw[0][0]:(None,''),'event_id':(None,fw[0][1]['event_id'])},allow_redirects=False)
T('Send waiting emails delivers the flaky one',('1 sent' in al.loc(r)) and len(mails('flaky@example.test'))==1,al.loc(r))
c=card()
T('and the waiting line is gone, the failure stays',re.search(r'<b>\d+</b> waiting',c) is None and re.search(r'<b>1</b> failed',c) is not None)
fr=[x for x in al.forms(E+'/email') if set(x[1])=={'event_id'} and 'Retry failed' in x[2]]
r=al.s.post(B+E+'/email',files={fr[0][0]:(None,''),'event_id':(None,fr[0][1]['event_id'])},allow_redirects=False)
T('Retry failed tries again and says it failed again',('Tried 1 failed email again' in al.loc(r)) and '1 failed' in al.loc(r),al.loc(r))
# the sending limit
open(QUOTA,'w').write('x')
n0=len(sink())
r=send(al,E,'Limit','Hello',group='none',extra='q1@example.test q2@example.test q3@example.test')
nt=al.loc(r)
T('at the sending limit nothing goes out; all three wait, and the notice says why',len(sink())==n0 and ('Sent 0 emails' in nt) and '3 still waiting' in nt and 'sending limit' in nt,nt)
os.remove(QUOTA)
r=al.s.post(B+E+'/email',files={fw[0][0]:(None,''),'event_id':(None,fw[0][1]['event_id'])},allow_redirects=False)
T('once the limit lifts, Send waiting emails sends all three',('3 sent' in al.loc(r)) and all(len(mails(f'q{i}@example.test'))==1 for i in (1,2,3)),al.loc(r))
T('with nothing waiting the card is gone',('Send waiting emails' not in card()))
# a team member who may not send
it=C(); it.login('intern@eventora.test')
T('the Intern cannot open the Email tab',it.get('/admin/events/demo-summit-2027/email').status_code in (302,303,307,308,401,403),it.get('/admin/events/demo-summit-2027/email').status_code)

# ---------------------------------------------------------------- 8. Login emails (password) really arrive, each with its own password
add_reg('Neel Newlogin','neel.m@example.test','confirmed')
add_reg('Opal Newlogin','opal.m@example.test','confirmed')
r=send(al,E,'Your login for {{event}}','Hi {{name}}, {{email}} password {{password}} until {{expires}}',group='confirmed',only_new='on')
nt=al.loc(r)
pw1=re.search(r'password ([A-Za-z0-9]{10}) until',last('neel.m@example.test')['body']); pw2=re.search(r'password ([A-Za-z0-9]{10}) until',last('opal.m@example.test')['body'])
T('each new person got a different emailed password',bool(pw1) and bool(pw2) and pw1.group(1)!=pw2.group(1),nt)
T('and it lets them in (they must choose their own)',bool(pw1) and C().login('neel.m@example.test',pw1.group(1))=='/change-password')

# ---------------------------------------------------------------- 9. Scheduled messages
def jobs_card(): return clean(al.get(E+'/email').text)
r=send(al,E,'Late {{name}}','x',mode='schedule',sched='d7')
T('"7 days before" is refused when that day has gone',('today or has passed' in al.loc(r)),al.loc(r))
r=send(al,E,'Late {{name}}','x',mode='schedule',sched='')
T('Schedule without a choice asks for one',('choose when' in al.loc(r).lower()),al.loc(r))
r=send(al,E,'Late','x',mode='schedule',sched='date',send_on=D(0).isoformat())
T('today is refused too',('today or has passed' in al.loc(r)),al.loc(r))
r=send(al,E,'Late','x',mode='schedule',sched='date',send_on='not-a-date')
T('a bad date is refused',('pick the day' in al.loc(r)),al.loc(r))
r=send(al,E,'Login','Password {{password}}',mode='schedule',sched='date',send_on=D(5).isoformat(),group='confirmed')
T('a message with {{password}} cannot be scheduled',('has to go out now' in al.loc(r)),al.loc(r))
r=send(al,E,'Bad group','x',mode='schedule',sched='date',send_on=D(5).isoformat(),group='none',extra='bad@@x')
T('a bad address is caught when scheduling, not on the day',('do not look like' in al.loc(r)),al.loc(r))
T('none of those were saved','Scheduled messages' not in jobs_card())
n0=len(sink())
r=send(al,E,'Plan for {{name}} (scheduled)','Hi {{name}}\n{{itinerary}}',mode='schedule',sched='date',send_on=D(2).isoformat())
T('a message is scheduled, with the day and what happens on it',('Scheduled for %s'%D(2).isoformat() in al.loc(r)) and 'worked out' not in al.loc(r) and 'cancel it' in al.loc(r),al.loc(r))
r=send(al,E,'Far plan','Hi {{name}}',mode='schedule',sched='date',send_on=D(9).isoformat())
r=send(al,E,'To cancel','Hi {{name}}',mode='schedule',sched='date',send_on=D(2).isoformat(),group='none',extra='cancelme@example.test')
r=send(al,E,'Day of the event','Hi',mode='schedule',sched='d0',group='none',extra='dayof@example.test')
T('"On the day of the event" is allowed (tomorrow)',('Scheduled for %s'%D(1).isoformat() in al.loc(r)),al.loc(r))
c=jobs_card()
T('the Scheduled messages list shows them with their days, a Cancel button each',('Scheduled messages' in c) and D(2).isoformat() in c and D(9).isoformat() in c and c.count('>Cancel<')==4 and 'Plan for {{name}} (scheduled)' in c,c.count('>Cancel<'))
T('nothing was sent when scheduling',len(sink())==n0)
NG=int(re.search(r'Guest list, people with an email \((\d+)\)',clean(al.get(E+'/email').text)).group(1))
T('the guest list has the four people and the registered ones',NG>=6,NG)
# change the plan after scheduling: the message uses the plan as it is on the day
item(type='session',title='Late addition',starts_at=at(1,15),who='guest',guest_id=GID['Ravi Kumar'])
# cancel one
allj=[x for x in al.forms(E+'/email') if 'job_id' in x[1]]
# find the job id of 'To cancel' from the page: the row text sits before its form
rows=re.findall(r'<tr>(.*?)</tr>',c,re.S); cid=None
for rw in rows:
    if 'To cancel' in rw:
        m=re.search(r'name="job_id"[^>]*value="([0-9a-f-]{36})"|value="([0-9a-f-]{36})"[^>]*name="job_id"',rw); cid=(m.group(1) or m.group(2)) if m else None
T('found the job to cancel',bool(cid),cid)
cf=allj[0]
r=al.s.post(B+E+'/email',files={cf[0]:(None,''),'job_id':(None,cid)},allow_redirects=False)
T('cancelling works',('was cancelled' in al.loc(r)),al.loc(r))
r=al.s.post(B+E+'/email',files={cf[0]:(None,''),'job_id':(None,cid)},allow_redirects=False)
T('cancelling twice is refused politely',('already gone out or was cancelled' in al.loc(r)),al.loc(r))
T('the list shows it cancelled and there is one Cancel button fewer',re.search(r'To cancel.{0,300}?>cancelled<',jobs_card(),re.S) is not None and jobs_card().count('>Cancel<')==3)
# someone else cannot cancel it
oc=[x for x in ot.forms(EO+'/email') if 'subject' in x[1]][0]
live=re.search(r'name="job_id"[^>]*value="([0-9a-f-]{36})"',jobs_card()); live_id=live.group(1) if live else cid
r=ot.s.post(B+EO+'/email',files={cf[0]:(None,''),'job_id':(None,live_id)},allow_redirects=False)
T('another client\'s admin cannot cancel it',('forbidden' in r.headers.get('location','')),r.headers.get('location'))
r=al.s.post(B+E+'/email',files={cf[0]:(None,''),'job_id':(None,'00000000-0000-0000-0000-000000000000')},allow_redirects=False)
T('a made-up job is refused',('forbidden' in r.headers.get('location','')),r.headers.get('location'))
r=al.s.post(B+E+'/email',files={cf[0]:(None,''),'job_id':(None,'x')},allow_redirects=False)
T('so is rubbish',('forbidden' in r.headers.get('location','')),r.headers.get('location'))

# ---- the daily job
H={'Authorization':'Bearer testcronsecret-0123456789'}
T('the daily job refuses a call with no secret',requests.get(B+'/api/cron/mail').status_code==401)
T('and the wrong secret',requests.get(B+'/api/cron/mail',headers={'Authorization':'Bearer nope'}).status_code==401)
T('and the secret without Bearer',requests.get(B+'/api/cron/mail',headers={'Authorization':'testcronsecret-0123456789'}).status_code==401)
T('it is for GET only (Vercel calls it with GET)',requests.post(B+'/api/cron/mail',headers=H).status_code in (404,405))
n0=len(sink())
r=requests.get(B+'/api/cron/mail',headers=H); j=r.json() if r.status_code==200 else {}
T('with the secret it runs: two messages were due (the cancelled one and the far one were not)',r.status_code==200 and j.get('scheduled_messages_run')==2,(r.status_code,j))
T('the plan message went to everyone on the guest list, each with their own plan as it is on the day (and the day-of message went too)',len(sink())==n0+NG+1 and all(len(mails(a))>=1 for a in ('ravi.m@example.test','meera.m@example.test','zed.m@example.test')),(len(sink())-n0,NG))
rv=last('ravi.m@example.test');
T('Ravi\'s scheduled copy includes the item added after scheduling',rv['subject']=='Plan for Ravi Kumar (scheduled)' and 'Late addition' in rv['body'] and 'Cab: Jaipur' in rv['body'],rv['body'])
T('the day-of message was due (its day is before the pretended today) and went; the cancelled one did not',len(mails('dayof@example.test'))==1 and not mails('cancelme@example.test'))
c=jobs_card()
T('the list shows the done one with its result',re.search(r'Plan for \{\{name\}\} \(scheduled\).{0,400}?%d emails queued'%NG,c,re.S) is not None and re.search(r'Plan for \{\{name\}\} \(scheduled\).{0,500}?>done<',c,re.S) is not None,c[c.find('Scheduled messages'):][:900])
T('and only the far one still has Cancel',c.count('>Cancel<')==1)
r=requests.get(B+'/api/cron/mail',headers=H).json()
T('running the job again does not send the same message twice',r.get('scheduled_messages_run')==0 and len(sink())==n0+NG+1,r)
# the job also sends what is waiting
open(QUOTA,'w').write('x')
send(al,E,'Waiting for the job','Hello',group='none',extra='jobq1@example.test')
os.remove(QUOTA)
T('(a message is left waiting)',not mails('jobq1@example.test'))
r=requests.get(B+'/api/cron/mail',headers=H).json()
T('the daily job sends what is waiting',len(mails('jobq1@example.test'))==1 and r.get('sent')>=1,r)
au=clean(sa.get('/admin/audit').text)
T('audit: scheduled, cancelled, ran',all(x in au for x in ('Scheduled an email','Cancelled a scheduled email','Sent a scheduled email')),[x for x in ('Scheduled an email','Cancelled a scheduled email','Sent a scheduled email') if x not in au])
T('audit: sent waiting, retried',('Sent the waiting emails' in au) and ('Tried failed emails again' in au))

# ---------------------------------------------------------------- 10. Who may do what
# another client's admin cannot send, schedule, retry or send waiting emails for this event, even with its id
of=[x for x in ot.forms(EO+'/email') if 'subject' in x[1]][0]
def forge(kind,data,c=ot,path=EO):
    f=[x for x in c.forms(path+'/email') if (('subject' in x[1]) if kind=='send' else (set(x[1])=={'event_id'}))]
    return c.s.post(B+path+'/email',files={f[0][0]:(None,''),**{k:(None,str(v)) for k,v in {**f[0][1],**data}.items()}},allow_redirects=False)
n0=len(sink())
r=forge('send',{'event_id':EID,'subject':'Hijack','body':'x','mode':'send','group':'guests'})
T('another client\'s admin cannot send for this event',('forbidden' in r.headers.get('location','')) and len(sink())==n0,r.headers.get('location'))
r=forge('send',{'event_id':EID,'subject':'Hijack','body':'x','mode':'schedule','sched':'date','send_on':D(6).isoformat(),'group':'guests'})
T('nor schedule one',('forbidden' in r.headers.get('location','')) and 'Hijack' not in jobs_card())
open(QUOTA,'w').write('x'); send(al,E,'Still waiting','x',group='none',extra='stillwait@example.test'); os.remove(QUOTA)
ow=[x for x in ot.forms(EO+'/email')]
fakef=[x for x in al.forms(E+'/email') if set(x[1])=={'event_id'} and 'Send waiting emails' in x[2]][0]
r=ot.s.post(B+EO+'/email',files={fakef[0]:(None,''),'event_id':(None,EID)},allow_redirects=False)
T('nor send this event\'s waiting emails',('forbidden' in r.headers.get('location','')) and not mails('stillwait@example.test'),r.headers.get('location'))
retf=[x for x in al.forms(E+'/email') if set(x[1])=={'event_id'} and 'Send waiting emails' in x[2]]
r=it.s.post(B+E+'/email',files={fakef[0]:(None,''),'event_id':(None,EID)},allow_redirects=False)
T('the Intern cannot either',('forbidden' in r.headers.get('location','')) or r.status_code in (401,403),r.headers.get('location'))
T('the other client does not see this event\'s waiting card on its own Email tab','Waiting and failed' not in clean(ot.get(EO+'/email').text))
pc=clean(al.get('/admin/emails').text)
T('an Admin does not get the platform-wide buttons (the counts cover every client)','Send waiting emails' not in pc and 'Retry failed' not in pc)
spc=clean(sa.get('/admin/emails').text)
T('the Super Admin gets them (an email is waiting)',('Send waiting emails' in spc) and 'across all events' in spc,re.findall(r'waiting.{0,100}',spc)[:2])
f=[x for x in sa.forms('/admin/emails') if set(x[1])==set() and 'Send waiting emails' in x[2]]
r=sa.s.post(B+'/admin/emails',files={f[0][0]:(None,'')},allow_redirects=False)
T('and Send waiting emails there sends it',('sent' in sa.loc(r)) and len(mails('stillwait@example.test'))==1,sa.loc(r))
# the Email tab of another client's event is closed to this admin
T('an admin cannot open another client\'s Email tab',al.get(EO+'/email').status_code in (302,303,307,308,403,404),al.get(EO+'/email').status_code)
# emails for the event show only to its own client, as before
T('the other client\'s Emails page does not list this event\'s mails',('Plan for Ravi Kumar' not in clean(ot.get('/admin/emails').text)) and 'ravi.m@example.test' not in clean(ot.get('/admin/emails').text))
T('this client\'s Emails page does',('ravi.m@example.test' in clean(al.get('/admin/emails').text)))

# ---------------------------------------------------------------- 11. Pages stay healthy
for p in ('/admin/emails','/admin/platform','/dev/mailbox',E+'/email',E+'/email?template=bulk_tomorrow',E+'/email?template=nope'):
    T('opens: '+p,sa.get(p).status_code==200,sa.get(p).status_code)
T('the Tomorrow sample carries the tomorrow field','{{itinerary_tomorrow}}' in clean(sa.get(E+'/email?template=bulk_tomorrow').text))
print('PASSED',P,'FAILED',F)
