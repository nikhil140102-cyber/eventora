import sys, re; sys.path.insert(0,'.')
from lib import *
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:240])
ad=C(); ad.login('admin@eventora.test'); at=C(); at.login('attendee@eventora.test')
E='/admin/events/demo-summit-2027'
def nav(html,cls):
    m=re.search(r'<nav class="%s"[^>]*>(.*?)</nav>'%cls,html,re.S); return m.group(1) if m else ''
# make sure meals is on for the demo event (setup form posts the ticked modules)
sp=ad.get(E+'/setup').text
if 'name="f_meals"' in sp and not re.search(r'name="f_meals"[^>]*checked',sp):
    f=[x for x in ad.forms(E+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
    ad.s.post(B+E+'/setup',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'f_meals':'on'}.items()}},allow_redirects=False)
pg=ad.get(E+'/itinerary').text.replace('<!-- -->','')
tabs=nav(pg,'tabs'); sub=nav(pg,'subtabs')
T('no separate Meals tab in the main tab bar', 'Meals' not in tabs and '/meals"' not in tabs, tabs[-300:])
T('Meals is in the Itinerary sub-menu', 'Meals' in sub and '/meals' in sub, sub)
m=ad.get(E+'/meals'); mt=m.text.replace('<!-- -->','')
T('Meals page still opens', m.status_code==200 and 'Meals planned' in mt, m.status_code)
T('Meals page sits under the Itinerary tab', 'Meals' in nav(mt,'subtabs') and 'tab act' in nav(mt,'tabs') and re.search(r'class="tab act"[^>]*>Itinerary',mt) is not None)
# itinerary search by guest / host name
_it=ad.get(E+'/itinerary').text.replace('<!-- -->','')
_sel=re.search(r'<select[^>]*name="guest_id"[^>]*>(.*?)</select>',_it,re.S).group(1)
ppl=re.findall(r'<option value="([0-9a-f-]{36})">([^<]+)</option>',_sel)
T('guests available to pick', len(ppl)>=2, len(ppl))
(g1,n1),(g2,n2)=ppl[0],ppl[1]
for gid,title in ((g1,'Pickup for first'),(g2,'Pickup for second')):
    ad.post(E+'/itinerary',['title','who','guest_id'],{'type':'pickup','title':title,'who':'guest','guest_id':gid})
first=n1.split(' (')[0].split(' · ')[0].strip().split(' ')[0]
r=ad.get(E+'/itinerary?q='+first).text.replace('<!-- -->','')
T('search box is on the itinerary tab', 'name="q"' in r and 'Search by guest or host name' in r)
T('search finds that person\'s item', 'Pickup for first' in r, first)
second=n2.split(' (')[0].strip().split(' ')[0]
if second.lower()!=first.lower() and second.lower() not in n1.lower():
    T('search hides other people\'s items', 'Pickup for second' not in r)
r=ad.get(E+'/itinerary?q=zzzznobody').text.replace('<!-- -->','')
T('no match says so and offers Clear', 'named' in r and 'Clear' in r and 'Pickup for first' not in r)
r=ad.get(E+'/itinerary?q=').text.replace('<!-- -->','')
T('empty search shows everything', 'Pickup for first' in r and 'Pickup for second' in r)
# registrations: no Group column
rg=ad.get(E+'/registrations').text
T('registrations tab has no Group column', '<th>Group</th>' not in rg and 'name="group_id"' not in rg)
# documents: two slots
dt=ad.get(E+'/documents').text.replace('<!-- -->','')
T('documents: Document 1 identity + Document 2 address columns', all(x in dt for x in ('Document 1','Identity verification','Document 2','Address verification')))
ups=[x for x in ad.forms(E+'/documents') if x[1].get('guest_id') and x[1].get('doc_type')]
gid=ups[0][1]['guest_id']
mine=[x for x in ups if x[1]['guest_id']==gid]
T('two upload forms for one person', sorted(x[1]['doc_type'] for x in mine)==['address_proof','identity_proof'], [x[1].get('doc_type') for x in mine])
png=b'\x89PNG\r\n\x1a\n'+b'\x00'*64
def up(form,name,kind):
    fl={form[0]:(None,''),**{a:(None,str(v)) for a,v in form[1].items() if a!='file'},'kind':(None,kind),'consent':(None,'on'),'file':(name,png,'image/png')}
    return ad.s.post(B+E+'/documents',files=fl,allow_redirects=False)
idf=[x for x in mine if x[1]['doc_type']=='identity_proof'][0]; adf=[x for x in mine if x[1]['doc_type']=='address_proof'][0]
r=up(idf,'myid.png','Passport'); T('Document 1 uploads', 'Document 1 (Identity verification) uploaded' in ad.loc(r), ad.loc(r))
r=up(adf,'myaddr.png','Utility bill'); T('Document 2 uploads', 'Document 2 (Address verification) uploaded' in ad.loc(r), ad.loc(r))
dt=ad.get(E+'/documents').text.replace('<!-- -->','')
T('both documents are listed with their kind', 'Passport' in dt and 'Utility bill' in dt and len(re.findall(r'href="/documents/[0-9a-f-]{36}"',dt))>=2)
r=up(idf,'bad.png','Not a kind'); 
T('unknown kind is stored blank, not rejected', 'uploaded' in ad.loc(r), ad.loc(r))
bad=ad.s.post(B+E+'/documents',files={idf[0]:(None,''),**{a:(None,str(v)) for a,v in idf[1].items() if a!='file'},'doc_type':(None,'pan'),'consent':(None,'on'),'file':('x.png',png,'image/png')},allow_redirects=False)
T('old single types are refused for new uploads', 'choose which document' in ad.loc(bad).lower(), ad.loc(bad))
# guest portal: two slots
pt=at.get('/portal/demo-summit-2027/documents').text.replace('<!-- -->','')
if 'Document 1' in pt:
    T('portal shows both document slots', 'Identity verification' in pt and 'Document 2' in pt and 'Address verification' in pt)
    pf=[x for x in at.forms('/portal/demo-summit-2027/documents') if x[1].get('doc_type')=='address_proof']
    T('portal has an upload form for Document 2', bool(pf))
    if pf:
        fl={pf[0][0]:(None,''),**{a:(None,str(v)) for a,v in pf[0][1].items() if a!='file'},'kind':(None,'Bank statement'),'consent':(None,'on'),'file':('bank.png',png,'image/png')}
        r=at.s.post(B+'/portal/demo-summit-2027/documents',files=fl,allow_redirects=False)
        T('guest uploads Document 2', 'Document 2' in at.loc(r) and 'uploaded' in at.loc(r), at.loc(r))
        t2=at.get('/portal/demo-summit-2027/documents').text
        T('portal shows the uploaded address document', 'bank.png' in t2 and 'Bank statement' in t2)
else:
    T('portal documents card present for this guest', False, 'attendee has no documents card (not confirmed or module off)')

# Add an entry dialog on the Cab page: Meals is offered, the Cab list button is hidden, Capacity is wide
tv=ad.get(E+'/travel?view=cab').text.replace('<!-- -->','')
T('cab page has no Cab list & vendor quotes button', 'Cab list &amp; vendor quotes' not in tv and 'Cab list & vendor quotes' not in tv)
T('Add an entry dialog offers Meals', 'value="meals"' in tv and 'Tick one or more' in tv)
tf=[x for x in ad.forms(E+'/travel?view=cab') if 'event_id' in x[1] and 'cab__status' in x[1]]
T('dialog form found', bool(tf))
if tf:
    k,fl,_=tf[0]
    def post_trip(kinds, extra):
        parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]+[('kinds',(None,x)) for x in kinds]+[(a,(None,str(v))) for a,v in extra.items()]
        return ad.s.post(B+E+'/travel',files=parts,allow_redirects=False)
    # a meal is for Everyone or for one guest or host, so the dialog asks who (patch 13)
    T('the dialog always asks for a guest picker, Meals too', re.search(r'<select id="trip-guest"[^>]*required',tv) is not None, '')
    r=post_trip(['meals'],{'meals__day_no':'2','meals__meal':'Dinner','meals__place':'Roof deck','meals__menu':'Tasting menu QA','meals__expected':'40'})
    T('Meals alone without saying who it is for is refused', 'Choose the guest or host this meal is for' in ad.loc(r), ad.loc(r))
    r=post_trip(['meals'],{'guest_id':'all','meals__day_no':'2','meals__meal':'Dinner','meals__place':'Roof deck','meals__menu':'Tasting menu QA','meals__expected':'40'})
    T('Meals for Everyone saves', 'Meal added' in ad.loc(r) and '/meals' in ad.loc(r), ad.loc(r))
    mt=ad.get(E+'/meals').text
    T('the meal shows on the Meals page', 'Tasting menu QA' in mt and 'Roof deck' in mt)
    r=post_trip(['cab'],{'cab__provider':'X Cabs'}); T('a cab still needs a guest', 'Choose a guest' in ad.loc(r), ad.loc(r))
    r=post_trip(['cab'],{'guest_id':'all','cab__provider':'X Cabs'}); T('Everyone is only for meals, not for a cab', 'Everyone is only for meals' in ad.loc(r), ad.loc(r))
    gid=re.search(r'name="guest_id"',tv) and re.findall(r'<option value="([0-9a-f-]{36})"',tv)[0]
    r=post_trip(['cab','meals'],{'guest_id':gid,'cab__provider':'Y Cabs','cab__status':'booked','meals__meal':'Lunch','meals__menu':'Combo QA'})
    T('Cab and Meals together save both', 'Cab, meal added' in ad.loc(r), ad.loc(r))
    T('combo meal is on the Meals page', 'Combo QA' in ad.get(E+'/meals').text)
dd=ad.get(E).text
T('capacity field is on the details form', 'id="capacity"' in dd)
print(f'PASSED {P} FAILED {F}')
