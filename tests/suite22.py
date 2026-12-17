import sys, re, html; sys.path.insert(0,'.')
from lib import *
# Patch 13: delete any question, section headings, blank or standard form, restore a removed standard question,
# the form's own questions as columns on Registrations / Guests / Hosts, and meals for one guest or host (or Everyone).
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
at=C(); at.login('attendee@eventora.test')
an=C()
pub=lambda: an.get(f'/e/{E}').text.replace('<!-- -->','')
bld=lambda: sa.get(PUB).text.replace('<!-- -->','')
_n=[0]
def em(tag='x'):
    _n[0]+=1; return f'f22.{tag}{_n[0]}@example.test'
txt=lambda t: html.unescape(re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',t.replace('<!-- -->',''))))

def post_form(c, path, f, data=None, drop=()):
    payload={k:v for k,v in f[1].items() if k not in drop}; payload.update(data or {})
    fl={f[0]:(None,'')}
    for k,v in payload.items(): fl[k]=(None,str(v))
    return c.s.post(B+path,files=fl,allow_redirects=False)
def forms(c,path=PUB): return c.forms(path)
def pick(c,fn,path=PUB):
    for f in forms(c,path):
        if fn(f): return f
    return None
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
def del_q(c,label):
    fid=field_by_label(c,label)[1]['id']
    return post_form(c,PUB,pick(c,lambda f:f[1].get('id')==fid and ('Remove this' in f[2] or 'Remove the heading' in f[2])))
def reset_form(c):
    f=pick(c,lambda f:'Reset to the standard form' in f[2]); return post_form(c,PUB,f)
def blank_form(c):
    f=pick(c,lambda f:'Start from a blank form' in f[2]); return post_form(c,PUB,f)
def add_section(c,label,help=''):
    f=pick(c,lambda f:'Add heading' in f[2]); assert f,'section form'
    return post_form(c,PUB,f,{'label':label,'help':help})
def restore(c,key):
    f=pick(c,lambda f:f[1].get('key')==key); assert f,('restore form',key)
    return post_form(c,PUB,f)
def reg(email,name='Form Tester',data=None):
    c=C(); f=pick(c,lambda f:'full_name' in f[1] and 'email' in f[1],f'/e/{E}')
    base={'full_name':name,'email':email}; base.update(data or {})
    return c,post_form(c,f'/e/{E}',f,base)
def key_map():
    t=pub(); m={}
    for k in set(re.findall(r'name="(q_c_[0-9a-f]{8})"',t)):
        suf=k[2:]
        x=re.search(r'for="rf_'+suf+r'">([^<]+)',t) or re.search(r'name="'+k+r'"/> <span>([^<]*)',t)
        if x: m[html.unescape(x.group(1)).strip()]=k
    return m
def key_of(label): return next((v for k,v in key_map().items() if k.startswith(label)),None)
def rows(c,path,fn): return [f for f in c.forms(path) if fn(f)]
ths=lambda t: [html.unescape(x).strip() for x in re.findall(r'<th[^>]*>([^<]*)</th>',t.replace('<!-- -->',''))]

# ================= A. delete any question, bring it back
reset_form(sa)
b=bld()
T('standard form: no restore panel yet', 'class="pp-restore"' not in b)
T('Name and Email cannot be removed, the other five can', b.count('aria-label="Remove this question"')==5, b.count('aria-label="Remove this question"'))
for lab,nm in (('Phone','phone'),('Company','company'),('Job title','job_title')):
    r=del_q(sa,lab); T(f'remove the standard question {lab}', 'removed' in sa.loc(r) and field_by_label(sa,lab) is None, sa.loc(r))
    T(f'{lab} is gone from the public form', f'name="{nm}"' not in pub())
r=del_q(sa,'Food preference'); T('remove the food preference question', 'removed' in sa.loc(r) and 'name="q_diet"' not in pub(), sa.loc(r))
r=del_q(sa,'Allergies or food notes'); T('remove the allergy question', 'removed' in sa.loc(r) and 'name="q_allergies"' not in pub(), sa.loc(r))
b=bld()
T('the restore panel lists the five removed questions', 'class="pp-restore"' in b and all(f'Bring back {x}' in b for x in ('Phone','Company','Job title','Food preference','Allergies or food notes')))
c,r=reg(em('a'),'Only Name'); T('a form with only name and email accepts a registration', 'registered=1' in c.loc(r), c.loc(r))
r=restore(sa,'phone'); T('bring Phone back', 'back on the form' in sa.loc(r) and 'name="phone"' in pub(), sa.loc(r))
T('Phone is back at the end of the form', [x[1].get('label') for x in field_forms(sa)][-1]=='Phone', [x[1].get('label') for x in field_forms(sa)])
f=pick(sa,lambda f:f[1].get('key')=='phone')
T('Phone no longer in the restore panel', f is None)
# forged restores
tmpl=pick(sa,lambda f:f[1].get('key')=='company')
r=post_form(sa,PUB,tmpl,{'key':'phone'}); T('restoring a question that is already there adds nothing', 'already on the form' in sa.loc(r) and pub().count('name="phone"')==1, sa.loc(r))
r=post_form(sa,PUB,tmpl,{'key':'full_name'}); T('forged restore of Name is refused', 'not found' in sa.loc(r), sa.loc(r))
r=post_form(sa,PUB,tmpl,{'key':'c_deadbeef'}); T('forged restore of an unknown question is refused', 'not found' in sa.loc(r), sa.loc(r))
for k in ('company','job_title','diet','allergies'): restore(sa,k)
T('all standard questions are back', all(x in pub() for x in ('name="phone"','name="company"','name="job_title"','name="q_diet"','name="q_allergies"')))
r=del_q(sa,'Company'); T('a removed standard question can be removed again after restore', 'removed' in sa.loc(r))
reset_form(sa)
T('reset brings the removed ones back', 'name="company"' in pub() and 'class="pp-restore"' not in bld())
# other roles
delf=pick(sa,lambda f:'Remove this question' in f[2]); r=post_form(rc,PUB,delf); T('registration desk cannot remove a question', 'removed' not in rc.loc(r) and field_by_label(sa,'Phone') is not None, rc.loc(r))

# ================= B. a blank form
r=blank_form(sa); T('start from a blank form', 'only Name and Email' in sa.loc(r), sa.loc(r))
d=pub()
T('blank form has only name and email', 'name="full_name"' in d and 'name="email"' in d and 'name="password"' not in d and not any(f'name="{x}"' in d for x in ('phone','company','job_title','q_diet','q_allergies')))
b=bld(); T('the blank form builder shows the five standard questions to bring back', 'class="pp-restore"' in b and 'Bring back Job title' in b)
T('only two question cards on a blank form', len(field_forms(sa))==2, [x[1].get('label') for x in field_forms(sa)])
r=add_q(sa,'Badge name','text',required=True); T('add a question to the blank form', 'Question added' in sa.loc(r), sa.loc(r))
c,r=reg(em('b'),'Badge Person'); T('a missing required answer is refused on the blank form', 'Please fill in' in c.loc(r) and 'Badge name' in c.loc(r), c.loc(r))
K_BADGE=key_of('Badge name'); T('badge key found', bool(K_BADGE), key_map())
c,r=reg(em('c'),'Badge Person',{K_BADGE:'BP'}); T('registration works on the blank form', 'registered=1' in c.loc(r), c.loc(r))
restore(sa,'diet'); restore(sa,'allergies')
T('food questions can be brought back into the blank form', 'name="q_diet"' in pub() and 'name="q_allergies"' in pub())
r=blank_form(sa); r=blank_form(sa); T('starting blank twice is harmless', len(field_forms(sa))==2)
reset_form(sa)
T('reset after a blank form brings the standard form back', all(x in pub() for x in ('name="phone"','name="company"','name="job_title"')) and 'Badge name' not in pub())

# ================= C. section headings
r=add_section(sa,''); T('a heading needs a title', 'Please write the heading' in sa.loc(r), sa.loc(r))
r=add_section(sa,'Travel & stay <b>x</b>','Tell us how you reach us.'); T('add a section heading', 'Section added' in sa.loc(r), sa.loc(r))
d=pub()
T('the heading shows on the public form, escaped', 'class="rf-sec"' in d and 'Travel &amp; stay &lt;b&gt;x&lt;/b&gt;' in d and '<b>x</b>' not in d and 'Tell us how you reach us.' in d)
T('the heading asks nothing', len(re.findall(r'name="q_c_',d))==0, re.findall(r'name="q_c_[^"]*"',d))
b=bld(); T('builder marks it as a section heading and previews it', 'Section heading' in b and b.count('rf-sec')>=1 and 'Text under the heading' in b)
sec=field_by_label(sa,'Travel & stay <b>x</b>'); T('section card found', bool(sec))
T('a section card has no type or Required switch', 'name="kind"' not in sec[2] and 'name="required"' not in sec[2] and 'name="enabled"' in sec[2])
r=save_field(sa,'Travel & stay <b>x</b>',label='Travel and stay',help='Flights, cabs and rooms.',enabled='on'); T('edit the heading', 'saved' in sa.loc(r).lower(), sa.loc(r))
T('the new wording shows', 'Travel and stay' in pub() and 'Flights, cabs and rooms.' in pub() and 'Tell us how you reach us.' not in pub())
# order
ids=lambda: re.findall(r'id="field-([0-9a-f-]{36})"',bld())
sid=field_by_label(sa,'Travel and stay')[1]['id']; before=ids()
mv=pick(sa,lambda f:f[1].get('id')==sid and f[1].get('dir')=='up'); r=post_form(sa,PUB,mv); after=ids()
T('a heading can be moved up', before.index(sid)-1==after.index(sid), (before.index(sid),after.index(sid)))
r=add_q(sa,'Arrival airport','text'); T('add a question under it', 'Question added' in sa.loc(r))
# registration with a heading in the form
K_AIR=key_of('Arrival airport')
c,r=reg(em('d'),'Heading Person',{K_AIR:'JAI'}); T('registration works with a heading on the form', 'registered=1' in c.loc(r), c.loc(r))
tt=txt(sa.get(D+'/registrations?q=Heading Person').text)
T('the heading is never stored as an answer', 'Travel and stay' not in tt.split('Heading Person',1)[-1][:600], tt[:300])
# hide then delete
r=save_field(sa,'Travel and stay',enabled=None); T('a heading can be switched off', 'Travel and stay' not in pub(), sa.loc(r))
r=del_q(sa,'Travel and stay'); T('delete the heading', 'Section removed' in sa.loc(r) and field_by_label(sa,'Travel and stay') is None, sa.loc(r))
# too long
r=add_section(sa,'H'*200); T('a long heading is cut to 80 characters', 'Section added' in sa.loc(r) and ('H'*81) not in bld() and ('H'*80) in bld())
del_q(sa,'H'*80)
# other roles and forged section
sf=pick(sa,lambda f:'Add heading' in f[2]); r=post_form(rc,PUB,sf,{'label':'Desk heading'}); T('registration desk cannot add a heading', 'Desk heading' not in bld(), rc.loc(r))

# ================= D. the form's own questions as columns
reset_form(sa)
add_q(sa,'T-shirt size','choice','S\nM\nL')
add_q(sa,'Staying overnight?','yesno')
add_q(sa,'Guests you bring','number')
add_q(sa,'Pet <i>name</i>','text')
K_SIZE=key_of('T-shirt size'); K_YES=key_of('Staying overnight?'); K_NUM=key_of('Guests you bring'); K_PET=key_of('Pet')
T('custom keys found', all([K_SIZE,K_YES,K_NUM,K_PET]), key_map())
RG=D+'/registrations'
h=sa.get(RG).text; hh=ths(h)
T('Registrations has a column for each question the form added', all(x in hh for x in ('T-shirt size','Staying overnight?','Guests you bring')) and 'Phone' in hh and 'Company' in hh, hh)
T('a question label with markup is escaped in the header', 'Pet <i>name</i>' in hh and '<i>name</i></th>' not in h, hh)
T('the standard questions have no extra duplicate column', hh.count('Phone')==1 and hh.count('Company')==1, hh)
e1=em('r1'); c,r=reg(e1,'Column Person',{K_SIZE:'M',K_YES:'on',K_NUM:'3',K_PET:'Rex'}); T('register with answers', 'registered=1' in c.loc(r), c.loc(r))
rowf=lambda: rows(sa,RG+'?q='+e1,lambda f:f[1].get('full_name')=='Column Person')
rr=rowf(); T('row has the answers in its own boxes', rr and rr[0][1].get(K_SIZE)=='M' and rr[0][1].get(K_YES)=='on' and rr[0][1].get(K_NUM)=='3' and rr[0][1].get(K_PET)=='Rex', rr and rr[0][1])
tt=txt(sa.get(RG+'?q='+e1).text); T('answers shown as columns are not repeated in the Form answers list', 'Form answers' not in tt or 'T-shirt size' not in tt.split('Form answers',1)[1][:200], tt[:400])
# edit the row
r=post_form(sa,RG,rr[0],{K_SIZE:'L',K_NUM:'',K_PET:'Rex & Co'},drop=(K_YES,)); T('edit the answers in the row', 'saved' in sa.loc(r).lower(), sa.loc(r))
rr=rowf(); T('the edit stuck: size changed, yes/no now No, number cleared', rr and rr[0][1].get(K_SIZE)=='L' and K_YES not in rr[0][1] and rr[0][1].get(K_NUM)=='' and rr[0][1].get(K_PET)=='Rex & Co', rr and rr[0][1])
r=post_form(sa,RG,rr[0],{K_SIZE:'XXL',K_NUM:'many'}); rr=rowf()
T('a choice that is not on the list and a bad number are ignored', rr and rr[0][1].get(K_SIZE)=='' and rr[0][1].get(K_NUM)=='', rr and rr[0][1])
r=post_form(sa,RG,rr[0],{K_SIZE:'S',K_NUM:'4',K_YES:'on'}); rr=rowf()
# the guest made from the registration
gp=sa.get(D+'/guests').text; gh=ths(gp)
T('Guests has the same columns', all(x in gh for x in ('T-shirt size','Staying overnight?','Guests you bring')) and gh.index('T-shirt size')>gh.index('Allergies or notes') and gh.index('T-shirt size')<gh.index('Status'), gh)
gr=lambda: rows(sa,D+'/guests',lambda f:f[1].get('email')==e1)
g=gr(); T('the guest made from the registration got a copy of the answers it had then', g and g[0][1].get(K_SIZE)=='M' and g[0][1].get(K_YES)=='on' and g[0][1].get(K_NUM)=='3' and g[0][1].get(K_PET)=='Rex', g and g[0][1])
r=post_form(sa,D+'/guests',g[0],{K_SIZE:'M',K_NUM:'9'}); g=gr()
T('edit the answers on the guest row', g and g[0][1].get(K_SIZE)=='M' and g[0][1].get(K_NUM)=='9', g and g[0][1])
# add a guest and a host with answers
def add_person(path,name,email,data):
    f=pick(sa,lambda f:'full_name' in f[1] and 'id' not in f[1] and K_SIZE in f[1],path); assert f,('add form',path)
    return post_form(sa,path,f,dict({'full_name':name,'email':email},**data))
gem=em('g'); r=add_person(D+'/guests','Added Guest',gem,{K_SIZE:'L',K_YES:'on',K_PET:'Milo'}); T('add a guest with answers', 'added' in sa.loc(r).lower(), sa.loc(r))
g=rows(sa,D+'/guests',lambda f:f[1].get('email')==gem); T('the new guest has the answers', g and g[0][1].get(K_SIZE)=='L' and g[0][1].get(K_YES)=='on' and g[0][1].get(K_PET)=='Milo', g and g[0][1])
hp=sa.get(D+'/hosts').text; hhh=ths(hp)
T('Hosts has the same columns', all(x in hhh for x in ('T-shirt size','Staying overnight?','Guests you bring')), hhh)
hem=em('h'); r=add_person(D+'/hosts','Added Host',hem,{'side':'host',K_SIZE:'S',K_PET:'Bruno'}); T('add a host with answers', 'added' in sa.loc(r).lower(), sa.loc(r))
hr=lambda: rows(sa,D+'/hosts',lambda f:f[1].get('email')==hem)
h1=hr(); T('the host has the answers', h1 and h1[0][1].get(K_SIZE)=='S' and h1[0][1].get(K_PET)=='Bruno', h1 and h1[0][1])
r=post_form(sa,D+'/hosts',h1[0],{K_SIZE:'L',K_PET:''}); h1=hr(); T('edit a host and clear one answer', h1 and h1[0][1].get(K_SIZE)=='L' and h1[0][1].get(K_PET)=='', h1 and h1[0][1])
T('hosts are not mixed into the guest list', not rows(sa,D+'/guests',lambda f:f[1].get('email')==hem))
# add a registration at the desk
def add_reg(name,email,data):
    f=pick(sa,lambda f:'full_name' in f[1] and 'id' not in f[1] and K_SIZE in f[1],RG); assert f,'add reg form'
    return post_form(sa,RG,f,dict({'full_name':name,'email':email},**data))
rem=em('d'); r=add_reg('Desk Person',rem,{K_SIZE:'S',K_PET:'Luna'}); T('add a registration with answers', 'added' in sa.loc(r).lower() or 'registration' in sa.loc(r).lower(), sa.loc(r))
d1=rows(sa,RG+'?q='+rem,lambda f:f[1].get('full_name')=='Desk Person'); T('the desk registration kept the answers', d1 and d1[0][1].get(K_SIZE)=='S' and d1[0][1].get(K_PET)=='Luna', d1 and d1[0][1])
# a question that is switched off or removed loses its column but not its answers
r=del_q(sa,'T-shirt size'); T('remove the T-shirt question', 'removed' in sa.loc(r), sa.loc(r))
hh=ths(sa.get(RG).text); T('its column is gone from Registrations', 'T-shirt size' not in hh and 'Guests you bring' in hh, hh)
T('its column is gone from Guests and Hosts', 'T-shirt size' not in ths(sa.get(D+'/guests').text) and 'T-shirt size' not in ths(sa.get(D+'/hosts').text))
tt=txt(sa.get(RG+'?q='+e1).text); T('the answers already given are still shown', 'T-shirt size' in tt and 'Form answers' in tt, tt[:300])
r=save_field(sa,'Guests you bring',enabled=None); T('switching a question off removes its column too', 'Guests you bring' not in ths(sa.get(RG).text) and 'Guests you bring' not in ths(sa.get(D+'/guests').text))
# a section heading never becomes a column
add_section(sa,'Column heading test'); T('headings are not columns', 'Column heading test' not in ths(sa.get(RG).text))
# the desk (registration.manage) sees the columns
reset_form(sa)
T('after a reset the extra columns are gone', 'Staying overnight?' not in ths(sa.get(RG).text) and 'Staying overnight?' not in ths(sa.get(D+'/guests').text))

# ================= E. meals for one guest or host, or Everyone
MP=D+'/meals'; mt=sa.get(MP).text.replace('<!-- -->','')
T('Add a meal asks who it is for', 'For (guest, host or everyone)' in mt and 'Everyone (the whole event)' in mt)
sel=re.search(r'<select id="m_for".*?</select>',mt,re.S).group(0)
opts=re.findall(r'<option value="([0-9a-f-]{36})">([^<]*)</option>',sel); T('the guests and hosts are listed', len(opts)>=2, opts[:3])
gid,gname=opts[0]; gid2,gname2=opts[1]
addm=lambda data: post_form(sa,MP,pick(sa,lambda f:'menu' in f[1] and 'guest_id' in f[1] and 'id' not in f[1],MP),data)
r=addm({'meal':'Dinner','menu':'Chef special QA','guest_id':gid}); T('add a meal for one guest', 'Meal added for' in sa.loc(r), sa.loc(r))
mr=lambda menu: rows(sa,MP,lambda f:f[1].get('menu')==menu)
m1=mr('Chef special QA'); T('the meal row says who it is for, and counts one plate', m1 and m1[0][1].get('guest_id')==gid and m1[0][1].get('expected')=='1', m1 and m1[0][1])
r=addm({'meal':'Lunch','menu':'For all QA','guest_id':'all'}); m2=mr('For all QA'); T('add a meal for Everyone', m2 and m2[0][1].get('guest_id')=='all' and 'Meal added.' in sa.loc(r), (sa.loc(r), m2 and m2[0][1]))
r=addm({'meal':'Lunch','menu':'Forged QA','guest_id':'00000000-0000-0000-0000-000000000000'}); T('a guest that is not on the list is refused', 'Choose a guest or host from the list' in sa.loc(r) and not mr('Forged QA'), sa.loc(r))
r=post_form(sa,MP,m1[0],{'guest_id':gid2}); m1=mr('Chef special QA'); T('change who a meal is for', m1 and m1[0][1].get('guest_id')==gid2, m1 and m1[0][1])
r=post_form(sa,MP,m1[0],{'guest_id':'all'}); m1=mr('Chef special QA'); T('make it a meal for Everyone again', m1 and m1[0][1].get('guest_id')=='all', m1 and m1[0][1])
# the guest portal shows a guest their own meals and the ones for everyone
ap=[f for f in sa.forms(D+'/guests') if f[1].get('email')=='attendee@eventora.test']
if ap:
    my=ap[0][1]['id']; other=gid if gid!=my else gid2
    post_form(sa,MP,m1[0],{'guest_id':my})
    addm({'meal':'Snacks','menu':'Elsewhere QA','guest_id':other})
    pm=at.get(f'/portal/{E}/meals').text.replace('<!-- -->','')
    T('a guest sees a meal made for them', 'Chef special QA' in pm, pm[-300:])
    T('a guest sees the meals for everyone', 'For all QA' in pm)
    T('a guest does not see a meal made for another guest', 'Elsewhere QA' not in pm)
else: T('attendee is on the guest list', False, 'no guest row')
# meals-only Add an entry dialog
E_=D+'/travel?view=cab'
tf=[x for x in ad.forms(E_) if 'event_id' in x[1] and 'cab__status' in x[1]]
T('the dialog form is on the Cab page', bool(tf))
if tf:
    k,fl,_=tf[0]
    def post_trip(kinds, extra):
        parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]+[('kinds',(None,x)) for x in kinds]+[(a,(None,str(v))) for a,v in extra.items()]
        return ad.s.post(B+D+'/travel',files=parts,allow_redirects=False)
    tvt=ad.get(E_).text.replace('<!-- -->','')
    T('the dialog always has a guest picker', 'id="trip-guest"' in tvt and re.search(r'<select id="trip-guest"[^>]*required',tvt) is not None, '')
    r=post_trip(['meals'],{'guest_id':gid,'meals__meal':'Dinner','meals__menu':'Dialog guest QA'}); T('Meals alone for one guest saves and names them', 'Meal added for' in ad.loc(r) and '/meals' in ad.loc(r), ad.loc(r))
    m3=mr('Dialog guest QA'); T('it is saved for that guest, one plate', m3 and m3[0][1].get('guest_id')==gid and m3[0][1].get('expected')=='1', m3 and m3[0][1])
    r=post_trip(['cab','meals'],{'guest_id':gid2,'cab__provider':'Z Cabs','meals__menu':'Dialog combo QA'}); m4=mr('Dialog combo QA'); T('a meal ticked with a cab goes to the same guest', 'added for' in ad.loc(r) and m4 and m4[0][1].get('guest_id')==gid2, (ad.loc(r), m4 and m4[0][1]))
    r=post_trip(['meals'],{'guest_id':'00000000-0000-0000-0000-000000000000','meals__menu':'Dialog bad QA'}); T('an unknown guest is refused', 'Choose the guest or host' in ad.loc(r) and not mr('Dialog bad QA'), ad.loc(r))
# other roles cannot add a meal
r=post_form(rc,MP,pick(sa,lambda f:'menu' in f[1] and 'guest_id' in f[1] and 'id' not in f[1],MP),{'menu':'Desk meal QA','guest_id':'all'}); T('the registration desk cannot add a meal', not mr('Desk meal QA'), rc.loc(r))

# ================= F. food options for guests only while the Meals module is on
GP=D+'/guests'; HP=D+'/hosts'
T('Meals is on: Guests and Hosts have Food and Allergies columns and add-form boxes', all(x in ths(sa.get(GP).text) for x in ('Food','Allergies or notes')) and 'name="diet"' in sa.get(HP).text and 'id="g_diet"' in sa.get(GP).text)
gem2=em('m'); f=pick(sa,lambda f:'full_name' in f[1] and 'id' not in f[1] and 'diet' in f[1],GP); r=post_form(sa,GP,f,{'full_name':'Food Keeper','email':gem2,'diet':'veg','food_notes':'No nuts'})
grow=lambda: rows(sa,GP,lambda f:f[1].get('email')==gem2)
g=grow(); T('a guest with a food choice is added', g and g[0][1].get('diet')=='veg' and g[0][1].get('food_notes')=='No nuts', g and g[0][1])
ff=[x for x in at.forms(f'/portal/{E}/meals') if 'food_notes' in x[1]]; T('the guest portal has the food card while Meals is on', bool(ff))
def meals_switch(on):
    f=pick(sa,lambda f:'name="f_meals"' in f[2],D+'/setup'); assert f,'setup form'
    return post_form(sa,D+'/setup',f,{'f_meals':'on'} if on else {},() if on else ('f_meals',))
r=meals_switch(False); T('switch Meals off', 'error' not in sa.loc(r), sa.loc(r))
gp=sa.get(GP).text; hp=sa.get(HP).text
T('Meals off: no Food or Allergies columns on Guests or Hosts', 'Food' not in ths(gp) and 'Allergies or notes' not in ths(gp) and 'Food' not in ths(hp), (ths(gp),ths(hp)))
T('Meals off: no food boxes in the add forms', 'id="g_diet"' not in gp and 'id="g_food"' not in gp and 'name="diet"' not in gp and 'name="food_notes"' not in gp and 'name="diet"' not in hp)
g=grow(); r=post_form(sa,GP,g[0],{'company':'Kept Co'}); g=grow(); T('a guest can still be edited while Meals is off', g and g[0][1].get('company')=='Kept Co', g and g[0][1])
T('Meals off: the Meals page in the portal goes back to the Overview', at.get(f'/portal/{E}/meals').status_code in (302,307))
if ff:
    r=post_form(at,f'/portal/{E}/meals',ff[0],{'diet':'nonveg','food_notes':'forged'}); T('a forged food save is refused while Meals is off', 'forbidden' in at.loc(r), at.loc(r))
T('Meals off: the Itinerary tab has no Meals page', '/meals"' not in sa.get(D+'/itinerary').text.replace('<!-- -->',''), '')
r=sa.get(D+'/meals'); T('Meals off: the admin Meals page is not available', r.status_code in (302,307,308), r.status_code)
r=meals_switch(True); T('switch Meals back on', 'error' not in sa.loc(r), sa.loc(r))
g=grow(); T('the food answers saved earlier survived an edit made while Meals was off', g and g[0][1].get('diet')=='veg' and g[0][1].get('food_notes')=='No nuts' and g[0][1].get('company')=='Kept Co', g and g[0][1])
T('Meals back on: the columns and boxes are back', all(x in ths(sa.get(GP).text) for x in ('Food','Allergies or notes')) and 'id="g_diet"' in sa.get(GP).text)
T('the portal food card is back', bool([x for x in at.forms(f'/portal/{E}/meals') if 'food_notes' in x[1]]))

print(f'PASSED {P} FAILED {F}')
