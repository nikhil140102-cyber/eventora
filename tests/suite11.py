import lib, re, requests, urllib.parse
from lib import C, B
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1; print('PASS',n)
    else: F+=1; print('FAIL',n,str(x)[:240])
loc=lambda r: urllib.parse.unquote_plus(r.headers.get('location',''))
ad=C(); ad.login('admin@eventora.test')
E='/admin/events/demo-summit-2027'
def tabs(c):
    h=c.get(E).text.replace('<!-- -->','')
    return re.findall(r'class="tab(?: act)?"[^>]*>([^<]+)<|href="/admin/events/demo-summit-2027/?([a-z]*)"',h)
nav=ad.get(E).text.replace('<!-- -->',''); nav=nav[nav.index('class="tabs"'):nav.index('</nav>')]
for lbl in ['Itinerary','Contacts','Polls','Feedback','Documents']:
    T(f'{lbl} tab shown when module on', f'>{lbl}<' in nav, lbl)
# turn modules off in Setup
sf=[x for x in ad.forms(E+'/setup') if any(k.startswith('f_') for k in x[1])][0]
k,f,_=sf
keep={a:v for a,v in f.items() if a not in ('f_itinerary','f_support','f_polls','f_feedback','f_documents','f_cab','f_flight','f_hotel','f_budget','f_meals')}
r=ad.s.post(B+E+'/setup',files={k:(None,''),**{a:(None,str(v)) for a,v in keep.items()}},allow_redirects=False); T('setup saved', r.status_code in (302,303), r.status_code)
nav=ad.get(E).text.replace('<!-- -->',''); nav=nav[nav.index('class="tabs"'):nav.index('</nav>')]
for lbl in ['Itinerary','Contacts','Polls','Feedback','Documents']:
    T(f'{lbl} tab hidden when module off', f'>{lbl}<' not in nav, lbl)
for lbl in ['Details','Setup','Plan','Registrations','Guests','Hosts','Email']:
    T(f'{lbl} tab always there', f'>{lbl}<' in nav, lbl)
for path,name in [('/itinerary','Itinerary'),('/contacts','Support contacts'),('/polls','Live polls'),('/feedback','Feedback'),('/documents','ID documents'),('/travel','Cab, Flight and Hotel'),('/hotel','Cab, Flight and Hotel'),('/cab','Cab list')]:
    r=ad.s.get(B+E+path,allow_redirects=False)
    T(f'{path} sends you to Setup with a message', r.status_code in (302,307) and '/setup' in loc(r) and 'switched off' in loc(r), (r.status_code, loc(r)))
T('Setup has Cab, Flight and Hotel toggles', all(f'name="f_{x}"' in ad.get(E+'/setup').text for x in ('cab','flight','hotel')) and 'name="f_travel"' not in ad.get(E+'/setup').text)
T('Setup explains the module switches', 'Modules for this event' in ad.get(E+'/setup').text and 'always there' in ad.get(E+'/setup').text.replace('<!-- -->',''))
# turn them back on
sf=[x for x in ad.forms(E+'/setup') if any(k.startswith('f_') for k in x[1])][0]
k,f,_=sf; on={**f,**{a:'on' for a in ('f_itinerary','f_support','f_polls','f_feedback','f_documents','f_cab','f_flight','f_hotel','f_budget','f_meals')}}
ad.s.post(B+E+'/setup',files={k:(None,''),**{a:(None,str(v)) for a,v in on.items()}},allow_redirects=False)
nav=ad.get(E).text.replace('<!-- -->',''); nav=nav[nav.index('class="tabs"'):nav.index('</nav>')]
T('tabs come back when switched on again', all(f'>{l}<' in nav for l in ['Itinerary','Contacts','Polls','Feedback','Documents']))
itm=ad.get(E+'/itinerary').text.replace('<!-- -->','')
T('Itinerary has the Cab, Flight, Stay menu', all(f'>{l}<' in itm for l in ('Schedule','Cab','Flight','Stay &amp; hotel')) and 'Cab list &amp; quotes' not in itm and 'class="subtabs"' in itm)
T('page works again', ad.s.get(B+E+'/polls',allow_redirects=False).status_code==200)
# ---- public home page before login
an=requests.Session()
r=an.get(B+'/',allow_redirects=False); h=r.text.replace('<!-- -->','')
T('home page opens without login (no redirect)', r.status_code==200, (r.status_code, r.headers.get('location')))
T('home shows event cards', 'Upcoming events' in h and 'Eventora Demo Summit 2027' in h and 'href="/e/demo-summit-2027"' in h and 'View details' in h)
T('only open events are listed (no drafts)', 'Sharma Wedding Celebration' not in h)
T('has a Log in link', 'href="/login"' in h)
d=an.get(B+'/e/demo-summit-2027').text.replace('<!-- -->','')
T('card opens the event page with its details', 'Eventora Demo Summit 2027' in d and 'Main Hall' in d)
T('draft event page is not public', an.get(B+'/e/sharma-wedding-celebration').status_code==404)
# signed-in people still go to their own home
T('signed-in admin goes to /admin', loc(ad.s.get(B+'/',allow_redirects=False))=='/admin')
print(f'PASSED {P} FAILED {F}')
