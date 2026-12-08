# Needs: INITIAL_SUPER_ADMIN_EMAIL=nik@example.com SUPER_ADMIN_NEW_PASSWORD=MyNewPass2026x set when the app starts.
import lib, re
from lib import C
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1; print('PASS',n)
    else: F+=1; print('FAIL',n,x)

def loc(r): return r.headers.get('location','')
TEMP='MyNewPass2026x'; EMAIL='nik@example.com'

# login page has the eye button
t=C().get('/login').text
T('login: eye button on password', 'pw-eye' in t and 'Show password' in t)

# temp-password login -> change-password page
c=C(); r=c.post('/login',['email','password'],{'email':EMAIL,'password':TEMP})
T('temp login -> change-password', '/change-password' in loc(r), loc(r))
pg=c.get('/change-password').text
T('change page: no current-password field', 'name="current"' not in pg)
T('change page: eye buttons x2', pg.count('pw-eye')>=2, pg.count('pw-eye'))
T('change page: skip button', 'Skip for now' in pg)
T('home blocked before skip', '/change-password' in loc(c.get('/')))

# skip -> app opens, and stays open
r=c.post('/change-password',[],{}) if False else None
f=[x for x in c.forms('/change-password') if 'Skip for now' in x[2]][0]
files={f[0]:(None,'')}
import requests
r=c.s.post(lib.B+'/change-password',files=files,allow_redirects=False)
T('skip redirects to app', loc(r).startswith('/admin'), loc(r))
T('/ now goes to /admin', loc(c.get('/'))=='/admin', loc(c.get('/')))
T('admin page opens after skip', c.get('/admin').status_code==200)
# change-password page still reachable and still offers skip (not required)
T('still can change later', c.get('/change-password').status_code==200)

# a fresh login asks again
c2=C(); r=c2.post('/login',['email','password'],{'email':EMAIL,'password':TEMP})
T('new login asks again', '/change-password' in loc(r), loc(r))

# set a new password WITHOUT typing the current one
r=c2.post('/change-password',['next','confirm'],{'next':'BrandNew#2026pw','confirm':'BrandNew#2026pw'})
T('change without current works', loc(r).startswith('/admin'), loc(r))
c3=C(); r=c3.post('/login',['email','password'],{'email':EMAIL,'password':'BrandNew#2026pw'})
T('login with new password goes straight in', loc(r).startswith('/admin'), loc(r))
# now a normal account: current password IS required
pg=c3.get('/change-password').text
T('normal account: current field shown, no skip', 'name="current"' in pg and 'Skip for now' not in pg)
r=c3.post('/change-password',['current','next','confirm'],{'current':'wrong-password','next':'Another#2026pw','confirm':'Another#2026pw'})
T('wrong current rejected', 'not+correct' in loc(r), loc(r))
r=c3.post('/change-password',['current','next','confirm'],{'current':'BrandNew#2026pw','next':'BrandNew#2026pw','confirm':'BrandNew#2026pw'})
T('same password rejected', 'different' in loc(r), loc(r))
# forged skip by a normal account must not matter; skip route for non-temp does nothing harmful
print(f'PASSED {P} FAILED {F}')
