import sys, re, os, json, time, email, email.policy, datetime; sys.path.insert(0,'.')
from lib import *
# Patch 33: a guest or host added by hand gets an attendee login. Run with `bash tests/run.sh suite38` (same pretend mail server and settings as suite34).
# Covers: the "Create an attendee login" box on the Guests and Hosts forms (on by default), what adding a guest, a host, someone with no email, someone who
# opts out, a "not attended" guest, an attended guest, someone already registered and someone with an account elsewhere does; the Login column; the "Create logins"
# button (per tab, one batch of 60 per press, nothing emailed); a user who may manage guests but not registrations; and the real goal: sending the logins from
# the Email tab to everyone at once, and a hand-added guest signing in and seeing the event. Uses the web pages and forms only.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
def clean(t): return t.replace('<!-- -->','')
def plain(t): return re.sub(r'\s+',' ',re.sub(r'<[^>]+>','',clean(t))).strip()
PW='Client@12345'
SINK='/tmp/smtpsink.jsonl'
def sink():
    out=[]
    try:
        for line in open(SINK):
            line=line.strip()
            if not line: continue
            d=json.loads(line); m=email.message_from_string(d['raw'],policy=email.policy.default)
            body=m.get_body(preferencelist=('plain',))
            out.append({'to':d['to'][0],'subject':str(m['Subject']),'body':body.get_content() if body else ''})
    except FileNotFoundError: pass
    return out
def got(addr,subject=None): return [x for x in sink() if x['to']==addr.lower() and (subject is None or x['subject']==subject)]

IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
sa=C(); sa.login('superadmin@eventora.test')
sa.post('/admin/clients',['name','contact_name'],{'name':'Login Co'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
sa.post('/admin/clients/'+ids['Login Co'],['client_id','email','full_name'],{'full_name':'Lou Admin','email':'l.admin@eventora.test','password':PW})
al=C(); al.login('l.admin@eventora.test',PW)
def mk(title,days):
    r=al.post('/admin/events',['title','starts_at'],{'title':title,'starts_at':f'{today+datetime.timedelta(days=days)}T10:00','ends_at':f'{today+datetime.timedelta(days=days+1)}T18:00','venue':'Grand Hotel'})
    return '/admin/events/'+re.search(r'/admin/events/([a-z0-9-]+)',al.loc(r)).group(1)
E=mk('Login Offsite',10); E2=mk('Other Offsite',20); E3=mk('Bulk Offsite',30)

def add_reg(path,name,mail,status='confirmed',**kw):
    f=al.find(path+'/registrations',['event_id','email','full_name']); d=dict(f[1]); d.update({'full_name':name,'email':mail,'status':status}); d.update(kw)
    return al.post(path+'/registrations',['event_id','email','full_name'],d)
def add_person(path,tab='guests',who=al,**kw):
    """Fills the add form the way the browser does (so the login box is ticked); a keyword set to None leaves that box or field out."""
    f=[x for x in who.forms(path+'/'+tab) if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    d={k:v for k,v in {**f[1],**kw}.items() if v is not None}
    return who.s.post(B+path+'/'+tab,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()}},allow_redirects=False)
def note(r): return al.loc(r).split('notice=')[-1].split('error=')[-1]
def regs(path):
    out={}
    for x in al.forms(path+'/registrations'):
        if x[1].get('id') and x[1].get('full_name'): out.setdefault(x[1]['full_name'],[]).append(x[1].get('status'))
    return out
def rows(path,tab='guests'):
    """name -> (guest status, text of the Login column) for the Guests or Hosts table."""
    pg=clean(al.get(path+'/'+tab).text)
    names=[x[1]['full_name'] for x in al.forms(path+'/'+tab,pg) if x[1].get('id') and x[1].get('full_name')]
    stats=[x[1].get('status') for x in al.forms(path+'/'+tab,pg) if x[1].get('id') and x[1].get('full_name')]
    cells=[plain(c) for c in re.findall(r'data-login[^>]*>(.*?)</div>',pg,re.S)]
    return {n:(s,c) for n,s,c in zip(names,stats,cells)}, pg
def cell(path,name,tab='guests'):
    """The whole Password cell of a row (state, password or note) as text."""
    pg=clean(al.get(path+'/'+tab).text)
    for m in re.finditer(r'<tr[^>]*>(.*?)</tr>',pg,re.S):
        if f'value="{name}"' in m.group(1):
            c=re.search(r'<td class="pw-cell">(.*?)</td>',m.group(1),re.S)
            return plain(c.group(1)) if c else ''
    return None
def rowpost(path,name,tab='guests',**kw):
    """Saves a guest row the way its edit window does, with extra fields (new_password, create_login) added; a value of None leaves a field out."""
    rs=[x for x in al.forms(path+'/'+tab) if x[1].get('id') and x[1].get('full_name')==name]
    k,fl,_=rs[0]
    d={a:b for a,b in {**fl,**kw}.items() if b is not None}
    return al.s.post(B+path+'/'+tab,files={k:(None,''),**{a:(None,str(b)) for a,b in d.items()}},allow_redirects=False)
def make_form(path,tab):
    f=[x for x in al.forms(path+'/'+tab) if 'side' in x[1] and 'full_name' not in x[1] and 'company' not in x[1] and 'id' not in x[1]]
    return f[0] if f else None
def press(path,tab,form=None):
    f=form or make_form(path,tab)
    return al.s.post(B+path+'/'+tab,files={f[0]:(None,''),**{k:(None,str(v)) for k,v in f[1].items()}},allow_redirects=False)

# ---------------------------------------------------------------- 1. The forms offer the login box, ticked
for tab in ('guests','hosts'):
    pg=clean(al.get(E+'/'+tab).text)
    f=[x for x in al.forms(E+'/'+tab,pg) if 'full_name' in x[1] and 'id' not in x[1]][0]
    T(f'{tab}: the add form has "Create an attendee login", ticked by default',f[1].get('create_login')=='on' and 'Create an attendee login' in pg,f[1])
    T(f'{tab}: the box says nothing is emailed now','Nothing is emailed now' in pg)
    T(f'{tab}: the form also has a Password box (empty), after the login box','password' in f[1] and f[1]['password']=='' and 'Password for their login' in pg and pg.index('Create an attendee login')<pg.index('Password for their login'),f[1])
T('the guest table has a Password column as its last data column','<th>Password</th><th class="sticky-act">Actions</th>' in clean(al.get(E+'/guests').text))

# ---------------------------------------------------------------- 2. Someone is registered the normal way; then guests and a host are added by hand
add_reg(E,'Rita Registered','rita.l@example.test','confirmed')
n0=len(sink())
r=add_person(E,full_name='Gus Guest',company='LoginCo',email='gus.l@example.test',designation='Director')
nt=al.loc(r)
T('adding a guest says the login was made and that nothing was emailed','Guest added.' in nt and 'An attendee login was created' in nt and 'Nothing was emailed' in nt,nt)
T('no email went out when the guest was added',len(sink())==n0,len(sink())-n0)
rg=regs(E)
T('Gus is a confirmed registration now',rg.get('Gus Guest')==['confirmed'],rg)
rw,pg=rows(E)
T('Gus is on the guest list once, as Confirmed, with a login',list(rw).count('Gus Guest')==1 and rw['Gus Guest']==('confirmed','Has a login'),rw)
r=add_person(E,'hosts',full_name='Hana Host',company='LoginCo',email='hana.l@example.test',side='host')
nt=al.loc(r)
T('adding a host makes a login too','Guest added.' in nt and 'An attendee login was created' in nt and '/hosts' in nt,nt)
T('Hana is a confirmed registration',regs(E).get('Hana Host')==['confirmed'],regs(E))
rh,_=rows(E,'hosts'); rw,_=rows(E)
T('Hana stays a host: on the Hosts tab once, with a login, and not on the Guests tab',rh.get('Hana Host')==('confirmed','Has a login') and 'Hana Host' not in rw,(rh,rw))
T('still no email went out',len(sink())==n0)

# ---------------------------------------------------------------- 3. People who do not get a login
r=add_person(E,full_name='Nomail Guest',company='LoginCo',email='')
T('a guest with no email is added with no login and no extra text',note(r)=='Guest added.',al.loc(r))
r=add_person(E,full_name='Otto Optout',company='LoginCo',email='otto.l@example.test',create_login=None)
T('unticking the box adds the guest only',note(r)=='Guest added.',al.loc(r))
r=add_person(E,full_name='Nora Notcoming',company='LoginCo',email='nora.l@example.test',status='not_attended')
T('a "not attended" guest gets no login',note(r)=='Guest added.',al.loc(r))
rg=regs(E)
T('none of the three is registered','Nomail Guest' not in rg and 'Otto Optout' not in rg and 'Nora Notcoming' not in rg,rg)
rw,pg=rows(E)
T('the Login column says No email / No login yet',rw['Nomail Guest'][1]=='No email' and rw['Otto Optout'][1]=='No login yet' and rw['Nora Notcoming'][1]=='No login yet',rw)
T('the Create logins card counts only Otto (not Nora, not Nomail)','1 guest has an email but no login' in plain(pg) and 'Create logins (1)' in plain(pg),re.findall(r'[0-9]+ guests? ha[^<]*',plain(pg)))
T('the Hosts tab has no such card','but no login' not in plain(al.get(E+'/hosts').text))

# ---------------------------------------------------------------- 4. Attended, already registered, account elsewhere
r=add_person(E,full_name='Alan Arrived',company='LoginCo',email='alan.l@example.test',status='attended')
T('an attended guest is registered as attended and stays Attended','An attendee login was created' in al.loc(r) and regs(E).get('Alan Arrived')==['attended'] and rows(E)[0]['Alan Arrived'][0]=='attended',(al.loc(r),regs(E).get('Alan Arrived')))
n_rita=len(regs(E)['Rita Registered'])
r=add_person(E,full_name='Rita Registered',company='LoginCo',email='rita.l@example.test')
T('someone already registered is told so, and is not registered twice','already have a login' in al.loc(r) and regs(E)['Rita Registered']==['confirmed'] and n_rita==1,(al.loc(r),regs(E)['Rita Registered']))
add_reg(E2,'Ann Account','ann.l@example.test','confirmed',password='Ann@123456')
T('(Ann has an account from another event, with a password the team typed)',C().login('ann.l@example.test','Ann@123456').split('?')[0]!='/login')
r=add_person(E,full_name='Ann Account',company='LoginCo',email='ann.l@example.test',password='Ignored@2027pw')
T('a person with an account elsewhere gets a registration for this event, and the notice says her password was not changed','An attendee login was created' in al.loc(r) and 'password was not changed' in al.loc(r) and regs(E).get('Ann Account')==['confirmed'],(al.loc(r),regs(E).get('Ann Account')))
T('and her account and password are untouched',C().login('ann.l@example.test','Ann@123456').split('?')[0]!='/login')
r=add_person(E,full_name='Bad Mail',company='LoginCo',email='not-an-email')
T('a bad email is still refused and nothing is added','error' in al.loc(r).lower() and 'Bad Mail' not in rows(E)[0],al.loc(r))

# ---------------------------------------------------------------- 5. Create logins for people already on the list
add_person(E,full_name='Paula Plus',company='LoginCo',email='paula.l@example.test',create_login=None)
add_person(E,'hosts',full_name='Hugo Host',company='LoginCo',email='hugo.l@example.test',side='host',create_login=None)
rw,pg=rows(E)
T('the Guests tab counts Otto and Paula','2 guests have an email but no login' in plain(pg) and 'Create logins (2)' in plain(pg),re.findall(r'[0-9]+ guests? ha[^<]*',plain(pg)))
rh,pgh=rows(E,'hosts')
T('the Hosts tab counts Hugo, in the singular','1 host has an email but no login' in plain(pgh) and 'Create logins (1)' in plain(pgh),re.findall(r'[0-9]+ hosts? ha[^<]*',plain(pgh)))
fg=make_form(E,'guests'); fh=make_form(E,'hosts')
T('each card is its own form for its own tab',fg and fh and fg[1].get('side')=='guest' and fh[1].get('side')=='host',(fg and fg[1],fh and fh[1]))
n0=len(sink()); r=press(E,'guests',fg); nt=al.loc(r)
T('the Guests button makes the 2 logins and says nothing was emailed','2 logins created' in nt and 'Nothing was emailed' in nt and 'error' not in nt.lower(),nt)
rg=regs(E)
T('Otto and Paula are confirmed registrations, Hugo (a host) is not yet',rg.get('Otto Optout')==['confirmed'] and rg.get('Paula Plus')==['confirmed'] and 'Hugo Host' not in rg,rg)
rw,pg=rows(E)
T('their rows now say they have a login and are Confirmed; Nora is still without one',rw['Otto Optout']==('confirmed','Has a login') and rw['Paula Plus']==('confirmed','Has a login') and rw['Nora Notcoming']==('not_attended','No login yet'),rw)
T('the card is gone from the Guests tab','but no login' not in plain(pg))
T('no email went out',len(sink())==n0)
r=press(E,'guests',fg)
T('pressing it again (a stale page) says everyone already has one and makes nothing','already has a login' in al.loc(r) and len(regs(E))==len(rg),al.loc(r))
r=press(E,'hosts',fh)
T('the Hosts button makes Hugo\'s login','1 login created' in al.loc(r) and regs(E).get('Hugo Host')==['confirmed'] and rows(E,'hosts')[0]['Hugo Host']==('confirmed','Has a login'),al.loc(r))

# ---------------------------------------------------------------- 6. One batch is 60
for i in range(62):
    add_person(E3,full_name=f'Bulk Guest {i:02d}',company='BulkCo',email=f'bulk{i:02d}.l@example.test',create_login=None)
def with_login(path): return sum(1 for v in rows(path)[0].values() if v[1]=='Has a login')   # the Registrations tab shows 50 rows a page, the guest table shows all
T('62 guests are on the list, none with a login','62 guests have an email but no login' in plain(rows(E3)[1]) and with_login(E3)==0,re.findall(r'[0-9]+ guests? ha[^<]*',plain(rows(E3)[1])))
r=press(E3,'guests'); nt=al.loc(r)
T('the first press makes 60 and says 2 are left','60 logins created' in nt and '2 more still to do' in nt,nt)
T('60 of them have a login now and the card counts the 2 left',with_login(E3)==60 and '2 guests have an email but no login' in plain(rows(E3)[1]),with_login(E3))
r=press(E3,'guests'); nt=al.loc(r)
T('the second press makes the last 2','2 logins created' in nt and 'still to do' not in nt and with_login(E3)==62,nt)

# ---------------------------------------------------------------- 6b. Passwords typed by the team
cg=cell(E,'Gus Guest')
T('a login made without a password says it is a temporary one to send from the Email tab (and shows no password)','Has a login' in cg and 'Temporary password' in cg and 'Email tab' in cg,cg)
r=add_person(E,full_name='Tess Typed',company='LoginCo',email='tess.l@example.test',password='Tess@Typed2027'); nt=note(r)
T('a password typed on the add form is used, and the notice says so','An attendee login was created with the password you set' in nt and 'Nothing was emailed' in nt,nt)
c=cell(E,'Tess Typed')
T('the Password column shows it, so the team can read it out','Has a login' in c and 'Tess@Typed2027' in c,c)
lo=C().login('tess.l@example.test','Tess@Typed2027')
T('and Tess signs in with it straight away (she is not asked to change it)',lo.split('?')[0]!='/login' and not lo.startswith('/change-password'),lo)
r=add_person(E,full_name='Short Pw',company='LoginCo',email='short.l@example.test',password='abc123')
T('a password under 8 characters is refused and nobody is added','at least 8' in al.loc(r) and 'Short Pw' not in rows(E)[0],al.loc(r))
r=add_person(E,full_name='Unticked Pw',company='LoginCo',email='unticked.l@example.test',password='Unticked@2027',create_login=None)
T('a password with the login box unticked is simply not used: the guest is added, nothing else',note(r)=='Guest added.' and 'Unticked Pw' not in regs(E),al.loc(r))
# the row's edit window: the same two things for people already on the list
add_person(E,full_name='Rae Row',company='LoginCo',email='rae.l@example.test',create_login=None)
add_person(E,full_name='Sam Same',company='LoginCo',email='sam.l@example.test',create_login=None)
T('Rae and Sam start with no login','No login yet' in cell(E,'Rae Row') and 'No login yet' in cell(E,'Sam Same'),(cell(E,'Rae Row'),cell(E,'Sam Same')))
r=rowpost(E,'Rae Row',new_password='Rae@Typed2027'); nt=note(r)
T('typing a password on a row with no login makes the login with that password','Guest saved.' in nt and 'An attendee login was created with the password you set' in nt and regs(E).get('Rae Row')==['confirmed'],nt)
T('and it shows in the cell','Rae@Typed2027' in cell(E,'Rae Row'),cell(E,'Rae Row'))
lo=C().login('rae.l@example.test','Rae@Typed2027')
T('Rae signs in with it',lo.split('?')[0]!='/login' and not lo.startswith('/change-password'),lo)
r=rowpost(E,'Sam Same',create_login='on'); nt=note(r)
T('ticking only the login box on a row makes a temporary login','An attendee login was created' in nt and 'with the password' not in nt and 'Temporary password' in cell(E,'Sam Same'),(nt,cell(E,'Sam Same')))
r=rowpost(E,'Sam Same',new_password='abc')
T('a short password on a row is refused','at least 8' in al.loc(r) and 'Sam@' not in cell(E,'Sam Same'),al.loc(r))
r=rowpost(E,'Sam Same',new_password='Sam@Typed2027'); nt=note(r)
T('a password can be set on an existing login, and it replaces the temporary one','Password set' in nt and 'Sam@Typed2027' in cell(E,'Sam Same') and 'Temporary password' not in cell(E,'Sam Same'),(nt,cell(E,'Sam Same')))
r=rowpost(E,'Nomail Guest',new_password='Whatever@2027')
T('a password for a person with no email is refused','needs an email' in al.loc(r),al.loc(r))
r=rowpost(E,'Sam Same')
T('saving a row without touching the login options changes nothing about the login','Guest saved.' in note(r) and 'login' not in note(r).lower() and 'Sam@Typed2027' in cell(E,'Sam Same'),note(r))
# a team account that is on the guest list: the login is made, its password is never changed
add_person(E2,full_name='Team Tom',company='LoginCo',email='superadmin@eventora.test',create_login=None)
r=rowpost(E2,'Team Tom',create_login='on')
T('a team member on the list gets a registration for the event','An attendee login was created' in note(r) and 'Team account' in cell(E2,'Team Tom'),(note(r),cell(E2,'Team Tom')))
r=rowpost(E2,'Team Tom',new_password='Team@Typed2027')
T('but a password typed for them is refused and the account is untouched','part of the team' in note(r) and C().login('superadmin@eventora.test').split('?')[0]!='/login' and C().login('superadmin@eventora.test','Team@Typed2027').split('?')[0]=='/login',note(r))

# ---------------------------------------------------------------- 7. A team member who may manage guests but not registrations
rp=sa.get('/admin/roles').text
form=[f for f in sa.forms('/admin/roles') if any(k.startswith('p__admin__') for k in f[1])][0]
data=dict(form[1]); data.pop('p__admin__registration.manage',None)
r=sa.s.post(B+'/admin/roles',files={form[0]:(None,''),**{k:(None,v) for k,v in data.items()}},allow_redirects=False)
T('(the Super Admin takes registration.manage away from the Admin role for now)','Permissions saved' in sa.loc(r),sa.loc(r))
pg=clean(al.get(E+'/guests').text)
f=[x for x in al.forms(E+'/guests',pg) if 'full_name' in x[1] and 'id' not in x[1]]
T('without it the login box, the row boxes and the Create logins card are not shown',bool(f) and 'create_login' not in f[0][1] and 'Create an attendee login' not in pg and 'name="create_login"' not in pg and 'Create logins (' not in pg,f and f[0][1])
r=add_person(E,full_name='Quinn Quiet',company='LoginCo',email='quinn.l@example.test',create_login='on')
T('a posted create_login is refused politely: the guest is added, no login','Guest added.' in al.loc(r) and 'do not have permission to register' in al.loc(r) and 'Quinn Quiet' not in regs(E),al.loc(r))
r=al.s.post(B+E+'/guests',files={fg[0]:(None,''),**{k:(None,str(v)) for k,v in fg[1].items()}},allow_redirects=False)
T('and the Create logins action is refused too','permission to register people' in al.loc(r),al.loc(r))
data['p__admin__registration.manage']='on'
r=sa.s.post(B+'/admin/roles',files={form[0]:(None,''),**{k:(None,v) for k,v in data.items()}},allow_redirects=False)
T('(permission given back)','Permissions saved' in sa.loc(r),sa.loc(r))
r=press(E,'guests')
T('with it back, the button makes Quinn\'s login and also Unticked Pw\'s (left without one earlier)','2 logins created' in al.loc(r) and regs(E).get('Quinn Quiet')==['confirmed'] and regs(E).get('Unticked Pw')==['confirmed'],al.loc(r))
data.pop('p__admin__registration.resend_login',None)
r=sa.s.post(B+'/admin/roles',files={form[0]:(None,''),**{k:(None,v) for k,v in data.items()}},allow_redirects=False)
T('(now the Super Admin takes the password permission away instead)','Permissions saved' in sa.loc(r),sa.loc(r))
pg=clean(al.get(E+'/guests').text)
f=[x for x in al.forms(E+'/guests',pg) if 'full_name' in x[1] and 'id' not in x[1]]
T('without it the login box stays, but the Password box, the passwords and the new_password field are gone','create_login' in f[0][1] and 'Password for their login' not in pg and 'Tess@Typed2027' not in pg and 'new_password' not in pg,f and f[0][1])
r=add_person(E,full_name='Pat Pw',company='LoginCo',email='pat.l@example.test',password='Pat@Typed2027')
T('a password posted anyway is refused and nobody is added','permission to set a login password' in al.loc(r) and 'Pat Pw' not in rows(E)[0],al.loc(r))
r=rowpost(E,'Sam Same',new_password='Sam@Other2027')
T('and the same for a row','permission to set a login password' in al.loc(r),al.loc(r))
data['p__admin__registration.resend_login']='on'
r=sa.s.post(B+'/admin/roles',files={form[0]:(None,''),**{k:(None,v) for k,v in data.items()}},allow_redirects=False)
T('(permission given back)','Permissions saved' in sa.loc(r),sa.loc(r))
T('with it back the passwords show again','Tess@Typed2027' in clean(al.get(E+'/guests').text))

# ---------------------------------------------------------------- 8. The goal: the Email tab reaches everyone, and a hand-added guest can sign in
pg=clean(al.get(E+'/email').text)
m=re.search(r'<select[^>]*id="group".*?</select>',pg,re.S); s=m.group(0) if m else ''
# registered: Rita, Gus, Hana, Alan, Ann, Otto, Paula, Hugo, Quinn, Unticked, Tess, Rae, Sam = 13; Nora has an email but no login, so she is the one extra: 14. Nomail has no email.
T('Everyone counts the 13 registered people plus Nora, and nobody twice','Everyone: registered people, guests and hosts (14)' in clean(s),re.findall(r'Everyone[^<]*',s))
T('Registered people only counts the 13','Registered people only (not cancelled or rejected) (13)' in clean(s),re.findall(r'Registered people only[^<]*',s))
n0=len(sink())
r=al.post(E+'/email',['event_id','subject'],{'subject':'Your login for {{event}}','body':'Hello {{name}}\nEmail: {{email}}\nPassword: {{password}}','mode':'send','group':'everyone','extra':'','template':''}); nt=al.loc(r)
T('one message to everyone: 10 logins sent; Ann, Tess and Rae (already signed in) and Nora (no account) are skipped, and the notice says why','Sent 10 emails' in nt and 'Skipped 4' in nt and '3 already logged in' in nt and '1 no account yet' in nt,nt)
T('nobody got it twice (the duplicate Rita row counts once), and Ann, Tess and Rae kept their passwords',len(sink())==n0+10 and len(got('rita.l@example.test','Your login for Login Offsite'))==1 and not got('ann.l@example.test','Your login for Login Offsite') and not got('tess.l@example.test') and not got('rae.l@example.test') and C().login('ann.l@example.test','Ann@123456').split('?')[0]!='/login' and C().login('tess.l@example.test','Tess@Typed2027').split('?')[0]!='/login',len(sink())-n0)
pw={}
for who in ('gus','hana','alan','otto','hugo'):
    mm=got(who+'.l@example.test','Your login for Login Offsite')
    k=re.search(r'Password: (\S+)',mm[-1]['body']) if mm else None
    pw[who]=k.group(1) if k else ''
    T(f'{who} got a real temporary password',bool(k) and '{{' not in pw[who] and len(pw[who])>=8,mm and mm[-1]['body'])
T('Nora got nothing',not got('nora.l@example.test'))
g=C(); lo=g.login('gus.l@example.test',pw['gus'])
T('Gus, who was only typed into the guest list, signs in with the emailed password (and must change it)',lo.split('?')[0]=='/change-password',lo)
r=g.post('/change-password',['next','confirm'],{'current':pw['gus'],'next':'GusOwn2027pw','confirm':'GusOwn2027pw'})
T('he sets his own password',g.loc(r).split('?')[0]!='/change-password' and 'error' not in g.loc(r).lower(),g.loc(r))
g2=C(); lo=g2.login('gus.l@example.test','GusOwn2027pw')
T('and signs in with it',lo.split('?')[0].startswith('/portal'),lo)
page=''; loc='/portal'
for _ in range(3):
    r=g2.get(loc); page=r.text
    if r.status_code in (301,302,303,307,308): loc=r.headers.get('location','/portal').replace(B,''); continue
    break
T('his dashboard shows the event','Login Offsite' in clean(page),(loc,page[:200]))
h=C(); lo=h.login('hana.l@example.test',pw['hana'])
T('Hana, a host, signs in the same way',lo.split('?')[0]=='/change-password',lo)

print('suite38: %d passed, %d failed'%(P,F))
