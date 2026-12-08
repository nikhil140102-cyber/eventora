import sys, re, json; sys.path.insert(0,'.')
from lib import *
import requests
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:240])
sa=C(); sa.login('superadmin@eventora.test'); ad=C(); ad.login('admin@eventora.test'); rc=C(); rc.login('reception@eventora.test'); at=C(); at.login('attendee@eventora.test')
r=ad.post('/admin/events',['title','starts_at'],{'title':'Board Test','starts_at':'2027-10-10T10:00','ends_at':'2027-10-10T18:00','kind':'evening','venue':'Hall'})
E='/admin/events/board-test'
T('event created', 'board-test' in ad.loc(r), ad.loc(r))
sp=ad.get(E+'/setup').text
T('approval is on by default for new events', re.search(r'name="approval_required"[^>]*checked',sp) is not None or re.search(r'checked[^>]*name="approval_required"',sp) is not None)
# open the event so the public page takes registrations
f=[x for x in ad.forms(E) if 'status' in x[1] and 'title' in x[1]]
if f: ad.s.post(B+E,files={f[0][0]:(None,''),**{k:(None,str(v)) for k,v in {**f[0][1],'status':'open'}.items()}},allow_redirects=False)
key=(re.findall(r'avc_[0-9a-f]{48}',sp) or [None])[0]
if not key:
    f=[x for x in ad.forms(E+'/setup') if set(x[1].keys())=={'event_id','tab'}]
    if f:
        ad.s.post(B+E+'/setup',files={f[0][0]:(None,''),'event_id':(None,f[0][1]['event_id']),'tab':(None,'setup')},allow_redirects=False)
        key=(re.findall(r'avc_[0-9a-f]{48}',ad.get(E+'/setup').text) or [None])[0]
T('sync key', bool(key))
# (a) landing page registration -> pending
r=requests.post(B+'/api/events/board-test/register',headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},data=json.dumps({'email':'board.guest@x.test','full_name':'Board Guest','company':'Acme Ltd'}))
T('landing registration accepted', r.status_code in (200,201), r.text)
rg=ad.get(E+'/registrations').text
T('shows Board Guest as Pending review', 'Board Guest' in rg and 'Pending review' in rg)
T('not in Guests tab while pending', 'Board Guest' not in ad.get(E+'/guests').text)
T('no board yet', 'Board Guest' not in ad.get(E+'/boards').text.replace('<!-- -->',''))
# (b) public form (guests are not asked for a password)
pub=C(); r=pub.post('/e/board-test',['email','full_name'],{'email':'own.pw@x.test','full_name':'Own Pw','company':'Co'})
T('public registration pending', 'Own Pw' in ad.get(E+'/registrations').text, pub.loc(r))
# confirm both
def confirm(name):
    rows=[x for x in ad.forms(E+'/registrations') if x[1].get('full_name')==name and x[1].get('id')]
    if not rows: return False
    k,fl,_=rows[0]
    ad.s.post(B+E+'/registrations',files={k:(None,''),**{a:(None,str(v)) for a,v in {**fl,'status':'confirmed'}.items()}},allow_redirects=False); return True
T('row found 1', confirm('Board Guest')); T('row found 2', confirm('Own Pw'))
T('Board Guest now in Guests tab', 'Board Guest' in ad.get(E+'/guests').text)
bd=ad.get(E+'/boards').text.replace('<!-- -->','')
T('board lists GUEST + name + login ID', 'GUEST' in bd and 'Board Guest' in bd and 'board.guest@x.test' in bd)
pw=re.search(r'<code[^>]*>([^<]{8,})</code>',bd[bd.find('Board Guest'):])
T('board shows a password', bool(pw), bd[bd.find('Board Guest'):][:700])
T('valid until 25 Oct 2027 (event end + 15 days)', '25 Oct 2027' in bd, re.findall(r'(?i)valid until[^0-9A-Za-z]*([^<]*)',bd)[:3])
own=re.search(r'<code[^>]*>([^<]{8,})</code>',bd[bd.find('Own Pw'):])
T('a guest who registered on the public form also gets a board password', bool(own))
if pw:
    g=C(); T('guest logs in with board login', g.login('board.guest@x.test',pw.group(1)) in ('/portal','/change-password') or '/portal' in g.login('board.guest@x.test',pw.group(1)))
    if own:
        og=C(); og.login('own.pw@x.test',own.group(1)); og.post('/change-password',['next','confirm'],{'current':own.group(1),'next':'MyChosen#2027pw','confirm':'MyChosen#2027pw'})
        bd3=ad.get(E+'/boards').text.replace('<!-- -->','')
        T('after the guest picks their own password the board says so', 'Chosen by the guest' in bd3[bd3.find('Own Pw'):])
        T('own-password guest logs in', C().login('own.pw@x.test','MyChosen#2027pw') !='/login')
    T('guest cannot open boards', C().get(E+'/boards').status_code in (302,307,403))
    bf=[x for x in ad.forms(E+'/boards') if x[1].get('id') or x[1].get('user_id') or x[1].get('registration_id')]
    T('new password form present', bool(bf))
    if bf:
        k,fl,_=bf[0]
        ad.s.post(B+E+'/boards',files={k:(None,''),**{a:(None,str(v)) for a,v in fl.items()}},allow_redirects=False)
        bd2=ad.get(E+'/boards').text.replace('<!-- -->','')
        pws=re.findall(r'<code>([^<]{8,})</code>',bd2[bd2.find('Board Guest'):])
        T('password changed after reissue', pws and pws[0]!=pw.group(1))
        T('old password stops working', C().login('board.guest@x.test',pw.group(1))=='/login' or 'Invalid' in str(C().login('board.guest@x.test',pw.group(1))) or C().login('board.guest@x.test',pw.group(1))!='/portal')
T('reception and guest cannot open boards', rc.get(E+'/boards').status_code in (302,307,403) and at.get(E+'/boards').status_code in (302,307,403))
T('Guest boards button on Guests tab', 'Guest boards' in ad.get(E+'/guests').text)
print(f'PASSED {P} FAILED {F}')
