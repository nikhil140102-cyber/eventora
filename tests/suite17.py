import sys, re; sys.path.insert(0,'.')
from lib import *
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:240])
sa=C(); sa.login('superadmin@eventora.test'); ad=C(); ad.login('admin@eventora.test')
E='demo-summit-2027'
# demo logins
it=C(); _l=it.login('intern@eventora.test'); T('intern demo login lands on the event-day area', _l=='/staff', _l)
ph=C(); T('photographer demo login lands on the photographer page', ph.login('photographer@eventora.test')=='/photographer')
T('intern sees the event-day view with check-in buttons', 'Check in' in it.get(f'/staff/{E}').text)
T('intern cannot open the admin area', it.get('/admin').status_code in (302,307,403) and it.get(f'/admin/events/{E}').status_code in (302,307,403))
T('intern cannot open users or roles', it.get('/admin/users').status_code in (302,307,403) and it.get('/admin/roles').status_code in (302,307,403))
T('intern cannot download the registrations CSV', it.get(f'/admin/events/{E}/export').status_code in (302,307,403))
T('photographer cannot open the admin area', ph.get('/admin').status_code in (302,307,403))
# roles screen
rp=sa.get('/admin/roles').text
T('roles screen lists Photographer and Intern', 'Photographer' in rp and 'Intern' in rp and 'Photographer / vendor' not in rp and 'p__intern__dashboard.view' in rp)
# users screen offers them
ut=ad.get('/admin/users').text
T('invite form offers Photographer and Intern', '>Photographer<' in ut and '>Intern<' in ut, '')
# invite a new intern and photographer
ev=re.search(r'<option value="([0-9a-f-]{36})">Eventora Demo Summit',ad.get('/admin/users').text)
def invite(name,email,role):
    f=ad.find('/admin/users',['full_name','email','role'])
    d={**f[1],'full_name':name,'email':email,'role':role}
    if ev and 'event_id' in d: d['event_id']=ev.group(1)
    return ad.s.post(B+'/admin/users',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in d.items()}},allow_redirects=False)
r=invite('Ian Intern','ian.intern@x.test','intern'); T('admin can invite an intern', 'ian.intern@x.test' in sa.get('/admin/users').text, ad.loc(r))
r=invite('Pat Photo','pat.photo@x.test','photographer'); T('admin can invite a photographer', 'pat.photo@x.test' in sa.get('/admin/users').text, ad.loc(r))
r=invite('Vic Vendor','vic.vendor@x.test','vendor'); T('hidden roles still cannot be invited', 'vic.vendor@x.test' not in sa.get('/admin/users').text, ad.loc(r))
print(f'PASSED {P} FAILED {F}')
