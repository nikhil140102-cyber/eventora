import sys, re, os, io, csv, zipfile, html; sys.path.insert(0,'.')
from lib import *
import openpyxl
# Patch 27: the Itinerary tab can be filtered (type, dates, who it is for, guest name) and downloaded as Excel or CSV to hand to a vendor.
# The page and the file use the same filter. Needs the dev server on port 3000 (run.sh starts it). Uses the web pages and forms only.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
def clean(t): return t.replace('<!-- -->','')
PW='Client@12345'

sa=C(); sa.login('superadmin@eventora.test')
# ---------------------------------------------------------------- 1. Two clients, an admin each, an event with a schedule
sa.post('/admin/clients',['name','contact_name'],{'name':'Export Alpha Co'}); sa.post('/admin/clients',['name','contact_name'],{'name':'Export Beta Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
AL,BE=ids['Export Alpha Co'],ids['Export Beta Co']
sa.post('/admin/clients/'+AL,['client_id','email','full_name'],{'full_name':'Alma Alpha','email':'x.alpha.admin@eventora.test','password':PW})
sa.post('/admin/clients/'+BE,['client_id','email','full_name'],{'full_name':'Beto Beta','email':'x.beta.admin@eventora.test','password':PW})
al=C(); al.login('x.alpha.admin@eventora.test',PW)
be=C(); be.login('x.beta.admin@eventora.test',PW)
def mk(c,title):
    r=c.post('/admin/events',['title','capacity'],{'title':title,'capacity':'40'}); return re.search(r'/admin/events/([a-z0-9-]+)',c.loc(r)).group(1)
SL=mk(al,'Vendor Summit'); SB=mk(be,'Beta Expo')
E='/admin/events/'+SL; EB='/admin/events/'+SB
EXP=E+'/itinerary-export'
for g in ('Alpha team','Beta team'):
    f=[x for x in al.forms(E+'/contacts') if set(x[1])=={'event_id','tab','name'}][0]
    al.s.post(B+E+'/contacts',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'name':g}.items()}},allow_redirects=False)
cp=clean(al.get(E+'/contacts').text)
GR={n:i for i,n in re.findall(r'name="id" value="([0-9a-f-]{36})"[^>]*>.*?name="name"[^>]*value="(Alpha team|Beta team)"',cp,re.S)}
if len(GR)<2: GR={}  # fall back to the forms
if not GR:
    for x in al.forms(E+'/contacts'):
        if x[1].get('name') in ('Alpha team','Beta team') and x[1].get('id'): GR[x[1]['name']]=x[1]['id']
T('two groups exist', len(GR)==2, GR)
for n,e in (('Ravi Kumar','ravi.k@example.test'),('Meera Shah','meera.s@example.test')):
    f=[x for x in al.forms(E+'/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    r=al.s.post(B+E+'/guests',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'full_name':n,'company':'GuestCo','email':e}.items()}},allow_redirects=False)
    T('guest added: '+n, 'Guest added' in al.loc(r), al.loc(r))
ip=clean(al.get(E+'/itinerary').text)
sel=re.search(r'<select[^>]*name="guest_id"[^>]*>(.*?)</select>',ip,re.S).group(1)
PPL={re.sub(r'\s*\(.*','',n).strip():i for i,n in re.findall(r'<option value="([0-9a-f-]{36})">([^<]+)</option>',sel)}
T('both guests can be picked for an item', 'Ravi Kumar' in PPL and 'Meera Shah' in PPL, PPL)
def add(**kw):
    d={'who':'all','starts_at':'','ends_at':'','location':'','notes':'','group_id':'','guest_id':''}; d.update(kw)
    return al.post(E+'/itinerary',['title','type','who'],d)
add(type='pickup',title='Airport pickup T2',starts_at='2026-12-12T09:30',ends_at='2026-12-12T10:30',location='Jaipur T2',notes='Meet at gate 4')
add(type='transfer',title='Transfer to hotel',starts_at='2026-12-12T11:00',who='group',group_id=GR['Alpha team'])
add(type='hotel',title='Hotel check-in',starts_at='2026-12-12T14:00',location='Grand Hotel')
add(type='meal',title='Welcome dinner',starts_at='2026-12-13T20:00',notes='=HYPERLINK("http://example.test","click")')
add(type='pickup',title='Pickup for Ravi',starts_at='2026-12-13T08:00',who='guest',guest_id=PPL['Ravi Kumar'],location='Pickup, "VIP" lounge')
add(type='transfer',title='Night drive',starts_at='2026-12-13T23:30',ends_at='2026-12-14T01:00')
add(type='session',title='Keynote',starts_at='2026-12-14T10:00',ends_at='2026-12-14T11:00')
add(type='other',title='Unscheduled errand')
add(type='flight',title='Early flight Meera',starts_at='2026-12-14T02:00',who='guest',guest_id=PPL['Meera Shah'])
ALL=['Airport pickup T2','Transfer to hotel','Hotel check-in','Welcome dinner','Pickup for Ravi','Night drive','Keynote','Unscheduled errand','Early flight Meera']
def shown(path):
    t=clean(al.get(path).text); body=t[t.find('<table'):t.find('</table>')+8] if '<table' in t else ''
    return [x for x in ALL if x in body], t
got,pg=shown(E+'/itinerary')
T('the nine items are listed', got==ALL, got)

# ---------------------------------------------------------------- 2. The filters on the page
T('the filter bar has types, dates, who and a name box', all(k in pg for k in ('name="type"','name="from"','name="to"','name="for"','name="q"')))
T('there are Excel and CSV buttons', 'Download Excel' in pg and 'Download CSV' in pg and 'format=xlsx' in pg and 'format=csv' in pg)
T('quick picks for a vendor are offered', all(k in pg for k in ('Cab vendor','Hotel','Caterer','Flights')))
T('no filter, no Clear button', 'Clear filters' not in pg and '9 items' in pg, re.findall(r'\d+ (?:of \d+ )?items?',pg)[:3])
g,t=shown(E+'/itinerary?type=pickup&type=transfer')
T('type filter: cab items only', g==['Airport pickup T2','Transfer to hotel','Pickup for Ravi','Night drive'], g)
T('type filter: the count and Clear button', '4 of 9 items' in t and 'Clear filters' in t)
box=lambda v: re.search(r'<input[^>]*value="%s"[^>]*>'%v,t).group(0)
T('type filter: the boxes stay ticked', 'checked' in box('pickup') and 'checked' in box('transfer') and 'checked' not in box('meal'), box('pickup'))
T('type filter: the download links carry it', 'type=pickup&amp;type=transfer&amp;format=xlsx' in t and 'type=pickup&amp;type=transfer&amp;format=csv' in t, re.findall(r'href="([^"]*itinerary-export[^"]*)"',t))
g,t=shown(E+'/itinerary?type=meal,hotel')
T('type filter also takes a comma list', g==['Hotel check-in','Welcome dinner'], g)
g,_=shown(E+'/itinerary?from=2026-12-13&to=2026-12-13')
T('one day: only that day, items with no time left out', sorted(g)==sorted(['Welcome dinner','Pickup for Ravi','Night drive']), g)
g,_=shown(E+'/itinerary?from=2026-12-14')
T('from a day: judged in the event\'s own time zone (2 AM IST on the 14th is in)', sorted(g)==sorted(['Keynote','Early flight Meera']), g)
g,_=shown(E+'/itinerary?to=2026-12-12')
T('until a day', sorted(g)==sorted(['Airport pickup T2','Transfer to hotel','Hotel check-in']), g)
g,_=shown(E+'/itinerary?from=2026-12-14&to=2026-12-13')
T('dates the wrong way round are swapped', sorted(g)==sorted(['Welcome dinner','Pickup for Ravi','Night drive','Keynote','Early flight Meera']), g)
g,_=shown(E+'/itinerary?for=everyone')
T('for everyone: only the whole-event items', sorted(g)==sorted(['Airport pickup T2','Hotel check-in','Welcome dinner','Night drive','Keynote','Unscheduled errand']), g)
g,_=shown(E+'/itinerary?for=guests')
T('for individuals: only guest and host items', sorted(g)==sorted(['Pickup for Ravi','Early flight Meera']), g)
g,t=shown(E+'/itinerary?for='+GR['Alpha team'])
T('for a group: that group only', g==['Transfer to hotel'], g)
T('the group appears in the For list', 'Group: Alpha team' in t and 'Group: Beta team' in t)
g,_=shown(E+'/itinerary?for='+GR['Beta team'])
T('a group with no items shows nothing', g==[], g)
g,_=shown(E+'/itinerary?q=Ravi')
T('name search still works', g==['Pickup for Ravi'], g)
g,t=shown(E+'/itinerary?q=Ravi&type=flight')
T('filters combine (and say so when nothing matches)', g==[] and 'match these filters' in t, g)
g,t=shown(E+'/itinerary?q=zzznobody')
T('a name alone with no match keeps the old message', g==[] and 'named "zzznobody"' in html.unescape(t), re.findall(r'No schedule items[^<]{0,60}',t))
g,t=shown(E+'/itinerary?type=bogus&from=nope&to=2026-02-30&for=xyz&q=')
T('rubbish in the address is ignored', g==ALL and 'Clear filters' not in t, g)
r=al.get(E+'/itinerary?type[]=x&type=%27%3B--&for=%00')
T('odd addresses never break the page', r.status_code==200, r.status_code)
g,t=shown(E+'/itinerary?type=pickup&type=transfer&q=Ravi&for=guests&from=2026-12-13&to=2026-12-13')
T('every filter at once', g==['Pickup for Ravi'], g)

# ---------------------------------------------------------------- 3. Who can download
T('not logged in: 401', C().get(EXP+'?format=csv').status_code==401)
T('another client\'s Admin is refused', be.get(EXP+'?format=csv').status_code==403)
T('and the other way round', al.get(EB+'/itinerary-export?format=csv').status_code==403)
T('a made-up event is refused', al.get('/admin/events/no-such-event-here/itinerary-export?format=csv').status_code==403)
T('an unknown format is a clear error, not a file', al.get(EXP+'?format=pdf').status_code==400)
at=C(); at.login('attendee@eventora.test'); T('a guest is refused', at.get(EXP+'?format=csv').status_code==403)
evid=re.search(r'name="event_id" value="([0-9a-f-]{36})"',al.get(E).text).group(1)
al.post('/admin/users',['full_name','email','role'],{'full_name':'Dee Desk','email':'x.desk@eventora.test','role':'reception','event_id':evid,'password':PW})
dd=C(); dd.login('x.desk@eventora.test',PW)
T('the registration desk (no itinerary permission) is refused', dd.get(EXP+'?format=csv').status_code in (401,403), dd.get(EXP+'?format=csv').status_code)
r=sa.post('/admin/clients/'+AL,['client_id','email','full_name'],{'full_name':'Em Second','email':'x.mgr@eventora.test','password':PW})
mg=C(); mg.login('x.mgr@eventora.test',PW)
T('a second Admin of the same client can download', mg.get(EXP+'?format=csv').status_code==200, (sa.loc(r),mg.get(EXP+'?format=csv').status_code))
T('but not another client\'s event', mg.get(EB+'/itinerary-export?format=csv').status_code==403)
al.post('/admin/users',['full_name','email','role'],{'full_name':'Ina Intern','email':'x.intern@eventora.test','role':'intern','event_id':evid,'password':PW})
it=C(); it.login('x.intern@eventora.test',PW)
T('an Intern (no itinerary permission) is refused', it.get(EXP+'?format=csv').status_code==403, it.get(EXP+'?format=csv').status_code)
al.post('/admin/users',['full_name','email','role'],{'full_name':'Pia Photo','email':'x.photo@eventora.test','role':'photographer','password':PW})
ph=C(); ph.login('x.photo@eventora.test',PW)
T('a Photographer is refused', ph.get(EXP+'?format=csv').status_code==403, ph.get(EXP+'?format=csv').status_code)
T('the Super Admin can download', sa.get(EXP+'?format=csv').status_code==200)
T('the page link on a locked tab: the desk cannot even open the tab', dd.get(E+'/itinerary').status_code in (302,303,307,308,401,403,404))

# ---------------------------------------------------------------- 4. The CSV file
r=al.get(EXP+'?format=csv&type=pickup&type=transfer')
T('csv: 200 and the right type', r.status_code==200 and r.headers.get('content-type','').startswith('text/csv'), (r.status_code,r.headers.get('content-type')))
T('csv: file name says what is in it', f'filename="{SL}-itinerary-pickup-transfer.csv"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
T('csv: never cached', 'no-store' in r.headers.get('cache-control',''))
raw=r.content; T('csv: starts with a byte-order mark for Excel', raw[:3]==b'\xef\xbb\xbf')
rows=list(csv.reader(io.StringIO(raw.decode('utf-8-sig'))))
T('csv: the header row', rows[0]==['No.','Date','Starts','Ends','Type','Title','Where','For','Notes'], rows[0])
T('csv: four items in time order', [x[5] for x in rows[1:]]==['Airport pickup T2','Transfer to hotel','Pickup for Ravi','Night drive'], [x[5] for x in rows[1:]])
byt={x[5]:x for x in rows[1:]}
a=byt['Airport pickup T2']
T('csv: date, start and end in the event time zone', a[1].startswith('Sat') and '12 Dec' in a[1] and '2026' in a[1] and a[2].upper()=='9:30 AM' and a[3].upper()=='10:30 AM', a)
T('csv: where, for and notes', a[6]=='Jaipur T2' and a[7]=='Everyone' and a[8]=='Meet at gate 4', a)
T('csv: a group item says which group', byt['Transfer to hotel'][7]=='Group: Alpha team', byt['Transfer to hotel'])
T('csv: a guest item says who', byt['Pickup for Ravi'][7]=='Ravi Kumar', byt['Pickup for Ravi'])
T('csv: a comma and quotes in a cell survive', byt['Pickup for Ravi'][6]=='Pickup, "VIP" lounge', byt['Pickup for Ravi'][6])
T('csv: an end on another day shows its date', '14 Dec' in byt['Night drive'][3] and '1:00 AM' in byt['Night drive'][3].upper(), byt['Night drive'])
T('csv: the numbering restarts at 1', [x[0] for x in rows[1:]]==['1','2','3','4'], [x[0] for x in rows[1:]])
r=al.get(EXP+'?format=csv&type=meal'); rows=list(csv.reader(io.StringIO(r.content.decode('utf-8-sig'))))
T('csv: a formula typed into a note is defused', rows[1][8].startswith("'=") , rows[1][8])
r=al.get(EXP+'?format=csv'); rows=list(csv.reader(io.StringIO(r.content.decode('utf-8-sig'))))
T('csv: with no filter, everything, and the file name has no filter words', len(rows)==10 and f'filename="{SL}-itinerary.csv"' in r.headers.get('content-disposition',''), (len(rows),r.headers.get('content-disposition')))
T('csv: an item with no time has empty time cells', [x for x in rows if x[5]=='Unscheduled errand'][0][1:4]==['','',''])
r=al.get(EXP+'?format=csv&from=2026-12-13&to=2026-12-14&for=guests&q=Ravi')
T('csv: a combined filter gives the same as the page', [x[5] for x in list(csv.reader(io.StringIO(r.content.decode('utf-8-sig'))))[1:]]==['Pickup for Ravi'] and f'{SL}-itinerary-2026-12-13-to-2026-12-14-individuals-ravi.csv' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
r=al.get(EXP+'?format=csv&type=flight&for='+GR['Beta team'])
T('csv: nothing matches gives just the header', len(list(csv.reader(io.StringIO(r.content.decode('utf-8-sig')))))==1)

# ---------------------------------------------------------------- 5. The Excel file
r=al.get(EXP+'?format=xlsx&type=pickup&type=transfer&from=2026-12-12&to=2026-12-13')
T('xlsx: 200 and the Excel type', r.status_code==200 and 'spreadsheetml.sheet' in r.headers.get('content-type',''), (r.status_code,r.headers.get('content-type')))
T('xlsx: file name says what is in it', f'filename="{SL}-itinerary-pickup-transfer-2026-12-12-to-2026-12-13.xlsx"' in r.headers.get('content-disposition',''), r.headers.get('content-disposition'))
T('xlsx: it is a real zip', r.content[:2]==b'PK' and zipfile.is_zipfile(io.BytesIO(r.content)))
wb=openpyxl.load_workbook(io.BytesIO(r.content)); ws=wb['Schedule']
T('xlsx: the sheet is called Schedule, like the tab', wb.sheetnames==['Schedule'], wb.sheetnames)
T('xlsx: the event title is at the top', ws['A1'].value=='Vendor Summit', ws['A1'].value)
T('xlsx: the filter is written under it', 'Types: pickup, transfer' in (ws['A2'].value or '') and 'Dates: 2026-12-12 to 2026-12-13' in (ws['A2'].value or ''), ws['A2'].value)
T('xlsx: item count and time zone line', '4 items' in (ws['A3'].value or '') and 'Asia/Kolkata' in (ws['A3'].value or ''), ws['A3'].value)
T('xlsx: the header is on row 5', [c.value for c in ws[5]]==['No.','Date','Starts','Ends','Type','Title','Where','For','Notes'], [c.value for c in ws[5]])
T('xlsx: header is bold, the top rows are frozen, filter buttons on', ws[5][0].font.bold and ws.freeze_panes=='A6' and ws.auto_filter.ref and ws.auto_filter.ref.startswith('A5'), (ws.freeze_panes,ws.auto_filter.ref))
titles=[ws.cell(row=i,column=6).value for i in range(6,ws.max_row+1)]
T('xlsx: the four cab items on the two days, in time order', titles==['Airport pickup T2','Transfer to hotel','Pickup for Ravi','Night drive'], titles)
T('xlsx: the same cells as the CSV', ws.cell(row=6,column=2).value and '12 Dec' in ws.cell(row=6,column=2).value and ws.cell(row=6,column=3).value.upper()=='9:30 AM' and ws.cell(row=6,column=7).value=='Jaipur T2', [c.value for c in ws[6]])
T('xlsx: wide enough to read, long text wraps', ws.column_dimensions['F'].width>=30 and ws.cell(row=6,column=9).alignment.wrap_text)
r=al.get(EXP+'?format=xlsx&type=meal'); w2=openpyxl.load_workbook(io.BytesIO(r.content))['Schedule']
T('xlsx: a formula in a note stays text, never a formula', w2.cell(row=6,column=9).data_type=='s' and w2.cell(row=6,column=9).value.startswith('=HYPERLINK'), (w2.cell(row=6,column=9).data_type,w2.cell(row=6,column=9).value))
r=al.get(EXP); T('xlsx is the default format', r.status_code==200 and r.content[:2]==b'PK' and r.headers.get('content-disposition','').endswith('.xlsx"'), r.headers.get('content-disposition'))
r=al.get(EXP+'?format=xlsx&type=flight&for='+GR['Beta team']); w3=openpyxl.load_workbook(io.BytesIO(r.content))['Schedule']
T('xlsx: nothing matches gives a file with the header and "0 items"', '0 items' in (w3['A3'].value or '') and w3.max_row==5, (w3['A3'].value,w3.max_row))

# ---------------------------------------------------------------- 6. The audit log and the dashboard
au=clean(sa.get('/admin/audit?area=events').text)+clean(sa.get('/admin/audit').text)
T('the log records an Excel download with its item count', re.search(r'Downloaded the itinerary of Vendor Summit as an Excel file \(\d+ items?\)',au) is not None, re.findall(r'Downloaded the itinerary[^<]{0,80}',au)[:2])
T('the log records a CSV download', 'Downloaded the itinerary of Vendor Summit as a CSV file' in au)
T('the log says what was filtered', 'Types: pickup, transfer' in au, '')
T('the Beta admin\'s refused attempt left no entry for the Beta event', 'Beta Expo' not in ''.join(re.findall(r'Downloaded the itinerary[^<]{0,80}',au)))

# ---------------------------------------------------------------- 7. Other tabs still fine
T('the old Import box is still under the schedule', 'name="file"' in clean(al.get(E+'/itinerary').text) or 'Import' in clean(al.get(E+'/itinerary').text))
T('adding an item still works from the filtered page', al.get(E+'/itinerary?type=meal').status_code==200)
print('PASSED',P,'FAILED',F)
