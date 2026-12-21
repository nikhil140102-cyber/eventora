import sys, re, os, json, time, subprocess, datetime, html; sys.path.insert(0,'.')
from lib import *
# Patch 40: filters for flight and mode of travel on the Guests and Hosts tabs, and bulk editing on Guests, Hosts and the Itinerary lists.
# Run with `bash tests/run.sh suite49`.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
day=lambda n: today+datetime.timedelta(days=n)
ad=C(); ad.login('admin@eventora.test'); intern=C(); intern.login('intern@eventora.test'); sa=C(); sa.login('superadmin@eventora.test')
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
S=make_event('People Bulk Event',day(30),day(31)); T('the event is created', S is not None, '')
E='/admin/events/'+S; GP=E+'/guests'; HP=E+'/hosts'; TP=E+'/travel'

def add_person(path,name,email='',company='',cab=False,side=None):
    f=[x for x in ad.forms(path) if 'full_name' in x[1] and 'id' not in x[1] and 'create_login' in x[1]][0]
    d={**f[1],'full_name':name,'email':email,'company':company}
    d.pop('create_login',None); d.pop('needs_cab',None)
    if cab: d['needs_cab']='on'
    if side: d['side']=side
    r=ad.s.post(B+path,files={f[0]:(None,'')} | {a:(None,str(v)) for a,v in d.items()},allow_redirects=False); return ad.loc(r)
for n,e,c,cab in [('Asha Air','asha@x.test','Acme',False),('Bina Booking','bina@x.test','Acme',False),('Charu Cab','charu@x.test','Beta',False),('Dev Driver','dev@x.test','Beta',True),('Esha Empty','esha@x.test','Gamma',False)]:
    T('guest '+n+' added', 'Guest added' in add_person(GP,n,e,c,cab), '')
T('a host added', 'Guest added' in add_person(HP,'Hari Host','hari@x.test','Acme',False,'host'), '')
def people(path):
    t=page(ad,path); out={}
    for m in re.finditer(r'<input[^>]*>',t):
        tag=m.group(0)
        if ATTR(tag,'name')=='full_name' and ATTR(tag,'value') is not None and ATTR(tag,'type') in (None,'text'):
            out[ATTR(tag,'value')]=1
    return list(out)
def row(path,name): return [x for x in ad.forms(path) if x[1].get('id') and x[1].get('full_name')==name][0][1]
GID={n:row(GP,n)['id'] for n in ['Asha Air','Bina Booking','Charu Cab','Dev Driver','Esha Empty']}; HID=row(HP,'Hari Host')['id']

# ---------------------------------------------------------------- 1. bookings for the people (the Itinerary)
def trip(kinds,who,extra,path='/travel?view=flight'):
    tf=[x for x in ad.forms(E+path) if 'event_id' in x[1] and 'cab__status' in x[1]][0]
    k,fl,_=tf
    parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]
    parts+=[('kinds',(None,x)) for x in kinds]+[('guest_id',(None,who))]+[(a,(None,str(v))) for a,v in extra.items()]
    return ad.loc(ad.s.post(B+E+'/travel',files=parts,allow_redirects=False))
def flight(who,ref,status,**kw): return trip(['flight'],GID[who] if who in GID else who,{'flight__provider':'Indigo','flight__reference':ref,'flight__status':status,'flight__starts_at':f'{day(30)}T08:00','flight__from_place':'Delhi','flight__to_place':'Jaipur',**{f'flight__{k}':v for k,v in kw.items()}})
T('Asha has a booked flight', 'added' in flight('Asha Air','F-1','booked'), '')
T('Bina has a flight that is not booked', 'added' in flight('Bina Booking','F-2','not_booked'), '')
T('Charu has a cab', 'added' in trip(['cab'],GID['Charu Cab'],{'cab__provider':'City Cab','cab__reference':'C-1','cab__status':'booked','cab__starts_at':f'{day(30)}T09:00'},'/travel?view=cab'), '')
T('Asha also has a cab', 'added' in trip(['cab'],GID['Asha Air'],{'cab__provider':'City Cab','cab__reference':'C-2','cab__status':'booked','cab__starts_at':f'{day(30)}T09:30'},'/travel?view=cab'), '')
T('a cancelled flight for Esha', 'added' in flight('Esha Empty','F-9','cancelled'), '')

# ---------------------------------------------------------------- 2. filters on the Guests tab
t=page(ad,GP)
T('the filter strip is above the guest table', 'name="flight"' in t and 'name="mode"' in t and 'name="q"' in t and 'Mode of travel' in t, '')
T('without a filter everyone is listed', set(people(GP))=={'Asha Air','Bina Booking','Charu Cab','Dev Driver','Esha Empty'}, people(GP))
T('Has a flight: Asha, Bina and Esha (a cancelled flight is still an entry)', set(people(GP+'?flight=has'))=={'Asha Air','Bina Booking','Esha Empty'}, people(GP+'?flight=has'))
T('No flight added: Charu and Dev', set(people(GP+'?flight=none'))=={'Charu Cab','Dev Driver'}, people(GP+'?flight=none'))
T('Booked flights: Asha', people(GP+'?flight=booked')==['Asha Air'], people(GP+'?flight=booked'))
T('Not booked flights: Bina', people(GP+'?flight=not_booked')==['Bina Booking'], people(GP+'?flight=not_booked'))
T('Cancelled flights: Esha', people(GP+'?flight=cancelled')==['Esha Empty'], people(GP+'?flight=cancelled'))
T('mode Flight: three people', set(people(GP+'?mode=flight'))=={'Asha Air','Bina Booking','Esha Empty'}, '')
T('mode Cab: Asha and Charu (a cab entry) and Dev (needs a cab)', set(people(GP+'?mode=cab'))=={'Asha Air','Charu Cab','Dev Driver'}, people(GP+'?mode=cab'))
T('mode Flight and cab: Asha only', people(GP+'?mode=both')==['Asha Air'], people(GP+'?mode=both'))
T('mode Nothing arranged: nobody (every guest has something)', people(GP+'?mode=none')==[], people(GP+'?mode=none'))
T('flight and mode together', people(GP+'?flight=has&mode=cab')==['Asha Air'], people(GP+'?flight=has&mode=cab'))
T('search by company', set(people(GP+'?q=beta'))=={'Charu Cab','Dev Driver'}, people(GP+'?q=beta'))
T('search by email', people(GP+'?q=bina@')==['Bina Booking'], '')
T('an unknown filter value is ignored', len(people(GP+'?flight=zzz&mode=%27%3B--'))==5, '')
t=page(ad,GP+'?flight=booked')
T('the count says how many of the guests', '1 of 5' in t, re.findall(r'class="muted small">[^<]*of 5',t))
T('Clear filters is offered while a filter is on', 'Clear filters' in t and 'Clear filters' not in page(ad,GP), '')
T('the chosen option stays selected', re.search(r'<option value="booked" selected',t) is not None or re.search(r'<option selected[^>]*value="booked"',t) is not None, '')
T('no match gives a friendly message', 'No guests match these filters' in page(ad,GP+'?q=nobody-at-all'), '')
T('the Hosts tab filters its own people', people(HP+'?flight=none')==['Hari Host'] and people(HP+'?flight=has')==[] and 'No hosts match these filters' in page(ad,HP+'?flight=has'), people(HP+'?flight=none'))
T('the stat tiles still count everyone', re.search(r'<b>2</b><span>Using a cab',page(ad,GP+'?flight=booked')) is not None or 'Using a cab' in page(ad,GP+'?flight=booked'), '')
T('a filter does not remove the add form', 'Add guest' in page(ad,GP+'?flight=booked'), '')

# ---------------------------------------------------------------- 3. bulk edit on Guests and Hosts
def bulk_form(path): return [x for x in ad.forms(path) if 'name="needs_cab"' in x[2] and 'name="designation"' in x[2] and 'name="company"' in x[2]][0]
def bulk(path,ids,c=ad,**fields):
    k,fl,_=bulk_form(path); base={a:v for a,v in fl.items() if a!='ids'}; base.update(fields)
    files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in base.items()]+[('ids',(None,i)) for i in ids]
    return c.loc(c.s.post(B+path,files=files,allow_redirects=False))
t=page(ad,GP)
T('the bulk bar is on the Guests tab', 'id="bulk-guests"' in t and 'Edit many at once' in t and 'Select all' in t, '')
T('and on the Hosts tab with its own id', 'id="bulk-hosts"' in page(ad,HP), '')
T('every guest row has a tick box', len(re.findall(r'form="bulk-guests"',t))>=5, '')
T('the Name column is still first', re.search(r'<thead><tr><th>Name</th><th>Email</th>',t) is not None, '')
T('nothing ticked is refused', 'Tick at least one person' in bulk(GP,[],company='X'), '')
T('ticked with nothing to change is refused', 'Choose what to change' in bulk(GP,[GID['Asha Air']]), '')
loc=bulk(GP,[GID['Asha Air'],GID['Bina Booking'],GID['Charu Cab']],company='Bulk Co',designation='Lead',status='confirmed')
T('three people updated', '3 people updated' in loc, loc)
for n in ['Asha Air','Bina Booking','Charu Cab']:
    r=row(GP,n); T(n+' changed', r['company']=='Bulk Co' and r['designation']=='Lead' and r['status']=='confirmed', r)
r=row(GP,'Esha Empty'); T('an unticked guest did not change', r['company']=='Gamma' and r['designation']=='' and r['status']=='invited', r)
T('the other fields of a ticked guest are kept', row(GP,'Asha Air')['email']=='asha@x.test' and row(GP,'Asha Air')['invited_by']=='', row(GP,'Asha Air'))
T('Cab: needs a cab', '2 people updated' in bulk(GP,[GID['Asha Air'],GID['Esha Empty']],needs_cab='yes') and row(GP,'Esha Empty').get('needs_cab')=='on', '')
def trow(html_,name):
    for m in re.finditer(r'<tr>(.*?)</tr>',html_,re.S):
        if f'value="{name}"' in m.group(1): return m.group(1)
    return ''
er=trow(page(ad,GP),'Esha Empty')
T('Cab tick: needs a cab but none in the Itinerary is an amber tick', 'title="Needs a cab, none added in the Itinerary yet"' in er and 'tk warn' in er, re.findall(r'title="[^"]*"',er))
T('the needs-a-cab box stays in the row for the Edit window, out of sight', 'name="needs_cab"' in er and 'data-modal-only' in er and 'checked' in er, '')
ar=trow(page(ad,GP),'Asha Air')
T('Flight tick: Asha has a flight entry', 'title="Flight: ' in ar, re.findall(r'title="[^"]*"',ar))
hd=re.search(r'<thead>.*?</thead>',page(ad,GP),re.S).group(0)
T('there is no Cab column any more', '<th>Cab</th>' not in hd and '<th>Travel</th><th>Hotel</th><th>Meals</th>' in hd, re.findall(r'<th[^>]*>[^<]*',hd))
T('a legend explains the ticks', 'What the ticks mean' in page(ad,GP) and 'still to arrange' in page(ad,GP), '')
T('the Edit window script offers the hidden Cab box', 'data-modal-only' in open(os.path.join(os.path.abspath('..'),'components','RowEdit.js')).read(), '')
T('Cab: no cab', '1 person updated' in bulk(GP,[GID['Esha Empty']],needs_cab='no') and 'needs_cab' not in row(GP,'Esha Empty'), '')
T('Food: veg (Meals is on)', 'name="diet"' in bulk_form(GP)[2] and '1 person updated' in bulk(GP,[GID['Bina Booking']],diet='veg') and row(GP,'Bina Booking')['diet']=='veg', '')
T('Food: not told', '1 person updated' in bulk(GP,[GID['Bina Booking']],diet='clear') and row(GP,'Bina Booking')['diet']=='', '')
T('an invalid status is refused', 'Invalid guest status' in bulk(GP,[GID['Asha Air']],status='hacked') and row(GP,'Asha Air')['status']=='confirmed', '')
T('Type: move a guest to the Hosts list', '1 person updated' in bulk(GP,[GID['Esha Empty']],side='host') and 'Esha Empty' not in people(GP) and 'Esha Empty' in people(HP), '')
T('a host can be edited in bulk on the Hosts tab', '2 people updated' in bulk(HP,[HID,GID['Esha Empty']],invited_by='Bulk Boss') and row(HP,'Hari Host')['invited_by']=='Bulk Boss', '')
T('duplicates and made-up ids are ignored', '1 person updated' in bulk(HP,[HID,HID,'nope','11111111-2222-3333-4444-555555555555'],designation='Dup'), '')
O=make_event('People Other Event',day(35),day(36)); OG=f'/admin/events/{O}/guests'; add_person(OG,'Olga Other','olga@x.test','Orig')
OID=row(OG,'Olga Other')['id']
T('a person of another event is not changed', '0 people updated' in bulk(GP,[OID],company='HACK') and row(OG,'Olga Other')['company']=='Orig', '')
before=row(GP,'Asha Air')['company']; bulk(GP,[GID['Asha Air']],c=intern,company='INTERN')
T('an intern cannot change guests', row(GP,'Asha Air')['company']==before, '')
T('the change is in the audit log', re.search(r'Changed \d+ guests? or hosts? together|Changed \d+ guests and hosts together',clean(sa.get('/admin/audit').text)) is not None, '')

# ---------------------------------------------------------------- 4. bulk edit on the Itinerary lists
def tbulk(view,ids,c=ad,**fields):
    path=f'{TP}?view={view}'
    f=[x for x in ad.forms(path) if x[0] and 'Boxes left on' in x[2]][0]
    k,fl,_=f; base={a:v for a,v in fl.items() if a!='ids'}; base.update(fields)
    files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in base.items()]+[('ids',(None,i)) for i in ids]
    return c.loc(c.s.post(B+TP,files=files,allow_redirects=False))
def bookings(view):
    t=page(ad,f'{TP}?view={view}'); out={}
    for x in ad.forms(f'{TP}?view={view}',text=t):
        if x[1].get('id') and 'provider' in x[1] and 'status' in x[1] and 'kind' in x[1]: out[x[1]['id']]=x[1]
    return out
tp=page(ad,TP+'?view=flight')
T('the Flight list has the bulk bar and tick boxes', 'id="bulk-travel"' in tp and len(re.findall(r'form="bulk-travel"',tp))>=3 and 'Edit many at once' in tp, '')
fl=bookings('flight'); ids=[i for i,b in fl.items() if b['reference'] in ('F-1','F-2')]; T('two flights found', len(ids)==2, fl)
T('nothing ticked is refused', 'Tick at least one entry' in tbulk('flight',[],status='changed'), '')
T('nothing chosen is refused', 'Choose what to change' in tbulk('flight',ids), '')
loc=tbulk('flight',ids,status='changed',provider='Bulk Air'); T('two entries updated', '2 entries updated' in loc, loc)
fl=bookings('flight')
T('both flights have the new status and provider', all(fl[i]['status']=='changed' and fl[i]['provider']=='Bulk Air' for i in ids), {i:(fl[i]['status'],fl[i]['provider']) for i in ids})
T('the flight that was not ticked is unchanged', [b for b in fl.values() if b['reference']=='F-9'][0]['status']=='cancelled' and [b for b in fl.values() if b['reference']=='F-9'][0]['provider']=='Indigo', '')
T('the other details of a ticked flight are kept', fl[ids[0]]['from_place']=='Delhi' and fl[ids[0]]['to_place']=='Jaipur', fl[ids[0]])
T('an invalid status is refused', 'Invalid status' in tbulk('flight',ids,status='bogus'), '')
T('Not booked is accepted', '1 entry updated' in tbulk('flight',[ids[0]],status='not_booked') and bookings('flight')[ids[0]]['status']=='not_booked', '')
# stays: occupancy
T('a stay for Asha and one for Bina', 'added' in trip(['hotel'],GID['Asha Air'],{'hotel__provider':'Grand','hotel__reference':'H-1','hotel__status':'booked','hotel__starts_at':f'{day(30)}T14:00','hotel__ends_at':f'{day(31)}T11:00'},'/travel?view=hotel') and 'added' in trip(['hotel'],GID['Bina Booking'],{'hotel__provider':'Grand','hotel__reference':'H-2','hotel__status':'booked','hotel__starts_at':f'{day(30)}T14:00','hotel__ends_at':f'{day(31)}T11:00'},'/travel?view=hotel'), '')
hb=bookings('hotel'); hids=list(hb)
T('the Stay list offers occupancy in the bulk bar', 'Occupancy (stays only)' in page(ad,TP+'?view=hotel'), '')
T('Double occupancy for both stays', '2 entries updated' in tbulk('hotel',hids,occupancy='Double') and all(b['occupancy']=='Double' for b in bookings('hotel').values()), '')
T('Not set clears it', '2 entries updated' in tbulk('hotel',hids,occupancy='clear') and all(b['occupancy']=='' for b in bookings('hotel').values()), '')
T('an invalid occupancy is refused', 'Invalid occupancy' in tbulk('hotel',hids,occupancy='Dormitory'), '')
# the All list: occupancy touches stays only
allb=[x for x in ad.forms(TP+'?view=all') if x[1].get('id') and 'kind' in x[1] and 'status' in x[1]]
T('the All list has the bulk bar too', 'id="bulk-travel"' in page(ad,TP+'?view=all') and len(allb)>=6, len(allb))
mixed=[x[1]['id'] for x in allb if x[1]['reference'] in ('F-1','H-1')]
T('occupancy for a flight and a stay: one entry changed (the stay)', '1 entry updated' in tbulk('all',mixed,occupancy='Triple') and bookings('hotel')[[i for i,b in bookings('hotel').items() if b['reference']=='H-1'][0]]['occupancy']=='Triple' and bookings('flight')[ids[0]].get('occupancy','')=='', '')
T('status on a mix of kinds changes all of them', '2 entries updated' in tbulk('all',mixed,status='delayed') and bookings('flight')[ids[0]]['status']=='delayed', '')
# the guest's own page shows the update
T('the Flight column on the Guests tab follows the change', 'Delayed' in page(ad,GP) or 'delayed' in page(ad,GP), '')
# another event's booking and permission
OT=f'/admin/events/{O}/travel'
T('a booking id of another event changes nothing', '0 entries updated' in tbulk('flight',['11111111-2222-3333-4444-555555555555'],status='booked'), '')
before=bookings('flight')[ids[1]]['provider']; tbulk('flight',[ids[1]],c=intern,provider='INTERN')
T('an intern cannot change bookings', bookings('flight')[ids[1]]['provider']==before, '')
T('the change is in the audit log', re.search(r'Changed \d+ itinerary entr(y|ies) together',clean(sa.get('/admin/audit').text)) is not None, '')
# the row Edit script (RowEdit.js) switches every field of a row off; the bulk tick boxes must not be caught by it
re_src=open(os.path.join(os.path.abspath('..'),'components','RowEdit.js')).read()
T('the Edit-row script leaves the bulk tick boxes alone', ":not(.bulk-pick)" in re_src, '')
print('passed',P,'failed',F)
