import sys, re, os, io, csv, zipfile, html; sys.path.insert(0,'.')
from lib import *
import openpyxl
# Patch 29: the Cab, Flight, Stay and hotel and Meals tabs of the Itinerary can be filtered and downloaded (Excel or CSV) like the Schedule,
# and one workbook holds every part as its own sheet. The page and the file use the same filter. Uses the web pages and forms only.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
def clean(t): return t.replace('<!-- -->','')
PW='Client@12345'
def rd(r): return list(csv.reader(io.StringIO(r.content.decode('utf-8-sig'))))

sa=C(); sa.login('superadmin@eventora.test')
# ---------------------------------------------------------------- 1. Two clients, an event with guests, a host, cabs, flights, stays and meals
sa.post('/admin/clients',['name','contact_name'],{'name':'Vendor Alpha Co'}); sa.post('/admin/clients',['name','contact_name'],{'name':'Vendor Beta Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
AL,BE=ids['Vendor Alpha Co'],ids['Vendor Beta Co']
sa.post('/admin/clients/'+AL,['client_id','email','full_name'],{'full_name':'Ana Alpha','email':'y.alpha.admin@eventora.test','password':PW})
sa.post('/admin/clients/'+BE,['client_id','email','full_name'],{'full_name':'Bea Beta','email':'y.beta.admin@eventora.test','password':PW})
al=C(); al.login('y.alpha.admin@eventora.test',PW)
be=C(); be.login('y.beta.admin@eventora.test',PW)
def mk(c,title):
    r=c.post('/admin/events',['title','capacity'],{'title':title,'capacity':'40'}); return re.search(r'/admin/events/([a-z0-9-]+)',c.loc(r)).group(1)
SL=mk(al,'Offsite Alpha'); SB=mk(be,'Offsite Beta')
E='/admin/events/'+SL; EB='/admin/events/'+SB
EXP=E+'/itinerary-export'
def add_person(**kw):
    f=[x for x in al.forms(E+'/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    return al.s.post(B+E+'/guests',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**kw}.items()}},allow_redirects=False)
for n,e,side,diet,note in (('Ravi Kumar','ravi.v@example.test','guest','veg','Peanut allergy'),('Meera Shah','meera.v@example.test','guest','nonveg',''),('Hari Host','hari.v@example.test','host','veg','')):
    r=add_person(full_name=n,company='VendorCo',email=e,side=side,diet=diet,food_notes=note)
    T('person added: '+n, 'added' in al.loc(r).lower() and 'error' not in al.loc(r), al.loc(r))
GID={}
for pth in ('/guests','/hosts'):
    for f in al.forms(E+pth):
        if f[1].get('id') and f[1].get('full_name') in ('Ravi Kumar','Meera Shah','Hari Host'): GID[f[1]['full_name']]=f[1]['id']
T('all three people have an id', len(GID)==3, GID)

def trip(kinds, who, extra, path='/travel?view=cab'):
    tf=[x for x in al.forms(E+path) if 'event_id' in x[1] and 'cab__status' in x[1]][0]
    k,fl,_=tf
    parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]
    parts+=[('kinds',(None,x)) for x in kinds]+[('guest_id',(None,GID[who]))]+[(a,(None,str(v))) for a,v in extra.items()]
    return al.s.post(B+E+'/travel',files=parts,allow_redirects=False)
def cab(who,ref,prov,**kw):
    d={'cab__provider':prov,'cab__reference':ref,'cab__status':'booked'}; d.update({f'cab__{k}':v for k,v in kw.items()})
    r=trip(['cab'],who,d); T('cab '+ref+' added', 'added' in al.loc(r) and 'error' not in al.loc(r), al.loc(r))
cab('Ravi Kumar','REF-C1','Zoom Cabs',starts_at='2026-12-12T09:30',ends_at='2026-12-12T10:30',from_place='Jaipur T2',to_place='Grand Hotel',driver_name='Dev Singh',driver_phone='9876500011',vehicle_no='RJ14 AB 1234',details='=HYPERLINK("http://x.test","hi")')
cab('Meera Shah','REF-C2','Zoom Cabs',starts_at='2026-12-12T11:00',from_place='Grand Hotel',to_place='Venue',status='changed')
cab('Hari Host','REF-C3','City Taxi',starts_at='2026-12-13T08:00',from_place='Palace Inn',to_place='Venue')
cab('Ravi Kumar','REF-C4','City Taxi',starts_at='2026-12-13T23:30',ends_at='2026-12-14T01:00',from_place='Venue',to_place='Grand Hotel',status='cancelled')
cab('Meera Shah','REF-C5','Zoom Cabs',status='delayed')
def flight(who,ref,prov,**kw):
    d={'flight__provider':prov,'flight__reference':ref,'flight__status':'booked'}; d.update({f'flight__{k}':v for k,v in kw.items()})
    r=trip(['flight'],who,d); T('flight '+ref+' added', 'added' in al.loc(r) and 'error' not in al.loc(r), al.loc(r))
flight('Ravi Kumar','REF-F1','IndiGo',starts_at='2026-12-12T06:00',ends_at='2026-12-12T07:45',details='6E 201 seat 12A')
flight('Meera Shah','REF-F2','Air India',starts_at='2026-12-14T02:00',ends_at='2026-12-14T04:30',status='delayed')
def hotel(who,ref,prov,**kw):
    d={'hotel__provider':prov,'hotel__reference':ref,'hotel__status':'booked'}; d.update({f'hotel__{k}':v for k,v in kw.items()})
    r=trip(['hotel'],who,d); T('stay '+ref+' added', 'added' in al.loc(r) and 'error' not in al.loc(r), al.loc(r))
hotel('Ravi Kumar','REF-H1','Grand Hotel',starts_at='2026-12-12T14:00',ends_at='2026-12-14T11:00',details='Deluxe room')
hotel('Meera Shah','REF-H2','Grand Hotel',starts_at='2026-12-12T14:00',ends_at='2026-12-13T11:00')
hotel('Hari Host','REF-H3','Palace Inn',starts_at='2026-12-13T14:00',ends_at='2026-12-14T11:00')
def meal(**kw):
    d={'day_no':'1','meal':'Lunch','guest_id':'all','starts_at':'','place':'','menu':'','dietary':'','expected':''}; d.update(kw)
    f=[x for x in al.forms(E+'/meals') if 'menu' in x[1] and 'event_id' in x[1] and 'id' not in x[1]][0]
    r=al.s.post(B+E+'/meals',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**d}.items()}},allow_redirects=False)
    T('meal added: '+kw.get('menu','?'), 'error' not in al.loc(r), al.loc(r))
meal(day_no='1',meal='Breakfast',starts_at='2026-12-12T08:00',place='Pool deck',menu='M1 Poha',expected='40')
meal(day_no='1',meal='Lunch',starts_at='2026-12-12T13:00',place='Lawn',menu='M2 Thali',expected='40')
meal(day_no='1',meal='Dinner',guest_id=GID['Ravi Kumar'],starts_at='2026-12-12T20:00',place='Roof',menu='M3 Jain dinner',dietary='Jain')
meal(day_no='2',meal='Dinner',starts_at='2026-12-13T20:00',place='Lawn',menu='M4 Gala',expected='40')
meal(day_no='2',meal='Breakfast',menu='M5 Idli')
SPOT=['REF-C1','REF-C2','REF-C3','REF-C4','REF-C5']

def refs(path, kind='C'):
    t=clean(al.get(path).text); i=t.find('<table'); body=t[i:t.find('</table>',i)+8] if i>=0 else ''
    return list(dict.fromkeys(re.findall(r'REF-%s\d'%kind,body))), t
def menus(path):
    t=clean(al.get(path).text); i=t.find('<table',t.find('>Meals</b>')); body=t[i:t.find('</table>',i)+8] if i>=0 else ''
    return [m for m in ('M1','M2','M3','M4','M5') if re.search(r'value="%s '%m,body)], t

# ---------------------------------------------------------------- 2. The Cab tab: filters on the page
CAB=E+'/travel?view=cab'
g,pg=refs(CAB)
T('the five cabs are listed', sorted(g)==SPOT, g)
T('the filter bar has status, dates, side, cab company and a name box', all(k in pg for k in ('name="status"','name="from"','name="to"','name="side"','name="provider"','name="q"')))
T('the filter keeps you on the Cab tab', 'name="view" value="cab"' in pg)
T('there are Excel, CSV and full-file buttons', 'Download Excel' in pg and 'Download CSV' in pg and 'section=cab&amp;format=xlsx' in pg and 'section=cab&amp;format=csv' in pg and 'section=all&amp;format=xlsx' in pg, re.findall(r'href="([^"]*itinerary-export[^"]*)"',pg))
T('no filter, no Clear button, plain count', 'Clear filters' not in pg and '5 cabs' in pg, re.findall(r'\d+ (?:of \d+ )?cabs?',pg)[:3])
T('the cab companies are in the pick list', 'Zoom Cabs' in pg and 'City Taxi' in pg)
g,t=refs(CAB+'&status=booked')
T('status: booked only', sorted(g)==['REF-C1','REF-C3'], g)
T('status: the count, the Clear button and the ticked box', '2 of 5 cabs' in t and 'Clear filters' in t and re.search(r'<input[^>]*name="status"[^>]*checked=""[^>]*value="booked"',t) is not None and re.search(r'<input[^>]*name="status"[^>]*value="changed"',t).group(0).find('checked')<0, ('2 of 5 cabs' in t,'Clear filters' in t,re.findall(r'<input[^>]*name="status"[^>]*>',t)[:4]))
T('status: the download links carry it', 'status=booked&amp;section=cab&amp;format=xlsx' in t, re.findall(r'href="([^"]*itinerary-export[^"]*)"',t))
g,_=refs(CAB+'&status=changed&status=delayed')
T('status: two at once', sorted(g)==['REF-C2','REF-C5'], g)
g,_=refs(CAB+'&status=changed,cancelled')
T('status also takes a comma list', sorted(g)==['REF-C2','REF-C4'], g)
g,_=refs(CAB+'&from=2026-12-13&to=2026-12-13')
T('one day: that day only, cabs with no time left out', sorted(g)==['REF-C3','REF-C4'], g)
g,_=refs(CAB+'&from=2026-12-13')
T('from a day', sorted(g)==['REF-C3','REF-C4'], g)
g,_=refs(CAB+'&to=2026-12-12')
T('until a day', sorted(g)==['REF-C1','REF-C2'], g)
g,_=refs(CAB+'&from=2026-12-13&to=2026-12-12')
T('dates the wrong way round are swapped', sorted(g)==['REF-C1','REF-C2','REF-C3','REF-C4'], g)
g,_=refs(CAB+'&side=host')
T('hosts only', g==['REF-C3'], g)
g,_=refs(CAB+'&side=guest')
T('guests only', sorted(g)==['REF-C1','REF-C2','REF-C4','REF-C5'], g)
g,_=refs(CAB+'&provider=Zoom+Cabs')
T('one cab company', sorted(g)==['REF-C1','REF-C2','REF-C5'], g)
g,_=refs(CAB+'&provider=zoom+cabs')
T('the company is matched without caring about capitals', sorted(g)==['REF-C1','REF-C2','REF-C5'], g)
g,_=refs(CAB+'&provider=Zoom')
T('half a company name matches nothing (it is the whole name)', g==[], g)
g,_=refs(CAB+'&q=Ravi')
T('name search', sorted(g)==['REF-C1','REF-C4'], g)
g,_=refs(CAB+'&q=ravi&provider=City+Taxi&status=cancelled')
T('filters combine', g==['REF-C4'], g)
g,t=refs(CAB+'&q=Ravi&status=delayed')
T('and say so when nothing matches', g==[] and 'match these filters' in t, re.findall(r'No cabs[^<]{0,80}',t))
g,t=refs(CAB+'&status=bogus&from=nope&to=2026-02-30&side=x&provider=&q=')
T('rubbish in the address is ignored', sorted(g)==SPOT and 'Clear filters' not in t, g)
T('odd addresses never break the page', al.get(CAB+'&status[]=x&status=%27%3B--&side=%00').status_code==200)
g,t=refs(CAB+'&status=booked')
T('the quick picks are there', 'Without cancelled' in t and 'Zoom Cabs' in t)
g,_=refs(CAB+'&status=booked&status=changed&status=delayed')
T('"Without cancelled" is those three', sorted(g)==['REF-C1','REF-C2','REF-C3','REF-C5'], g)

# ---------------------------------------------------------------- 3. Flight and Stay and hotel on the page
g,t=refs(E+'/travel?view=flight','F')
T('flights are listed with the same bar', sorted(g)==['REF-F1','REF-F2'] and 'name="status"' in t and 'section=flight&amp;format=xlsx' in t and '2 flights' in t, (g,re.findall(r'\d+ (?:of \d+ )?flights?',t)))
g,_=refs(E+'/travel?view=flight&status=delayed','F')
T('flights: by status', g==['REF-F2'], g)
g,_=refs(E+'/travel?view=flight&provider=IndiGo','F')
T('flights: by airline', g==['REF-F1'], g)
g,_=refs(E+'/travel?view=flight&from=2026-12-14','F')
T('flights: by departure day', g==['REF-F2'], g)
g,t=refs(E+'/travel?view=hotel','H')
T('stays are listed with the same bar', sorted(g)==['REF-H1','REF-H2','REF-H3'] and 'section=hotel&amp;format=xlsx' in t and '3 stays' in t, (g,re.findall(r'\d+ (?:of \d+ )?stays?',t)))
g,_=refs(E+'/travel?view=hotel&provider=Palace+Inn','H')
T('stays: by hotel', g==['REF-H3'], g)
g,_=refs(E+'/travel?view=hotel&from=2026-12-13&to=2026-12-13','H')
T('stays: by check-in day', g==['REF-H3'], g)
g,_=refs(E+'/travel?view=hotel&side=host','H')
T('stays: hosts only', g==['REF-H3'], g)
g,t=refs(E+'/travel?view=hotel&status=cancelled','H')
T('stays: nothing matches says so', g==[] and 'No stays match these filters' in t, re.findall(r'No stays[^<]{0,80}',t))

# ---------------------------------------------------------------- 4. Meals on the page
MEALS=E+'/meals'
g,t=menus(MEALS)
T('the five meals are listed', g==['M1','M2','M3','M4','M5'], g)
T('the meals bar has meal types, day, dates, who and a name box', all(k in t for k in ('name="meal"','name="day"','name="from"','name="to"','name="for"','name="q"')))
T('meals: Excel, CSV and full-file buttons', 'section=meals&amp;format=xlsx' in t and 'section=meals&amp;format=csv' in t and 'section=all&amp;format=xlsx' in t)
T('meals: the stat tiles still count every meal', re.search(r'Meals planned[^0-9]*5',re.sub(r'<[^>]+>',' ',t)) is not None, re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',t))[:300])
g,t=menus(MEALS+'?meal=Dinner')
T('meals: one kind', g==['M3','M4'], g)
T('meals: the count and the Clear button', '2 of 5 meals' in t and 'Clear filters' in t)
g,_=menus(MEALS+'?meal=Breakfast&meal=Lunch')
T('meals: two kinds', g==['M1','M2','M5'], g)
g,_=menus(MEALS+'?day=1')
T('meals: one day number', g==['M1','M2','M3'], g)
g,_=menus(MEALS+'?from=2026-12-13&to=2026-12-13')
T('meals: one calendar day, meals with no time left out', g==['M4'], g)
g,_=menus(MEALS+'?for=everyone')
T('meals: for everyone', g==['M1','M2','M4','M5'], g)
g,_=menus(MEALS+'?for=guests')
T('meals: for individuals', g==['M3'], g)
g,_=menus(MEALS+'?q=Ravi')
T('meals: a guest by name', g==['M3'], g)
g,_=menus(MEALS+'?day=2&meal=Dinner&for=everyone')
T('meals: filters combine', g==['M4'], g)
g,t=menus(MEALS+'?meal=Snacks')
T('meals: nothing matches says so', g==[] and 'No meals match these filters' in t, re.findall(r'No meals[^<]{0,80}',t))
g,t=menus(MEALS+'?meal=bogus&day=99&for=x&from=nope')
T('meals: rubbish is ignored', g==['M1','M2','M3','M4','M5'] and 'Clear filters' not in t, g)
g,t=menus(MEALS+'?meal=Dinner')
T('meals: the day quick picks', 'Day 1' in t and 'Day 2' in t)

# ---------------------------------------------------------------- 5. The CSV files
r=al.get(EXP+'?section=cab&format=csv')
rows=rd(r)
T('cab csv: 200, the right type, never cached', r.status_code==200 and r.headers.get('content-type','').startswith('text/csv') and 'no-store' in r.headers.get('cache-control',''), (r.status_code,r.headers.get('content-type')))
T('cab csv: file name says what it is', f'filename="{SL}-cabs.csv"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
T('cab csv: byte-order mark for Excel', r.content[:3]==b'\xef\xbb\xbf')
CABH=['No.','Guest or host','Phone','Cab company','Booking no.','Pick up from','Drop at','Date','Pick-up time','Drop time','Driver','Driver phone','Vehicle no.','Status','Notes']
T('cab csv: the header row', rows[0]==CABH, rows[0])
T('cab csv: in time order, the cab with no time last', [x[4] for x in rows[1:]]==['REF-C1','REF-C2','REF-C3','REF-C4','REF-C5'], [x[4] for x in rows[1:]])
c1=rows[1]
T('cab csv: guest, company, route, driver, vehicle', c1[1]=='Ravi Kumar' and c1[3]=='Zoom Cabs' and c1[5]=='Jaipur T2' and c1[6]=='Grand Hotel' and c1[10]=='Dev Singh' and c1[11]=='9876500011' and c1[12]=='RJ14 AB 1234', c1)
T('cab csv: date, pick-up time and drop time in the event time zone', c1[7].startswith('Sat') and '12 Dec' in c1[7] and '2026' in c1[7] and c1[8].upper()=='9:30 AM' and c1[9].upper()=='10:30 AM', c1)
T('cab csv: a host is marked', rows[3][1]=='Hari Host (host)', rows[3])
T('cab csv: a drop on another day shows its date', '14 Dec' in rows[4][9] and '1:00 AM' in rows[4][9].upper(), rows[4])
T('cab csv: a formula in the notes is defused', c1[14].startswith("'="), c1[14])
T('cab csv: a booking with no time has empty time cells', rows[5][7:10]==['','',''], rows[5])
T('cab csv: status is written', [x[13] for x in rows[1:]]==['Booked','Changed','Booked','Cancelled','Delayed'], [x[13] for x in rows[1:]])
r=al.get(EXP+'?section=cab&format=csv&status=booked&provider=Zoom+Cabs&q=Ravi&side=guest&from=2026-12-12&to=2026-12-12')
rows=rd(r)
T('cab csv: a filter gives the same as the page', [x[4] for x in rows[1:]]==['REF-C1'] and f'{SL}-cabs-booked-2026-12-12-guests-zoom-cabs-ravi.csv' in r.headers.get('content-disposition',''), (rows[1:],r.headers.get('content-disposition')))
T('cab csv: nothing matches gives just the header', len(rd(al.get(EXP+'?section=cab&format=csv&status=cancelled&provider=Zoom+Cabs')))==1)
rows=rd(al.get(EXP+'?section=flight&format=csv'))
T('flight csv: header and rows', rows[0]==['No.','Guest or host','Phone','Airline','PNR','From city','To city','Departure date','Departure time','Arrival date','Arrival time','Flight no., seat, baggage','Status'] and [x[4] for x in rows[1:]]==['REF-F1','REF-F2'], rows[0])
T('flight csv: times and details', rows[1][3]=='IndiGo' and rows[1][8].upper()=='6:00 AM' and rows[1][10].upper()=='7:45 AM' and rows[1][11]=='6E 201 seat 12A' and rows[2][12]=='Delayed', rows[1:])
rows=rd(al.get(EXP+'?section=hotel&format=csv'))
T('stay csv: header', rows[0]==['No.','Guest or host','Phone','Hotel','Booking reference','Check-in date','Check-in time','Check-out date','Check-out time','Nights','Occupancy','Address, room type','Status'], rows[0])
T('stay csv: soonest check-in first, then by name', [x[4] for x in rows[1:]]==['REF-H2','REF-H1','REF-H3'], [x[4] for x in rows[1:]])
T('stay csv: nights are worked out', {x[4]:x[9] for x in rows[1:]}=={'REF-H1':'2','REF-H2':'1','REF-H3':'1'}, [(x[4],x[9]) for x in rows[1:]])
T('stay csv: room details and check-in time', rows[2][11]=='Deluxe room' and rows[2][6].upper()=='2:00 PM', rows[2])
rows=rd(al.get(EXP+'?section=hotel&format=csv&provider=Palace+Inn'))
T('stay csv: one hotel', [x[4] for x in rows[1:]]==['REF-H3'], rows)
r=al.get(EXP+'?section=meals&format=csv'); rows=rd(r)
T('meals csv: header', rows[0]==['No.','Day','Meal','Date','Place','Menu','Dietary notes','For'], rows[0])
T('meals csv: day by day, in time order', [x[5][:2] for x in rows[1:]]==['M1','M2','M3','M4','M5'], [x[5] for x in rows[1:]])
T('meals csv: day, meal, date, place (no time, no Expected column)', rows[1][1]=='Day 1' and rows[1][2]=='Breakfast' and rows[1][4]=='Pool deck' and '12 Dec' in rows[1][3] and 'Expected' not in rows[0], rows[1])
T('meals csv: who it is for', rows[1][7]=='Everyone' and rows[3][7]=='Ravi Kumar' and rows[3][6]=='Jain', (rows[1],rows[3]))
T('meals csv: file name', f'filename="{SL}-meals.csv"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
r=al.get(EXP+'?section=meals&format=csv&meal=Dinner&day=2&for=everyone'); rows=rd(r)
T('meals csv: a filter gives the same as the page', [x[5][:2] for x in rows[1:]]==['M4'] and f'{SL}-meals-dinner-day-2-everyone.csv' in r.headers.get('content-disposition',''), (rows[1:],r.headers.get('content-disposition')))

# ---------------------------------------------------------------- 6. The Excel files
r=al.get(EXP+'?section=cab&format=xlsx&status=booked&status=changed')
T('cab xlsx: 200 and the Excel type', r.status_code==200 and 'spreadsheetml.sheet' in r.headers.get('content-type',''), (r.status_code,r.headers.get('content-type')))
T('cab xlsx: file name', f'filename="{SL}-cabs-booked-changed.xlsx"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
T('cab xlsx: a real zip', r.content[:2]==b'PK' and zipfile.is_zipfile(io.BytesIO(r.content)))
wb=openpyxl.load_workbook(io.BytesIO(r.content)); ws=wb['Cab']
T('cab xlsx: one sheet called Cab', wb.sheetnames==['Cab'], wb.sheetnames)
T('cab xlsx: event title, filter and count at the top', ws['A1'].value=='Offsite Alpha' and 'Status: booked, changed' in (ws['A2'].value or '') and '3 items' in (ws['A3'].value or '') and 'Asia/Kolkata' in (ws['A3'].value or ''), (ws['A1'].value,ws['A2'].value,ws['A3'].value))
T('cab xlsx: the header is on row 5', [c.value for c in ws[5]]==CABH, [c.value for c in ws[5]])
T('cab xlsx: header bold, rows frozen, filter buttons', ws[5][0].font.bold and ws.freeze_panes=='A6' and ws.auto_filter.ref and ws.auto_filter.ref.startswith('A5'), (ws.freeze_panes,ws.auto_filter.ref))
T('cab xlsx: the three cabs, in time order', [ws.cell(row=i,column=5).value for i in range(6,ws.max_row+1)]==['REF-C1','REF-C2','REF-C3'], [ws.cell(row=i,column=5).value for i in range(6,ws.max_row+1)])
T('cab xlsx: a formula in the notes stays text', ws.cell(row=6,column=15).data_type=='s' and ws.cell(row=6,column=15).value.startswith('=HYPERLINK'), (ws.cell(row=6,column=15).data_type,ws.cell(row=6,column=15).value))
T('cab xlsx: wide enough to read', ws.column_dimensions['B'].width>=24 and ws.column_dimensions['O'].width>=30)
r=al.get(EXP+'?section=meals&format=xlsx&meal=Dinner'); wb=openpyxl.load_workbook(io.BytesIO(r.content))
T('meals xlsx: the meals and a Food preferences sheet for the caterer', wb.sheetnames==['Meals','Food preferences'], wb.sheetnames)
ws=wb['Meals']
T('meals xlsx: the filtered meals', [ws.cell(row=i,column=6).value[:2] for i in range(6,ws.max_row+1)]==['M3','M4'] and 'Meals: Dinner' in (ws['A2'].value or ''), (ws['A2'].value,ws.max_row))
fs=wb['Food preferences']
T('food sheet: header and a line for each person', [c.value for c in fs[5]]==['No.','Guest or host','Food','Allergy or note'] and fs.max_row==8, (fs.max_row,[c.value for c in fs[5]]))
fr={fs.cell(row=i,column=2).value:(fs.cell(row=i,column=3).value,fs.cell(row=i,column=4).value) for i in range(6,fs.max_row+1)}
T('food sheet: who eats what, the allergy and the host mark', fr.get('Ravi Kumar')==('Veg','Peanut allergy') and fr.get('Meera Shah',('',''))[0]=='Non-veg' and 'Hari Host (host)' in fr, fr)
T('food sheet: the totals line', 'Veg 2' in (fs['A2'].value or '') and 'Non-veg 1' in (fs['A2'].value or '') and '1 with an allergy' in (fs['A2'].value or ''), fs['A2'].value)
r=al.get(EXP+'?section=flight&format=xlsx'); wb=openpyxl.load_workbook(io.BytesIO(r.content))
T('flight xlsx: sheet called Flight with two rows', wb.sheetnames==['Flight'] and wb['Flight'].max_row==7, (wb.sheetnames,wb['Flight'].max_row))
r=al.get(EXP+'?section=hotel&format=xlsx'); wb=openpyxl.load_workbook(io.BytesIO(r.content))
T('stay xlsx: sheet called Stay and hotel with three rows', wb.sheetnames==['Stay and hotel'] and wb['Stay and hotel'].max_row==8, (wb.sheetnames,wb['Stay and hotel'].max_row))
r=al.get(EXP+'?section=cab&format=xlsx&status=cancelled&provider=Zoom+Cabs'); w=openpyxl.load_workbook(io.BytesIO(r.content))['Cab']
T('xlsx: nothing matches gives the header and "0 items"', '0 items' in (w['A3'].value or '') and w.max_row==5, (w['A3'].value,w.max_row))
r=al.get(EXP+'?section=schedule&format=csv'); T('the Schedule export still works the old way', r.status_code==200 and f'filename="{SL}-itinerary.csv"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
r=al.get(EXP+'?format=csv'); T('and with no section it is the Schedule', r.status_code==200 and rd(r)[0]==['No.','Date','Starts','Ends','Type','Title','Where','For','Notes'], rd(r)[0])

# ---------------------------------------------------------------- 7. The full workbook
r=al.get(EXP+'?section=all&format=xlsx&status=booked&q=nobody')
T('full: 200 and the Excel type', r.status_code==200 and 'spreadsheetml.sheet' in r.headers.get('content-type',''), r.status_code)
T('full: file name', f'filename="{SL}-full-itinerary.xlsx"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
wb=openpyxl.load_workbook(io.BytesIO(r.content))
T('full: Summary first, then one sheet per part, then the food list', wb.sheetnames==['Summary','Schedule','Cab','Flight','Stay and hotel','Meals','Food preferences'], wb.sheetnames)
sm=wb['Summary']
T('full: the summary names the event and its sheets with counts', sm['A1'].value=='Offsite Alpha' and [c.value for c in sm[5]]==['Sheet','Items'] and {sm.cell(row=i,column=1).value:sm.cell(row=i,column=2).value for i in range(6,sm.max_row+1)}=={'Schedule':0,'Cab':5,'Flight':2,'Stay and hotel':3,'Meals':5,'Food preferences':3}, ({sm.cell(row=i,column=1).value:sm.cell(row=i,column=2).value for i in range(6,sm.max_row+1)}))
T('full: filters in the address are not used (every cab, even with status=booked)', wb['Cab'].max_row==10 and wb['Cab'].cell(row=6,column=5).value=='REF-C1', wb['Cab'].max_row)
T('full: the stay sheet and the meals sheet have their own columns', [c.value for c in wb['Stay and hotel'][5]][3]=='Hotel' and [c.value for c in wb['Meals'][5]][5]=='Menu')
T('full: CSV is not offered for the full file', al.get(EXP+'?section=all&format=csv').status_code==400)
T('an unknown section is a clear error', al.get(EXP+'?section=nope&format=csv').status_code==400)

# ---------------------------------------------------------------- 8. Who can download, and modules that are off
T('not logged in: 401', C().get(EXP+'?section=cab&format=csv').status_code==401)
for sec in ('cab','flight','hotel','meals','all'):
    T(f'another client\'s Admin is refused: {sec}', be.get(EXP+f'?section={sec}&format=xlsx').status_code==403)
    T(f'and the other way round: {sec}', al.get(EB+f'/itinerary-export?section={sec}&format=xlsx').status_code==403)
at=C(); at.login('attendee@eventora.test')
T('a guest is refused', all(at.get(EXP+f'?section={s}&format=csv').status_code==403 for s in ('cab','meals','schedule')))
evid=re.search(r'name="event_id" value="([0-9a-f-]{36})"',al.get(E).text).group(1)
al.post('/admin/users',['full_name','email','role'],{'full_name':'Dina Desk','email':'y.desk@eventora.test','role':'reception','event_id':evid,'password':PW})
dd=C(); dd.login('y.desk@eventora.test',PW)
T('the registration desk is refused', all(dd.get(EXP+f'?section={s}&format=csv').status_code in (401,403) for s in ('cab','flight','hotel','meals')) and dd.get(EXP+'?section=all&format=xlsx').status_code in (401,403))
al.post('/admin/users',['full_name','email','role'],{'full_name':'Ian Intern','email':'y.intern@eventora.test','role':'intern','event_id':evid,'password':PW})
it=C(); it.login('y.intern@eventora.test',PW)
T('an Intern is refused', all(it.get(EXP+f'?section={s}&format=csv').status_code==403 for s in ('cab','flight','hotel','meals')) and it.get(EXP+'?section=all&format=xlsx').status_code==403)
T('a made-up event is refused', al.get('/admin/events/no-such-event-here/itinerary-export?section=cab&format=csv').status_code==403)
T('the Super Admin can download every part', all(sa.get(EXP+f'?section={s}&format=csv').status_code==200 for s in ('cab','flight','hotel','meals','schedule')) and sa.get(EXP+'?section=all&format=xlsx').status_code==200)
r=sa.post('/admin/clients/'+AL,['client_id','email','full_name'],{'full_name':'Eli Second','email':'y.mgr@eventora.test','password':PW})
mg=C(); mg.login('y.mgr@eventora.test',PW)
T('a second Admin of the same client can download', mg.get(EXP+'?section=cab&format=csv').status_code==200 and mg.get(EXP+'?section=all&format=xlsx').status_code==200)
T('but not another client\'s event', mg.get(EB+'/itinerary-export?section=cab&format=csv').status_code==403)

def set_modules(**kw):
    f=[x for x in sa.forms(E+'/setup') if 'name="f_meals"' in x[2]][0]
    off=[f'f_{k}' for k,v in kw.items() if not v]; on={f'f_{k}':'on' for k,v in kw.items() if v}
    payload={k:v for k,v in f[1].items() if k not in off}; payload.update(on)
    fl={f[0]:(None,'')}; fl.update({k:(None,str(v)) for k,v in payload.items()})
    return sa.s.post(B+E+'/setup',files=fl,allow_redirects=False)
set_modules(hotel=False,meals=False)
T('a part whose module is off is refused with a reason', al.get(EXP+'?section=hotel&format=csv').status_code==400 and al.get(EXP+'?section=meals&format=csv').status_code==400)
T('the other parts still download', al.get(EXP+'?section=cab&format=csv').status_code==200 and al.get(EXP+'?section=flight&format=csv').status_code==200)
wb=openpyxl.load_workbook(io.BytesIO(al.get(EXP+'?section=all&format=xlsx').content))
T('the full file leaves out the parts that are switched off', wb.sheetnames==['Summary','Schedule','Cab','Flight'], wb.sheetnames)
set_modules(hotel=True,meals=True)
T('switched back on, they download again', al.get(EXP+'?section=hotel&format=csv').status_code==200 and al.get(EXP+'?section=meals&format=csv').status_code==200)

# ---------------------------------------------------------------- 9. The audit log
au=clean(sa.get('/admin/audit?area=events').text)+clean(sa.get('/admin/audit').text)
for said in ('cab list','flight list','stay and hotel list','meals list'):
    T(f'the log records the {said} download', re.search(r'Downloaded the %s of Offsite Alpha as an? (?:Excel|CSV) file \(\d+ items?\)'%said,au) is not None, re.findall(r'Downloaded the [^<]{0,70}',au)[:4])
T('the log records the full download', 'Downloaded the full itinerary of Offsite Alpha as an Excel file' in au, re.findall(r'Downloaded the full[^<]{0,70}',au)[:2])
T('the log says what was filtered', 'Status: booked, changed' in au, '')
T('the Beta admin\'s refused attempts left no entry for the Beta event', 'Offsite Beta' not in ''.join(re.findall(r'Downloaded the [^<]{0,90}',au)))

# ---------------------------------------------------------------- 10. The Schedule tab still works the same
sp=clean(al.get(E+'/itinerary').text)
T('the Schedule tab has the same bar and now the full-file button', all(k in sp for k in ('name="type"','name="from"','name="to"','name="for"','name="q"','Download Excel','Download CSV','section=all&amp;format=xlsx')))
T('other tabs of the Itinerary open', all(al.get(E+p).status_code==200 for p in ('/travel?view=cab','/travel?view=flight','/travel?view=hotel','/meals','/itinerary')))
print('PASSED',P,'FAILED',F)
