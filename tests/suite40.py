import sys, re, os, json, time, subprocess, datetime, html, zlib, struct; sys.path.insert(0,'.')
from lib import *
# Patch 35: the Client card is gone from Details (moving is on the client's page), the Public page card follows the Landing page module, Restore asks first, registrations are
# always reviewed (no switch in Setup), description sections (Session and others), speakers with a photo switch, cards two to a row, FAQs, "Created by" on events, agenda times
# on one line, the Photo wall link in the left panel, and the bell icon. Run with `bash tests/run.sh suite40`. The Photo wall and "always reviewed" steps stop the dev
# server to change rows in the embedded database (skipped on a real Postgres, where it is not there).
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
txt=lambda t: html.unescape(re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',clean(t)))).strip()
ROOT=os.path.abspath('..')
def stop(): subprocess.run(['pkill','-f','next dev']); time.sleep(3)
def start():
    env={**os.environ,'AUTH_SECRET':'testsecretlongenoughtestsecretlongenough'}
    subprocess.Popen(['npx','next','dev','-p','3000'],cwd=ROOT,env=env,stdout=open('/tmp/eventora-test2.log','a'),stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(90):
        try:
            requests.get(B+'/login',timeout=2); return
        except Exception: time.sleep(1)
def sql(q,params=()):
    r=subprocess.run(['node','tests/expiry_db.mjs',q,json.dumps(list(params))],cwd=ROOT,capture_output=True,text=True)
    try: return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception: return None

def png(w=200,h=200,rgb=(80,60,200)):
    raw=b''.join(b'\x00'+bytes(rgb)*w for _ in range(h))
    def ch(t,d): c=struct.pack('>I',len(d))+t+d; return c+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b'')

IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
day=lambda n: today+datetime.timedelta(days=n)
sa=C(); sa.login('superadmin@eventora.test')
ad=C(); ad.login('admin@eventora.test')
an=C()

def post_list(c,path,form,pairs,drop=()):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names and k not in drop]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def new_event(title,days=40,end_days=41,status=None,c=None,**kw):
    c=c or sa
    f=c.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{day(days)}T10:00'),('ends_at',f'{day(end_days)}T18:00'),('format','offline'),('venue','Grand Hall, Delhi')]+list(kw.items())
    pairs+=[('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(c,'/admin/events',f,pairs)
    m=re.search(r'/admin/events/([a-z0-9-]+)',c.loc(r)); slug=m.group(1) if m and 'error=' not in c.loc(r) else None
    if slug and status:
        d=c.find(f'/admin/events/{slug}',['title','status','guest_list_visibility'])
        post_list(c,f'/admin/events/{slug}',d,[('status',status)])
    return slug
def fpost(c,path,f,extra=None,drop=(),file=None):
    d={k:v for k,v in f[1].items() if k not in drop}; d.update(extra or {})
    files={f[0]:(None,'')} if f[0] else {}
    files.update({k:(None,str(v)) for k,v in d.items()})
    if file: files['file']=file
    return c.s.post(B+path,files=files,allow_redirects=False)
def pick(pred,path,c=None):
    c=c or sa
    for x in c.forms(path):
        if pred(x[1],x[2]): return x
    return None
def details(slug,c=None): return clean((c or sa).get(f'/admin/events/{slug}').text)
def pub(slug): return clean(an.get(f'/e/{slug}').text)

E=new_event('Sections Summit',days=40,end_days=41,status='open',agenda='10:00 - 10:15 Opening\n10:30 - 11:00 Keynote')
T('the test event is created', E is not None)
ED=f'/admin/events/{E}?open=public'
EP=lambda: f'/admin/events/{E}'

# ---------------------------------------------------------------- 1. Client card gone from Details; moving stays on the client's page
t=details(E)
T('Details has no Client card for the Super Admin', '<h2>Client</h2>' not in t and 'name="mv_client"' not in t and 'This event belongs to' not in txt(t), re.findall(r'<h2>Client</h2>',t))
sa.post('/admin/clients',['name','contact_name'],{'name':'Move Target Ltd'})
cl=clean(sa.get('/admin/clients').text); ids=sorted(set(re.findall(r'href="/admin/clients/([0-9a-f-]{36})"',cl)))
found=any(any('client_id' in f[1] and 'name="event_id"' in f[2] for f in sa.forms(f'/admin/clients/{i}')) for i in ids)
T('the client page still lets a Super Admin move an event', found, ids)

# ---------------------------------------------------------------- 2. the Public page card follows the Landing page module
T('Public page card shows while the Landing page module is on', 'id="public-page"' in t and 'Edit the public page here' in t)
sf=[x for x in sa.forms(f'/admin/events/{E}/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
def setup(drop=()):
    d=dict(sf[1])
    for k in drop: d.pop(k,None)
    return sa.s.post(B+f'/admin/events/{E}/setup',files={sf[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()}},allow_redirects=False)
setup(drop=['f_landing']); t=details(E)
T('Landing page off: the Public page card is gone', 'id="public-page"' not in t and 'Edit the public page here' not in t)
T('Landing page off: ?open=public does not open the editor', 'id="speakers"' not in clean(sa.get(ED).text))
setup(); t=details(E)
T('Landing page on again: the card is back', 'id="public-page"' in t)

# ---------------------------------------------------------------- 3. Setup: no approval card, every registration waits for review
st=clean(sa.get(f'/admin/events/{E}/setup').text)
T('Setup no longer has the Approve registrations card', 'Approve registrations first' not in st and 'name="approval_required"' not in st)
T('Setup still lists the modules', 'Modules for this event' in st and 'name="f_landing"' in st)
T('the form posts no approval field', 'approval_required' not in sf[1], sorted(sf[1]))
c1=C(); r=c1.post(f'/e/{E}',['full_name','email'],{'full_name':'Review Guest','email':'review.guest@example.test'})
T('a new registration waits for approval (pending)', 'pending=1' in c1.loc(r), c1.loc(r))
pt=clean(an.get(f'/e/{E}').text)
T('the public page says the organisers review each registration', 'organisers review each registration' in pt)

# ---------------------------------------------------------------- 4. description sections: Session and others
ed=clean(sa.get(ED).text)
T('the editor has a Sections block with a Session section ready', 'id="sections"' in ed and 'value="Session"' in ed)
T('the Public page editor has Speakers, Cards and FAQs blocks', all(f'id="{k}"' in ed for k in ('speakers','cards','faqs')))
T('nothing of the new blocks shows on the public page yet', '>Speakers<' not in pub(E) and 'Questions and answers' not in pub(E) and 'ev-card' not in clean(an.get(f'/e/{E}').text).replace('ev-cardsec','') )
T('an empty Session is not shown on the public page', 'Session text one' not in pub(E) and '<h2>Session</h2>' not in clean(an.get(f'/e/{E}').text))
f=pick(lambda d,b: d.get('title')=='Session' and 'id' in d and 'body' in d,ED)
T('the Session form is found', f is not None)
r=fpost(sa,EP(),f,{'body':'Session text one\nsecond line with <b>tags</b>'})
T('saving the Session says it is saved', 'Session saved' in sa.loc(r) and '#sections' in sa.loc(r), sa.loc(r))
h=clean(an.get(f'/e/{E}').text)
T('the Session section now shows on the public page', '<h2>Session</h2>' in h and 'Session text one' in h)
T('its text is escaped, not run as HTML', '&lt;b&gt;tags&lt;/b&gt;' in h and '<b>tags</b>' not in h)
T('it comes after the Agenda', h.index('<h2>Agenda</h2>')<h.index('<h2>Session</h2>'))
# add another section
fa=pick(lambda d,b: 'title' in d and 'body' in d and 'id' not in d and 'label' not in d,ED)
r=fpost(sa,EP(),fa,{'title':'Who should come','body':'Product people and designers.'})
T('adding a section says it was added', 'Who should come added' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP(),fa,{'title':'','body':'x'}); T('a section needs a title', 'needs a title' in sa.loc(r) or 'give the new section a title' in sa.loc(r), sa.loc(r))
h=clean(an.get(f'/e/{E}').text)
T('the added section shows after Session', '<h2>Who should come</h2>' in h and h.index('<h2>Session</h2>')<h.index('<h2>Who should come</h2>'))
fe=pick(lambda d,b: d.get('title')=='Who should come' and 'id' in d,ED)
r=fpost(sa,EP(),fe,{'body':''}); h=clean(an.get(f'/e/{E}').text)
T('clearing the text hides that section from the page', '<h2>Who should come</h2>' not in h)
fe=pick(lambda d,b: d.get('title')=='Who should come' and 'id' in d,ED)
fpost(sa,EP(),fe,{'body':'Product people and designers.'})
# move up
mv=pick(lambda d,b: d.get('dir')=='up' and d.get('id')==fe[1]['id'],ED)
fpost(sa,EP(),mv); h=clean(an.get(f'/e/{E}').text)
T('moving a section up puts it before Session', h.index('<h2>Who should come</h2>')<h.index('<h2>Session</h2>'))
# the Session cannot be removed; the other can
ses=pick(lambda d,b: d.get('title')=='Session' and 'id' in d,ED)
ses_del=pick(lambda d,b: set(d)=={'event_id','tab','id'} and 'aria-label="Remove Session"' in b,ED)
T('the Session section has no remove button', ses_del is None)
r=sa.s.post(B+EP(),files={'event_id':(None,ses[1]['event_id']),'id':(None,ses[1]['id']),'tab':(None,'public')},allow_redirects=False)
dl=pick(lambda d,b: set(d)=={'event_id','tab','id'} and 'aria-label="Remove Who should come"' in b,ED)
T('a custom section has a remove button with a confirm', dl is not None and 'data-confirm' in dl[2])
r=fpost(sa,EP(),dl); h=clean(an.get(f'/e/{E}').text)
T('removing a custom section takes it off the page', 'Who should come removed' in sa.loc(r) and '<h2>Who should come</h2>' not in h, sa.loc(r))
# only people with event.setup
rr=C(); rr.login('attendee@eventora.test')
T('an attendee cannot open the editor', rr.get(ED).status_code in (302,307,403))

# ---------------------------------------------------------------- 5. speakers with a photo switch
fs=pick(lambda d,b: 'name' in d and 'role' in d and 'id' not in d,ED)
T('the Add speaker form is found', fs is not None)
r=fpost(sa,EP(),fs,{'name':'','role':'x'}); T('a speaker needs a name', 'speaker’s name' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP(),fs,{'name':'Asha Rao','role':'Head of Design, Acme','bio':'Leads design.','show_image':'on'})
T('showing a photo without uploading one is refused', 'To show a photo' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP(),fs,{'name':'Asha Rao','role':'Head of Design, Acme','bio':'Leads design.'})
T('a speaker without a photo is added', 'Asha Rao added' in sa.loc(r), sa.loc(r))
h=clean(an.get(f'/e/{E}').text)
T('the public page lists the speaker with an initials badge', '<h2>Speakers</h2>' in h and 'Asha Rao' in h and 'ev-spk-ini' in h and 'Head of Design, Acme' in h)
T('there is no photo for her yet', '/speaker/' not in h)
r=fpost(sa,EP(),fs,{'name':'Bad Photo','show_image':'on'},file=('x.png',b'not a picture','image/png'))
T('a file that is not a picture is refused', 'JPG, PNG or WebP' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP(),fs,{'name':'Tiny Photo','show_image':'on'},file=('x.png',png(40,40),'image/png'))
T('a photo that is too small is refused', 'too small' in sa.loc(r) or 'at least' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP(),fs,{'name':'Ben Iyer','role':'Founder','show_image':'on'},file=('ben.png',png(200,200),'image/png'))
T('a speaker with a photo is added', 'Ben Iyer added' in sa.loc(r), sa.loc(r))
bs=pick(lambda d,b: d.get('name')=='Ben Iyer' and 'id' in d,ED); sid=bs[1]['id']
h=clean(an.get(f'/e/{E}').text)
T('the public page shows his photo', f'/e/{E}/speaker/{sid}?v=' in h and h.index('Asha Rao')<h.index('Ben Iyer'))
pr=an.get(f'/e/{E}/speaker/{sid}')
T('the photo is served as a PNG', pr.status_code==200 and pr.headers.get('content-type')=='image/png' and pr.content[:4]==b'\x89PNG', (pr.status_code,pr.headers.get('content-type')))
T('the editor shows the photo switch on for him', 'name="show_image"' in bs[2] and 'checked' in re.search(r'<input[^>]*name="show_image"[^>]*>',bs[2]).group(0))
r=fpost(sa,EP(),bs,drop=['show_image'])
h=clean(an.get(f'/e/{E}').text)
T('switching the photo off shows the initials again', f'/speaker/{sid}' not in h and 'Ben Iyer' in h and h.count('ev-spk-ini')>=2, h.count('ev-spk-ini'))
T('and the photo address stops working', an.get(f'/e/{E}/speaker/{sid}').status_code==404)
bs=pick(lambda d,b: d.get('name')=='Ben Iyer' and 'id' in d,ED)
r=fpost(sa,EP(),bs,{'show_image':'on'})
T('switching it on again needs no new upload', 'Ben Iyer saved' in sa.loc(r) and f'/speaker/{sid}?v=' in clean(an.get(f'/e/{E}').text), sa.loc(r))
T('a stranger id is not a photo', an.get(f'/e/{E}/speaker/not-an-id').status_code==404)
# move down / remove
as_=pick(lambda d,b: d.get('name')=='Asha Rao' and 'id' in d,ED)
mv=pick(lambda d,b: d.get('dir')=='down' and d.get('id')==as_[1]['id'],ED); fpost(sa,EP(),mv)
h=clean(an.get(f'/e/{E}').text)
T('moving Asha down puts her after Ben', h.index('Ben Iyer')<h.index('Asha Rao'))
dl=pick(lambda d,b: set(d)=={'event_id','tab','id'} and 'aria-label="Remove Asha Rao"' in b,ED)
T('removing a speaker asks first', dl is not None and 'data-confirm' in dl[2])
fpost(sa,EP(),dl); h=clean(an.get(f'/e/{E}').text)
T('the removed speaker is gone from the page', 'Asha Rao' not in h and 'Ben Iyer' in h)
dl=pick(lambda d,b: set(d)=={'event_id','tab','id'} and 'aria-label="Remove Ben Iyer"' in b,ED); fpost(sa,EP(),dl)
T('with no speakers the block is gone', '<h2>Speakers</h2>' not in pub(E))

# ---------------------------------------------------------------- 6. cards: two to a row
fc=pick(lambda d,b: 'title_a' in d and 'title_b' in d and 'id_a' not in d,ED)
T('the Add a row of two cards form is found', fc is not None)
r=fpost(sa,EP(),fc,{'title_a':'Networking','title_b':'','body_a':'Meet people','body_b':'x'})
T('both cards of a row need a title', 'both need a title' in sa.loc(r), sa.loc(r))
h=pub(E); T('nothing is added by the refused row', 'Networking' not in h)
r=fpost(sa,EP(),fc,{'title_a':'Networking','body_a':'Meet people','title_b':'Workshops','body_b':'Learn by doing'})
T('a row of two cards is added', 'row of two cards was added' in sa.loc(r), sa.loc(r))
h=clean(an.get(f'/e/{E}').text)
T('the public page shows both cards', h.count('class="ev-card"')==2 and 'Networking' in h and 'Workshops' in h, h.count('class="ev-card"'))
fc=pick(lambda d,b: 'title_a' in d and 'id_a' not in d,ED)
fpost(sa,EP(),fc,{'title_a':'Food','body_a':'Lunch is served','title_b':'Swag','body_b':'Bags for all'})
h=clean(an.get(f'/e/{E}').text)
T('four cards after the second row, still an even number', h.count('class="ev-card"')==4 and h.index('Workshops')<h.index('Food'))
sv=pick(lambda d,b: 'id_a' in d and 'title_a' in d and d.get('title_a')=='Food',ED)
T('a saved row has both ids and two titles', sv is not None and sv[1].get('title_b')=='Swag', sv and sv[1])
r=fpost(sa,EP(),sv,{'title_b':'Goodies','body_b':'Bags for everyone'}); h=clean(an.get(f'/e/{E}').text)
T('editing a card in a row is saved', 'cards were saved' in sa.loc(r) and 'Goodies' in h and 'Swag' not in h, sa.loc(r))
r=fpost(sa,EP(),sv,{'title_b':''}); T('clearing a title in a row is refused', 'Both cards' in sa.loc(r), sa.loc(r))
mv=pick(lambda d,b: d.get('dir')=='up' and d.get('id_a')==sv[1]['id_a'],ED); fpost(sa,EP(),mv)
h=clean(an.get(f'/e/{E}').text)
T('moving the second row up puts it first', h.index('Food')<h.index('Networking') and h.count('class="ev-card"')==4)
dl=pick(lambda d,b: 'id_a' in d and 'title_a' not in d and 'dir' not in d and 'Remove this row' in b,ED)
T('removing a row asks first', dl is not None and 'data-confirm' in dl[2])
fpost(sa,EP(),dl); h=clean(an.get(f'/e/{E}').text)
T('removing a row takes both of its cards, leaving an even number', h.count('class="ev-card"')==2, h.count('class="ev-card"'))
# the page never shows an odd number, even if the data was odd (PGlite only)
# 8 rows is over the limit
for i in range(8):
    fc=pick(lambda d,b: 'title_a' in d and 'id_a' not in d,ED)
    if not fc: break
    r=fpost(sa,EP(),fc,{'title_a':f'A{i}','title_b':f'B{i}'})
T('the page is limited to 6 rows of cards', 'up to 6 rows' in clean(sa.get(ED).text) and clean(an.get(f'/e/{E}').text).count('class="ev-card"')==12, clean(an.get(f'/e/{E}').text).count('class="ev-card"'))
# remove all rows
for _ in range(8):
    dl=pick(lambda d,b: 'id_a' in d and 'title_a' not in d and 'dir' not in d and 'Remove this row' in b,ED)
    if not dl: break
    fpost(sa,EP(),dl)
T('with no cards the block is gone', 'ev-cardsec' not in clean(an.get(f'/e/{E}').text))

# ---------------------------------------------------------------- 7. FAQs
T('no FAQ block while there are no questions', 'Questions and answers' not in pub(E))
fq=pick(lambda d,b: 'question' in d and 'answer' in d and 'id' not in d,ED)
r=fpost(sa,EP(),fq,{'question':'Is parking free?','answer':''}); T('a question needs an answer', 'both the question' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP(),fq,{'question':'Is parking free?','answer':'Yes, in the basement.'}); T('a question is added', 'question was added' in sa.loc(r), sa.loc(r))
fq=pick(lambda d,b: 'question' in d and 'answer' in d and 'id' not in d,ED)
fpost(sa,EP(),fq,{'question':'Is there a dress code?','answer':'Smart casual.'})
h=clean(an.get(f'/e/{E}').text)
T('the public page lists the questions as open-on-click items', '<h2>Questions and answers</h2>' in h and h.count('<details')==2 and 'Is parking free?' in h and 'Yes, in the basement.' in h and h.index('Is parking free?')<h.index('Is there a dress code?'), h.count('<details'))
q1=pick(lambda d,b: d.get('question')=='Is parking free?' and 'id' in d,ED)
r=fpost(sa,EP(),q1,{'answer':'Yes, free for the first 3 hours.'}); h=clean(an.get(f'/e/{E}').text)
T('editing an answer is saved', 'question was saved' in sa.loc(r) and 'free for the first 3 hours' in h, sa.loc(r))
mv=pick(lambda d,b: d.get('dir')=='down' and d.get('id')==q1[1]['id'],ED); fpost(sa,EP(),mv); h=clean(an.get(f'/e/{E}').text)
T('moving a question down reorders them', h.index('Is there a dress code?')<h.index('Is parking free?'))
dl=pick(lambda d,b: set(d)=={'event_id','tab','id'} and 'Remove this question' in b and 'data-confirm' in b,ED); fpost(sa,EP(),dl)
dl=pick(lambda d,b: set(d)=={'event_id','tab','id'} and 'Remove this question' in b and 'data-confirm' in b,ED); fpost(sa,EP(),dl)
T('with no questions the block is gone again', 'Questions and answers' not in pub(E))

# ---------------------------------------------------------------- 8. duplicate carries sections, speakers (with photo), cards and questions
fpost(sa,EP(),pick(lambda d,b: d.get('title')=='Session' and 'id' in d,ED),{'body':'Session text one'})
fs=pick(lambda d,b: 'name' in d and 'role' in d and 'id' not in d,ED)
fpost(sa,EP(),fs,{'name':'Copy Speaker','show_image':'on'},file=('c.png',png(180,180,(10,150,90)),'image/png'))
fpost(sa,EP(),pick(lambda d,b: 'title_a' in d and 'id_a' not in d,ED),{'title_a':'Card One','title_b':'Card Two'})
fpost(sa,EP(),pick(lambda d,b: 'question' in d and 'answer' in d and 'id' not in d,ED),{'question':'Copied question?','answer':'Copied answer.'})
dup=pick(lambda d,b: 'event_id' in d and d.get('title','').startswith('Copy of'),EP())
r=fpost(sa,EP(),dup,{'title':'Sections Summit Two'}); nl=sa.loc(r); m=re.search(r'/admin/events/([a-z0-9-]+)',nl)
E2=m.group(1) if m else None
T('the event is duplicated', E2 is not None and E2!=E, nl)
ed2=clean(sa.get(f'/admin/events/{E2}?open=public').text)
T('the copy has the Session text, the speaker, the cards and the question', all(x in ed2 for x in ('Session text one','Copy Speaker','Card One','Card Two','Copied question?','Copied answer.')))
sp2=re.search(rf'/e/{E2}/speaker/([0-9a-f-]{{36}})\?v=',ed2)
T('the copied speaker has its own photo', sp2 is not None and sa.get(f'/e/{E2}/speaker/{sp2.group(1)}').status_code==200, sp2)
T('the copy is not the original id', sp2 is None or sp2.group(1)!=pick(lambda d,b: d.get('name')=='Copy Speaker' and 'id' in d,ED)[1]['id'])

# ---------------------------------------------------------------- 9. Created by
mine=clean(sa.get('/admin/events').text)
T('the event card shows who created it', re.search(r'Created by <b>[^<]+</b>',mine) is not None, re.findall(r'Created by[^<]*',mine)[:3])
maker=re.search(r'Sections Summit</h2>.*?Created by <b>([^<]+)</b>',mine,re.S)
T('Details says who created the event', re.search(r'Created by <b>[^<]+</b>',details(E)) is not None)
E3=new_event('Admin Made Event',days=50,end_days=51,c=ad)
if E3:
    da=re.search(r'Created by <b>([^<]+)</b>',details(E3,ad)); ds=re.search(r'Created by <b>([^<]+)</b>',details(E))
    T('an admin and the super admin each show their own name', da and ds and da.group(1)!=ds.group(1), (da and da.group(1), ds and ds.group(1)))
    T('the admin sees the creator on their Events page', re.search(r'Admin Made Event.*?Created by <b>[^<]+</b>',clean(ad.get('/admin/events').text),re.S) is not None)
else: T('an admin can create an event for the Created by check', False)
T('the copy shows the person who duplicated it', re.search(r'Created by <b>[^<]+</b>',details(E2)) is not None)

# ---------------------------------------------------------------- 10. Restore asks first
dd=new_event('Restore Me',days=70,end_days=71)
delf=[x for x in sa.forms(f'/admin/events/{dd}') if 'event_id' in x[1] and 'Delete event' in x[2]]
sa.s.post(B+f'/admin/events/{dd}',files={delf[0][0]:(None,''),'event_id':(None,delf[0][1]['event_id'])},allow_redirects=False)
bn=clean(sa.get('/admin/events?status=bin').text)
rb=re.search(r'<button[^>]*data-confirm="[^"]*"[^>]*>Restore</button>',bn)
T('the Restore button asks for confirmation', rb is not None and 'data-confirm-label="Restore event"' in rb.group(0) and 'data-confirm-title="Restore this event?"' in rb.group(0), re.findall(r'<button[^>]*>Restore</button>',bn))
rf=[x for x in sa.forms('/admin/events?status=bin') if 'event_id' in x[1] and 'Restore' in x[2] and 'Delete for good' not in x[2]]
r=sa.s.post(B+'/admin/events',files={rf[0][0]:(None,''),'event_id':(None,rf[0][1]['event_id'])},allow_redirects=False) if rf else None
T('confirming restores the event', r is not None and sa.get(f'/admin/events/{dd}').status_code==200)

# ---------------------------------------------------------------- 11. agenda times stay on one line
h=an.get(f'/e/{E}').text
T('an agenda with time ranges gets the wide time column', re.search(r'<ol class="ev-time wide"',h) is not None)
E4=new_event('Single Times',days=45,end_days=46,status='open',agenda='10:00 Opening\n11:00 Talk')
h4=an.get(f'/e/{E4}').text
T('an agenda with single times keeps the normal column', re.search(r'<ol class="ev-time"',h4) is not None and 'ev-time wide' not in h4)
css=''.join(requests.get(B+m).text for m in re.findall(r'href="(/_next/static/[^"]+\.css[^"]*)"',h))
T('the time cell never wraps and the wide column exists', 'ev-at' in css and 'white-space:nowrap' in css.replace(' ','') and 'ev-time.wide' in css.replace(' ','') or 'ev-time.wide' in css, len(css))

# ---------------------------------------------------------------- 12. the bell icon
T('the top bar has a Notifications bell for a signed-in user (patch 39: with a count when reminders are new)', re.search(r'aria-label="Notifications(, \d+ new)?"',sa.get('/admin').text) is not None and 'class="bell-btn"' in sa.get('/admin').text)
T('the bell is not on the public page', 'bell-btn' not in an.get(f'/e/{E}').text)

# ---------------------------------------------------------------- 13. Photo wall link in the left panel, and registrations are always pending (needs the embedded database)
pw=lambda c: 'href="/photographer"' in c.get('/admin/events').text
T('the Super Admin sees Photo wall in the left panel', pw(sa))
stop()
a=sql("update event_features set enabled = false where feature_key = 'media'")
b=sql("update events set approval_required = false where slug = $1 returning id",[E])
start()
if a is None or b is None:
    print('  (embedded database not reachable: the Photo wall and approval steps are skipped)')
else:
    sa=C(); sa.login('superadmin@eventora.test'); ad=C(); ad.login('admin@eventora.test'); ph=C(); ph.login('photographer@eventora.test')
    T('Super Admin still sees Photo wall when no event has Pictures and videos on', pw(sa))
    T('an admin does not see it when no event has the module on', not pw(ad))
    T('a photographer does not see it either', 'href="/photographer"' not in ph.get('/photographer').text)
    c2=C(); r=c2.post(f'/e/{E}',['full_name','email'],{'full_name':'Legacy Guest','email':'legacy.guest@example.test'})
    T('an event stored without review still lets this guest in at once (data was changed by hand)', 'pending=1' not in c2.loc(r), c2.loc(r))
    sf=[x for x in sa.forms(f'/admin/events/{E}/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
    setup()
    c3=C(); r=c3.post(f'/e/{E}',['full_name','email'],{'full_name':'After Setup','email':'after.setup@example.test'})
    T('saving Setup puts review back on for the event', 'pending=1' in c3.loc(r), c3.loc(r))
    stop()
    sql("update event_features set enabled = true where feature_key = 'media' and event_id = (select id from events where slug = $1)",[E])
    start()
    sa=C(); sa.login('superadmin@eventora.test'); ad=C(); ad.login('admin@eventora.test')
    T('an admin sees Photo wall once one event has Pictures and videos on', pw(ad))
    T('the Super Admin still sees it', pw(sa))

print(f'passed {P}, failed {F}')
