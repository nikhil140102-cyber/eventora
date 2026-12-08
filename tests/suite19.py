import sys, re, io; sys.path.insert(0,'.')
from lib import *
import openpyxl, datetime
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
sa=C(); sa.login('superadmin@eventora.test'); an=C(); ph=C(); ph.login('photographer@eventora.test')
E='/admin/events/demo-summit-2027'
# stalls module on
sp=sa.get(E+'/setup').text
if 'name="f_stalls"' in sp and not re.search(r'name="f_stalls"[^>]*checked',sp):
    f=[x for x in sa.forms(E+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
    sa.s.post(B+E+'/setup',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'f_stalls':'on'}.items()}},allow_redirects=False)

def imp(c, tab, kind, paste='', file=None, extra=None):
    f=c.find(E+'/'+tab,['kind','paste']) if c is sa else None
    if f is None:
        f=sa.find(E+'/'+tab,['kind','paste'])
    fields={k:v for k,v in f[1].items() if k not in ('file',)}
    fields.update(extra or {}); fields['paste']=paste
    files={f[0]:(None,'')}
    for k,v in fields.items(): files[k]=(None,str(v))
    if file: files['file']=file
    return c.s.post(B+E+'/'+tab,files=files,allow_redirects=False)

# ---- boxes and templates
for tab,title in (('registrations','Import registrations'),('guests','Import guests'),('hosts','Import hosts'),('stalls','Import stalls'),('itinerary','Import itinerary items')):
    T(f'{tab} tab has the import box', title in sa.get(E+'/'+tab).text.replace('<!-- -->',''), tab)
for kind,head in (('registrations','Full name,Email'),('guests','Full name,Email,Phone'),('hosts','Full name'),('stalls','Stall number,Exhibitor'),('itinerary','Type,Title,Starts')):
    r=sa.get(E+f'/import-template?kind={kind}')
    T(f'{kind} template downloads', r.status_code==200 and 'text/csv' in r.headers['content-type'] and head in r.text and 'attachment' in r.headers.get('content-disposition',''), r.status_code)
T('template needs a login', an.get(E+'/import-template?kind=guests').status_code in (401,403))
T('template unknown kind refused', sa.get(E+'/import-template?kind=nope').status_code==403)
T('photographer cannot download a template', ph.get(E+'/import-template?kind=guests').status_code==403)

# ---- registrations: pasted from Excel (tab separated)
tsv='Full Name\tEmail\tPhone\tCompany\tJob Title\tStatus\nImp One\timp.one@x.test\t+91 90000 00001\tAcme\tLead\tconfirmed\nImp Bad\tnot-an-email\t\t\t\t\nImp One Again\timp.one@x.test\t\t\t\t\nRohan Attendee\tattendee@eventora.test\t\t\t\t\nImp Pending\timp.pending@x.test\t\t\t\tpending\nImp Wrong\timp.wrong@x.test\t\t\t\tmaybe\n'
r=imp(sa,'registrations','registrations',paste=tsv); L=sa.loc(r)
T('registrations: 2 imported', '2 registrations imported' in L, L)
T('registrations: bad email, repeat, existing and bad status skipped', all(k in L for k in ('row 3','row 4','row 5','row 7')) and '4 skipped' in L, L)
T('registrations: no emails sent by default', 'No emails were sent' in L, L)
rg=sa.get(E+'/registrations?q=imp.').text.replace('<!-- -->','')
T('registrations: imported people are listed', 'imp.one@x.test' in rg and 'imp.pending@x.test' in rg and 'Acme' in rg, rg[:200])
T('registrations: pending status kept', re.search(r'imp\.pending@x\.test.*?pending',rg,re.S) is not None)
T('registrations: skipped rows were not added', 'imp.wrong@x.test' not in rg and 'not-an-email' not in rg)
# CSV file with semicolons and a BOM, headings in other words
csv='﻿Name;E-mail;Mobile;Organisation\r\nSemi Colon;semi@x.test;+91 91111 22222;Beta Co\r\n'
r=imp(sa,'registrations','registrations',file=('guests.csv',csv.encode('utf-8'),'text/csv')); L=sa.loc(r)
T('registrations: semicolon CSV with other headings', '1 registration imported' in L, L)
T('registrations: company read from "Organisation"', 'Beta Co' in sa.get(E+'/registrations?q=semi').text)

# ---- error cases
r=imp(sa,'registrations','registrations'); T('nothing given -> error', 'error=' in sa.s.get(B+'/x').url or 'Choose a file' in sa.loc(r), sa.loc(r))
r=imp(sa,'registrations','registrations',paste='Foo\tBar\n1\t2\n'); T('unknown headings -> error', 'first row must be the column names' in sa.loc(r), sa.loc(r))
r=imp(sa,'registrations','registrations',paste='Phone\tCompany\n1\t2\n'); T('missing needed column -> error', 'needs a "Full name" column' in sa.loc(r), sa.loc(r))
r=imp(sa,'registrations','registrations',paste='Full name\tEmail\n'); T('headings only -> error', 'no rows under the column names' in sa.loc(r), sa.loc(r))
r=imp(sa,'registrations','registrations',file=('old.xls',b'\xd0\xcf\x11\xe0junk','application/vnd.ms-excel')); T('old .xls refused kindly', 'older Excel file' in sa.loc(r), sa.loc(r))
r=imp(sa,'registrations','registrations',file=('x.xlsx',b'PK\x03\x04not really a zip','application/octet-stream')); T('broken xlsx -> kind error', 'could not be read' in sa.loc(r), sa.loc(r))

# ---- guests and hosts
g='name,email,company,designation,cab,status\nGia Guest,gia@x.test,Hooli,CEO,yes,confirmed\nNo Email Person,,Initech,CTO,no,\nGia Guest,gia@x.test,,,,\nBad Status,bs@x.test,,,,sleepy\n,noname@x.test,,,,\n'
r=imp(sa,'guests','guests',paste=g); L=sa.loc(r)
T('guests: 2 imported, 3 skipped', '2 guests imported' in L and '3 skipped' in L, L)
gp=sa.get(E+'/guests').text.replace('<!-- -->','')
T('guests: shown on Guests tab with cab ticked', 'gia@x.test' in gp and 'Hooli' in gp and re.search(r'value="gia@x\.test".*?checked',gp,re.S) is not None, '')
T('guests: not on Hosts tab', 'gia@x.test' not in sa.get(E+'/hosts').text)
r=imp(sa,'guests','guests',paste=g); L=sa.loc(r); T('guests: importing the same sheet again adds nothing new', '0 guests imported' in L and 'already on the list' in L, L)
h='Full name\tEmail\tCompany\nHal Host\thal@x.test\tEventora\nHal Host\thal@x.test\tEventora\n'
r=imp(sa,'hosts','hosts',paste=h); L=sa.loc(r)
T('hosts: 1 imported, repeat skipped', '1 host imported' in L and '1 skipped' in L, L)
T('hosts: on Hosts tab, not Guests tab', 'hal@x.test' in sa.get(E+'/hosts').text and 'hal@x.test' not in sa.get(E+'/guests').text)

# ---- stalls
st='Stall,Exhibitor,Contact,Phone,Email,Size,Hall,Status,Remarks\nZ-1,Zeta Pumps,Zed,+91 90000 11111,zed@x.test,3 x 3 m,Hall 9,Set-up done,Corner\nZ-2,,,,,,,,\nz-1,Dup Co,,,,,,,\n,,,,,,,,\nZ-3,Bad Mail,,,not mail,,,,\nZ-4,Odd Status,,,,,,weird,\n'
r=imp(sa,'stalls','stalls',paste=st); L=sa.loc(r)
T('stalls: 2 imported, bad rows skipped', '2 stalls imported' in L and '3 skipped' in L and 'already exists' in L, L)
sp_=sa.get(E+'/stalls').text.replace('<!-- -->','')
T('stalls: listed with status mapped to Set-up done', 'Zeta Pumps' in sp_ and 'Hall 9' in sp_ and re.search(r'value="setup_done" selected|<option value="setup_done" selected',sp_) is not None, '')
T('stalls: blank row and bad mail not added', 'Bad Mail' not in sp_ and 'Odd Status' not in sp_)

# ---- itinerary: CSV with day-first dates, person by email and by name
it='Type,Title,Starts,Ends,Location,Notes,For\nsession,Imported keynote,18/03/2027 10:45,18/03/2027 11:30,Main Hall,Bring slides,\nflight,Imported flight,17/03/2027 11:20 AM,17/03/2027 1:05 PM,Delhi,,gia@x.test\ntransfer,Imported transfer,2027-03-18 08:00,,Airport,,No Email Person\nhotel,Bad date,tomorrow,,,,\ncab,Bad type,18/03/2027 09:00,,,,\nsession,Nobody,18/03/2027 09:00,,,,ghost@x.test\nsession,Backwards,18/03/2027 12:00,18/03/2027 11:00,,,\nsession,Date only,18/03/2027,,,,\n'
r=imp(sa,'itinerary','itinerary',paste=it); L=sa.loc(r)
T('itinerary: 3 imported, 5 skipped', '3 itinerary items imported' in L and '5 skipped' in L, L)
T('itinerary: reasons given', all(k in L for k in ('not a date and time','is not one of','no guest or host','ends before it starts')), L)
ip=sa.get(E+'/itinerary').text.replace('<!-- -->','')
T('itinerary: items listed with the right times', 'Imported keynote' in ip and 'Imported flight' in ip and 'Imported transfer' in ip and '10:45' in ip, ip[:100])
T('itinerary: flight is for Gia, keynote for everyone', 'Gia Guest' in ip and 'Imported keynote' in ip)
r=imp(sa,'itinerary','itinerary',paste=it); L=sa.loc(r)
T('itinerary: re-import does not double up', '0 itinerary items imported' in L and 'already on the itinerary' in L, L)
n=ip.count('Imported keynote'); T('itinerary: keynote only once', sa.get(E+'/itinerary').text.count('Imported keynote')==n)
# month-first and ambiguous dates
r=imp(sa,'itinerary','itinerary',paste='Title,Starts\nMonth first,03/25/2027 14:00\nDay first,05/04/2027 14:00\n'); T('itinerary: 25/03 style read by what is possible', '2 itinerary items imported' in sa.loc(r), sa.loc(r))
ip=sa.get(E+'/itinerary').text.replace('<!-- -->','')
T('itinerary: 03/25 is 25 Mar and 05/04 is 5 Apr', re.search(r'Month first.*?25 Mar 2027',ip,re.S) is not None and re.search(r'Day first.*?5 Apr 2027',ip,re.S) is not None, '')

# ---- a real Excel file (.xlsx) with date cells and numbers for phones
wb=openpyxl.Workbook(); ws=wb.active
ws.append(['Title','Type','Starts','Ends','Location','For'])
ws.append(['Excel gala dinner','meal',datetime.datetime(2027,3,19,20,0),datetime.datetime(2027,3,19,22,30),'Garden Lawn','all'])
ws.append(['Excel breakfast','meal',datetime.datetime(2027,3,19,8,15),None,'Cafe',None])
bio=io.BytesIO(); wb.save(bio)
r=imp(sa,'itinerary','itinerary',file=('plan.xlsx',bio.getvalue(),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')); L=sa.loc(r)
T('xlsx itinerary: 2 imported', '2 itinerary items imported' in L, L)
ip=sa.get(E+'/itinerary').text.replace('<!-- -->','')
T('xlsx: date cells keep their time', re.search(r'Excel gala dinner.*?8:00 pm',ip,re.S|re.I) is not None and re.search(r'Excel breakfast.*?8:15 am',ip,re.S|re.I) is not None, ip[ip.find('Excel gala'):ip.find('Excel gala')+300])
wb=openpyxl.Workbook(); ws=wb.active
ws.append(['Full name','Email','Phone','Company'])
ws.append(['Xl Person','xl.person@x.test',919876543210,'Sheet & Co'])
bio=io.BytesIO(); wb.save(bio)
r=imp(sa,'registrations','registrations',file=('people.xlsx',bio.getvalue(),'application/octet-stream')); L=sa.loc(r)
T('xlsx registrations: imported', '1 registration imported' in L, L)
rg=sa.get(E+'/registrations?q=xl.person').text.replace('<!-- -->','')
T('xlsx: number phone and ampersand company intact', '919876543210' in rg and 'Sheet &amp; Co' in rg, rg[rg.find('xl.person')-200:rg.find('xl.person')+300])


# ---- a file with many extra columns: only the columns the list has are read
wide='Timestamp,First Name,Last Name,Email Address,Mobile No.,Company Name,How did you hear about us?,T-shirt size,Notes to organiser,Designation,Consent\n2026-12-01 10:00,Wide,Person,wide.person@x.test,+91 90000 55555,Wide Co,Instagram,XL,"Vegan, please",Head of Ops,Yes\n2026-12-01 10:05,Solo,Name,solo.name@x.test,,,LinkedIn,M,,,Yes\n'
r=imp(sa,'registrations','registrations',paste=wide); L=sa.loc(r)
T('wide sheet: 2 imported', '2 registrations imported' in L, L)
T('wide sheet: extra columns are named as ignored', 'Ignored 5 other columns' in L and 'Timestamp' in L and 'T-shirt size' in L, L)
rg=sa.get(E+'/registrations?q=wide.person').text.replace('<!-- -->','')
T('wide sheet: first and last name joined, needed columns kept', 'Wide Person' in rg and 'Wide Co' in rg and '+91 90000 55555' in rg, rg[rg.find('Wide')-50:rg.find('Wide')+300])
T('wide sheet: ignored columns did not leak in', 'Instagram' not in rg and 'Vegan' not in rg and 'XL' not in rg and 'LinkedIn' not in sa.get(E+'/registrations').text)
# the same on a real Excel file, columns in a different order
wb=openpyxl.Workbook(); ws=wb.active
ws.append(['S.No','Email ID','Source','Surname','Given name','Phone No','Remarks'])
ws.append([1,'xl.wide@x.test','Website','Singh','Kabir','90000 77777','VIP'])
bio=io.BytesIO(); wb.save(bio)
r=imp(sa,'registrations','registrations',file=('wide.xlsx',bio.getvalue(),'application/octet-stream')); L=sa.loc(r)
T('wide xlsx: imported with name parts in any order', '1 registration imported' in L and 'Ignored 3 other columns' in L, L)
rg=sa.get(E+'/registrations?q=xl.wide').text.replace('<!-- -->','')
T('wide xlsx: Kabir Singh with phone', 'Kabir Singh' in rg and '90000 77777' in rg and 'VIP' not in rg, rg[rg.find('xl.wide')-200:rg.find('xl.wide')+200])
# guests too
r=imp(sa,'guests','guests',paste='ID\tFirst name\tLast name\tOrganisation\tFavourite colour\n1\tGuest\tFirstLast\tFoo Ltd\tBlue\n'); L=sa.loc(r)
T('guests: name parts and ignored columns', '1 guest imported' in L and 'Ignored 2 other columns' in L, L)

# ---- permissions: a role without the permission cannot import
f=sa.find(E+'/guests',['kind','paste'])
files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'paste':'Full name\nPhoto Hacker\n'}.items()}}
r=ph.s.post(B+E+'/guests',files=files,allow_redirects=False)
T('photographer cannot import guests', r.status_code in (302,303,307,308,403) and 'Photo Hacker' not in sa.get(E+'/guests').text, r.status_code)
# unknown kind is refused
files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'kind':'users','paste':'Full name\nX\n'}.items()}}
r=sa.s.post(B+E+'/guests',files=files,allow_redirects=False); T('unknown import kind refused', 'Unknown import' in sa.loc(r), sa.loc(r))
# formula-looking cells stay plain text
r=imp(sa,'guests','guests',paste='Full name,Email\n"=HYPERLINK(""http://x"")",\n'); 
T('formula-looking text is stored as plain text', '=HYPERLINK' in sa.get(E+'/guests').text or 'HYPERLINK' in sa.get(E+'/guests').text)
print(f'PASSED {P} FAILED {F}')
