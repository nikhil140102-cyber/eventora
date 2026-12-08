import sys, re; sys.path.insert(0,'/tmp/tests')
from lib import *
passed=failed=0
def T(n,c,i=''):
    global passed,failed
    if c: passed+=1
    else: failed+=1; print('FAIL',n,i)
ad=C(); ad.login('admin@eventora.test'); st=C(); st.login('intern@eventora.test')
pg=ad.get('/admin/events').text
T('events form lists Other', 'Others (please describe)' in pg)
T('no Others text box until chosen', 'name="kind_other"' not in pg)
f=ad.find('/admin/events',['title','starts_at'])
def create(title, kind, other=None):
    d={**f[1],'title':title,'starts_at':'2027-10-01T10:00','ends_at':'2027-10-01T12:00','kind':kind}
    if other is not None: d['kind_other']=other
    r=ad.s.post(B+'/admin/events',files={f[0]:(None,''),**{k:(None,v) for k,v in d.items()}},allow_redirects=False)
    return ad.loc(r)
l=create('Wedding Test','other','')
T('Others without text is refused', 'error' in l and 'type of event' in l, l)
T('...and nothing was created', 'wedding-test' not in ad.get('/admin/events').text)
l=create('Wedding Test','other','Wedding reception')
T('Others with text creates event', '/admin/events/wedding-test/setup' in l, l)
ev=ad.get('/admin/events').text
T('events list shows the typed kind', 'Wedding reception' in ev)
sp=ad.get('/admin/events/wedding-test/setup').text
T('setup shows the text box with the value', 'name="kind_other"' in sp and 'Wedding reception' in sp)
T('Others preset: no travel tab', '/admin/events/wedding-test/travel' not in sp)
T('review link field gone from setup', 'google_review_url' not in sp and 'Google review' not in sp)
# change to evening: text cleared
sf=[x for x in ad.forms('/admin/events/wedding-test/setup') if 'kind' in x[1] and 'kind_other' in x[1]][0]
ad.s.post(B+'/admin/events/wedding-test/setup',files={sf[0]:(None,''),**{k:(None,v) for k,v in {**sf[1],'kind':'evening'}.items()}},allow_redirects=False)
ev=ad.get('/admin/events').text
T('typed kind cleared when not Others', 'Wedding reception' not in ev)
# back to other without text is refused and keeps state
sf=[x for x in ad.forms('/admin/events/wedding-test/setup') if 'kind' in x[1]][0]
r=ad.s.post(B+'/admin/events/wedding-test/setup',files={sf[0]:(None,''),**{k:(None,v) for k,v in {**sf[1],'kind':'other','kind_other':'   '}.items()}},allow_redirects=False)
T('setup Others without text refused', 'error' in ad.loc(r), ad.loc(r))
# very long text is trimmed to 80
sf=[x for x in ad.forms('/admin/events/wedding-test/setup') if 'kind' in x[1]][0]
ad.s.post(B+'/admin/events/wedding-test/setup',files={sf[0]:(None,''),**{k:(None,v) for k,v in {**sf[1],'kind':'other','kind_other':'x'*200}.items()}},allow_redirects=False)
T('long text trimmed to 80', ('x'*80) in ad.get('/admin/events').text and ('x'*81) not in ad.get('/admin/events').text)
# html in the text is escaped
sf=[x for x in ad.forms('/admin/events/wedding-test/setup') if 'kind' in x[1]][0]
ad.s.post(B+'/admin/events/wedding-test/setup',files={sf[0]:(None,''),**{k:(None,v) for k,v in {**sf[1],'kind':'other','kind_other':'<script>alert(1)</script>'}.items()}},allow_redirects=False)
T('typed kind is escaped', '<script>alert(1)</script>' not in ad.get('/admin/events').text)
# saving setup does not wipe an existing review link (column kept)
# unknown kind refused
sf=[x for x in ad.forms('/admin/events/wedding-test/setup') if 'kind' in x[1]][0]
r=ad.s.post(B+'/admin/events/wedding-test/setup',files={sf[0]:(None,''),**{k:(None,v) for k,v in {**sf[1],'kind':'zzz'}.items()}},allow_redirects=False)
T('unknown kind refused', 'error' in ad.loc(r), ad.loc(r))
T('staff cannot open setup', st.get('/admin/events/wedding-test/setup').status_code in (302,307))
print(f'PASSED {passed} FAILED {failed}')
