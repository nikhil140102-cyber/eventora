import sys, re, os, json, time, subprocess; sys.path.insert(0,'.')
from lib import *
# Patch 19: there is no Staff category. Anyone who still has it becomes a Registration desk user for the same event, and the role is removed.
# Needs the dev server on port 3000 (run.sh starts it). This suite stops and restarts it once, to put an old Staff role and people into the database.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
ROOT=os.path.abspath('..')
def stop(): subprocess.run(['pkill','-f','next dev']); time.sleep(3)
def start():
    env={**os.environ,'AUTH_SECRET':'testsecretlongenoughtestsecretlongenough'}
    subprocess.Popen(['npx','next','dev','-p','3000'],cwd=ROOT,env=env,stdout=open('/tmp/eventora-test2.log','a'),stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(90):
        try:
            requests.get(B+'/login',timeout=2); return
        except Exception: time.sleep(1)
def sql(q,params=()):
    r=subprocess.run(['node','tests/expiry_db.mjs',q,json.dumps(list(params))],cwd=ROOT,capture_output=True,text=True)
    return json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else r.stderr[:300]

sa=C(); sa.login('superadmin@eventora.test')
rp=sa.get('/admin/roles').text.replace('<!-- -->','')
T('the Roles page has no Staff category', not re.search(r'>\s*Staff\s*<',rp) and 'Registration desk' in rp and 'Intern' in rp, re.findall(r'>([A-Z][A-Za-z /]+)</',rp)[:30])
T('a new database has no Staff role', sql("select count(*)::int as n from roles where key = 'staff'")==[{'n':0}])
x=C(); lg=x.login('staff@eventora.test'); T('there is no demo staff login', lg!='/staff' and 'login' in lg, lg)
T('the demo Registration desk user is still there', C().login('reception@eventora.test')=='/reception')
T('the Registration desk role is unchanged', sql("select permission from role_permissions p join roles r on r.id = p.role_id where r.key = 'reception' order by 1")==[{'permission':'reception.desk'},{'permission':'reception.edit'},{'permission':'reception.id_check'}])

# ---- an older database that still has the Staff role: three people, one of them already on the desk for the same event
stop()
sql("insert into roles (key, name, scope, description) values ('staff','Staff','event','old role')")
for em,nm in (('old.staff1@eventora.test','Old Staff One'),('old.staff2@eventora.test','Old Staff Two'),('old.staff3@eventora.test','Old Staff Three')):
    sql("insert into users (email, password_hash, full_name, status, source) values ($1,'x',$2,'active','seed')",[em,nm])
def member(em,role,slug):
    sql("insert into memberships (user_id, role_id, org_id, event_id) select u.id, r.id, (select org_id from memberships limit 1), e.id from users u, roles r, events e where u.email = $1 and r.key = $2 and e.slug = $3",[em,role,slug])
member('old.staff1@eventora.test','staff','demo-summit-2027'); member('old.staff1@eventora.test','staff','founders-meetup-2027')
member('old.staff2@eventora.test','staff','demo-summit-2027'); member('old.staff2@eventora.test','reception','demo-summit-2027')
member('old.staff3@eventora.test','staff','demo-summit-2027'); member('old.staff3@eventora.test','intern','founders-meetup-2027')
sql("update roles set scope = 'event' where key = 'photographer'")
for em,nm in (('old.photo1@eventora.test','Old Photo One'),('old.photo2@eventora.test','Old Photo Two')):
    sql("insert into users (email, password_hash, full_name, status, source) values ($1,'x',$2,'active','seed')",[em,nm])
member('old.photo1@eventora.test','photographer','demo-summit-2027'); member('old.photo1@eventora.test','photographer','founders-meetup-2027')
sql("insert into memberships (user_id, role_id, org_id) select u.id, r.id, (select org_id from memberships limit 1) from users u, roles r where u.email = 'old.photo2@eventora.test' and r.key = 'photographer'")
member('old.photo2@eventora.test','photographer','demo-summit-2027')
T('the old Staff role is in place for the test', sql("select count(*)::int as n from memberships m join roles r on r.id = m.role_id where r.key = 'staff'")==[{'n':4}])
sql("delete from platform_settings where key = 'baseline_version'")
start(); sa=C(); sa.login('superadmin@eventora.test'); time.sleep(1)
stop()
def roles_of(em):
    return sql("select r.key as role, e.slug from memberships m join roles r on r.id = m.role_id join users u on u.id = m.user_id left join events e on e.id = m.event_id where u.email = $1 order by 1, 2",[em])
T('the Staff role is gone', sql("select count(*)::int as n from roles where key = 'staff'")==[{'n':0}])
T('a Staff person is now Registration desk for the same events', roles_of('old.staff1@eventora.test')==[{'role':'reception','slug':'demo-summit-2027'},{'role':'reception','slug':'founders-meetup-2027'}], roles_of('old.staff1@eventora.test'))
T('someone already on the desk is not added twice', roles_of('old.staff2@eventora.test')==[{'role':'reception','slug':'demo-summit-2027'}], roles_of('old.staff2@eventora.test'))
T('their other roles are kept', roles_of('old.staff3@eventora.test')==[{'role':'intern','slug':'founders-meetup-2027'},{'role':'reception','slug':'demo-summit-2027'}], roles_of('old.staff3@eventora.test'))
T('nobody else changed', roles_of('intern@eventora.test')==[{'role':'intern','slug':'demo-summit-2027'}] and roles_of('reception@eventora.test')==[{'role':'reception','slug':'demo-summit-2027'}], (roles_of('intern@eventora.test'),roles_of('reception@eventora.test')))
T('a photographer tied to single events becomes a whole-organisation photographer, once', roles_of('old.photo1@eventora.test')==[{'role':'photographer','slug':None}], roles_of('old.photo1@eventora.test'))
T('one who already had the whole organisation keeps just that', roles_of('old.photo2@eventora.test')==[{'role':'photographer','slug':None}], roles_of('old.photo2@eventora.test'))
T('the demo photographer is whole-organisation', roles_of('photographer@eventora.test')==[{'role':'photographer','slug':None}], roles_of('photographer@eventora.test'))
T('the Photographer role is organisation-wide again', sql("select scope from roles where key = 'photographer'")==[{'scope':'organisation'}])
start()
T('running the update again changes nothing', sql("select count(*)::int as n from memberships m join roles r on r.id = m.role_id where r.key = 'reception'")==[{'n':5}], sql("select count(*)::int as n from memberships m join roles r on r.id = m.role_id where r.key = 'reception'"))
print(f'PASSED {P} FAILED {F}')
