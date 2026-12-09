import sys, re, os, json; sys.path.insert(0,'.')
from lib import *
from io import BytesIO
from PIL import Image, ImageDraw
# Patch 26: the registration desk is never shown the ID as uploaded (patch 28: it gets the card blurred beyond reading with only the face and name sharp), and the new
# Hotel reception role opens the documents exactly as uploaded. Hotel reception can be given to one event, to several events, or to a whole client.
# Needs the dev server on port 3000 (run.sh starts it). Uses the web pages and forms only, the way a person would.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
def clean(t): return t.replace('<!-- -->','')
def blocked(r): return r.status_code in (302,303,307,308,401,403,404) and (r.status_code in (401,403,404) or 'forbidden' in r.headers.get('location','') or 'login' in r.headers.get('location',''))
PW='Client@12345'

# a drawn ID: a face, a printed name strip, and a red band standing for the ID number that must never reach the desk
im=Image.new('RGB',(400,260),'#f4efe2'); dr=ImageDraw.Draw(im)
dr.ellipse([40,60,140,160],fill='#e0b48c'); dr.rectangle([160,70,360,90],fill='#333'); dr.rectangle([40,200,360,235],fill='#ff0000')
for bx in range(180,360,5): dr.rectangle([bx,110,bx+1+(bx//5)%3,190],fill='#000')  # a bar code: fine black lines that must be unreadable at the desk
bio=BytesIO(); im.save(bio,'PNG'); png=bio.getvalue()
pdf=b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'
FACE={'x':0.07,'y':0.18,'w':0.31,'h':0.5}; NAME={'x':0.4,'y':0.25,'w':0.5,'h':0.1}
def reds(data):
    i=Image.open(BytesIO(data)).convert('RGB'); return sum(1 for px in i.getdata() if px[0]>200 and px[1]<60 and px[2]<60)

sa=C(); sa.login('superadmin@eventora.test')

# ---------------------------------------------------------------- 1. Two clients, an admin each, events with an ID uploaded
sa.post('/admin/clients',['name','contact_name'],{'name':'Hotel Access Co'}); sa.post('/admin/clients',['name','contact_name'],{'name':'Hotel Zeta Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
ACC,ZET=ids['Hotel Access Co'],ids['Hotel Zeta Co']
sa.post('/admin/clients/'+ACC,['client_id','email','full_name'],{'full_name':'Ada Access','email':'h.access.admin@eventora.test','password':PW})
sa.post('/admin/clients/'+ZET,['client_id','email','full_name'],{'full_name':'Zed Zeta','email':'h.zeta.admin@eventora.test','password':PW})
acc=C(); acc.login('h.access.admin@eventora.test',PW)
zet=C(); zet.login('h.zeta.admin@eventora.test',PW)
def eid(c,slug): return re.search(r'name="event_id" value="([0-9a-f-]{36})"',c.get('/admin/events/'+slug).text).group(1)
EV={}
for key,c,title in (('acc1',acc,'Acc Summit'),('acc2',acc,'Acc Gala'),('zet1',zet,'Zeta Expo')):
    r=c.post('/admin/events',['title','capacity'],{'title':title,'capacity':'40'}); slug=re.search(r'/admin/events/([a-z0-9-]+)',c.loc(r)).group(1)
    EV[key]={'slug':slug,'id':eid(c,slug),'c':c,'path':'/admin/events/'+slug}
def setup(e,extra):
    f=[x for x in e['c'].forms(e['path']+'/setup') if 'kind' in x[1] and 'event_id' in x[1]][0]
    return e['c'].s.post(B+e['path']+'/setup',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**extra}.items()}},allow_redirects=False)
for e in EV.values(): setup(e,{'f_documents':'on'})
T('the three events are in the right clients', 'Acc Summit' in clean(acc.get('/admin/events').text) and 'Zeta Expo' not in clean(acc.get('/admin/events').text) and 'Zeta Expo' in clean(zet.get('/admin/events').text))
def upload(e,g,slot,kind,name,data,mime):
    ups=[x for x in e['c'].forms(e['path']+'/documents') if x[1].get('guest_id')==g and x[1].get('doc_type')==slot][0]
    fl={ups[0]:(None,''),**{a:(None,str(v)) for a,v in ups[1].items() if a!='file'},'kind':(None,kind),'consent':(None,'on'),'file':(name,data,mime)}
    return e['c'].s.post(B+e['path']+'/documents',files=fl,allow_redirects=False)
GUEST={}; DOC={}
for key,e in EV.items():
    e['c'].post(e['path']+'/guests',['full_name','company','email'],{'full_name':'Guest of '+key,'company':'GuestCo','email':key+'.guest@example.test'})
    gid=[x[1]['guest_id'] for x in e['c'].forms(e['path']+'/documents') if x[1].get('guest_id') and x[1].get('doc_type')=='identity_proof'][0]
    GUEST[key]=gid
    upload(e,gid,'identity_proof','Aadhaar','aadhaar.png',png,'image/png')
    row=[x for x in re.findall(r'<tr>(.*?)</tr>',clean(e['c'].get(e['path']+'/documents').text),re.S) if gid in x][0]
    DOC[key]=re.search(r'href="/documents/([0-9a-f-]{36})"',row).group(1)
T('an ID is on file for each of the three events', len(DOC)==3 and len(set(DOC.values()))==3, DOC)

# ---------------------------------------------------------------- 2. The new role exists and is listed
rp=clean(sa.get('/admin/roles').text)
def box(page,name):
    m=re.search(r'<input[^>]*name="%s"[^>]*>'%re.escape(name),page); return m.group(0) if m else ''
T('Roles & access lists Hotel reception', 'Hotel reception' in rp and 'Event or client' in rp, re.findall(r'Hotel reception[^<]{0,60}',rp)[:2])
T('Hotel reception holds the permission to open originals', 'checked' in box(rp,'p__hotel_reception__document.original'), box(rp,'p__hotel_reception__document.original'))
T('Hotel reception also works the desk and checks IDs', all('checked' in box(rp,'p__hotel_reception__'+p) for p in ('reception.desk','reception.id_check')))
T('the Registration desk, Intern and Photographer do not hold it', all('checked' not in box(rp,'p__%s__document.original'%k) for k in ('reception','intern','photographer','event_manager')), [box(rp,'p__%s__document.original'%k) for k in ('reception','intern')])
T('the permission is described in plain words', 'open guests' in rp and 'exactly as they were uploaded' in rp)

# ---------------------------------------------------------------- 3. Hand out Hotel reception: one event, a whole client, several events
def uid_of(c,email):
    for u in dict.fromkeys(re.findall(r'href="/admin/users/([0-9a-f-]{36})"',c.get('/admin/users').text)):
        if email in c.get('/admin/users/'+u).text: return u
    return None
# a. a whole client: no event chosen
r=acc.post('/admin/users',['full_name','email','role'],{'full_name':'Olga Org','email':'h.org@eventora.test','role':'hotel_reception','password':PW})
T('an Admin can give Hotel reception to a whole client (no event)', 'error' not in acc.loc(r).lower() and uid_of(acc,'h.org@eventora.test'), acc.loc(r))
# b. one event
r=acc.post('/admin/users',['full_name','email','role'],{'full_name':'Ona One','email':'h.one@eventora.test','role':'hotel_reception','event_id':EV['acc1']['id'],'password':PW})
T('an Admin can give Hotel reception to one event', 'error' not in acc.loc(r).lower() and uid_of(acc,'h.one@eventora.test'), acc.loc(r))
# c. the Zeta admin does the same for their client
r=zet.post('/admin/users',['full_name','email','role'],{'full_name':'Zora Zeta','email':'h.zorg@eventora.test','role':'hotel_reception','password':PW})
T('the other client\'s Admin can give it to their whole client too', 'error' not in zet.loc(r).lower() and uid_of(zet,'h.zorg@eventora.test'), zet.loc(r))
# d. several events: one person, two memberships (Acc Summit and Zeta Expo), by the Super Admin
r=sa.post('/admin/users',['full_name','email','role'],{'full_name':'Mia Multi','email':'h.multi@eventora.test','role':'hotel_reception','event_id':EV['acc1']['id'],'client_id':ACC,'password':PW})
mu=uid_of(sa,'h.multi@eventora.test'); T('the Super Admin invites a Hotel reception person to one event', mu is not None, sa.loc(r))
af=[x for x in sa.forms('/admin/users/'+mu) if 'role' in x[1] and 'event_id' in x[1] and x[1].get('user_id')==mu]
T('the person\'s page has a form to add another role', len(af)>=1, [x[1] for x in sa.forms('/admin/users/'+mu)][:3])
r=sa.s.post(B+'/admin/users/'+mu,files={af[0][0]:(None,''),**{k:(None,str(v)) for k,v in {**af[0][1],'role':'hotel_reception','event_id':EV['zet1']['id'],'client_id':ZET}.items()}},allow_redirects=False)
T('a second event can be added to the same person', 'role added' in sa.loc(r).lower() or 'added' in sa.loc(r).lower(), sa.loc(r))
# e. rules that stay: other event roles still need an event, and a hotel person cannot be given to an event of another client by an Admin
r=acc.post('/admin/users',['full_name','email','role'],{'full_name':'Ivy Intern','email':'h.intern@eventora.test','role':'intern','password':PW}); T('an Intern still needs an event', 'is for one event' in acc.loc(r), acc.loc(r))
r=acc.post('/admin/users',['full_name','email','role'],{'full_name':'Foreign Hotel','email':'h.foreign@eventora.test','role':'hotel_reception','event_id':EV['zet1']['id'],'password':PW}); T('an Admin cannot give Hotel reception on another client\'s event', 'not found' in acc.loc(r).lower() or 'different client' in acc.loc(r).lower(), acc.loc(r))
T('the new-person form describes the option', 'one event or a whole client' in clean(acc.get('/admin/users').text), '')
# f. a Registration desk person for Acc Summit, to compare
r=acc.post('/admin/users',['full_name','email','role'],{'full_name':'Dina Desk','email':'h.desk@eventora.test','role':'reception','event_id':EV['acc1']['id'],'password':PW})

def login(email):
    c=C(); c.login(email,PW); return c
h_org=login('h.org@eventora.test'); h_one=login('h.one@eventora.test'); h_zorg=login('h.zorg@eventora.test'); h_multi=login('h.multi@eventora.test'); desk=login('h.desk@eventora.test')
demo_h=C(); demo_h.login('hotelreception@eventora.test')

# ---------------------------------------------------------------- 4. Hotel reception opens the document exactly as uploaded, only where it was given
def opens(c,key):
    r=c.get('/documents/'+DOC[key]); return r.status_code==200 and r.content==png
T('whole client: opens the originals of both of that client\'s events', opens(h_org,'acc1') and opens(h_org,'acc2'))
T('whole client: not the other client\'s', not opens(h_org,'zet1') and h_org.get('/documents/'+DOC['zet1']).status_code==403, h_org.get('/documents/'+DOC['zet1']).status_code)
T('one event: opens that event\'s original, not the other event of the same client', opens(h_one,'acc1') and h_one.get('/documents/'+DOC['acc2']).status_code==403, h_one.get('/documents/'+DOC['acc2']).status_code)
T('several events: opens each event it was given, not the one it was not', opens(h_multi,'acc1') and opens(h_multi,'zet1') and h_multi.get('/documents/'+DOC['acc2']).status_code==403, h_multi.get('/documents/'+DOC['acc2']).status_code)
T('the other client\'s whole-client person reaches only their own', opens(h_zorg,'zet1') and h_zorg.get('/documents/'+DOC['acc1']).status_code==403 and h_zorg.get('/documents/'+DOC['acc2']).status_code==403)
T('the original comes with the right headers (not cached, framed only by our pages)', (lambda r: 'no-store' in r.headers.get('cache-control','') and r.headers.get('x-frame-options')=='SAMEORIGIN')(h_org.get('/documents/'+DOC['acc1'])))
T('the demo Hotel reception person has no document in a different event', demo_h.get('/documents/'+DOC['acc1']).status_code==403)
T('the Registration desk never gets the original', desk.get('/documents/'+DOC['acc1']).status_code==403, desk.get('/documents/'+DOC['acc1']).status_code)
T('the other client\'s Admin cannot open it either', zet.get('/documents/'+DOC['acc1']).status_code in (403,404), zet.get('/documents/'+DOC['acc1']).status_code)
T('and not without logging in', requests.get(B+'/documents/'+DOC['acc1'],allow_redirects=False).status_code in (401,403))
for who,c in (('the Photographer','photographer@eventora.test'),('the Client','client@eventora.test'),('the Vendor','vendor@eventora.test'),('the Intern','intern@eventora.test'),('the Registration desk (demo)','reception@eventora.test')):
    x=C(); x.login(c); T(who+' cannot open another event\'s ID', x.get('/documents/'+DOC['acc1']).status_code in (401,403,404))

# ---------------------------------------------------------------- 5. The registration desk gets only the face
T('before anything is marked the desk has nothing to show', desk.get('/documents/'+DOC['acc1']+'/desk?part=face').status_code in (404,),desk.get('/documents/'+DOC['acc1']+'/desk?part=face').status_code)
# Hotel reception marks the face (and the name) on the picture
mp=h_org.get('/documents/'+DOC['acc1']+'/mark'); T('Hotel reception opens the marking page', mp.status_code==200 and 'Draw the face' in clean(mp.text), mp.status_code)
r=h_org.post('/documents/'+DOC['acc1']+'/mark',['face','name'],{'face':json.dumps(FACE),'name':json.dumps(NAME)})
T('marking the face and the name is saved', 'Saved' in h_org.loc(r), h_org.loc(r))
T('the other client\'s hotel person cannot open the marking page', blocked(h_zorg.get('/documents/'+DOC['acc1']+'/mark')) or h_zorg.get('/documents/'+DOC['acc1']+'/mark').status_code in (403,404))
fc=desk.get('/documents/'+DOC['acc1']+'/desk?part=face')
fim=None
try: fim=Image.open(BytesIO(fc.content)); fim.load()
except Exception: pass
T('now the desk gets a JPEG of the face', fc.status_code==200 and fc.headers.get('content-type')=='image/jpeg' and fim is not None and fim.format=='JPEG', (fc.status_code,fc.headers.get('content-type')))
T('it is only the marked part (smaller than the card)', fim is not None and fim.size[0]<=130 and fim.size[1]<=135, fim.size if fim else None)
T('nothing of the red ID-number band is in it', fim is not None and reds(fc.content)==0, reds(fc.content) if fim else None)
T('the face picture carries no metadata and is not cached', fim is not None and not fim.info.get('exif') and 'no-store' in fc.headers.get('cache-control',''))
nc=desk.get('/documents/'+DOC['acc1']+'/desk?part=name'); T('and the thin name strip', nc.status_code==200 and Image.open(BytesIO(nc.content)).size[1]<=60 and reds(nc.content)==0, nc.status_code)
T('the desk still cannot get the original', desk.get('/documents/'+DOC['acc1']).status_code==403)
T('an event the desk person is not on gives nothing', desk.get('/documents/'+DOC['acc2']+'/desk?part=face').status_code==403 and desk.get('/documents/'+DOC['zet1']+'/desk?part=face').status_code==403)
T('a made-up part is refused', desk.get('/documents/'+DOC['acc1']+'/desk?part=original').status_code==400)

# ---- 5b. Patch 28: the whole card, blurred beyond reading, with only the face and the printed name sharp
import numpy as np
cd_=desk.get('/documents/'+DOC['acc1']+'/desk?part=card')
cim=None
try: cim=Image.open(BytesIO(cd_.content)); cim.load()
except Exception: pass
T('the desk gets the card as a JPEG the size of the original', cd_.status_code==200 and cd_.headers.get('content-type')=='image/jpeg' and cim is not None and cim.size==(400,260), (cd_.status_code,cim.size if cim else None))
T('it is not the original file and not the plain face', cd_.content!=png and cd_.content!=fc.content)
T('the card carries no metadata and is not cached', cim is not None and not cim.info.get('exif') and 'no-store' in cd_.headers.get('cache-control','') and 'private' in cd_.headers.get('cache-control',''))
T('no part at all gives the card too', desk.get('/documents/'+DOC['acc1']+'/desk').content==cd_.content)
orig=np.asarray(Image.open(BytesIO(png)).convert('RGB')).astype(int); card=np.asarray(cim.convert('RGB')).astype(int) if cim else None
def box_px(b,W=400,H=260): return int(b['x']*W),int(b['y']*H),int((b['x']+b['w'])*W),int((b['y']+b['h'])*H)
def inner(b,m=8):
    x0,y0,x1,y1=box_px(b); return x0+m,y0+m,x1-m,y1-m
def diff(a,b,r): x0,y0,x1,y1=r; return float(np.abs(a[y0:y1,x0:x1]-b[y0:y1,x0:x1]).mean())
if card is not None:
    T('the face area is sharp: it matches the original', diff(orig,card,inner(FACE))<10, diff(orig,card,inner(FACE)))
    T('the printed name area is sharp too', diff(orig,card,inner(NAME,4))<12, diff(orig,card,inner(NAME,4)))
    def worst_edge(a,r):
        x0,y0,x1,y1=r; g=a[y0:y1,x0:x1].mean(axis=2); return float(max(np.abs(np.diff(g,axis=0)).max(),np.abs(np.diff(g,axis=1)).max()))
    band=(40,190,360,245); bars=(185,100,355,200)
    T('in the original the ID-number band and the bar code have hard edges (the test is meaningful)', worst_edge(orig,band)>80 and worst_edge(orig,bars)>150, (worst_edge(orig,band),worst_edge(orig,bars)))
    T('on the card the ID-number band has no hard edge left', worst_edge(card,band)<25, worst_edge(card,band))
    T('on the card the bar code cannot be seen: no line is left', worst_edge(card,bars)<25, worst_edge(card,bars))
    T('the bar code area is a smooth wash, not lines', float(card[110:190,200:340].mean(axis=2).std())<40 and float(orig[110:190,200:340].mean(axis=2).std())>60)
    # whatever is outside the two clear boxes is far from the original: a sharp copy of the whole card would match, a blurred one does not
    mask=np.ones(orig.shape[:2],bool)
    for b in (FACE,NAME):
        x0,y0,x1,y1=box_px(b); mask[max(0,y0-6):y1+6,max(0,x0-6):x1+6]=False
    T('outside the clear boxes the card is no longer the original picture', float(np.abs(orig-card)[mask].mean())>6, float(np.abs(orig-card)[mask].mean()))
T('a person without the permission gets no card', blocked(C().get('/documents/'+DOC['acc1']+'/desk?part=card')) and h_zorg.get('/documents/'+DOC['acc1']+'/desk?part=card').status_code==403)
T('an event the desk person is not on gives no card', desk.get('/documents/'+DOC['acc2']+'/desk?part=card').status_code==403 and desk.get('/documents/'+DOC['zet1']+'/desk?part=card').status_code==403)
T('Hotel reception can preview the card (and the desk cannot get the original from it)', h_org.get('/documents/'+DOC['acc1']+'/desk?part=card').status_code==200 and desk.get('/documents/'+DOC['acc1']).status_code==403)
mp=clean(h_org.get('/documents/'+DOC['acc1']+'/mark').text)
T('the marking page shows the blurred card as the desk sees it', 'part=card' in mp and 'blurred' in mp.lower(), '')

# the desk scans a pass: the answer carries the face view, never a link to the original
g1=GUEST['acc1']
dpg=desk.get('/reception/'+EV['acc1']['slug']); T('the desk person opens the desk page', dpg.status_code==200, dpg.status_code)
SID=action_id(dpg.text,'scan'); CID=action_id(dpg.text,'confirm')
r=call_action(desk,'/reception/'+EV['acc1']['slug'],SID,[EV['acc1']['slug'],pass_code(g1)])
T('the desk\'s scan answers with the face view and the registered name', r.get('kind')=='verify' and r.get('view')=='desk' and r['docs'][0]['view']=='desk' and r['docs'][0]['hasName'] is True and r.get('name')=='Guest of acc1', r)
T('the answer does not give away the document link or any file name', 'aadhaar.png' not in json.dumps(r) and DOC['acc1'] in json.dumps(r) and 'blob' not in json.dumps(r))
dpage=clean(dpg.text)
T('the desk page has no ID column', 'ID documents' not in dpage)

# Hotel reception scans the same pass and gets the document
hpg=h_org.get('/reception/'+EV['acc1']['slug']); T('Hotel reception opens the desk page', hpg.status_code==200, hpg.status_code)
HSID=action_id(hpg.text,'scan'); HCID=action_id(hpg.text,'confirm')
r=call_action(h_org,'/reception/'+EV['acc1']['slug'],HSID,[EV['acc1']['slug'],pass_code(g1)])
T('Hotel reception\'s scan answers with the original view', r.get('kind')=='verify' and r.get('view')=='original' and r['docs'][0]['view']=='original' and r['docs'][0]['hasName'] is False, r)
hp=clean(hpg.text)
T('Hotel reception sees an ID documents column with a link to the original', 'ID documents' in hp and f'/documents/{DOC["acc1"]}"' in hp, re.findall(r'ID documents[^<]{0,40}',hp)[:1])
T('and a Desk view link to choose what the desk sees', f'/documents/{DOC["acc1"]}/mark' in hp and 'Desk view' in hp)
r=call_action(h_org,'/reception/'+EV['acc1']['slug'],HCID,[EV['acc1']['slug'],g1,'matched'])
T('Hotel reception can confirm the match and check the guest in', r.get('kind')=='arrived' and r.get('matched') is True, r)
T('the desk now sees the guest as already in', call_action(desk,'/reception/'+EV['acc1']['slug'],SID,[EV['acc1']['slug'],pass_code(g1)]).get('kind')=='already')
# not allowed: hotel reception of another client scanning this event
x=call_action(h_zorg,'/reception/'+EV['zet1']['slug'],action_id(h_zorg.get('/reception/'+EV['zet1']['slug']).text,'scan'),[EV['acc2']['slug'],pass_code(GUEST['acc2'])])
T('Hotel reception of another client cannot scan this client\'s pass', not (isinstance(x,dict) and x.get('kind') in ('verify','arrived')), x)

# ---------------------------------------------------------------- 6. Limits on what can be marked
d2=DOC['acc2']
def mark(c,doc,face,name=''): return c.post('/documents/'+doc+'/mark',['face','name'],{'face':json.dumps(face) if face is not None else '','name':name if isinstance(name,str) else json.dumps(name)})
r=mark(h_org,d2,{'x':0,'y':0,'w':1,'h':1}); T('a face box covering the whole card is refused', 'error' in h_org.loc(r).lower(), h_org.loc(r))
r=mark(h_org,d2,{'x':0.05,'y':0.05,'w':0.9,'h':0.5}); T('so is one covering most of it', 'error' in h_org.loc(r).lower(), h_org.loc(r))
r=mark(h_org,d2,'not json'); T('and nonsense', 'error' in h_org.loc(r).lower(), h_org.loc(r))
r=mark(h_org,d2,{'x':0.07,'y':0.18,'w':0.001,'h':0.001}); T('and a tiny dot', 'error' in h_org.loc(r).lower(), h_org.loc(r))
T('nothing was saved by those', h_org.get('/documents/'+d2+'/desk?part=face').status_code==404)
r=mark(h_org,d2,FACE,{'x':0,'y':0,'w':1,'h':0.9}); T('a name strip as big as the card is refused', 'error' in h_org.loc(r).lower(), h_org.loc(r))
T('and the face was not saved either', h_org.get('/documents/'+d2+'/desk?part=face').status_code==404)
r=mark(h_org,d2,FACE); T('a face alone is fine', 'Saved' in h_org.loc(r), h_org.loc(r))
T('with no name strip the desk gets none', h_org.get('/documents/'+d2+'/desk?part=name').status_code==404)
r=mark(h_org,d2,{'x':0.9,'y':0.9,'w':0.5,'h':0.5}); T('a box that runs off the card is cut to the card, or refused if too small', 'Saved' in h_org.loc(r) or 'error' in h_org.loc(r).lower(), h_org.loc(r))

# a PDF cannot be cut
pg_pdf=GUEST['zet1']
upload(EV['zet1'],pg_pdf,'address_proof','Passport','pass.pdf',pdf,'application/pdf')
row=[x for x in re.findall(r'<tr>(.*?)</tr>',clean(zet.get(EV['zet1']['path']+'/documents').text),re.S) if pg_pdf in x][0]
pdfdoc=[d for d in re.findall(r'href="/documents/([0-9a-f-]{36})"',row) if d!=DOC['zet1']][0]
mp=h_zorg.get('/documents/'+pdfdoc+'/mark'); T('the marking page says a PDF cannot be cut', mp.status_code==200 and 'PDF' in clean(mp.text) and 'cannot be cut' in clean(mp.text), mp.status_code)
T('Hotel reception still opens the PDF as uploaded', h_zorg.get('/documents/'+pdfdoc).status_code==200 and h_zorg.get('/documents/'+pdfdoc).content==pdf)
T('the desk gets nothing from a PDF', blocked(C().get('/documents/'+pdfdoc+'/desk?part=face')) and h_zorg.get('/documents/'+pdfdoc+'/desk?part=face').status_code==404)
zet.post('/admin/users',['full_name','email','role'],{'full_name':'Zia Desk','email':'h.zdesk@eventora.test','role':'reception','event_id':EV['zet1']['id'],'password':PW})
zdesk=login('h.zdesk@eventora.test')
zpg=zdesk.get('/reception/'+EV['zet1']['slug']); zs=action_id(zpg.text,'scan')
# the Zeta guest has a JPG-less ID? they have the PNG identity doc; mark nothing, so the desk has no usable picture
r=call_action(zdesk,'/reception/'+EV['zet1']['slug'],zs,[EV['zet1']['slug'],pass_code(pg_pdf)])
T('a guest whose IDs the desk cannot show is checked in with a note', r.get('kind')=='arrived' and r.get('noPicture') is True and not r.get('noId'), r)
T('and the log says why', 'no usable ID picture' in clean(zet.get('/admin/audit?area=registrations').text) or 'no usable ID picture' in clean(sa.get('/admin/audit?area=registrations').text))

# ---------------------------------------------------------------- 7. Forged calls
mk=h_org.find('/documents/'+DOC['acc1']+'/mark',['face','name']); sdesk=[x for x in h_org.forms('/documents/'+DOC['acc1']+'/mark') if x[1].get('id')==DOC['acc1'] and 'face' not in x[1]][0]
def forged(c,aid,doc,extra=None):
    files={aid:(None,''),'id':(None,doc),**{k:(None,v) for k,v in (extra or {}).items()}}
    return c.s.post(B+'/documents/'+doc+'/mark',files=files,allow_redirects=False)
for who,c in (('the Registration desk',desk),('the Intern',C()),('another client\'s Admin',zet),('another client\'s hotel person',h_zorg)):
    if who=='the Intern': c.login('intern@eventora.test')
    r=forged(c,mk[0],DOC['acc1'],{'face':json.dumps({'x':0,'y':0,'w':0.5,'h':0.5}),'name':''}); T(who+' cannot save a face box by calling the action', blocked(r) or 'Saved' not in c.loc(r), c.loc(r))
    r=forged(c,sdesk[0],DOC['acc1']); T(who+' cannot reset the search by calling the action', blocked(r) or 'found' not in c.loc(r).lower(), c.loc(r))
T('nothing was changed by the forged calls', desk.get('/documents/'+DOC['acc1']+'/desk?part=face').status_code==200 and (lambda b: b==fc.content)(desk.get('/documents/'+DOC['acc1']+'/desk?part=face').content))
T('and the desk still gets the same face', Image.open(BytesIO(desk.get('/documents/'+DOC['acc1']+'/desk?part=face').content)).size==fim.size)
T('the desk person cannot open the marking page', blocked(desk.get('/documents/'+DOC['acc1']+'/mark')) or desk.get('/documents/'+DOC['acc1']+'/mark').status_code in (403,404))

# ---------------------------------------------------------------- 8. A new upload clears what was marked
upload(EV['acc1'],GUEST['acc1'],'identity_proof','Aadhaar','again.png',png,'image/png')
T('after a new upload the old boxes are gone, so the desk gets nothing until it is marked again', desk.get('/documents/'+DOC['acc1']+'/desk?part=face').status_code==404, desk.get('/documents/'+DOC['acc1']+'/desk?part=face').status_code)
row=[x for x in re.findall(r'<tr>(.*?)</tr>',clean(acc.get(EV['acc1']['path']+'/documents').text),re.S) if GUEST['acc1'] in x][0]
newdoc=re.search(r'href="/documents/([0-9a-f-]{36})"',row).group(1)
T('the documents tab shows the desk-view status', 'Desk' in row, re.findall(r'Desk[^<]{0,40}',row)[:3])
st=h_org.get('/documents/'+newdoc+'/desk?part=name'); T('a replaced document has no name strip until one is marked', st.status_code==404, st.status_code)

# ---------------------------------------------------------------- 9. What Hotel reception cannot do
for path in ('/admin/roles','/admin/audit','/admin/users','/admin/clients','/admin/platform','/admin/emails'):
    T('Hotel reception cannot open '+path, blocked(h_org.get(path)), (path,h_org.get(path).status_code))
T('nor the admin pages of the event', blocked(h_org.get(EV['acc1']['path'])) and blocked(h_org.get(EV['acc1']['path']+'/documents')), (h_org.get(EV['acc1']['path']).status_code,h_org.get(EV['acc1']['path']+'/documents').status_code))
T('Hotel reception sees the desk list of their events only', 'Acc Summit' in clean(h_org.get('/reception').text) and 'Zeta Expo' not in clean(h_org.get('/reception').text), re.findall(r'(Acc \w+|Zeta Expo)',clean(h_org.get('/reception').text))[:5])
T('Hotel reception of one event sees only that event', 'Acc Summit' in clean(h_one.get('/reception').text) and 'Acc Gala' not in clean(h_one.get('/reception').text))
T('Hotel reception of two events sees both', 'Acc Summit' in clean(h_multi.get('/reception').text) and 'Zeta Expo' in clean(h_multi.get('/reception').text) and 'Acc Gala' not in clean(h_multi.get('/reception').text))
T('the profile page shows the role', 'Hotel reception' in clean(h_org.get('/profile').text))

# ---------------------------------------------------------------- 10. The Documents tab and the audit log
dt=clean(acc.get(EV['acc1']['path']+'/documents').text)
T('the Documents tab explains who sees what', 'Hotel reception' in dt and 'never sees the document' in dt)
au=clean(sa.get('/admin/audit?area=registrations').text)+clean(sa.get('/admin/audit').text)
T('the log records Hotel reception opening an original', 'Hotel reception opened a guest ID document as uploaded' in au, re.findall(r'Hotel reception opened[^<]{0,40}',au)[:1])
T('the log records the desk being shown the blurred card', 'Showed the registration desk a guest ID card, blurred, with only the photo and the name clear' in au, re.findall(r'Showed[^<]{0,100}',au)[:1])
T('the log records marking', 'Marked the face' in au and 'for the registration desk' in au, re.findall(r'Marked[^<]{0,80}',au)[:2])
T('the log shows Hotel reception as the role', 'Hotel reception' in au)

# ---------------------------------------------------------------- 11. The guest page tells the truth
T('the demo Hotel reception person is in the profile role order', 'Hotel reception' in clean(demo_h.get('/profile').text))
print('PASSED',P,'FAILED',F)
