import sys, re; sys.path.insert(0,'/tmp/tests')
from lib import *
passed=failed=0
def T(n,c,i=''):
    global passed,failed
    if c: passed+=1
    else: failed+=1; print('FAIL',n,i)
def mk(em):
    c=C(); c.login(em); return c
sa=mk('superadmin@eventora.test'); ow=mk('eventmanager@eventora.test'); ad=mk('admin@eventora.test'); st=mk('intern@eventora.test')
# The People database tab was removed: no sidebar link, and the old address goes back to the admin home.
for n,c in (('super',sa),('event manager',ow),('admin',ad)):
    T(f'{n}: no Database link in the sidebar', 'href="/admin/database"' not in c.get('/admin').text and '>Database<' not in c.get('/admin').text)
    r=c.get('/admin/database'); T(f'{n}: old Database address goes to the admin home', r.status_code in (302,307) and r.headers.get('location','').rstrip('/').endswith('/admin'), (r.status_code, r.headers.get('location')))
    T(f'{n}: old export address is gone', c.get('/admin/database/export').status_code in (302,307,404))
T('staff has no Database link', 'href="/admin/database"' not in st.get('/staff').text)
T('anonymous cannot open it', C().get('/admin/database').status_code in (302,307))
print(f'PASSED {passed} FAILED {failed}')
