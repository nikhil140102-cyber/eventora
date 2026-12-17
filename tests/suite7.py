import lib, re, json
from lib import C, B
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1; print('PASS',n)
    else: F+=1; print('FAIL',n,str(x)[:200])
def post(c, path, form, data, files=None):
    f=form
    payload={**f[1],**data}
    if path=='/admin/events' and 'modules_sent' in payload: payload=lib.create_event_fields(payload,data)
    fl={f[0]:(None,'')}; fl.update({k:(None,str(v)) for k,v in payload.items()})
    return c.s.post(B+path,files=fl,allow_redirects=False)
loc=lambda r: lib.urllib.parse.unquote_plus(r.headers.get('location',''))

ad=C(); ad.login('admin@eventora.test'); st=C(); st.login('intern@eventora.test')
pg=ad.get('/admin/events').text
T('web address field is gone', 'name="slug"' not in pg and 'Web address' not in pg)
T('format select with 3 options', all(x in pg for x in ['Offline (in person)','Online','Hybrid (in person and online)']))
T('type label reworded', 'Type of event' in pg and 'Kind of event' not in pg)
T('capacity wording', 'Capacity (seats)' in pg)
T('template picker is gone', 'name="template_id"' not in pg and 'Start from' not in pg)

def mk(title, **d):
    f=ad.find('/admin/events',['title','starts_at'])
    base={'title':title,'starts_at':'2027-10-10T10:00','ends_at':'2027-10-10T18:00','kind':'mice'}
    return post(ad,'/admin/events',f,{**base,**d})

# format: offline needs nothing, online/hybrid take a link
r=mk('Alpha Meet', format='offline', venue='Taj Hotel, Agra', online_url='https://x.example.com/should-be-dropped')
T('offline event created', '/admin/events/alpha-meet/setup' in loc(r), loc(r))
d=ad.get('/admin/events/alpha-meet').text
T('offline: venue kept, no link', 'Taj Hotel, Agra' in d and 'should-be-dropped' not in d)
sub=ad.get('/admin/events/alpha-meet/plan').text
T('offline header shows venue', 'Taj Hotel, Agra' in sub)

# duplicate title -> -2, -3 (no error)
r=mk('Alpha Meet', format='offline'); T('same title gets -2', '/admin/events/alpha-meet-2/setup' in loc(r), loc(r))
r=mk('Alpha Meet', format='offline'); T('and -3', '/admin/events/alpha-meet-3/setup' in loc(r), loc(r))
r=mk('!!!'); T('title with no letters still works', '/admin/events/event/setup' in loc(r), loc(r))

r=mk('Beta Webinar', format='online', venue='ignored venue', online_url='https://meet.example.com/abc')
T('online created', '/admin/events/beta-webinar/setup' in loc(r), loc(r))
hd=ad.get('/admin/events/beta-webinar/plan').text
T('online header says Online', '· Online' in hd, re.findall(r'Date to be announced[^<]*|Oct[^<]*',hd)[:2])
r=mk('Bad Link', format='online', online_url='not-a-link'); T('online with bad link refused', 'error=' in loc(r) and 'https://' in loc(r), loc(r))
r=mk('Gamma Hybrid', format='hybrid', venue='Hall 2, Delhi', online_url='https://meet.example.com/g')
T('hybrid created', '/admin/events/gamma-hybrid/setup' in loc(r))
hd=ad.get('/admin/events/gamma-hybrid/plan').text
T('hybrid header: venue and online', 'Hall 2, Delhi, and online' in hd, '')
ev=ad.get('/admin/events').text
T('events list shows format', 'Hybrid' in ev and 'Online' in ev and 'Offline' in ev)

# details form: edit format
fd=ad.find('/admin/events/alpha-meet',['title','status'])
T('details form has format + venue + hidden link', fd and 'format' in fd[1] and 'online_url' in fd[1])
r=post(ad,'/admin/events/alpha-meet',fd,{'format':'hybrid','online_url':'https://meet.example.com/alpha','venue':'Taj Hotel, Agra'})
T('switch to hybrid saves', 'notice' in loc(r) and 'error' not in loc(r), loc(r))
hd=ad.get('/admin/events/alpha-meet').text
T('hybrid link in form', 'https://meet.example.com/alpha' in hd)
fd=ad.find('/admin/events/alpha-meet',['title','status'])
r=post(ad,'/admin/events/alpha-meet',fd,{'format':'offline'})
T('back to offline drops the link', 'https://meet.example.com/alpha' not in ad.get('/admin/events/alpha-meet').text)
fd=ad.find('/admin/events/alpha-meet',['title','status'])
r=post(ad,'/admin/events/alpha-meet',fd,{'format':'online','online_url':'ftp://nope'}); T('bad link on edit refused', 'error' in loc(r), loc(r))
fd=ad.find('/admin/events/alpha-meet',['title','status'])
r=post(ad,'/admin/events/alpha-meet',fd,{'format':'bogus'}); T('unknown format falls back to offline', 'error' not in loc(r))

# public page + portal link visible only to registered guests
fd=ad.find('/admin/events/beta-webinar',['title','status']); post(ad,'/admin/events/beta-webinar',fd,{'status':'open','format':'online','online_url':'https://meet.example.com/abc'})
pub=C().get('/e/beta-webinar').text
T('public page says Online, hides link', 'Online' in pub and 'meet.example.com' not in pub)
g=C(); r=g.post('/e/beta-webinar',['full_name','email'],{'full_name':'Web Guest','email':'webguest@example.com','company':'X'})
T('guest registered', 'registered=1' in g.loc(r), g.loc(r))
rows=[x for x in ad.forms('/admin/events/beta-webinar/registrations') if x[1].get('full_name')=='Web Guest' and x[1].get('id')]
if rows: ad.s.post(B+'/admin/events/beta-webinar/registrations',files={rows[0][0]:(None,''),**{a:(None,str(v)) for a,v in {**rows[0][1],'status':'confirmed','new_password':'GuestPass2027'}.items()}},allow_redirects=False)
g.login('webguest@example.com','GuestPass2027')
pt=g.get('/portal/beta-webinar')
T('registered guest sees join link', 'meet.example.com/abc' in pt.text and 'Open the online link' in pt.text, pt.status_code)
T('portal list says Online', 'Online' in g.get('/portal').text)
# emails use the right words
mb=ad.get('/dev/mailbox').text
T('email says Online', 'Online' in mb)
# ics
ics=g.get('/portal/beta-webinar/calendar.ics') if False else None

# ---- templates are gone from the screens ----
su=ad.get('/admin/events/gamma-hybrid/setup').text
T('setup has no Save as template', 'Save as a template' not in su and 'name="template_name"' not in su)
T('plan has no Save as template', 'Save this plan as a template' not in ad.get('/admin/events/gamma-hybrid/plan').text)
pg=ad.get('/admin/events').text
T('events page has no Saved templates', 'Saved templates' not in pg)
T('sample events present', all(x in pg for x in ['Product Launch Webinar','Annual Partner Conference 2027','Sharma Wedding Celebration','Leadership Off-site, Goa']))
sw=ad.get('/admin/events/sharma-wedding-celebration').text
T('sample Other type shows its description', 'Wedding' in sw)
r=mk('Eps', template_id='not-a-uuid'); T('bad template id still refused', 'error' in loc(r), loc(r))
r=mk('Delta Summit', starts_at='2028-02-10T10:00', ends_at='2028-02-10T18:00', format='hybrid', venue='Mumbai Centre', online_url='https://meet.example.com/d', kind='mice')
T('plain event still created', '/admin/events/delta-summit/setup' in loc(r), loc(r))

print(f'PASSED {P} FAILED {F}')
