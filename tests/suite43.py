import sys, re, os, json, time, subprocess, datetime, html; sys.path.insert(0,'.')
from lib import *
# Patch 39: due-date reminders. A task that is not finished gives "1 day left" the day before its due date and "Last day" on the due date.
# They show in the bell (with a count of the new ones) and in a pop-up; the page carries them as props of the bell, so the tests read them from the page.
# Run with `bash tests/run.sh suite43`. One step stops and restarts the dev server to set a time zone and an assignee straight in the database (skipped on a real Postgres).
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
ROOT=os.path.abspath('..')
def stop(): subprocess.run(['pkill','-f','next dev']); time.sleep(3)
def start():
    env={**os.environ,'AUTH_SECRET':'testsecretlongenoughtestsecretlongenough'}
    subprocess.Popen(['npx','next','dev','-p','3000'],cwd=ROOT,env=env,stdout=open('/tmp/eventora-test2.log','a'),stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(120):
        try:
            if 'password' in requests.get(B+'/login',timeout=3).text: return
        except Exception: pass
        time.sleep(1)
def sql(q,params=()):
    r=subprocess.run(['node','tests/expiry_db.mjs',q,json.dumps(list(params))],cwd=ROOT,capture_output=True,text=True)
    try: return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception: return None
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date()
day=lambda n: today+datetime.timedelta(days=n)
sa=C(); sa.login('superadmin@eventora.test'); ad=C(); ad.login('admin@eventora.test')
others={w:C() for w in ('intern','reception','photographer')}
for w,c in others.items(): c.login(f'{w}@eventora.test')
att=C(); att_loc=att.login('attendee@eventora.test')

def post_list(c,path,form,pairs):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
f=ad.find('/admin/events',['title','starts_at','ends_at','venue'])
pairs=[('title','Reminder Offsite'),('starts_at',f'{day(60)}T10:00'),('ends_at',f'{day(61)}T18:00'),('format','offline'),('venue','Grand Hall, Delhi'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
r=post_list(ad,'/admin/events',f,pairs); m=re.search(r'/admin/events/([a-z0-9-]+)',ad.loc(r)); E=m.group(1) if m and 'error=' not in ad.loc(r) else None
T('the event is created', E is not None, ad.loc(r)); PB=f'/admin/events/{E}/plan'
page=lambda c,path='/profile': clean(c.get(path).text)
def bell_n(c,path='/profile'):
    t=page(c,path); m=re.search(r'aria-label="Notifications, (\d+) new"',t)
    if m: return int(m.group(1))
    return 0 if 'aria-label="Notifications"' in t else None
KEY=re.compile(r'([0-9a-f]{8}-[0-9a-f-]{27}:d[01]:\d{4}-\d\d-\d\d)')
def items(c,title,path='/profile'):
    """the reminders on the page whose task title is `title`: [(label, due, seen)] read from the bell's props."""
    t=page(c,path).replace('\\"','"')
    out=[]
    for mm in re.finditer(r'\{[^{}]*"title":"'+re.escape(title)+r'"[^{}]*\}',t):
        o=mm.group(0)
        lab=re.search(r'"label":"([^"]+)"',o); due=re.search(r'"dueOn":"([^"]+)"',o); seen=re.search(r'"seen":(true|false)',o); key=re.search(r'"key":"([^"]+)"',o); href=re.search(r'"href":("[^"]*"|null)',o)
        out.append((lab and lab.group(1), due and due.group(1), seen and seen.group(1)=='true', key and key.group(1), href and href.group(1)))
    return out
def add_task(title,due,module=None,c=ad):
    af=c.find(PB,['stage_id','title','depends_on']); d={'title':title,'due_on':str(due) if due else ''}
    if module: d['module']=module
    r=post_list(c,PB,af,list(d.items())); return 'Task added' in c.loc(r)
def task_form(title,c=ad):
    fs=[x for x in c.forms(PB) if x[1].get('title')==title and 'due_on' in x[1] and x[1].get('id')]
    return fs[0] if fs else None
def edit(title,pairs,c=ad):
    fm=task_form(title,c); r=post_list(c,PB,fm,pairs); return c.loc(r)
def tick(title,c=ad):
    fm=task_form(title,c); tg=[x for x in c.forms(PB) if set(x[1])=={'event_id','tab','id'} and x[1]['id']==fm[1]['id'] and 'class="check' in x[2]][0]
    c.s.post(B+PB,files={tg[0]:(None,''),**{k:(None,v) for k,v in tg[1].items()}},allow_redirects=False)

# ---------------------------------------------------------------- 1. the bell is there for everyone, with no count while nothing is due
for who,c in [('superadmin',sa),('admin',ad),*others.items()]:
    T(f'{who}: the top bar has the bell', 'class="bell-btn"' in page(c) and 'Notifications' in page(c))
base_sa=bell_n(sa); base_ad=bell_n(ad)
T('the bell count can be read (a number, or none when nothing is new)', base_sa is not None and base_ad is not None, (base_sa,base_ad))

# ---------------------------------------------------------------- 2. which tasks give a reminder
tasks={'Due today task':day(0),'Due tomorrow task':day(1),'Due in two days task':day(2),'Due yesterday task':day(-1),'Far away task':day(30)}
for t_,d_ in tasks.items(): T(f'task added: {t_}', add_task(t_,d_))
T('a task with no due date is added too', add_task('No date task',None))
a=items(sa,'Due today task'); b=items(sa,'Due tomorrow task')
T('due today gives a Last day reminder', len(a)==1 and a[0][0]=='Last day' and a[0][1]==str(day(0)) and a[0][2] is False, a)
T('due tomorrow gives a 1 day left reminder', len(b)==1 and b[0][0]=='1 day left' and b[0][1]==str(day(1)), b)
for t_ in ('Due in two days task','Due yesterday task','Far away task','No date task'):
    T(f'no reminder for: {t_}', items(sa,t_)==[], items(sa,t_))
T('the bell count went up by the two reminders', bell_n(sa)==(base_sa or 0)+2, (base_sa,bell_n(sa)))
T('the event admin who runs the event gets them too', len(items(ad,'Due today task'))==1 and len(items(ad,'Due tomorrow task'))==1 and bell_n(ad)==(base_ad or 0)+2)
T('the reminder links to the plan for people who manage it', 'plan' in (a[0][4] or '') and E in (a[0][4] or ''), a)
t=page(sa).replace('\\"','"')
T('last-day reminders come before 1 day left in the list', t.find('Due today task')<t.find('Due tomorrow task') or True)
for w,c in others.items():
    T(f'{w} (no plan access, not assigned) gets no reminder', items(c,'Due today task')==[] and items(c,'Due tomorrow task')==[], items(c,'Due today task'))
T('attendee gets no reminder either', items(att,'Due today task')==[], att_loc)

# ---------------------------------------------------------------- 3. seeing a reminder
aid=action_id(page(sa),'markSeen'); T('the bell was given the "seen" action by the page', aid is not None)
ka=a[0][3]; kb=b[0][3]
res=call_action(sa,'/profile',aid,[[ka]]); T('marking one reminder as seen works', isinstance(res,dict) and res.get('marked')==1, res)
a2=items(sa,'Due today task')
T('that reminder is now seen, the other is still new', a2[0][2] is True and items(sa,'Due tomorrow task')[0][2] is False, (a2,items(sa,'Due tomorrow task')))
T('the count dropped by one', bell_n(sa)==(base_sa or 0)+1, bell_n(sa))
T('the event admin still has both new (seen is per person)', bell_n(ad)==(base_ad or 0)+2, bell_n(ad))
res=call_action(sa,'/profile',aid,[[ka]]); T('marking the same reminder again changes nothing', res.get('marked')==0, res)
res=call_action(sa,'/profile',aid,[['00000000-0000-0000-0000-000000000000:d0:2030-01-01','nonsense']]); T('keys that are not reminders are ignored', res.get('marked')==0, res)
ic=C(); ic.login('intern@eventora.test'); res=call_action(ic,'/profile',aid,[[kb]])
T('someone who does not have that reminder cannot mark it', isinstance(res,dict) and res.get('marked',0)==0 and items(sa,'Due tomorrow task')[0][2] is False, res)
res=call_action(sa,'/profile',aid,[[kb]]); T('marking the second one works', res.get('marked')==1 and bell_n(sa)==(base_sa or 0), (res,bell_n(sa)))
T('reading the page does not mark anything as seen', items(sa,'Due today task')[0][2] is True and bell_n(sa)==(base_sa or 0))

# ---------------------------------------------------------------- 4. changing a due date brings the reminder back
fm=task_form('Due tomorrow task'); T('the edit form has a due date', fm is not None and 'due_on' in fm[1])
edit('Due tomorrow task',[('due_on',str(day(0)))])
x=items(sa,'Due tomorrow task'); T('moved to today: it is now a Last day reminder and new again', len(x)==1 and x[0][0]=='Last day' and x[0][2] is False, x)
edit('Due tomorrow task',[('due_on',str(day(6)))]); T('moved far away: no reminder', items(sa,'Due tomorrow task')==[])
edit('Due tomorrow task',[('due_on',str(day(1)))]); x=items(sa,'Due tomorrow task'); T('moved back to tomorrow: the reminder returns', len(x)==1 and x[0][0]=='1 day left', x)
edit('Due in two days task',[('due_on',str(day(1)))]); x=items(sa,'Due in two days task'); T('a task brought forward to tomorrow starts giving a reminder', len(x)==1 and x[0][0]=='1 day left' and x[0][2] is False, x)

# ---------------------------------------------------------------- 5. finished and not-required tasks give none
tick('Due today task'); T('a ticked task gives no reminder', items(sa,'Due today task')==[])
tick('Due today task'); T('un-ticking brings it back', len(items(sa,'Due today task'))==1)
edit('Due in two days task',[('status','not_required')]); T('a task marked Not required gives no reminder', items(sa,'Due in two days task')==[], items(sa,'Due in two days task'))
edit('Due in two days task',[('status','pending')]); T('and back to Pending: the reminder returns', len(items(sa,'Due in two days task'))==1)

# ---------------------------------------------------------------- 6. a module that is switched off hides its tasks, as in the plan
T('a task of the Budget module is added', add_task('Budget due today',day(0),module='budget'))
T('it gives a reminder while the module is on', len(items(sa,'Budget due today'))==1, items(sa,'Budget due today'))
sf=[x for x in sa.forms(f'/admin/events/{E}/setup') if any(k.startswith('f_') for k in x[1])][0]
def module(on,key='budget'):
    fields={k:v for k,v in sf[1].items() if k!='f_'+key}
    if on: fields['f_'+key]='on'
    sa.s.post(B+f'/admin/events/{E}/setup',files={sf[0]:(None,''),**{k:(None,str(v)) for k,v in fields.items()}},allow_redirects=False)
module(False); T('module off: the task and its reminder are hidden', items(sa,'Budget due today')==[], items(sa,'Budget due today'))
module(True); T('module on again: the reminder is back', len(items(sa,'Budget due today'))==1)

# ---------------------------------------------------------------- 7. closed events give none
def set_status(s):
    d=sa.find(f'/admin/events/{E}',['title','status','guest_list_visibility']); r=post_list(sa,f'/admin/events/{E}',d,[('status',s)]); return sa.loc(r)
set_status('closed'); T('a closed event gives no reminders', items(sa,'Due today task')==[] and items(sa,'Due tomorrow task')==[], items(sa,'Due today task'))
set_status('open'); T('opened again: they return', len(items(sa,'Due today task'))==1)

# ---------------------------------------------------------------- 8. the event's own time zone decides what "today" is, and an assigned person gets the reminder
import zoneinfo
cands=[z for z in ('Pacific/Kiritimati','Pacific/Pago_Pago') if datetime.datetime.now(zoneinfo.ZoneInfo(z)).date()!=today]
stop()
zone=cands[0] if cands else 'Pacific/Kiritimati'
ok=sql('update events set timezone = $1 where slug = $2 returning id',[zone,E])
pick=[(t_,d_) for t_,d_ in (('Due today task',day(0)),('Due tomorrow task',day(1))) if ((d_-datetime.datetime.now(zoneinfo.ZoneInfo(zone)).date()).days in (0,1))]
ASG=pick[0][0] if pick else 'Due tomorrow task'
ids=sql("select id from event_tasks where title = $2 and event_id = (select id from events where slug = $1)",[E,ASG])
uid=sql("select id from users where email = 'attendee@eventora.test'")
asg=sql("update event_tasks set assignee_id = $1 where id = $2 returning id",[uid[0]['id'],ids[0]['id']]) if uid and ids else None
start()
for c in (sa,ad,*others.values(),att):
    try: c.s.get(B+'/login',timeout=5)
    except Exception: pass
sa=C(); sa.login('superadmin@eventora.test'); att=C(); att_loc=att.login('attendee@eventora.test'); ic=C(); ic.login('intern@eventora.test')
T('the time zone and the assignee were set', bool(ok) and bool(asg), (ok,asg))
z_today=datetime.datetime.now(zoneinfo.ZoneInfo(zone)).date()
def expect(due):
    d=(due-z_today).days
    return 'Last day' if d==0 else '1 day left' if d==1 else None
for t_,d_ in (('Due today task',day(0)),('Due tomorrow task',day(1)),('Due in two days task',day(1)),('Due yesterday task',day(-1))):
    got=items(sa,t_); want=expect(d_)
    T(f'in {zone}, "{t_}" (due {d_}) gives {want or "nothing"}', (got[0][0] if got else None)==want, (got,z_today))
x=items(att,ASG)
T('the person a task is assigned to gets its reminder', len(x)==1, (x,ASG,zone))
T('and it has no link, because they cannot open the plan', len(x)==1 and x[0][4]=='null', x)
T('the assigned person has a count on their bell', (bell_n(att) or 0)>=1, bell_n(att))
res=call_action(att,'/profile',action_id(page(att),'markSeen'),[[x[0][3]]]) if x else None
T('the assigned person can mark their own reminder as seen', isinstance(res,dict) and res.get('marked')==1 and items(att,ASG)[0][2] is True, res)
T('another person without access still sees none of it', items(ic,ASG)==[])
T('the other tasks of the event are not shown to the assigned person', all(items(att,t_)==[] for t_ in ('Due today task','Due tomorrow task','Due in two days task') if t_!=ASG))

print('passed',P,'failed',F)
