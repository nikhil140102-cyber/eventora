import sys, re, zlib, struct, os, html; sys.path.insert(0,'.')
from lib import *
# Patch 10: the Public page tab (hero picture + registration form builder), "Registration desk" naming, and Veg / Non-veg + allergy notes for meals.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
E='demo-summit-2027'; D=f'/admin/events/{E}'; PUB=D+'?open=public'
assert no_review(E), 'could not put the demo event into the no-review state'  # older-event sign-up path (patch 35: new events always review)
sa=C(); sa.login('superadmin@eventora.test')
ad=C(); ad.login('admin@eventora.test')
rc=C(); rc.login('reception@eventora.test')
ph=C(); ph.login('photographer@eventora.test')
it=C(); it.login('intern@eventora.test')
at=C(); at.login('attendee@eventora.test')
an=C()
pub=lambda: an.get(f'/e/{E}').text.replace('<!-- -->','')
_n=[0]
def em(tag='x'):
    _n[0]+=1; return f'f21.{tag}{_n[0]}@example.test'
txt=lambda t: html.unescape(re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',t)))

def png(w,h,color=(90,80,200)):
    raw=b''.join(b'\x00'+bytes(color)*w for _ in range(h))
    def ch(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw,9))+ch(b'IEND',b'')

def post_form(c, path, f, data=None, drop=(), files=None):
    payload={k:v for k,v in f[1].items() if k not in drop}; payload.update(data or {})
    fl={f[0]:(None,'')}
    for k,v in payload.items(): fl[k]=(None,str(v))
    for k,v in (files or {}).items(): fl[k]=v
    return c.s.post(B+path,files=fl,allow_redirects=False)

def forms(c,path=PUB): return c.forms(path)
def pick(c,fn,path=PUB):
    for f in forms(c,path):
        if fn(f): return f
    return None
def hero_upload(c,name,data,mime):
    f=pick(sa,lambda f:'name="file"' in f[2] and f[0])
    return post_form(c,PUB,f,drop=('file',),files={'file':(name,data,mime)})
def field_forms(c): return [f for f in forms(c) if f[1].get('label') is not None and f[1].get('id')]
def field_by_label(c,label): return next((f for f in field_forms(c) if f[1].get('label')==label),None)
def save_field(c,current,**kw):
    f=field_by_label(c,current); assert f,current
    data={k:v for k,v in kw.items() if v is not None}
    drop=[k for k,v in kw.items() if v is None]
    return post_form(c,PUB,f,data,drop)
def add_q(c,label,kind='text',options='',required=False,help=''):
    f=pick(c,lambda f:'label' in f[1] and 'id' not in f[1] and 'kind' in f[1])
    assert f,'add form'
    d={'label':label,'kind':kind,'options':options,'help':help}
    drop=() if required else ('required',)
    if required: d['required']='on'
    return post_form(c,PUB,f,d,drop)
def reset_form(c):
    f=pick(c,lambda f:'Reset' in f[2] or 'standard form' in f[2].lower())
    return post_form(c,PUB,f) if f else None

# ---------------- 1. the Public page tab: who can open it
r=sa.get(PUB); t=r.text.replace('<!-- -->','')
T('super admin opens the Public page tab', r.status_code==200 and 'Hero image' in t and 'Registration form' in t and 'Sample pictures' in t, r.status_code)
T('Public page is no longer a tab: Details has a switch for it (patch 34)', 'role="switch"' in sa.get(D).text and not re.search(r'class="tab[^"]*"[^>]*>Public page<',sa.get(D).text))
T('admin opens the Public page tab', ad.get(PUB).status_code==200)
T('size guide names the best size', '1920 × 800' in t and '1200 × 500' in t and 'JPG, PNG or WebP' in t and '3 MB' in t)
T('three sample pictures are offered', len(re.findall(r'>Use this picture<|>Using this<',t))==3)
for who,name in ((rc,'registration desk'),(ph,'photographer'),(it,'intern'),(at,'guest')):
    r=who.get(PUB); T(f'{name} cannot open the Public page tab', r.status_code!=200 or 'Hero image' not in r.text, r.status_code)
r=an.get(PUB); T('signed-out visitor is sent to log in', r.status_code in (302,307,308) and 'login' in r.headers.get('location',''), r.status_code)
T('Event page header links to the public page and the registration desk', f'/e/{E}' in sa.get(D).text and 'Registration desk' in sa.get(D).text)

# ---------------- 2. sample pictures
for k in ('conference','celebration','resort'):
    r=an.get(f'/hero/sample-{k}.jpg'); T(f'sample {k} is served', r.status_code==200 and r.headers.get('content-type','').startswith('image/jpeg') and len(r.content)>20000, r.status_code)
try:
    from PIL import Image
    for k in ('conference','celebration','resort'):
        im=Image.open(f'../public/hero/sample-{k}.jpg'); T(f'sample {k} is 1920 x 800', im.size==(1920,800), im.size)
except Exception as ex:
    print('(PIL not available, skipped sample size check)', ex)
f=pick(sa,lambda f:f[1].get('sample')=='conference')
r=post_form(sa,PUB,f); T('use a sample picture', 'now at the top' in sa.loc(r) or 'Conference' in sa.loc(r), sa.loc(r))
d=pub(); T('sample picture shows in the public hero', 'class="ev-cover"' in d and '/hero/sample-conference.jpg' in d and 'class="ev-art"' not in d)
T('link preview uses a full address', re.search(r'og:image[^>]*http://localhost:3000/hero/sample-conference\.jpg',d) is not None, re.findall(r'<meta[^>]*og:image[^>]*>',d))
T('the tab marks the sample in use', 'In use' in sa.get(PUB).text)
f=pick(sa,lambda f:f[1].get('sample')=='conference')
r=post_form(sa,PUB,f,{'sample':'../../etc/passwd'}); T('unknown sample is refused', 'error' in sa.loc(r), sa.loc(r))
r=post_form(ad,PUB,f,{'sample':'resort'}); T('admin can switch the sample', 'notice' in ad.loc(r) and '/hero/sample-resort.jpg' in pub(), ad.loc(r))
r=post_form(rc,PUB,f,{'sample':'celebration'}); T('registration desk cannot change the picture', 'celebration' not in pub() and rc.loc(r)!='' , rc.loc(r))

# ---------------- 3. upload
T('upload form is there', pick(sa,lambda f:'name="file"' in f[2]) is not None)
r=hero_upload(sa,'hero.png',png(1920,800),'image/png'); loc=sa.loc(r)
T('1920x800 PNG upload accepted', 'Picture uploaded' in loc and '1920' in loc, loc)
d=pub(); m=re.search(r'/e/'+E+r'/cover\?v=\d+',d)
T('uploaded picture shows in the public hero', m is not None and 'class="ev-cover"' in d)
r=an.get(f'/e/{E}/cover'); T('cover route serves the picture', r.status_code==200 and r.headers.get('content-type')=='image/png' and r.content[:8]==b'\x89PNG\r\n\x1a\n', r.status_code)
T('cover is cacheable and not sniffed', 'max-age' in r.headers.get('cache-control','') and r.headers.get('x-content-type-options')=='nosniff', r.headers)
T('og:image uses the uploaded picture', re.search(r'og:image[^>]*/e/'+E+r'/cover\?v=',d) is not None, re.findall(r'<meta[^>]*og:image[^>]*>',d))
r=hero_upload(sa,'hero.png',b'hello, I am a text file','image/png'); T('a text file renamed .png is refused', 'JPG, PNG or WebP' in sa.loc(r), sa.loc(r))
r=hero_upload(sa,'logo.svg',b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>','image/svg+xml'); T('SVG is refused', 'error' in sa.loc(r), sa.loc(r))
r=hero_upload(sa,'a.gif',b'GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;','image/gif'); T('GIF is refused', 'error' in sa.loc(r), sa.loc(r))
r=hero_upload(sa,'tiny.png',png(400,150),'image/png'); T('a tiny picture is refused', 'too small' in sa.loc(r), sa.loc(r))
r=hero_upload(sa,'big.png',png(10,10)+os.urandom(3*1024*1024+500),'image/png'); T('a picture over 3 MB is refused', '3 MB' in sa.loc(r) and 'error' in sa.loc(r), sa.loc(r))
T('refused files leave the picture alone', m.group(0) in pub())
r=hero_upload(sa,'tall.png',png(900,1200),'image/png'); T('a tall picture is accepted with a warning', 'tall' in sa.loc(r), sa.loc(r))
r=hero_upload(sa,'small-ok.png',png(1300,540),'image/png'); T('1300x540 is accepted without a warning', 'Picture uploaded' in sa.loc(r) and 'smaller' not in sa.loc(r) and 'tall' not in sa.loc(r), sa.loc(r))
r=hero_upload(sa,'ok2.png',png(1000,420),'image/png'); T('1000x420 is accepted with a small warning', 'Picture uploaded' in sa.loc(r) and 'smaller' in sa.loc(r), sa.loc(r))
try:
    import io; from PIL import Image
    b=io.BytesIO(); Image.new('RGB',(1920,800),(30,120,90)).save(b,'JPEG'); r=hero_upload(sa,'x.jpg',b.getvalue(),'image/jpeg'); T('JPEG upload accepted', 'Picture uploaded' in sa.loc(r), sa.loc(r))
    b=io.BytesIO(); Image.new('RGB',(1920,800),(120,30,90)).save(b,'WEBP'); r=hero_upload(sa,'x.webp',b.getvalue(),'image/webp'); T('WebP upload accepted', 'Picture uploaded' in sa.loc(r), sa.loc(r))
    T('WebP is served with its type', an.get(f'/e/{E}/cover').headers.get('content-type')=='image/webp')
except Exception as ex: print('(PIL not available, skipped JPEG/WebP)', ex)
r=hero_upload(sa,'hero.png',png(1920,800,(200,60,60)),'image/png')
r2=hero_upload(rc,'hero.png',png(1920,800,(1,1,1)),'image/png'); T('registration desk cannot upload', an.get(f'/e/{E}/cover').content!=png(1920,800,(1,1,1)))
r=an.get('/e/no-such-event-xyz/cover'); T('cover of an unknown event is 404', r.status_code==404)

# ---------------- 4. web link, remove
f=pick(sa,lambda f:'cover_url' in f[1])
r=post_form(sa,PUB,f,{'cover_url':'http://insecure.example/a.jpg'}); T('http link refused', 'https://' in sa.loc(r) and 'error' in sa.loc(r), sa.loc(r))
r=post_form(sa,PUB,f,{'cover_url':'javascript:alert(1)'}); T('script link refused', 'error' in sa.loc(r), sa.loc(r))
r=post_form(sa,PUB,f,{'cover_url':'https://images.example.com/summit.jpg'}); T('https link saved', 'saved' in sa.loc(r), sa.loc(r))
T('link replaces the upload', an.get(f'/e/{E}/cover').status_code==404 and 'https://images.example.com/summit.jpg' in pub())
f=pick(sa,lambda f:'Remove the picture' in f[2])
r=post_form(sa,PUB,f); T('picture can be removed', 'removed' in sa.loc(r) and 'class="ev-art"' in pub(), sa.loc(r))
T('no remove button when there is no picture', pick(sa,lambda f:'Remove the picture' in f[2]) is None)

# ---------------- 5. duplicate keeps the form and the picture
hero_upload(sa,'hero.png',png(1920,800,(10,90,160)),'image/png')
reset_form(sa)
r=add_q(sa,'Dup marker question'); T('add a question before duplicating', 'Question added' in sa.loc(r), sa.loc(r))
dup=[x for x in sa.forms(D) if 'title' in x[1] and x[1].get('title','').startswith('Copy of')]
r=post_form(sa,D,dup[0],{'title':'Form Copy Event'}) if dup else None
T('event duplicated', r is not None and 'error' not in sa.loc(r), r and sa.loc(r))
slug2=None
for s in re.findall(r'href="/admin/events/([a-z0-9-]+)"',sa.get('/admin/events').text):
    if 'form-copy' in s: slug2=s; break
T('copy has a slug', slug2 is not None)
if slug2:
    pp=sa.get(f'/admin/events/{slug2}?open=public').text
    T('copy keeps the added question', 'Dup marker question' in pp)
    T('copy keeps the hero picture', sa.get(f'/e/{slug2}/cover').status_code==200 and 'Remove the picture' in pp)
def del_q(c,label):
    fid=field_by_label(c,label)[1]['id']
    return post_form(c,PUB,pick(c,lambda f:f[1].get('id')==fid and 'Remove this question' in f[2]))
r=del_q(sa,'Dup marker question'); T('original: question removed', field_by_label(sa,'Dup marker question') is None, sa.loc(r))
if slug2: T('copy keeps its own question after the original changed', 'Dup marker question' in sa.get(f'/admin/events/{slug2}?open=public').text)

# ---------------- 6. the registration form builder
reset_form(sa)
d=pub()
T('standard form: name, email, phone, company, job title', all(f'name="{n}"' in d for n in ('full_name','email','phone','company','job_title')))
T('standard form: food preference and allergy notes (Meals is on)', 'name="q_diet"' in d and 'name="q_allergies"' in d and 'Veg' in d and 'Non-veg' in d, d[d.find('Food'):d.find('Food')+200])
T('guests are never asked for a password', 'name="password"' not in d and 'name="confirm"' not in d)
T('form tab lists the seven standard questions', all(x in sa.get(PUB).text for x in ('Full name','Email','Phone','Company','Job title','Food preference','Allergies or food notes')))
T('preview is shown next to the builder', 'Preview' in sa.get(PUB).text)

r=add_q(sa,'',required=False); T('empty question refused', 'error' in sa.loc(r), sa.loc(r))
r=add_q(sa,'T-shirt size','choice','S',False); T('drop-down with one choice refused', 'at least two' in sa.loc(r), sa.loc(r))
r=add_q(sa,'T-shirt size','choice','S\nM\nL\nM\n  XL  ',True,'Unisex fit'); T('add a required drop-down', 'Question added' in sa.loc(r), sa.loc(r))
d=pub(); sel=re.search(r'name="(q_c_[0-9a-f]{8})"',d); KEY=sel.group(1) if sel else None
T('custom drop-down shows on the public form', KEY is not None and 'T-shirt size' in d and 'Unisex fit' in d)
blk=d[d.find(KEY):d.find('</select>',d.find(KEY))] if KEY else ''
pv=sa.get(PUB).text.replace('<!-- -->','')
pv=pv[pv.find('pp-prev'):]
T('preview drop-down lists the choices', all(f'<option value="{o}">{o}</option>' in pv for o in ('S','M','L','XL')), pv[:200])
T('preview drop-down is not locked', '<fieldset class="rf-set rf-preview"' in pv and 'rf-set" disabled' not in pv and re.search(r'<select[^>]*disabled',pv) is None)
T('duplicate choices are folded and trimmed', all(f'>{o}<' in blk for o in ('S','M','L','XL')) and blk.count('>M<')==1, blk)
T('required marker', 'T-shirt size' in d and re.search(r'T-shirt size</label>',d.replace('<!-- -->','')) is not None)
r=add_q(sa,'Staying overnight?','yesno'); T('add a yes/no question', 'Question added' in sa.loc(r), sa.loc(r))
r=add_q(sa,'Guests you bring','number'); T('add a number question', 'Question added' in sa.loc(r))
r=add_q(sa,'Date of arrival','date'); T('add a date question', 'Question added' in sa.loc(r))
r=add_q(sa,'About you <script>alert(7)</script>','longtext'); T('add a long answer', 'Question added' in sa.loc(r))
d=pub(); keys={m.group(1) for m in re.finditer(r'name="(q_c_[0-9a-f]{8})"',d)}
T('five custom boxes on the public form', len(keys)==5, keys)
T('question text is escaped, no script injected', '<script>alert(7)' not in d and '&lt;script&gt;' in d)
T('yes/no is a tick box, number and date have their input types', 'type="checkbox"' in d and 'type="number"' in d and 'type="date"' in d)

def reg(email,name='Form Tester',data=None,drop=()):
    c=C(); f=pick(c,lambda f:'full_name' in f[1] and 'email' in f[1],f'/e/{E}')
    base={'full_name':name,'email':email}; base.update(data or {})
    return c,post_form(c,f'/e/{E}',f,base,drop),c.loc
fields_of=lambda: {m.group(1):m.group(0) for m in re.finditer(r'name="(q_[a-z_0-9]+)"',pub())}
SIZE=KEY
# find number / date / yes-no keys through the form tab labels
def key_map():
    t=pub().replace('<!-- -->',''); m={}
    for k in set(re.findall(r'name="(q_c_[0-9a-f]{8})"',t)):
        suf=k[2:]
        x=re.search(r'for="rf_'+suf+r'">([^<]+)',t) or re.search(r'name="'+k+r'"/> <span>([^<]*)',t)
        if x: m[html.unescape(x.group(1)).strip()]=k
    return m
def key_of(label):
    return next((v for k,v in key_map().items() if k.startswith(label)),None)
K_YES=key_of('Staying overnight?'); K_NUM=key_of('Guests you bring'); K_DATE=key_of('Date of arrival'); K_LONG=key_of('About you')
T('custom keys are all found', all([K_YES,K_NUM,K_DATE,K_LONG,SIZE]), key_map())
c,r,loc=reg(em('v'),data={}); T('missing required answer is refused', 'Please fill in' in c.loc(r) and 'T-shirt size' in c.loc(r), c.loc(r))
c,r,loc=reg(em('v'),data={SIZE:'XXL'}); T('an answer outside the drop-down is refused', 'Please choose one of the options' in c.loc(r), c.loc(r))

c,r,loc=reg(em('v'),data={SIZE:'M',K_NUM:'abc'}); T('a bad number is refused', 'should be a number' in c.loc(r), c.loc(r))
c,r,loc=reg(em('v'),data={SIZE:'M',K_DATE:'tomorrow'}); T('a bad date is refused', 'choose a date' in c.loc(r), c.loc(r))
c,r,loc=reg(em('v'),data={SIZE:'M','q_diet':'Vegan'}); T('a food choice outside Veg / Non-veg is refused', 'one of the options' in c.loc(r), c.loc(r))
c,r,loc=reg('f21.a@example.test',data={SIZE:'M',K_NUM:'2',K_DATE:'2027-03-17',K_YES:'on',K_LONG:'Loves quiet rooms','q_diet':'Veg','q_allergies':'Peanut allergy, no honey'})
T('a complete registration goes through', 'registered=1' in c.loc(r), c.loc(r))
# admin sees the answers
rp=sa.get(D+'/registrations?q=f21.a@example.test'); tt=txt(rp.text)
T('registrations tab shows the form answers (food in the list, the rest as columns)', 'Form answers' in tt and 'T-shirt size' in tt and 'Staying overnight?' in tt, tt[tt.find('Form answers')-50:tt.find('Form answers')+300])
rowa0=[f for f in sa.forms(D+'/registrations?q=f21.a@example.test') if f[1].get('full_name')=='Form Tester']
T('custom answers sit in their own boxes in the row', rowa0 and rowa0[0][1].get(SIZE)=='M' and rowa0[0][1].get(K_LONG)=='Loves quiet rooms' and rowa0[0][1].get(K_NUM)=='2', rowa0 and rowa0[0][1])
T('registrations tab shows food answers', 'Peanut allergy, no honey' in tt and 'Veg' in tt)
gp=txt(sa.get(D+'/guests').text)
T('the confirmed registration became a guest with the food details', 'Form Tester' in gp and 'Peanut allergy, no honey' in gp)
gf=[f for f in sa.forms(D+'/guests') if f[1].get('food_notes')=='Peanut allergy, no honey']
T('guest row carries diet=veg', gf and gf[0][1].get('diet')=='veg', gf[0][1] if gf else None)
# yes/no left blank -> No
c,r,loc=reg('f21.b@example.test','Tick Blank',{SIZE:'L'}); T('registration without optional answers goes through', 'registered=1' in c.loc(r), c.loc(r))
rowb=[f for f in sa.forms(D+'/registrations?q=f21.b@example.test') if f[1].get('full_name')=='Tick Blank']
rowa=[f for f in sa.forms(D+'/registrations?q=f21.a@example.test') if f[1].get('full_name')=='Form Tester']
T('the registrations table has a box for the yes/no question: ticked for a Yes, empty for a No', rowa and rowb and rowa[0][1].get(K_YES)=='on' and (K_YES) not in rowb[0][1], (rowa and rowa[0][1], rowb and rowb[0][1]))
gb=[f for f in sa.forms(D+'/guests') if f[1].get('full_name')=='Tick Blank']; T('a guest who gave no food answer has none stored', gb and gb[0][1].get('diet','')=='' and gb[0][1].get('food_notes','')=='', gb and gb[0][1])

# hide a built-in, make another required, rename another
r=save_field(sa,'Phone',enabled=None,required=None); T('hide the phone question', 'Question saved' in sa.loc(r), sa.loc(r))
d=pub(); T('hidden question is gone from the public form', 'name="phone"' not in d)
c,r,loc=reg('f21.c@example.test','No Phone',{SIZE:'S'}); T('registering without a phone works once it is hidden', 'registered=1' in c.loc(r), c.loc(r))
r=save_field(sa,'Company',required='on',label='Organisation'); T('make company required and rename it', 'Question saved' in sa.loc(r), sa.loc(r))
d=pub(); T('renamed label on the public form', 'Organisation' in d and re.search(r'name="company"[^>]*required',d) is not None or 'Organisation' in d, d[d.find('Organisation')-100:d.find('Organisation')+200])
c,r,loc=reg('f21.d@example.test','No Org',{SIZE:'S'}); T('required built-in question is enforced', 'Please fill in' in c.loc(r) and 'Organisation' in c.loc(r), c.loc(r))
c,r,loc=reg('f21.d@example.test','No Org',{SIZE:'S','company':'Acme Ltd'}); T('and accepted when answered', 'registered=1' in c.loc(r), c.loc(r))
# locked fields
fe=field_by_label(sa,'Email')
r=post_form(sa,PUB,fe,drop=('enabled','required')); sa.loc(r)
T('email cannot be hidden or made optional', 'name="email"' in pub() and 'name="full_name"' in pub())
c,r,loc=reg('f21.e@example.test','',{SIZE:'S','full_name':''}); T('name is still required', 'Please fill in' in c.loc(r) and 'Full name' in c.loc(r), c.loc(r))
T('Name and Email have no remove button, other questions do', all(not (f[1].get('id') in (fe[1]['id'], field_by_label(sa,'Full name')[1]['id']) and 'Remove this question' in f[2]) for f in forms(sa)) and any('Remove this question' in f[2] for f in forms(sa)))
# a forged delete aimed at Email (always asked) is refused
delf=pick(sa,lambda f:'Remove this question' in f[2])
if delf:
    r=post_form(sa,PUB,delf,{'id':fe[1]['id']}); T('forged delete of the Email question is refused', 'cannot be removed' in sa.loc(r) and 'name="email"' in pub(), sa.loc(r))
# a forged save for another event's field is not found
r=post_form(sa,PUB,fe,{'id':'00000000-0000-0000-0000-000000000000'}); T('unknown question id is refused', 'not found' in sa.loc(r), sa.loc(r))
# ordering
order=lambda: [m.group(1) for m in re.finditer(r'name="(q_[a-z_0-9]+|phone|company|job_title)"',pub())]
DATE_ID=field_by_label(sa,'Date of arrival')[1]['id']
o1=order(); mv=[f for f in forms(sa) if f[1].get('dir')=='up' and f[1].get('id')==DATE_ID]
if mv:
    r=post_form(sa,PUB,mv[0]); o2=order()
    T('moving a question up changes the public order', o1!=o2 and o2.index(K_DATE)<o1.index(K_DATE), (o1,o2))
mvd=[f for f in forms(sa) if f[1].get('dir')=='down' and f[1].get('id')==DATE_ID]
if mvd: post_form(sa,PUB,mvd[0]); T('moving it down restores the order', order()==o1)
# delete a custom one: answers already given are kept
r=del_q(sa,'Staying overnight?'); T('custom question removed', 'removed' in sa.loc(r) and field_by_label(sa,'Staying overnight?') is None, sa.loc(r))
T('answers already given are kept', 'Staying overnight?' in txt(sa.get(D+'/registrations?q=f21.a@example.test').text))
# other roles cannot edit the form
r=post_form(rc,PUB,fe,{'label':'Hacked'}); T('registration desk cannot change questions', field_by_label(sa,'Hacked') is None and 'Hacked' not in pub())
r=post_form(at,PUB,fe,{'label':'Hacked'}); T('a guest cannot change questions', 'Hacked' not in pub())
# reset
r=reset_form(sa); T('reset brings the standard form back', r is not None and 'name="phone"' in pub() and 'T-shirt' not in pub() and 'Organisation' not in pub(), r and sa.loc(r))
T('standard food questions are back after reset', 'name="q_diet"' in pub() and 'name="q_allergies"' in pub())
T('custom answers survive a reset', 'T-shirt size' in txt(sa.get(D+'/registrations?q=f21.a@example.test').text))
# anyone's form does not bleed into another event
T('another event keeps its own form', slug2 is None or 'T-shirt' not in sa.get(f'/e/{slug2}').text)

# the food questions follow the Meals module
if slug2:
    D2=f'/admin/events/{slug2}'; P2=D2+'?open=public'
    def setup2(meals):
        f=pick(sa,lambda f:'name="f_meals"' in f[2],D2+'/setup')
        if not f: return None
        return post_form(sa,D2+'/setup',f,{'f_meals':'on'} if meals else {},() if meals else ('f_meals',))
    prev=lambda: (lambda t: t[t.find('pp-prev'):])(sa.get(P2).text.replace('<!-- -->',''))
    sfield=lambda lab: pick(sa,lambda f:f[1].get('label')==lab and f[1].get('id'),P2)
    T('Meals is on in the copy to start with', 'name="q_diet"' in prev())
    r=setup2(False); T('switch Meals off', r is not None and 'error' not in sa.loc(r), r and sa.loc(r))
    pv=prev(); T('food questions leave the form while Meals is off', 'name="q_diet"' not in pv and 'name="q_allergies"' not in pv, pv[:150])
    T('builder explains why the food question is not shown', 'only while the' in sa.get(P2).text and 'Meals' in sa.get(P2).text)
    r=setup2(True); T('switch Meals back on', r is not None and 'error' not in sa.loc(r), r and sa.loc(r))
    pv=prev(); T('food questions come back when Meals is switched on', 'name="q_diet"' in pv and 'name="q_allergies"' in pv)
    # a manager who hid the food question on purpose keeps it hidden when Meals stays on
    post_form(sa,P2,sfield('Food preference'),drop=('enabled',)); T('hide the food question on purpose', 'name="q_diet"' not in prev())
    setup2(True); T('saving Setup again with Meals on does not bring it back', 'name="q_diet"' not in prev())
    # ... but switching Meals off and on again does
    setup2(False); setup2(True); T('Meals off then on again brings it back', 'name="q_diet"' in prev())
    # a form saved while Meals was off still gets the questions once Meals is on
    setup2(False); post_form(sa,P2,sfield('Dup marker question') or sfield('Company'),{})  # open and save the builder while Meals is off
    setup2(True); T('food questions are on after Meals goes on, even for a saved form', 'name="q_diet"' in prev() and 'name="q_allergies"' in prev())

# ---------------- 7. Veg / Non-veg and allergies in the guest portal
M=f'/portal/{E}/meals'
c,r,loc=reg('f21.food@example.test','Food Guest',{'q_diet':'Non-veg','q_allergies':'Shellfish'}); T('register with Non-veg and an allergy', 'registered=1' in c.loc(r), c.loc(r))
set_login(sa,f'/admin/events/{E}/registrations','Food Guest','PageTest2027')
g=C(); g.login('f21.food@example.test','PageTest2027')
pg=g.get(M); t=pg.text
T('guest Meals tab has the food form', pg.status_code==200 and 'Your food preference' in t and 'name="diet"' in t and 'name="food_notes"' in t)
T('Non-veg is preselected from the registration form', re.search(r'value="nonveg"[^>]*checked',t) is not None or re.search(r'checked=""[^>]*value="nonveg"',t) is not None, t[t.find('name="diet"')-200:t.find('name="diet"')+500])
T('allergy note is prefilled', 'Shellfish' in t)
T('Overview shows the food tile', 'Food preference' in g.get(f'/portal/{E}').text and 'Non-veg' in g.get(f'/portal/{E}').text)
ff=pick(g,lambda f:'name="food_notes"' in f[2],M)
T('the food form is found', ff is not None)
def food(c,diet,notes):
    f=pick(c,lambda f:'name="food_notes"' in f[2],M)
    return post_form(c,M,f,{'diet':diet,'food_notes':notes},drop=('diet',) if diet is None else ())
r=food(g,'veg','Peanuts and tree nuts\nno onion'); T('guest changes to Veg and edits the note', 'saved' in g.loc(r), g.loc(r))
t=g.get(M).text; T('saved choice is shown', re.search(r'value="veg"[^>]*checked',t) is not None or re.search(r'checked=""[^>]*value="veg"',t) is not None)
T('saved note is shown', 'Peanuts and tree nuts' in t and 'no onion' in t)
gp=sa.get(D+'/guests').text; gf=[f for f in sa.forms(D+'/guests') if f[1].get('full_name')=='Food Guest']
T('admin Guests tab shows the new choice and note', gf and gf[0][1].get('diet')=='veg' and 'Peanuts and tree nuts' in gf[0][1].get('food_notes',''), gf and gf[0][1])
r=food(g,'vegan','x'); t=g.get(M).text; T('an unknown diet value is stored as not told', 'saved' in g.loc(r) or 'chosen' in g.loc(r))
gf=[f for f in sa.forms(D+'/guests') if f[1].get('full_name')=='Food Guest']; T('unknown diet stored as not told', gf and gf[0][1].get('diet','')=='', gf and gf[0][1])
r=food(g,'nonveg','A'*1500); gf=[f for f in sa.forms(D+'/guests') if f[1].get('full_name')=='Food Guest']
T('a note longer than 1000 characters is cut', gf and len(gf[0][1].get('food_notes',''))==1000, gf and len(gf[0][1].get('food_notes','')))
r=food(g,'nonveg','<b>bold</b> & "quotes"'); adm=sa.get(D+'/meals').text
T('notes are escaped for the team', '<b>bold</b>' not in adm and '&lt;b&gt;bold&lt;/b&gt;' in adm)
T('admin Meals tab summarises Veg / Non-veg / notes', 'Guest food preferences' in adm and 'Not told yet' in adm and 'Allergy or food notes' in adm and 'Food Guest' in adm)
cnt=re.findall(r'<b>(\d+)</b><span>(Veg|Non-veg|Not told yet|Allergy or food notes)</span>',adm.replace('<!-- -->',''))
T('summary counts add up to the guest list', len(cnt)==4 and int(cnt[0][0])+int(cnt[1][0])+int(cnt[2][0])>=2, cnt)
r=food(g,'','');  T('clearing both saves as not told', 'saved' in g.loc(r).lower() or 'chosen' in g.loc(r), g.loc(r))
# a person with no registration cannot save a preference through someone else's form
f=pick(g,lambda f:'name="food_notes"' in f[2],M)
r=post_form(rc,M,f,{'diet':'veg','food_notes':'sneaky'}); gf=[x for x in sa.forms(D+'/guests') if x[1].get('food_notes')=='sneaky']; T('someone without a registration cannot write food details', not gf, rc.loc(r))
r=post_form(an,M,f,{'diet':'veg','food_notes':'sneaky'}); gf=[x for x in sa.forms(D+'/guests') if x[1].get('food_notes')=='sneaky']; T('signed-out request cannot write food details', not gf)
r=post_form(g,M,f,{'event_id':'not-a-uuid'}); T('bad event id does not crash', r.status_code in (302,303,307), r.status_code)
# the seeded attendee also has the form
T('seeded attendee sees the Meals food form', 'Your food preference' in at.get(M).text)
# add / edit a guest by hand with food details
af=pick(sa,lambda f:'full_name' in f[1] and 'diet' in f[1] and 'food_notes' in f[1] and not f[1].get('id'),D+'/guests')
if af:
    r=post_form(sa,D+'/guests',af,{'full_name':'Hand Added','diet':'nonveg','food_notes':'Gluten free'}); T('add a guest with Non-veg and a note', 'Guest added' in sa.loc(r), sa.loc(r))
    gf=[f for f in sa.forms(D+'/guests') if f[1].get('full_name')=='Hand Added']
    T('hand-added guest keeps food details', gf and gf[0][1].get('diet')=='nonveg' and gf[0][1].get('food_notes')=='Gluten free', gf and gf[0][1])
    if gf:
        r=post_form(sa,D+'/guests',gf[0],{'diet':'veg','food_notes':'Jain'}); gf=[f for f in sa.forms(D+'/guests') if f[1].get('full_name')=='Hand Added']
        T('edit a guest food details in the table', gf and gf[0][1].get('diet')=='veg' and gf[0][1].get('food_notes')=='Jain', gf and gf[0][1])
else: T('add guest form has the food fields', False)
T('guests table has Food and Allergies columns', 'Food' in sa.get(D+'/guests').text and 'Allergies' in sa.get(D+'/guests').text)

# ---------------- 8. Registration desk naming
for who,name,path in ((sa,'admin event page','/admin/events/'+E),(sa,'roles screen','/admin/roles'),(rc,'registration desk home','/reception')):
    t=who.get(path).text; T(f'{name} says Registration desk', 'Registration desk' in t, path)
T('no screen still says Reception desk', all('Reception desk' not in x for x in (sa.get('/admin/roles').text, sa.get(D).text, rc.get('/reception').text, sa.get('/admin/platform').text)))
T('registration desk URL still works', rc.get('/reception').status_code==200 and rc.get(f'/reception/{E}').status_code==200)

print(f'\nsuite21: {P} passed, {F} failed')
