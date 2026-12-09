import lib, re, requests, urllib.parse
from lib import C, B
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1; print('PASS',n)
    else: F+=1; print('FAIL',n,str(x)[:240])
loc=lambda r: urllib.parse.unquote_plus(r.headers.get('location',''))
an=requests.Session()
# ---- security headers
h=an.get(B+'/login').headers
T('CSP header', "frame-ancestors 'none'" in h.get('content-security-policy',''), h.get('content-security-policy'))
T('X-Frame-Options', h.get('x-frame-options')=='DENY'); T('nosniff', h.get('x-content-type-options')=='nosniff')
T('referrer policy', 'strict-origin' in h.get('referrer-policy','')); T('no x-powered-by', 'x-powered-by' not in {k.lower() for k in h})
# ---- friendly 404
r=an.get(B+'/no-such-page-here'); T('404 status', r.status_code==404, r.status_code); T('custom 404 page', 'We could not find that page' in r.text)
# ---- icons and manifest
for p,t in [('/icon.svg','svg'),('/favicon.ico','icon'),('/apple-icon.png','png'),('/manifest.webmanifest','manifest'),('/logo-mark.svg','svg'),('/icon-512.png','png')]:
    r=an.get(B+p); T(f'{p} served', r.status_code==200 and len(r.content)>100, r.status_code)
T('head links the icons', all(x in an.get(B+'/login').text for x in ('rel="icon"','apple-touch-icon','manifest')))
T('logo shown on login', 'logo-mark' in an.get(B+'/login').text)
# ---- database-backed login limit: 5 wrong passwords, then locked even for the right one
c=requests.Session(); em='locktest@example.test'
def attempt(pw):
    pg=c.get(B+'/login').text
    return pg
lc=C()
bad=0
for i in range(5):
    f=[x for x in lc.forms('/login') if 'email' in x[1] or 'password' in x[1]]
    k,fields,_=f[0]; fields={**fields,'email':'admin@eventora.test','password':'wrong-%d'%i}
    r=lc.s.post(B+'/login',files={k:(None,''),**{a:(None,str(v)) for a,v in fields.items()}},allow_redirects=False)
    bad+= 'incorrect' in loc(r)
T('five wrong passwords are refused', bad==5, bad)
f=[x for x in lc.forms('/login') if 'password' in x[1]][0]; k,fields,_=f
r=lc.s.post(B+'/login',files={k:(None,''),**{a:(None,str(v)) for a,v in {**fields,'email':'admin@eventora.test','password':'Eventora@123'}.items()}},allow_redirects=False)
T('sixth attempt is locked out (even with the right password)', 'Too many attempts' in loc(r), loc(r))
# ---- emails page: state banner and test email
ad=C(); ad.login('superadmin@eventora.test')
h=ad.get('/admin/emails').text.replace('<!-- -->','')
T('emails page says sending is not set up', 'Email sending is not set up' in h)
T('test email button present', 'Send me a test email' in h)
f=[x for x in ad.forms('/admin/emails') if 'Send me a test email' in x[2]][0]
r=ad.s.post(B+'/admin/emails',files={f[0]:(None,'')},allow_redirects=False)
T('test email explains SMTP_URL is missing', 'SMTP_URL' in loc(r), loc(r))
print('PASSED',P,'FAILED',F)
