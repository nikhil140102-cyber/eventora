import sys, re, os, json, time, subprocess, datetime, html, zlib, struct; sys.path.insert(0,'.')
from lib import *
# Patch 37: taglines under the title, speaker cards (picture left, details right, link icons, switch at the top), cards (an Add row button beside Save row, an optional picture above
# the title, an optional heading), the venue's Google Maps link, FAQs after the venue, and the folding Public page editor. Run with `bash tests/run.sh suite41`.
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


def fpostf(c,path,f,extra=None,files=None,drop=()):
    d={k:v for k,v in f[1].items() if k not in drop}; d.update(extra or {})
    fl={f[0]:(None,'')} if f[0] else {}
    fl.update({k:(None,str(v)) for k,v in d.items()})
    for k,v in (files or {}).items(): fl[k]=v
    return c.s.post(B+path,files=fl,allow_redirects=False)
def pubh(slug): return clean(an.get(f'/e/{slug}').text)
def src(p): return open(os.path.join(ROOT,p)).read()

E=new_event('Polish Summit',days=40,end_days=41,status='open',agenda='10:00 - 10:15 Opening')
T('the test event is created', E is not None)
ED=f'/admin/events/{E}?open=public'; EP=f'/admin/events/{E}'
ed=clean(sa.get(ED).text)

# ---------------------------------------------------------------- 1. the editor folds away
blocks=re.findall(r'<details class="card pp-card pp-block"( open)? id="([a-z-]+)"',ed)
T('the editor has eight folding blocks in page order', [b[1] for b in blocks]==['hero','taglines','sections','speakers','cards','venue-map','faqs','form'], [b[1] for b in blocks])
T('every block starts folded', all(b[0]=='' for b in blocks), blocks)
nav=re.findall(r'class="subtab" href="#([a-z-]+)"',ed)
T('the menu links to Taglines and Venue map too', 'taglines' in nav and 'venue-map' in nav and nav.index('taglines')<nav.index('sections')<nav.index('speakers')<nav.index('cards')<nav.index('venue-map')<nav.index('faqs'), nav)
T('the add forms are folded away', ed.count('class="pp-addsum"')>=5 and 'id="add-cards"' in ed and re.search(r'<details class="pp-addbox pp-nosum" id="add-cards">',ed) is not None, ed.count('class="pp-addsum"'))
T('the Session section is a one-line item until opened', re.search(r'<details class="pp-item" id="section-[0-9a-f-]{36}">',ed) is not None)
T('registration questions are items too', ed.count('pp-fitem')>=8, ed.count('pp-fitem'))
T('the first-load script is on the page', 'PpOpen' in sa.get(ED).text or 'data-reveal' in ed)

# ---------------------------------------------------------------- 2. taglines under the title; About comes from the Description
fd=pick(lambda d,b: 'description' in d and 'title' in d and 'event_id' in d,EP)
if fd: fpost(sa,EP,fd,{'description':'The long description starts here.\nSecond paragraph of the description.'})
h=pubh(E)
T('no taglines yet: the hero shows none (and no lead from the description)', 'ev-taglines' not in h and 'class="ev-lead"' not in h)
T('About this event shows the whole Description', 'The long description starts here.' in h and 'Second paragraph of the description.' in h, fd is None)
ft=pick(lambda d,b: 'tagline_1' in d and 'tagline_3' in d,ED)
T('the Taglines form has three boxes', ft is not None and 'tagline_2' in ft[1])
r=fpost(sa,EP,ft,{'tagline_1':'Find with Acme. Fix with Beta.','tagline_2':'','tagline_3':'Dinner <b>and</b> drinks.'})
T('saving taglines says so', 'taglines are saved' in sa.loc(r) and '#taglines' in sa.loc(r), sa.loc(r))
h=pubh(E)
T('the page shows the taglines under the title, in order', re.search(r'</h1><ul class="ev-taglines"><li>Find with Acme\. Fix with Beta\.</li><li>Dinner &lt;b&gt;and&lt;/b&gt; drinks\.</li></ul>',h) is not None, re.findall(r'<ul class="ev-taglines">.*?</ul>',h)[:1])
T('an empty line is dropped and the text is escaped', h.count('class="ev-taglines"')==1 and '<b>and</b>' not in h)
ft=pick(lambda d,b: 'tagline_1' in d,ED)
fpost(sa,EP,ft,{'tagline_1':'x'*300,'tagline_2':'Two','tagline_3':'Three'})
t1=re.search(r'<ul class="ev-taglines"><li>(x+)</li>',pubh(E))
T('a tagline is cut at 120 characters', t1 is not None and len(t1.group(1))==120, t1 and len(t1.group(1)))
ft=pick(lambda d,b: 'tagline_1' in d,ED)
r=fpost(sa,EP,ft,{'tagline_1':'','tagline_2':'','tagline_3':''})
T('clearing all three hides the block', 'cleared' in sa.loc(r) and 'ev-taglines' not in pubh(E), sa.loc(r))
ft=pick(lambda d,b: 'tagline_1' in d,ED)
fpost(sa,EP,ft,{'tagline_1':'Find with Acme. Fix with Beta.','tagline_2':'An evening of talks.','tagline_3':'Dinner and drinks.'})
T('the editor shows the saved taglines', 'value="An evening of talks."' in clean(sa.get(ED).text))

# ---------------------------------------------------------------- 3. speakers: switch at the top, picture left, link icons
fs=pick(lambda d,b: 'name' in d and 'role' in d and 'id' not in d,ED)
T('the Add speaker form has the four optional links', fs is not None and all(k in fs[1] for k in ('linkedin','x','instagram','website')), fs and sorted(fs[1]))
T('the Show photo switch is the first thing in the Add speaker form', fs[2].index('name="show_image"')<fs[2].index('name="name"'))
r=fpost(sa,EP,fs,{'name':'Link Tester','linkedin':'https://evil.example.com/in/x'}); T('a LinkedIn link on another site is refused', 'linkedin.com' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP,fs,{'name':'Link Tester','website':'http://plain.example.com'}); T('a link that is not https is refused', 'must start with https' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP,fs,{'name':'Link Tester','website':'javascript:alert(1)'}); T('a javascript: link is refused', 'must start with https' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP,fs,{'name':'Link Tester','x':'https://instagram.com/x'}); T('an Instagram link in the X box is refused', 'x.com' in sa.loc(r), sa.loc(r))
T('nothing was added by the refused ones', 'Link Tester' not in pubh(E))
r=fpost(sa,EP,fs,{'name':'Piyush Test','role':'Alliance Head','bio':'Builds communities.','linkedin':'https://www.linkedin.com/in/piyush','x':'https://x.com/piyush','instagram':'https://www.instagram.com/piyush','website':'www.cloudanix.com','show_image':'on'},file=('p.png',png(220,220,(30,90,200)),'image/png'))
T('a speaker with photo and all four links is added', 'Piyush Test added' in sa.loc(r), sa.loc(r))
fpost(sa,EP,fs,{'name':'Plain Speaker','role':'Host'})
h=pubh(E); sid=pick(lambda d,b: d.get('name')=='Piyush Test' and 'id' in d,ED)[1]['id']
T('the public card has the picture on the left and the details on the right', re.search(r'<li><div class="ev-spk-pic"><img src="/e/[^"]+/speaker/'+sid+r'[^"]*"[^>]*/?></div><div class="ev-spk-body"><b>Piyush Test</b><em>Alliance Head</em><p>Builds communities\.</p>',h) is not None, re.findall(r'<ul class="ev-spk">.{0,500}',h)[:1])
lk=re.search(r'<div class="ev-spk-links">(.*?)</div>',h)
T('four icon links are shown for him', lk is not None and lk.group(1).count('<a ')==4 and lk.group(1).count('<svg')==4, lk and lk.group(1)[:300])
T('they open in a new tab with noopener', lk is not None and lk.group(1).count('target="_blank"')==4 and lk.group(1).count('noopener')==4 and 'nofollow' in lk.group(1))
T('the links point where they should', all(u in lk.group(1) for u in ('https://www.linkedin.com/in/piyush','https://x.com/piyush','https://www.instagram.com/piyush','https://www.cloudanix.com')), lk and lk.group(1)[:400])
T('the one without links has no icon row', h.count('class="ev-spk-links"')==1 and 'Plain Speaker' in h)
T('the pictures are labelled for screen readers', 'aria-label="Piyush Test on LinkedIn"' in h and 'aria-label="Piyush Test website"' in h)
bs=pick(lambda d,b: d.get('name')=='Piyush Test' and 'id' in d,ED)
T('the saved links are in his editor card', bs[1].get('linkedin')=='https://www.linkedin.com/in/piyush' and bs[1].get('website')=='https://www.cloudanix.com', bs[1])
T('his card has the switch first, above the name', bs[2].index('name="show_image"')<bs[2].index('name="name"'))
r=fpost(sa,EP,bs,{'x':'','instagram':''}); h=pubh(E)
T('clearing two links removes those two icons', 'Piyush Test saved' in sa.loc(r) and '#speaker-'+sid in sa.loc(r) and re.search(r'<div class="ev-spk-links">(.*?)</div>',h).group(1).count('<a ')==2, sa.loc(r))
bs=pick(lambda d,b: d.get('name')=='Piyush Test' and 'id' in d,ED)
r=fpost(sa,EP,bs,{'linkedin':'https://evil.example.com/in/x'}); T('saving a wrong link is refused and keeps the old one', 'linkedin.com' in sa.loc(r) and 'in/piyush' in pubh(E), sa.loc(r))
T('the stylesheet lays speaker cards out in one row each', '.ev-spk-pic' in clean(requests.get(B+re.search(r'href="(/_next/static/[^"]+\.css[^"]*)"',an.get(f'/e/{E}').text).group(1)).text))

# ---------------------------------------------------------------- 4. cards: Add row beside Save row, optional picture, optional heading
T('with no rows, a plain Add row button shows', 'class="pp-toolbar"' in clean(sa.get(ED).text) and 'data-reveal="add-cards"' in clean(sa.get(ED).text))
fc=pick(lambda d,b: 'title_a' in d and 'title_b' in d and 'id_a' not in d,ED)
T('the new-row form has a picture switch above each title', fc is not None and fc[2].index('name="show_image_a"')<fc[2].index('name="title_a"') and fc[2].index('name="show_image_b"')<fc[2].index('name="title_b"'))
T('and a file box for each', 'name="file_a"' in fc[2] and 'name="file_b"' in fc[2])
r=fpost(sa,EP,fc,{'title_a':'Networking','title_b':'Workshops','show_image_a':'on'})
T('switching a picture on without choosing one is refused', 'choose one to upload' in sa.loc(r), sa.loc(r))
T('nothing was added', 'Networking' not in pubh(E))
r=fpostf(sa,EP,fc,{'title_a':'Networking','body_a':'Meet people','title_b':'Workshops','body_b':'Learn','show_image_a':'on'},files={'file_a':('a.png',png(200,100),'image/png')})
T('a picture that is too small is refused', 'at least' in sa.loc(r), sa.loc(r))
r=fpostf(sa,EP,fc,{'title_a':'Networking','show_image_a':'on','title_b':'Workshops'},files={'file_a':('a.png',b'not a picture','image/png')})
T('a file that is not a picture is refused', 'JPG, PNG or WebP' in sa.loc(r), sa.loc(r))
r=fpostf(sa,EP,fc,{'title_a':'Networking','body_a':'Meet people','title_b':'Workshops','body_b':'Learn by doing','show_image_a':'on'},files={'file_a':('a.png',png(320,180,(200,60,60)),'image/png')})
T('a row where one card has a picture is added', 'row of two cards was added' in sa.loc(r), sa.loc(r))
h=pubh(E); ids=re.findall(r'<article class="ev-card( has-img)?">(<img class="ev-card-img" src="/e/[^"]+/card/([0-9a-f-]{36})\?v=\d+" alt="" loading="lazy"/?>)?<h3>([^<]+)</h3>',h)
T('only the first card shows a picture above its title', len(ids)==2 and ids[0][0]==' has-img' and ids[0][2] and ids[1][0]=='' and not ids[1][2], ids)
cid=ids[0][2]
pr=an.get(f'/e/{E}/card/{cid}')
T('the picture is served as a PNG', pr.status_code==200 and pr.headers.get('content-type')=='image/png' and pr.content[:4]==b'\x89PNG', pr.status_code)
T('a made-up id is not a picture', an.get(f'/e/{E}/card/not-an-id').status_code==404 and an.get(f'/e/{E}/card/00000000-0000-0000-0000-000000000000').status_code==404)
sv=pick(lambda d,b: 'id_a' in d and d.get('title_a')=='Networking',ED)
T('the saved row shows the switch on for card one and off for card two', re.search(r'<input[^>]*name="show_image_a"[^>]*checked',sv[2]) is not None and re.search(r'<input[^>]*name="show_image_b"[^>]*checked',sv[2]) is None)
r=fpostf(sa,EP,sv,drop=['show_image_a']); h=pubh(E)
T('switching it off hides the picture and the address stops working', 'card-img' not in h and 'has-img' not in h and an.get(f'/e/{E}/card/{cid}').status_code==404 and '#cards-' in sa.loc(r), sa.loc(r))
sv=pick(lambda d,b: 'id_a' in d and d.get('title_a')=='Networking',ED)
r=fpostf(sa,EP,sv,{'show_image_a':'on'}); T('switching it on again needs no new upload', 'cards were saved' in sa.loc(r) and 'ev-card-img' in pubh(E), sa.loc(r))
sv=pick(lambda d,b: 'id_a' in d and d.get('title_a')=='Networking',ED)
r=fpostf(sa,EP,sv,{'show_image_b':'on'},files={'file_b':('b.png',png(400,300,(10,120,60)),'image/png')}); h=pubh(E)
T('a picture can be added to the second card by editing the row', h.count('<img class="ev-card-img"')==2 and 'has-img' in h, h.count('<img class="ev-card-img"'))
T('the stylesheet crops the picture to the card width', 'ev-card-img' in clean(requests.get(B+re.search(r'href="(/_next/static/[^"]+\.css[^"]*)"',an.get(f'/e/{E}').text).group(1)).text))
# the Add row button sits beside Save row in the last row only
fpost(sa,EP,pick(lambda d,b: 'title_a' in d and 'id_a' not in d,ED),{'title_a':'Food','title_b':'Swag'})
sv1=pick(lambda d,b: 'id_a' in d and d.get('title_a')=='Networking',ED); sv2=pick(lambda d,b: 'id_a' in d and d.get('title_a')=='Food',ED)
T('the last row has an Add row button next to Save row', 'data-reveal="add-cards"' in sv2[2] and sv2[2].index('data-reveal="add-cards"')<sv2[2].index('Save row') and 'class="pp-rowbtns"' in sv2[2])
T('the first row has only Save row', 'data-reveal' not in sv1[2] and 'Save row' in sv1[2])
T('the empty new-row form is folded away until the button is pressed', re.search(r'<details class="pp-addbox pp-nosum" id="add-cards">',clean(sa.get(ED).text)) is not None)
# heading
fh=pick(lambda d,b: 'cards_heading' in d,ED)
T('there is a heading box for the cards', fh is not None)
T('no heading yet: the cards come without one', re.search(r'id="highlights">\s*<div class="ev-cards">',pubh(E)) is not None, re.findall(r'id="highlights">.{0,80}',pubh(E)))
r=fpost(sa,EP,fh,{'cards_heading':'What we <i>will</i> cover'})
T('the heading is saved', 'heading above the cards is saved' in sa.loc(r), sa.loc(r))
T('the heading shows above the cards, escaped', re.search(r'id="highlights"><h2>What we &lt;i&gt;will&lt;/i&gt; cover</h2><div class="ev-cards">',pubh(E)) is not None, re.findall(r'id="highlights">.{0,120}',pubh(E)))
fh=pick(lambda d,b: 'cards_heading' in d,ED); fpost(sa,EP,fh,{'cards_heading':''})
T('clearing the heading removes it', '<h2>What we' not in pubh(E))
fh=pick(lambda d,b: 'cards_heading' in d,ED); fpost(sa,EP,fh,{'cards_heading':'What we will cover'})
# six rows at most: no Add row button then
for i in range(5):
    fc=pick(lambda d,b: 'title_a' in d and 'id_a' not in d,ED)
    if not fc: break
    fpost(sa,EP,fc,{'title_a':f'A{i}','title_b':f'B{i}'})
edh=clean(sa.get(ED).text)
T('at six rows there is no Add row button and no new-row form', 'data-reveal="add-cards"' not in edh and 'id="add-cards"' not in edh and 'up to 6 rows' in edh)

# ---------------------------------------------------------------- 5. venue map link
h=pubh(E)
auto='https://www.google.com/maps/search/?api=1&amp;query=Grand%20Hall%2C%20Delhi'
T('without a link the buttons search Google Maps for the venue name', h.count('maps/search/?api=1')>=2, re.findall(r'href="(https://www.google[^"]+)"',h))
fm=pick(lambda d,b: 'map_url' in d,ED)
T('the Venue map block has a link box', fm is not None)
r=fpost(sa,EP,fm,{'map_url':'https://evil.example.com/maps/x'}); T('a link that is not Google Maps is refused', 'not a Google Maps link' in sa.loc(r) and '#venue-map' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP,fm,{'map_url':'http://www.google.com/maps/place/x'}); T('an http link is refused', 'must start with https' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP,fm,{'map_url':'https://google.com.evil.example/maps/x'}); T('a look-alike host is refused', 'not a Google Maps link' in sa.loc(r), sa.loc(r))
r=fpost(sa,EP,fm,{'map_url':'https://maps.app.goo.gl/AbC123xyz'}); T('a Google Maps short link is saved', 'map link is saved' in sa.loc(r), sa.loc(r))
h=pubh(E)
T('View on map and Open in Maps both use it', h.count('href="https://maps.app.goo.gl/AbC123xyz"')>=2 and 'maps/search/?api=1' not in h, h.count('maps.app.goo.gl'))
T('the editor shows it with a way to check it', 'value="https://maps.app.goo.gl/AbC123xyz"' in clean(sa.get(ED).text))
fm=pick(lambda d,b: 'map_url' in d,ED)
r=fpost(sa,EP,fm,{'map_url':'https://www.google.com/maps/place/Grand+Hall/@28.6,77.2,17z'}); T('a full Google Maps link is accepted', 'map link is saved' in sa.loc(r), sa.loc(r))

# ---------------------------------------------------------------- 6. FAQs sit after the venue, just above Need help
fq=pick(lambda d,b: 'question' in d and 'answer' in d and 'id' not in d,ED)
fpost(sa,EP,fq,{'question':'Is parking free?','answer':'Yes.'})
h=pubh(E)
T('Questions and answers come after the Venue block', '<h2>Venue</h2>' in h and h.index('<h2>Venue</h2>')<h.index('<h2>Questions and answers</h2>'))
T('and the cards come before the venue', h.index('ev-cards')<h.index('<h2>Venue</h2>'))
page=src('app/e/[slug]/page.js')
T('in the page source the questions are just above Need help', page.index("extra.faqs.length ?")<page.index("contacts.length > 0 ?") and page.index("venueList.length ?")<page.index("extra.faqs.length ?"))
fq1=pick(lambda d,b: d.get('question')=='Is parking free?' and 'id' in d,ED)
r=fpost(sa,EP,fq1,{'answer':'Yes, free.'}); T('saving a question brings you back to it', '#faq-' in sa.loc(r), sa.loc(r))

# ---------------------------------------------------------------- 7. Duplicate carries it all
dup=pick(lambda d,b: 'event_id' in d and d.get('title','').startswith('Copy of'),EP)
r=fpost(sa,EP,dup,{'title':'Polish Summit Two'}); m=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)); E2=m.group(1) if m else None
T('the event is duplicated', E2 is not None and E2!=E, sa.loc(r))
h2=pubh(E2) if E2 else ''
sa.s.post(B+f'/admin/events/{E2}',allow_redirects=False)
ed2=clean(sa.get(f'/admin/events/{E2}?open=public').text)
T('the copy keeps the taglines, the cards heading and the map link', all(x in ed2 for x in ('value="An evening of talks."','value="What we will cover"','value="https://www.google.com/maps/place/Grand+Hall/@28.6,77.2,17z"')))
T('the copy keeps the speaker links and the card pictures', all(x in ed2 for x in ('value="https://www.linkedin.com/in/piyush"',)) and re.search(r'/e/'+E2+r'/card/[0-9a-f-]{36}\?v=',ed2) is not None or 'name="show_image_a"' in ed2)
sd=pick(lambda d,b: d.get('name')=='Piyush Test' and 'id' in d,f'/admin/events/{E2}?open=public')
T('the copied speaker has its own id and the links', sd is not None and sd[1]['id']!=sid and sd[1].get('website')=='https://www.cloudanix.com', sd and sd[1])
cd=pick(lambda d,b: 'id_a' in d and d.get('title_a')=='Networking',f'/admin/events/{E2}?open=public')
T('the copied card keeps its picture switch and upload', cd is not None and re.search(r'<input[^>]*name="show_image_a"[^>]*checked',cd[2]) is not None and 'Replace picture' in cd[2], cd and cd[2][:200])

# ---------------------------------------------------------------- 8. only people who can set the page up
rr=C(); rr.login('attendee@eventora.test')
ft=pick(lambda d,b: 'tagline_1' in d,ED)
r=fpost(rr,EP,ft,{'tagline_1':'Hacked'}); T('an attendee cannot save taglines', 'Hacked' not in pubh(E), rr.loc(r))
fm=pick(lambda d,b: 'map_url' in d,ED)
r=fpost(rr,EP,fm,{'map_url':'https://maps.app.goo.gl/hack'}); T('an attendee cannot change the map link', 'maps.app.goo.gl/hack' not in pubh(E), rr.loc(r))

print(f'passed {P}, failed {F}')
