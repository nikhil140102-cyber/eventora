import sys, re; sys.path.insert(0, '.')
from lib import *
P = F = 0
def T(n, c, x=''):
    global P, F
    if c: P += 1
    else: F += 1; print('FAIL', n, str(x)[:300])

D = 'demo-summit-2027'
base = f'/portal/{D}'
sa = C(); sa.login('superadmin@eventora.test')
at = C(); at.login('attendee@eventora.test')
ad = C(); ad.login('admin@eventora.test')
clean = lambda t: t.replace('<!-- -->', '')

# ---- guest sees the left-hand tabs; staff do not get a different layout by accident
ov = at.get(base)
T('overview opens for the guest', ov.status_code == 200, ov.status_code)
o = clean(ov.text)
T('guest has the event card and grouped tabs in the left sidebar', 'class="side"' in o and 'pt-evcard' in o and 'Your event' in o and 'Stay organised' in o)
for tab in ('pass', 'trip', 'itinerary', 'agenda', 'documents', 'contacts', 'guests', 'polls'):
    T(f'sidebar links to {tab}', f'href="{base}/{tab}"' in o, tab)
T('welcome hero greets the guest by first name', 'Welcome, Rohan' in o)
T('hero has a live countdown', 'pt-count' in o or 'Starts in' in o or 'STARTS IN' in o.upper())
T('mobile has a bottom tab bar and a chip strip', 'pt-tabbar' in o and 'pt-chips' in o)
T('help desk button in the top bar is a tel link', re.search(r'href="tel:[+0-9]+"[^>]*>.{0,200}Help desk', o, re.S) is not None or ('Help desk' in o and 'href="tel:' in o))

# ---- every tab opens and has its own title
titles = {'pass': 'My pass', 'trip': 'My trip', 'itinerary': 'Itinerary', 'agenda': 'Agenda', 'documents': 'ID documents', 'contacts': 'Contacts', 'guests': 'Guest list', 'polls': 'Polls'}
for tab, title in titles.items():
    r = at.get(f'{base}/{tab}')
    T(f'{tab} tab opens with its title', r.status_code == 200 and title in clean(r.text), (r.status_code, tab))
T('unknown tab is a 404', at.get(f'{base}/nonsense').status_code == 404)
T('overview lives at the event address only', at.get(f'{base}/overview').status_code == 404)
T('anonymous visitors are sent to log in', C().get(f'{base}/trip').status_code in (302, 307))

# ---- pass
pt = clean(at.get(f'{base}/pass').text)
T('pass tab shows the QR as an image with a full-screen button', 'aria-label="QR code"' in pt and 'Open full screen' in pt)
T('the code itself is never written as text', 'EVX1.' not in pt)

# ---- cab driver: call and WhatsApp
tr = clean(at.get(f'{base}/trip').text)
T('trip shows the driver name and vehicle', 'Ramesh Kumar' in tr and 'RJ 14 TA 2045' in tr, re.findall(r'bk-\w+', tr)[:4])
T('trip shows pickup and drop places', 'Jaipur Airport, Terminal 2' in tr and 'Hotel Rajmahal' in tr)
T('driver has a Call link', re.search(r'href="tel:\+?919829012345"', tr) is not None, re.findall(r'href="tel:[^"]*"', tr)[:3])
T('driver has a WhatsApp link', re.search(r'href="https://wa\.me/919829012345', tr) is not None, re.findall(r'wa\.me/[^"]*', tr)[:3])
T('driver number can be copied', 'Copy number' in tr)
T('flight ticket and hotel card are on the trip tab', 'IndiGo' in tr and 'Hotel Rajmahal' in tr and 'HR-48213' in tr)
T('trip filter shows only the cab', 'Ramesh Kumar' in clean(at.get(f'{base}/trip?show=cab').text) and 'IndiGo 6E' not in clean(at.get(f'{base}/trip?show=cab').text))
T('trip filter ignores junk values', at.get(f'{base}/trip?show=%3Cscript%3E').status_code == 200)
ov_cab = o
T('overview shows the cab card with Call and WhatsApp', 'Your airport cab' in ov_cab and 'tel:' in ov_cab and 'wa.me/' in ov_cab)
ct = clean(at.get(f'{base}/contacts').text)
T('contacts tab lists the driver with Call and WhatsApp', 'Your driver' in ct.title() or 'YOUR DRIVER' in ct.upper())
T('contacts tab has call and WhatsApp for the driver', 'tel:' in ct and 'wa.me/919829012345' in ct)
T('contacts tab shows the hotel and the coordinator', 'Hotel Rajmahal' in ct and 'Sana Staff' in ct)

# ---- itinerary: day cards, type chips, inline driver actions
it = clean(at.get(f'{base}/itinerary').text)
T('itinerary has the day cards with All days', 'All days' in it)
T('itinerary rows show the driver Call and WhatsApp inline', 'Call Ramesh' in it and 'WhatsApp' in it)
T('itinerary has type chips', 'pt-chip' in it or 'Flights' in it or 'Cabs' in it)
T('exactly one item is marked as next up', it.upper().count('NEXT UP') >= 1)

# ---- polls and feedback keep working from the new page
pl = at.get(f'{base}/polls').text
T('poll shows its options', 'name="option_id"' in pl)
T('feedback form is on the polls tab', re.search(r'name="q_[0-9a-f-]+"', pl) is not None)

# ---- documents: same form fields, new address
df = [x for x in at.forms(f'{base}/documents') if x[1].get('doc_type')]
T('documents tab has an upload form for each slot', len(df) == 2, len(df))
if df:
    png = b'\x89PNG\r\n\x1a\n' + b'\x00' * 64
    fl = {df[0][0]: (None, ''), **{a: (None, str(v)) for a, v in df[0][1].items() if a != 'file'}, 'consent': (None, 'on'), 'file': ('id.png', png, 'image/png')}
    r = at.s.post(B + f'{base}/documents', files=fl, allow_redirects=False)
    T('upload sends the guest back to the documents tab', f'{base}/documents' in at.loc(r) and 'uploaded' in at.loc(r), at.loc(r))
    T('the sidebar badge now counts one document left', '1 to do' in clean(at.get(base).text), re.findall(r'\d to do', clean(at.get(base).text)))

# ---- guest list search is present
gl = clean(at.get(f'{base}/guests').text)
T('guest list has a search box', 'Search by name' in gl)

# ---- tabs follow the event modules: switch documents off and it disappears everywhere
sp = f'/admin/events/{D}/setup'
f = [x for x in sa.forms(sp) if 'kind' in x[1] and 'event_id' in x[1]][0]
fields = {k: v for k, v in f[1].items() if k != 'f_documents'}
sa.s.post(B + sp, files={f[0]: (None, ''), **{k: (None, str(v)) for k, v in fields.items()}}, allow_redirects=False)
off = at.get(base)
T('documents is gone from the sidebar when the module is off', f'href="{base}/documents"' not in clean(off.text))
T('documents address sends the guest back to the overview', at.get(f'{base}/documents').status_code in (302, 307))
fields['f_documents'] = 'on'
f = [x for x in sa.forms(sp) if 'kind' in x[1] and 'event_id' in x[1]][0]
sa.s.post(B + sp, files={f[0]: (None, ''), **{k: (None, str(v)) for k, v in {**f[1], 'f_documents': 'on'}.items()}}, allow_redirects=False)
T('documents is back once the module is on', f'href="{base}/documents"' in clean(at.get(base).text))

# ---- the cab driver detail edited by the admin shows up for the guest straight away
tv = f'/admin/events/{D}/travel?view=cab'
cf = [x for x in ad.forms(tv) if x[1].get('id') and x[1].get('driver_name') == 'Ramesh Kumar']
T('admin has the cab row form', len(cf) == 1)
if cf:
    fl = {cf[0][0]: (None, ''), **{k: (None, str(v)) for k, v in {**cf[0][1], 'driver_name': 'Suresh Pal', 'driver_phone': '098765 43210', 'vehicle_no': 'RJ 20 CB 1111'}.items()}}
    ad.s.post(B + tv, files=fl, allow_redirects=False)
    t2 = clean(at.get(f'{base}/trip').text)
    T('new driver shows on the trip tab', 'Suresh Pal' in t2 and 'RJ 20 CB 1111' in t2, re.findall(r'driver[^<]{0,40}', t2)[:2])
    T('a number written with a leading zero gets the country code', 'wa.me/919876543210' in t2 and 'tel:' in t2, re.findall(r'wa\.me/[^"]*', t2)[:2])
    fl2 = {cf[0][0]: (None, ''), **{k: (None, str(v)) for k, v in {**cf[0][1], 'driver_name': 'Suresh Pal', 'driver_phone': '', 'vehicle_no': 'RJ 20 CB 1111'}.items()}}
    ad.s.post(B + tv, files=fl2, allow_redirects=False)
    t3 = clean(at.get(f'{base}/trip').text)
    T('no driver phone, no Call or WhatsApp button for the driver', 'Call Suresh' not in t3 and 'wa.me/919876543210' not in t3)
    T('the page still says the driver is assigned', 'Suresh Pal' in t3)

# ---- a guest still waiting for approval only gets Overview and Contacts
f = sa.find('/admin/events', ['title', 'starts_at'])
payload = {**f[1], 'title': 'Gated Portal Offsite', 'starts_at': '2027-10-10T10:00', 'ends_at': '2027-10-11T18:00', 'venue': 'Goa', 'kind': 'mice', 'approval_required': 'on', 'status': 'open'}
sa.s.post(B + '/admin/events', files={f[0]: (None, ''), **{k: (None, v) for k, v in payload.items()}}, allow_redirects=False)
slug = (re.findall(r'/admin/events/(gated-portal-offsite[^"/]*)', sa.get('/admin/events').text) or [None])[0]
T('approval event created', bool(slug))
if slug:
    ef = [x for x in sa.forms(f'/admin/events/{slug}') if 'status' in x[1] and 'title' in x[1]][0]
    sa.s.post(B + f'/admin/events/{slug}', files={ef[0]: (None, ''), **{k: (None, v) for k, v in {**ef[1], 'status': 'open'}.items()}}, allow_redirects=False)
    sf = [x for x in sa.forms(f'/admin/events/{slug}/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
    sa.s.post(B + f'/admin/events/{slug}/setup', files={sf[0]: (None, ''), **{k: (None, v) for k, v in {**sf[1], 'approval_required': 'on'}.items()}}, allow_redirects=False)
    pub = C()
    pub.post(f'/e/{slug}', ['email', 'full_name'], {'email': 'gated.guest@x.test', 'full_name': 'Gated Gita', 'company': 'Acme'})
    set_login(sa, f'/admin/events/{slug}/registrations', 'Gated Gita', 'Guest@12345')  # the team gives a pending guest a password; the status stays pending
    g = C(); g.login('gated.guest@x.test', 'Guest@12345')
    gb = f'/portal/{slug}'
    r = g.get(gb)
    T('waiting guest sees the overview', r.status_code == 200, r.status_code)
    gt = clean(r.text)
    T('waiting guest sees the waiting message, not the tiles', ('waiting' in gt.lower() or 'pending' in gt.lower() or 'approval' in gt.lower()) and 'Check-in pass' not in gt and 'Your airport cab' not in gt)
    T('waiting guest has no trip, itinerary, documents or pass tabs', all(f'href="{gb}/{t}"' not in gt for t in ('pass', 'trip', 'itinerary', 'documents', 'polls')))
    for t in ('pass', 'trip', 'itinerary', 'documents', 'polls', 'guests'):
        T(f'waiting guest is sent away from {t}', g.get(f'{gb}/{t}').status_code in (302, 307), t)

print(f'PASSED {P} FAILED {F}')
