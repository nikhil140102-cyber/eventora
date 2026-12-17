import sys, re, html; sys.path.insert(0,'.')
from lib import *
# Patch 14: the guest board hides cab / flight / hotel / meal details while that module is off,
# each registration question can be 100%, 50% or 25% wide, and the form can end with an acceptance box and its own button words.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
E='demo-summit-2027'; D=f'/admin/events/{E}'; PUB=D+'?open=public'
sa=C(); sa.login('superadmin@eventora.test')
ad=C(); ad.login('admin@eventora.test')
rc=C(); rc.login('reception@eventora.test')
at=C(); at.login('attendee@eventora.test')
an=C()
pub=lambda: an.get(f'/e/{E}').text.replace('<!-- -->','')
bld=lambda path=PUB: sa.get(path).text.replace('<!-- -->','')
_n=[0]
def em(tag='x'):
    _n[0]+=1; return f'f23.{tag}{_n[0]}@example.test'
txt=lambda t: html.unescape(re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',t.replace('<!-- -->',''))))

def post_form(c, path, f, data=None, drop=()):
    payload={k:v for k,v in f[1].items() if k not in drop}; payload.update(data or {})
    fl={f[0]:(None,'')}
    for k,v in payload.items(): fl[k]=(None,str(v))
    return c.s.post(B+path,files=fl,allow_redirects=False)
def pick(c,fn,path=PUB):
    for f in c.forms(path):
        if fn(f): return f
    return None
def field_forms(c,path=PUB): return [f for f in c.forms(path) if f[1].get('label') is not None and f[1].get('id')]
def field_by_label(c,label,path=PUB): return next((f for f in field_forms(c,path) if f[1].get('label')==label),None)
def save_field(c,current,path=PUB,**kw):
    f=field_by_label(c,current,path); assert f,current
    return post_form(c,path,f,{k:v for k,v in kw.items() if v is not None},[k for k,v in kw.items() if v is None])
def add_q(c,label,kind='text',width=None,required=False):
    f=pick(c,lambda f:'label' in f[1] and 'id' not in f[1] and 'kind' in f[1])
    assert f,'add form'
    d={'label':label,'kind':kind}
    if width is not None: d['width']=width
    if required: d['required']='on'
    return post_form(c,PUB,f,d,() if required else ('required',))
def reset_form(c):
    f=pick(c,lambda f:'Reset to the standard form' in f[2]); return post_form(c,PUB,f)
def reg(email,name='Accept Tester',data=None,drop=()):
    c=C(); f=pick(c,lambda f:'full_name' in f[1] and 'email' in f[1],f'/e/{E}')
    base={'full_name':name,'email':email}; base.update(data or {})
    return c,post_form(c,f'/e/{E}',f,base,drop)
def row_class(t,key):
    m=re.search(r'<div class="(rf-row[^"]*)"><label for="rf_'+re.escape(key)+r'"',t) or re.search(r'<div class="(rf-row[^"]*)"><label class="tog-row" for="rf_'+re.escape(key)+r'"',t)
    return m.group(1) if m else ''
def key_of(label,t=None):
    t=t or pub()
    for k in set(re.findall(r'name="q_(c_[0-9a-f]{8})"',t)):
        x=re.search(r'for="rf_'+k+r'">([^<]+)',t) or re.search(r'id="rf_'+k+r'"[^>]*/> <span>([^<]*)',t)
        if x and html.unescape(x.group(1)).strip().startswith(label): return k
    return None

# ================= A. modules switched off disappear from the guest board
GP=D+'/guests'
ap=[f for f in sa.forms(GP) if f[1].get('email')=='attendee@eventora.test']
T('the attendee is on the guest list', bool(ap))
gid=ap[0][1]['id'] if ap else ''
TV=D+'/travel?view=cab'
tf=[x for x in ad.forms(TV) if 'event_id' in x[1] and 'cab__status' in x[1]]
T('the Add an entry dialog is on the Cab page', bool(tf))
if tf:
    k,fl,_=tf[0]
    parts=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('guest_id','kinds') and not a.startswith(('cab__','flight__','hotel__','meals__'))]
    parts+=[('kinds',(None,x)) for x in ('cab','flight','hotel','meals')]
    parts+=[(a,(None,v)) for a,v in {'guest_id':gid,'cab__provider':'Gate Cab Co','cab__from_place':'Gate Airport','cab__driver_name':'Gate Driver Dev','cab__driver_phone':'9876500011','cab__starts_at':'2027-03-10T09:00',
        'flight__provider':'Gate Wings','flight__reference':'GA123','flight__starts_at':'2027-03-10T05:00','flight__ends_at':'2027-03-10T07:30',
        'hotel__provider':'Gate Inn Hotel','hotel__starts_at':'2027-03-10T14:00','hotel__ends_at':'2027-03-12T11:00',
        'meals__meal':'Dinner','meals__menu':'Gate Dinner Menu'}.items()]
    r=ad.s.post(B+D+'/travel',files=parts,allow_redirects=False)
    T('a cab, flight, stay and meal are added for the attendee', 'added' in ad.loc(r) and 'error' not in ad.loc(r), ad.loc(r))
isch=pick(sa,lambda f:'title' in f[1] and 'type' in f[1] and 'who' in f[1] and 'id' not in f[1],D+'/itinerary')
T('the schedule add form is there', bool(isch))
if isch:
    for ty,ti in (('flight','Gate Item Flight'),('hotel','Gate Item Hotel'),('meal','Gate Item Meal'),('session','Gate Item Session'),('pickup','Gate Item Pickup')):
        r=post_form(sa,D+'/itinerary',isch,{'type':ty,'title':ti,'who':'all'})
        T(f'schedule item {ty} added', 'error' not in sa.loc(r), sa.loc(r))

def set_modules(**kw):
    f=pick(sa,lambda f:'name="f_meals"' in f[2],D+'/setup'); assert f,'setup form'
    on={k:v for k,v in kw.items() if v}; off=[f'f_{k}' for k,v in kw.items() if not v]
    return post_form(sa,D+'/setup',f,{f'f_{k}':'on' for k in on},off)
page=lambda tab='': at.get(f'/portal/{E}'+(f'/{tab}' if tab else '')).text.replace('<!-- -->','')
def seen(t,*words): return {w: (w.lower() in t.lower()) for w in words}

WORDS={'cab':'Gate Cab Co','flight':'Gate Wings','hotel':'Gate Inn Hotel'}
ITEMS={'flight':'Gate Item Flight','hotel':'Gate Item Hotel','meal':'Gate Item Meal','session':'Gate Item Session','pickup':'Gate Item Pickup'}
r=set_modules(cab=True,flight=True,hotel=True,meals=True)
trip,itn,ov,mls,con=page('trip'),page('itinerary'),page(),page('meals'),page('contacts')
T('all on: trip tab shows the cab, flight and hotel', all(w.lower() in trip.lower() for w in WORDS.values()), seen(trip,*WORDS.values()))
T('all on: itinerary shows every item', all(w in itn for w in ITEMS.values()), seen(itn,*ITEMS.values()))
T('all on: overview has the Airport cab tile', 'Airport cab' in ov)
T('all on: meals tab shows the dinner', 'Gate Dinner Menu' in mls)
T('all on: contacts tab shows the driver', 'Gate Driver Dev' in con, '')
T('all on: the guest has a My trip tab', f'/portal/{E}/trip"' in ov)

def combo(name,cab=True,flight=True,hotel=True,meals=True):
    r=set_modules(cab=cab,flight=flight,hotel=hotel,meals=meals)
    T(f'{name}: setup saved', 'error' not in sa.loc(r), sa.loc(r))
    trip,itn,ov,con=page('trip'),page('itinerary'),page(),page('contacts')
    on={'cab':cab,'flight':flight,'hotel':hotel}
    if cab or flight or hotel:
        for m,w in WORDS.items():
            T(f'{name}: trip tab {"shows" if on[m] else "hides"} the {m}', (w.lower() in trip.lower())==on[m], seen(trip,w))
    else:
        T(f'{name}: no My trip tab', f'/portal/{E}/trip"' not in ov)
        T(f'{name}: the trip page itself is not available', at.get(f'/portal/{E}/trip').status_code in (301,302,303,307,308,404))
    # the booking cards also sit in the itinerary
    for m,w in WORDS.items():
        T(f'{name}: itinerary {"shows" if on[m] else "hides"} the {m} card', (w.lower() in itn.lower())==on[m], seen(itn,w))
    T(f'{name}: itinerary {"shows" if flight else "hides"} the flight item', ('Gate Item Flight' in itn)==flight)
    T(f'{name}: itinerary {"shows" if hotel else "hides"} the hotel item', ('Gate Item Hotel' in itn)==hotel)
    T(f'{name}: itinerary {"shows" if meals else "hides"} the meal item', ('Gate Item Meal' in itn)==meals)
    T(f'{name}: sessions and pickups always stay', 'Gate Item Session' in itn and 'Gate Item Pickup' in itn)
    T(f'{name}: overview {"has" if cab else "has no"} Airport cab tile', ('Airport cab' in ov)==cab)
    T(f'{name}: contacts tab {"shows" if cab else "hides"} the driver', ('Gate Driver Dev' in con)==cab)
    T(f'{name}: meals tab {"is there" if meals else "is gone"}', (at.get(f'/portal/{E}/meals').status_code==200)==meals)
    T(f'{name}: the dinner {"shows" if meals else "is hidden"} on the Meals tab', meals==('Gate Dinner Menu' in page('meals')) if meals else True)
    return itn

combo('cab off',cab=False)
combo('flight off',flight=False)
combo('hotel off',hotel=False)
combo('meals off',meals=False)
combo('cab and flight off',cab=False,flight=False)
combo('all travel off',cab=False,flight=False,hotel=False)
# the admin Schedule page says which items the guests are not seeing
set_modules(cab=True,flight=False,hotel=True,meals=True)
ai=sa.get(D+'/itinerary').text.replace('<!-- -->','')
T('admin schedule: flight item is marked as hidden from guests', 'Hidden from guests while Flight is off' in ai)
T('admin schedule: hotel item has no such mark', 'Hidden from guests while Hotel is off' not in ai)
add=pick(sa,lambda f:'title' in f[1] and 'type' in f[1] and 'who' in f[1] and 'id' not in f[1],D+'/itinerary')
T('admin schedule: the add form does not offer Flight while Flight is off', add and '<option>flight</option>' not in add[2] and '<option>hotel</option>' in add[2], add and re.findall(r'<option>(\w+)</option>',add[2]))
set_modules(cab=True,flight=True,hotel=True,meals=True)
ai=sa.get(D+'/itinerary').text.replace('<!-- -->','')
add=pick(sa,lambda f:'title' in f[1] and 'type' in f[1] and 'who' in f[1] and 'id' not in f[1],D+'/itinerary')
T('everything on again: no hidden marks and Flight is offered', 'Hidden from guests while' not in ai and add and '<option>flight</option>' in add[2])
itn=page('itinerary'); trip=page('trip')
T('nothing was deleted: everything is back when the modules are on again', all(w in itn for w in ITEMS.values()) and all(w.lower() in trip.lower() for w in WORDS.values()))

# ================= B. question width 100% / 50% / 25%
reset_form(sa)
b=bld(); d=pub()
sel=lambda t,key: re.search(r'id="w-[^"]+" name="width"[^>]*>(.*?)</select>',t,re.S)
fw=lambda label: (field_by_label(sa,label) or [None,{}])[1].get('width')
T('standard form: Name and Email are 100%, Phone and Company 50%, Allergies 100%', (fw('Full name'),fw('Email'),fw('Phone'),fw('Company'),fw('Allergies or food notes'))==('100','100','50','50','100'), [fw(x) for x in ('Full name','Email','Phone','Company','Allergies or food notes')])
T('every question card has a width choice of 100%, 50% and 25%', b.count('name="width"')>=8 and all(x in b for x in ('100% (full width)','50% (half)','25% (a quarter)')))
T('public form: rows carry the width classes', row_class(d,'full_name')=='rf-row rf-w100' and row_class(d,'phone')=='rf-row rf-w50' and row_class(d,'allergies')=='rf-row rf-w100', (row_class(d,'full_name'),row_class(d,'phone'),row_class(d,'allergies')))
T('public form: the questions sit in one grid', '<div class="rf-grid">' in d and 'class="ev-two"' not in d)  # the password boxes that used ev-two are gone
# change a width
r=save_field(sa,'Phone',width='25'); T('set Phone to 25%', 'saved' in sa.loc(r).lower() and fw('Phone')=='25', sa.loc(r))
r=save_field(sa,'Company',width='25'); r=save_field(sa,'Job title',width='25')
d=pub(); T('public form shows Phone, Company and Job title as quarters', all(row_class(d,k)=='rf-row rf-w25' for k in ('phone','company','job_title')), [row_class(d,k) for k in ('phone','company','job_title')])
T('the builder preview uses the same widths', 'class="rf-row rf-w25"' in bld())
r=save_field(sa,'Phone',width='100'); T('set Phone to 100%', fw('Phone')=='100' and row_class(pub(),'phone')=='rf-row rf-w100')
r=save_field(sa,'Phone',width='33'); T('a width other than 100, 50 or 25 is ignored', fw('Phone')=='100', fw('Phone'))
r=save_field(sa,'Phone',width='50'); T('and back to 50%', fw('Phone')=='50')
r=save_field(sa,'Full name',width='50'); T('Name can be made 50% too', fw('Full name')=='50' and row_class(pub(),'full_name')=='rf-row rf-w50', (fw('Full name'),row_class(pub(),'full_name')))
save_field(sa,'Full name',width='100')
# a new question
T('the add form has a width choice that starts at 100%', (pick(sa,lambda f:'label' in f[1] and 'id' not in f[1] and 'kind' in f[1]) or [0,{}])[1].get('width')=='100')
add_q(sa,'Quarter QA',width='25'); add_q(sa,'Half QA',width='50'); add_q(sa,'Whole QA'); add_q(sa,'Forged QA',width='75')
d=pub()
kq,kh,kw,kf=(key_of(x,d) for x in ('Quarter QA','Half QA','Whole QA','Forged QA'))
T('a new 25% question is saved', fw('Quarter QA')=='25' and kq and row_class(d,kq)=='rf-row rf-w25', (fw('Quarter QA'),kq))
T('a new 50% question is saved', fw('Half QA')=='50' and kh and row_class(d,kh)=='rf-row rf-w50')
T('a new question without a choice is 100%', fw('Whole QA')=='100' and kw and row_class(d,kw)=='rf-row rf-w100')
T('a forged width on a new question falls back to 100%', fw('Forged QA')=='100' and kf and row_class(d,kf)=='rf-row rf-w100', fw('Forged QA'))
add_q(sa,'Tick QA',kind='yesno',width='50'); d=pub(); kt=key_of('Tick QA',d)
T('a tick box can be 50% wide', kt and row_class(d,kt)=='rf-row rf-check rf-w50', row_class(d,kt or 'x'))
# a heading takes the whole row and has no width choice
f=pick(sa,lambda f:'Add heading' in f[2]); post_form(sa,PUB,f,{'label':'Width heading QA'})
b=bld(); card=re.search(r'id="field-[^"]+" class="pp-field pp-fitem pp-sec[^"]*">(.*?)</details>',b,re.S)
T('a section heading card has no width choice', bool(card) and 'name="width"' not in card.group(1), '')
T('a section heading spans the whole row', 'class="rf-sec"' in pub())
# widths do not change what is saved from a registration
em1=em('w'); c,r=reg(em1,'Width Reg',{'phone':'9811100011','company':'Wide Co',f'q_{kq}':'quarter answer',f'q_{kh}':'half answer'}); T('a registration still saves every answer', 'registered=1' in c.loc(r), c.loc(r))
rg=sa.get(D+'/registrations').text.replace('<!-- -->','')
T('the answers are on the Registrations tab', 'quarter answer' in rg and 'half answer' in rg and 'Wide Co' in rg)
# other roles
r=post_form(rc,PUB,field_by_label(sa,'Company'),{'width':'100'}); T('the registration desk cannot change a width', fw('Company')=='25', rc.loc(r))
reset_form(sa); T('reset puts the standard widths back', (fw('Phone'),fw('Company'),fw('Job title'))==('50','50','50') and not key_of('Quarter QA'), (fw('Phone'),fw('Company')))

# ================= C. the end of the form: acceptance box and button words
d=pub()
T('default: no acceptance box and the button says Register', 'name="accepted"' not in d and re.search(r'class="ev-submit">Register<',d), '')
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
T('the builder has an End of the form panel', bool(sf) and 'End of the form' in bld())
T('the panel starts off with the box off and standard words as hints', sf and 'accept_on' not in sf[1] and 'placeholder="I accept the terms and conditions."' in bld() and 'placeholder="Register"' in bld(), sf and sf[1])
TXT='I agree to the Gate code of conduct.'
r=post_form(sa,PUB,sf,{'accept_on':'on','accept_text':TXT,'accept_url':'https://example.com/conduct','button_text':'Join the summit'})
T('save the acceptance box and the button words', 'Saved' in sa.loc(r) and 'error' not in sa.loc(r), sa.loc(r))
d=pub()
i_=d.find('name="accepted"'); T('public form: the tick box has the new words and is required', 'name="accepted"' in d and re.search(r'<input id="rf_accepted"[^>]*\brequired',d) and TXT in html.unescape(d), d[max(0,i_-120):i_+400])
T('public form: Read more link opens the page in a new tab safely', 'href="https://example.com/conduct" target="_blank" rel="noopener noreferrer"' in d and 'Read more' in d)
T('public form: the button has the new words', re.search(r'class="ev-submit">Join the summit<',d) and not re.search(r'class="ev-submit">Register<',d))
T('the box sits just above the button', d.index('name="accepted"')<d.index('class="ev-submit"') and d.index('name="email"')<d.index('name="accepted"') and 'name="password"' not in d)
b=bld(); T('the preview shows the box and the button words', 'name="accepted"' in b and 'Join the summit' in b)
T('the panel remembers what was typed', bld().count('value="Join the summit"')==1 and TXT in html.unescape(bld()))
e1=em('a')
c,r=reg(e1,'No Tick'); T('registering without ticking the box is refused', 'error' in c.loc(r) and 'acceptance' in urllib.parse.unquote_plus(c.loc(r)).lower(), c.loc(r))
T('and no registration was made', e1 not in sa.get(D+'/registrations').text)
c,r=reg(e1,'Ticked',{'accepted':'on'}); T('registering with the box ticked works', 'registered=1' in c.loc(r), c.loc(r))
rg=sa.get(D+'/registrations').text.replace('<!-- -->','')
T('what was accepted is kept with the registration', e1 in rg and 'Accepted' in rg and TXT in html.unescape(rg), '')
# a forged link is refused and nothing changes
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
r=post_form(sa,PUB,sf,{'accept_url':'javascript:alert(1)'}); T('a link that is not http or https is refused', 'error' in sa.loc(r) and 'javascript' not in pub(), sa.loc(r))
T('the earlier settings are untouched after a refused save', TXT in html.unescape(pub()) and 'Join the summit' in pub())
# long text is cut
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
r=post_form(sa,PUB,sf,{'accept_text':'x'*400,'button_text':'y'*50,'accept_url':''}); d=pub()
T('the box text is cut to 300 characters and the button to 30', 'x'*300 in d and 'x'*301 not in d and 'y'*30 in d and 'y'*31 not in d and 'Read more' not in d, '')
# empty words fall back to the standard ones
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
r=post_form(sa,PUB,sf,{'accept_text':'','button_text':'','accept_url':''}); d=pub()
T('empty words fall back to the standard text', 'I accept the terms and conditions.' in d and re.search(r'class="ev-submit">Register<',d) and 'name="accepted"' in d, '')
# a forged post that skips the box is refused on the server too (the browser box is only a help)
e2=em('b'); c,r=reg(e2,'Forged skip'); T('a post that leaves the box out is refused by the server', 'registered=1' not in c.loc(r) and e2 not in sa.get(D+'/registrations').text, c.loc(r))
# other roles cannot change it
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
r=post_form(rc,PUB,sf,{'accept_on':'on','accept_text':'Desk was here','button_text':'Desk'}); T('the registration desk cannot change the end of the form', 'Desk was here' not in pub(), rc.loc(r))
# a copy of the event keeps the widths and the end-of-form settings
save_field(sa,'Company',width='25')
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
post_form(sa,PUB,sf,{'accept_on':'on','accept_text':TXT,'accept_url':'https://example.com/conduct','button_text':'Join the summit'})
dup=[x for x in sa.forms(D) if x[1].get('title','').startswith('Copy of')]
if dup:
    r=post_form(sa,D,dup[0],{'title':'Width Copy QA'}); N='/admin/events/width-copy-qa'
    T('the event is duplicated', 'width-copy-qa' in sa.loc(r), sa.loc(r))
    T('the copy keeps the question widths', (field_by_label(sa,'Company',N+'?open=public') or [0,{}])[1].get('width')=='25' and (field_by_label(sa,'Phone',N+'?open=public') or [0,{}])[1].get('width')=='50')
    nb=bld(N+'?open=public'); T('the copy keeps the acceptance box and the button words', 'checked' in (pick(sa,lambda f:'accept_text' in f[1],N+'?open=public') or [0,{}])[2] and TXT in html.unescape(nb) and 'value="Join the summit"' in nb, '')
else: T('duplicate form found', False, 'no Copy of form')
# switch the box off again: registering needs no tick and nothing is stored
save_field(sa,'Company',width='50')
sf=pick(sa,lambda f:'accept_text' in f[1] and 'button_text' in f[1])
r=post_form(sa,PUB,sf,{'accept_text':'','button_text':''},('accept_on',)); T('switch the box off', 'off' in sa.loc(r).lower().replace('+',' '), sa.loc(r))
d=pub(); T('box off: the form has no tick box and the button is Register again', 'name="accepted"' not in d and re.search(r'class="ev-submit">Register<',d), '')
e3=em('c'); c,r=reg(e3,'Free Pass'); T('box off: registering works without ticking', 'registered=1' in c.loc(r), c.loc(r))
rg=sa.get(D+'/registrations').text.replace('<!-- -->',''); i=rg.find(e3)
T('box off: nothing about acceptance is stored for them', i>=0 and 'Accepted' not in rg[i:i+1500], '')

print(f'PASSED {P} FAILED {F}')
