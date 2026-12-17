import sys, re, html; sys.path.insert(0,'.')
from lib import *
# Patch 15: guests are never asked for a password on the public form. The team sets one (typed or random) from the Registrations table,
# the add form and the Guest boards; it is shown in the Password column, and can be emailed.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
E='demo-summit-2027'; D=f'/admin/events/{E}'; REGS=D+'/registrations'; BOARDS=D+'/boards'; PUB=D+'?open=public'
assert no_review(E), 'could not put the demo event into the no-review state'  # older-event sign-up path (patch 35: new events always review)
sa=C(); sa.login('superadmin@eventora.test')
ad=C(); ad.login('admin@eventora.test')
ow=C(); ow.login('superadmin@eventora.test')
an=C()
_n=[0]
def em(tag='x'):
    _n[0]+=1; return f'f24.{tag}{_n[0]}@example.test'
def mails(to):
    t=requests.get(B+'/dev/mailbox').text
    out=[]
    for m in re.finditer(r'<b>(.*?)</b><span class="badge[^>]*>[^<]*</span></div><p class="muted small">To <!-- -->(.*?)<!-- -->.*?</p><pre class="mail">(.*?)</pre>',t,re.S):
        if m.group(2)==to: out.append((html.unescape(m.group(1)),html.unescape(m.group(3))))
    return out
def register(email,name,extra=None):
    c=C(); data={'full_name':name,'email':email}; data.update(extra or {})
    r=c.post(f'/e/{E}',['full_name','email'],data); return c,c.loc(r)
def rows_of(c,path=REGS): return c.get(path).text.replace('<!-- -->','').split('<tr>')
def row_chunk(c,email,path=REGS):
    return next((x for x in rows_of(c,path) if f'title="{email}"' in x),'')
def reg_id(c,email,path=REGS):
    m=re.search(r'form="r-([0-9a-f-]{36})"',row_chunk(c,email,path)); return m.group(1) if m else None
def pwcell(c,email):
    m=re.search(r'<td class="pw-cell">(.*?)</td>',row_chunk(c,email),re.S)
    if not m: return None,''
    cell=m.group(1); code=re.search(r'<code[^>]*>([^<]*)</code>',cell)
    return (html.unescape(code.group(1)) if code else None), html.unescape(re.sub('<[^>]+>',' ',re.sub(r'<div class="pw-fields">.*',' ',cell,flags=re.S)))
def rowpost(c,email,**ov):
    rid=reg_id(c,email); assert rid,email
    f=next(x for x in c.forms(REGS) if x[1].get('id')==rid and 'full_name' in x[1])
    data={**f[1],**ov}
    return c.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in data.items() if v is not None}},allow_redirects=False)
def addreg(c,**d):
    f=c.find(REGS,['event_id','email','full_name']); assert f,'add form'
    data={**f[1],**d}
    return c.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in data.items() if v is not None}},allow_redirects=False)
def login_ok(email,pw): return C().login(email,pw)=='/portal'
def login_bad(email,pw): return '/login' in C().login(email,pw)

# ================= A. no password boxes for guests
d=an.get(f'/e/{E}').text.replace('<!-- -->','')
T('public form: no password boxes', 'name="password"' not in d and 'name="confirm"' not in d and 'Choose a password' not in d and 'Confirm password' not in d)
T('public form: the fine print says the login is emailed', 'email your login details' in d, d[d.find('ev-fine')-50:d.find('ev-fine')+300] if 'ev-fine' in d else '')
b=sa.get(PUB).text.replace('<!-- -->','')
T('builder preview: no password boxes, and it says guests are never asked', 'name="password"' not in b and 'Choose a password' not in b and 'never asked for a password' in b)

ea=em('a'); ga,loc=register(ea,'Guest Alpha',{'password':'ForgedPass99','confirm':'ForgedPass99'})
T('register with a forged password in the post', 'registered=1' in loc, loc)
ma=mails(ea)
T('the forged password is not used: a temporary login is emailed', len(ma)==1 and 'Temporary password' in ma[0][1] and 'ForgedPass99' not in ma[0][1], ma)
T('the forged password does not log in', login_bad(ea,'ForgedPass99'))
tmp=re.search(r'Temporary password: (\S+)',ma[0][1]) if ma else None
T('the emailed temporary password does log in', tmp is not None and '/login' not in C().login(ea,tmp.group(1)), tmp)
code,note=pwcell(sa,ea)
T('Password column: temporary login emailed', code is None and 'Temporary login emailed' in note, (code,note))
rowhtml=row_chunk(sa,ea)
T('the edit window has the three password controls with clear labels', 'data-label="Set a password (at least 8 characters)"' in rowhtml and 'aria-label="Make a random password instead"' in rowhtml and 'aria-label="Email them the login"' in rowhtml, rowhtml[rowhtml.find('pw-cell'):rowhtml.find('pw-cell')+900])
T('Guests tab has its own Password column since patch 33 (the Registrations tab column is unchanged)', '<th>Password</th>' in sa.get(D+'/guests').text.replace('<!-- -->',''))

# ================= B. the edit window
r=rowpost(sa,ea,new_password='abc1234'); T('a password shorter than 8 is refused', 'at least 8' in sa.loc(r), sa.loc(r))
T('and nothing changed', login_bad(ea,'abc1234') and pwcell(sa,ea)[0] is None)
r=rowpost(sa,ea,new_password='GuestAlpha2027'); T('typed password saved', 'Password set' in sa.loc(r) and 'error' not in sa.loc(r), sa.loc(r))
T('typed password logs in with no forced change', login_ok(ea,'GuestAlpha2027'), C().login(ea,'GuestAlpha2027'))
T('the temporary password no longer works', tmp is None or login_bad(ea,tmp.group(1)))
T('Password column shows it', pwcell(sa,ea)[0]=='GuestAlpha2027', pwcell(sa,ea))
bd=sa.get(BOARDS).text.replace('<!-- -->','')
T('the guest board shows it', 'GuestAlpha2027' in bd[bd.find('Guest Alpha'):] if 'Guest Alpha' in bd else False)
T('no email was sent for a typed password alone', len(mails(ea))==1, [m[0] for m in mails(ea)])

before=pwcell(sa,ea)[0]
r=rowpost(sa,ea,random_password='on'); T('random password made', 'random password' in sa.loc(r).lower() and 'error' not in sa.loc(r), sa.loc(r))
rnd=pwcell(sa,ea)[0]
T('the random password is new, 10 characters, with no look-alike letters', rnd and rnd!=before and len(rnd)==10 and not re.search(r'[0O1lI]',rnd), rnd)
T('old password rejected, random one logs in', login_bad(ea,before) and login_ok(ea,rnd))
r=rowpost(sa,ea,new_password='TypedWins2027',random_password='on'); T('typed and random both set: typed wins', 'Password set' in sa.loc(r) and 'random' not in sa.loc(r).lower() and pwcell(sa,ea)[0]=='TypedWins2027', sa.loc(r))
T('the other random tick leaves the Password column as typed and the guest logs in', login_ok(ea,'TypedWins2027'))

n0=len(mails(ea)); r=rowpost(sa,ea,new_password='Mailed2027pw',email_login='on')
mm=mails(ea)
T('typed + email: the login email goes out', len(mm)==n0+1 and 'Login emailed' in sa.loc(r), (n0,len(mm),sa.loc(r)))
lm=next((m for m in mm if m[0].startswith('Your login for')),None)
T('the login email carries the login ID and the password', lm is not None and ea in lm[1] and 'Mailed2027pw' in lm[1] and 'works until' in lm[1], lm)
r=rowpost(sa,ea,email_login='on'); mm2=mails(ea)
T('email only: sends the current password again', len(mm2)==n0+2 and 'Login emailed' in sa.loc(r) and 'Mailed2027pw' in mm2[0][1], (len(mm2),sa.loc(r)))

# the guest picks their own password: it is no longer ours to show
g=C(); g.login(ea,'Mailed2027pw'); r=g.post('/change-password',['next','confirm'],{'current':'Mailed2027pw','next':'GuestOwn2027pw','confirm':'GuestOwn2027pw'})
T('guest changes their own password', login_ok(ea,'GuestOwn2027pw'))
code,note=pwcell(sa,ea); T('Password column: chosen by the guest', code is None and 'Chosen by the guest' in note, (code,note))
n0=len(mails(ea)); r=rowpost(sa,ea,email_login='on')
T('email with nothing to send says so and sends nothing', 'Nothing to email' in sa.loc(r) and len(mails(ea))==n0, sa.loc(r))
r=rowpost(sa,ea,random_password='on',email_login='on')
rnd2=pwcell(sa,ea)[0]; mm=mails(ea)
T('random + email gives them a new login and mails it', rnd2 and len(mm)==n0+1 and rnd2 in mm[0][1] and 'Login emailed' in sa.loc(r), (rnd2,sa.loc(r)))
T('their own password stops working after a reset', login_bad(ea,'GuestOwn2027pw') and login_ok(ea,rnd2))

# a pending guest: password is set, status stays pending
r=rowpost(sa,ea,status='pending'); T('status set to pending', 'error' not in sa.loc(r), sa.loc(r))
r=rowpost(sa,ea,status='pending',new_password='PendingPw2027'); T('a password can be set while pending', 'Password set' in sa.loc(r), sa.loc(r))
st=re.search(r'<option selected="">(\w+)</option>',row_chunk(sa,ea)); T('the status is still pending', st and st.group(1)=='pending', st and st.group(1))
T('and their password works', login_ok(ea,'PendingPw2027'))

# accept + password in one save: the access email carries it
eb=em('b'); register(eb,'Guest Bravo')
rowpost(sa,eb,status='pending')
r=rowpost(sa,eb,status='confirmed',new_password='AcceptPw2027x')
mb=mails(eb)
T('accept + password in one save', 'Accepted' in sa.loc(r) and 'Password set' in sa.loc(r) and login_ok(eb,'AcceptPw2027x'), sa.loc(r))
T('the access email carries that password', any('AcceptPw2027x' in m[1] for m in mb), [m[0] for m in mb])

# ================= C. the add form
f=sa.find(REGS,['event_id','email','full_name'])
T('add form has an optional Password box with a Random button and an email tick box', f is not None and 'password' in f[1] and 'Random' in f[2] and 'name="email_login"' in f[2])
ec=em('c'); r=addreg(sa,full_name='Guest Charlie',email=ec,password='short'); T('add: a short password is refused', 'at least 8' in sa.loc(r) and not reg_id(sa,ec), sa.loc(r))
r=addreg(sa,full_name='Guest Charlie',email=ec,password='Charlie2027pw')
T('add with a typed password', 'Registration added' in sa.loc(r) and 'error' not in sa.loc(r), sa.loc(r))
T('the typed password logs in, no forced change', login_ok(ec,'Charlie2027pw'))
T('and shows in the Password column', pwcell(sa,ec)[0]=='Charlie2027pw', pwcell(sa,ec))
mc=mails(ec); T('the usual registration email goes out without a temporary password', len(mc)==1 and 'Temporary password' not in mc[0][1] and 'Charlie2027pw' not in mc[0][1], [m[0] for m in mc])
ed=em('d'); r=addreg(sa,full_name='Guest Delta',email=ed,password='Delta2027pass',email_login='on')
md=mails(ed)
T('add + email the login: one login email, no other', len(md)==1 and md[0][0].startswith('Your login for') and 'Delta2027pass' in md[0][1] and 'emailed' in sa.loc(r), ([m[0] for m in md],sa.loc(r)))
ee=em('e'); r=addreg(sa,full_name='Guest Echo',email=ee)
me=mails(ee); T('add without a password: temporary login emailed', len(me)==1 and 'Temporary password' in me[0][1], [m[0] for m in me])
T('and the column says so', 'Temporary login emailed' in pwcell(sa,ee)[1], pwcell(sa,ee))
ef=em('f'); r=addreg(sa,full_name='Guest Foxtrot',email=ef,password='Foxtrot2027pw',email_login='on',status='pending')
T('add pending + email tick: no login email until accepted', not any(m[0].startswith('Your login for') for m in mails(ef)), [m[0] for m in mails(ef)])

# ================= D. team accounts are protected
rec='reception@eventora.test'
c,loc=register(rec,'Rita Reception'); T('a team member registers as a guest', 'registered=1' in loc or 'already' in loc, loc)
rch=row_chunk(sa,rec)
T('their row says Team account and has no password controls', rch!='' and 'Team account' in rch and 'name="new_password"' not in rch, rch[rch.find('pw-cell')-20:rch.find('pw-cell')+300] if rch else 'row missing')
if rch:
    rid=reg_id(sa,rec)
    f=next(x for x in sa.forms(REGS) if x[1].get('id')==rid and 'full_name' in x[1])
    forged={**f[1],'new_password':'TeamHack2027x'}
    r=sa.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in forged.items()}},allow_redirects=False)
    T('a forged password for a team account is refused', 'part of the team' in sa.loc(r), sa.loc(r))
    r=sa.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'random_password':'on'}.items()}},allow_redirects=False)
    T('a forged random password for a team account is refused', 'part of the team' in sa.loc(r), sa.loc(r))
    T('their own password still works and the forged one does not', '/login' not in C().login(rec,'Eventora@123'))
    T('the forged password does not log in', login_bad(rec,'TeamHack2027x'))
    bd=sa.get(BOARDS).text.replace('<!-- -->','')
    bf=[x for x in sa.forms(BOARDS) if x[1].get('id')==rid]
    for x in bf:
        d_={k:str(v) for k,v in x[1].items()}
        if 'password' in d_: d_['password']='TeamHack2027x'
        r=sa.s.post(B+BOARDS,files={x[0]:(None,''),**{k:(None,v) for k,v in d_.items()}},allow_redirects=False)
        T('boards: team account refused ('+('typed' if 'password' in d_ else 'random')+')', 'part of the team' in sa.loc(r) or 'error' in sa.loc(r), sa.loc(r))
    T('boards: still the same password afterwards', login_bad(rec,'TeamHack2027x'))
else: F+=1; print('FAIL team row missing')

# ================= E. permissions
for who,name in (('reception@eventora.test','reception'),('photographer@eventora.test','photographer'),('intern@eventora.test','intern'),('attendee@eventora.test','attendee')):
    x=C(); x.login(who); T(f'{name} cannot open the registrations table', x.get(REGS).status_code in (302,307))
T('the event admin sees the Password column', '>Password<' in ad.get(REGS).text)
rp=ow.forms('/admin/roles'); form=[f for f in rp if any(k.startswith('p__admin__') for k in f[1])][0]
data={k:v for k,v in form[1].items()}; had=data.pop('p__admin__registration.resend_login',None)
T('the admin role has the "resend login" permission by default', had is not None)
def save_roles(d): return ow.s.post(B+'/admin/roles',files={form[0]:(None,''),**{k:(None,v) for k,v in d.items()}},allow_redirects=False)
r=save_roles(data); T('take the permission away from the admin role', 'Permissions saved' in ow.loc(r), ow.loc(r))
pg=ad.get(REGS).text.replace('<!-- -->','')
T('without it the Password column is gone', '>Password<' not in pg and 'name="new_password"' not in pg)
T('and the add form has no password box', 'id="a_pw"' not in pg)
rid=reg_id(sa,eb); f=next(x for x in sa.forms(REGS) if x[1].get('id')==rid and 'full_name' in x[1])
r=ad.s.post(B+REGS,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],'new_password':'NoPerm2027pass'}.items()}},allow_redirects=False)
T('a forged password post from the admin is refused', 'permission' in ad.loc(r).lower(), ad.loc(r))
T('and did not change anything', login_bad(eb,'NoPerm2027pass') and login_ok(eb,'AcceptPw2027x'))
fa=ad.find(REGS,['event_id','email','full_name'])
eg=em('g'); r=ad.s.post(B+REGS,files={fa[0]:(None,''),**{k:(None,str(v)) for k,v in {**fa[1],'full_name':'Guest Golf','email':eg,'password':'Golf2027pass'}.items()}},allow_redirects=False)
T('a forged password in the add form is refused too', 'permission' in ad.loc(r).lower() and not reg_id(sa,eg), ad.loc(r))
r=ad.s.post(B+REGS,files={fa[0]:(None,''),**{k:(None,str(v)) for k,v in {**fa[1],'full_name':'Guest Golf','email':eg}.items()}},allow_redirects=False)
T('they can still add and edit registrations without touching passwords', 'Registration added' in ad.loc(r) and reg_id(sa,eg), ad.loc(r))
data['p__admin__registration.resend_login']='on'; r=save_roles(data); T('give the permission back', 'Permissions saved' in ow.loc(r), ow.loc(r))
T('the Password column is back', '>Password<' in ad.get(REGS).text)

# ================= F. the Guest boards
bd=sa.get(BOARDS).text.replace('<!-- -->','')
T('boards: Random password button and a typed-password box', 'Random password' in bd and 'Or type a password' in bd and 'New password' not in bd.replace('Set a new password',''))
rid=reg_id(sa,eb)
bf=[x for x in sa.forms(BOARDS) if x[1].get('id')==rid and 'password' in x[1]]
T('boards: found the typed-password form for a confirmed guest', len(bf)==1, len(bf))
if bf:
    x=bf[0]
    def bpost(pw): return sa.s.post(B+BOARDS,files={x[0]:(None,''),**{k:(None,str(v)) for k,v in {**x[1],'password':pw}.items()}},allow_redirects=False)
    r=bpost('short1'); T('boards: a short password is refused', 'at least 8' in sa.loc(r), sa.loc(r))
    r=bpost('BoardTyped2027'); T('boards: typed password set', 'Password set' in sa.loc(r) and 'error' not in sa.loc(r), sa.loc(r))
    T('boards: it logs in, and it is shown on the board and in the table', login_ok(eb,'BoardTyped2027') and pwcell(sa,eb)[0]=='BoardTyped2027')
rid=reg_id(sa,ea); bf=[x for x in sa.forms(BOARDS) if x[1].get('id')==rid and 'password' in x[1]]
T('boards: a pending guest has no board and no password form', len(bf)==0, len(bf))
fa=next((x for x in sa.forms(BOARDS) if x[1].get('id')==rid),None)
if fa:
    r=sa.s.post(B+BOARDS,files={fa[0]:(None,''),**{k:(None,str(v)) for k,v in {**fa[1],'password':'ForcedPw2027x'}.items()}},allow_redirects=False)
    T('boards: a forged password for a pending guest is refused', 'confirmed' in sa.loc(r), sa.loc(r))

# ================= G. the audit log never holds a password
au=sa.get('/admin/audit').text.replace('<!-- -->','')
aupw=sa.get('/admin/audit?q=password').text.replace('<!-- -->','')
T('audit: password changes are logged', 'Set a password for' in aupw, aupw[:0])
au=au+aupw
secrets_=['GuestAlpha2027','TypedWins2027','Mailed2027pw','GuestOwn2027pw','PendingPw2027','AcceptPw2027x','Charlie2027pw','Delta2027pass','BoardTyped2027','Foxtrot2027pw','TeamHack2027x',rnd or 'zzzzzz',rnd2 or 'zzzzzz']
T('audit: no password text anywhere', not any(s in au for s in secrets_), [s for s in secrets_ if s in au])

print(f'PASSED {P} FAILED {F}')
