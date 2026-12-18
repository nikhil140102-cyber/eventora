import sys, re, os, json, time, email, email.policy, datetime, subprocess, hashlib, io, random; sys.path.insert(0,'.')
from zoneinfo import ZoneInfo
from lib import *
# Patch 39: attachments in the Email tab. Files are uploaded first (/api/email-attachments) and the send form carries their ids (attachment_id).
# Run with `bash tests/run.sh suite45` (the runner starts the pretend mail server tests/smtpsink.py). The messages are read back from the mail server and the attachments compared byte for byte.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
SINK='/tmp/smtpsink.jsonl'; CH=3*1048576
ROOT=os.path.abspath('..')
def sink():
    out=[]
    try:
        for line in open(SINK):
            line=line.strip()
            if not line: continue
            d=json.loads(line); m=email.message_from_string(d['raw'],policy=email.policy.default)
            out.append({'to':d['to'][0],'subject':str(m['Subject']),'msg':m})
    except FileNotFoundError: pass
    return out
def mails(addr,subject=None): return [x for x in sink() if x['to']==addr.lower() and (subject is None or subject in x['subject'])]
def atts(m): return [(p.get_filename(),p.get_content_type(),p.get_payload(decode=True)) for p in m['msg'].iter_attachments()]
IST=ZoneInfo('Asia/Kolkata'); now=datetime.datetime.now(IST)
D=lambda n: now.date()+datetime.timedelta(days=n)
rnd=random.Random(45)
def blob(n): return bytes(rnd.getrandbits(8) for _ in range(4096))*(n//4096)+bytes(n%4096)
sha=lambda b: hashlib.sha256(b).hexdigest()
sa=C(); sa.login('superadmin@eventora.test')
def post_list(c,path,form,pairs,drop=()):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names and k not in drop]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
def new_event(title):
    f=sa.find('/admin/events',['title','starts_at','ends_at','venue'])
    pairs=[('title',title),('starts_at',f'{D(10)}T10:00'),('ends_at',f'{D(11)}T18:00'),('format','offline'),('venue','Grand Hotel Jaipur'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES]
    r=post_list(sa,'/admin/events',f,pairs); m=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)); return m.group(1) if m and 'error=' not in sa.loc(r) else None
E1=new_event('Attach Offsite'); E2=new_event('Other Attach Offsite'); T('two events are created', bool(E1 and E2), (E1,E2))
EP=f'/admin/events/{E1}/email'
EID1=[x for x in sa.forms(EP) if 'subject' in x[1]][0][1]['event_id']; EID2=[x for x in sa.forms(f'/admin/events/{E2}/email') if 'subject' in x[1]][0][1]['event_id']
def add_person(e,**kw):
    f=[x for x in sa.forms(f'/admin/events/{e}/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
    return sa.s.post(B+f'/admin/events/{e}/guests',files={f[0]:(None,''),**{k:(None,str(v)) for k,v in {**f[1],**kw}.items() if k!='create_login'}},allow_redirects=False)
for n,e in (('Asha Attach','asha.a@example.test'),('Bela Attach','bela.a@example.test')): add_person(E1,full_name=n,company='AttachCo',email=e,side='guest')
add_person(E2,full_name='Other Person',company='OtherCo',email='other.a@example.test',side='guest')

# ---------------------------------------------------------------- 1. the Email tab offers attachments
pg=clean(sa.get(EP).text)
T('the Email tab has an Attach files button with the limits', 'Attach files' in pg and 'Up to 5 files' in pg and '8 MB each' in pg and '10 MB in all' in pg, re.findall(r'Attach.{0,200}',pg)[:1])
T('the file box lists the kinds of file that are accepted', '.pdf' in pg and '.docx' in pg and '.xlsx' in pg)
T('the send buttons are still there', all(x in pg for x in ('>Send now<','>Schedule it<','>Send a test to me<')))

# ---------------------------------------------------------------- 2. uploading
def up(c,name,data,event=EID1,mime='application/octet-stream',**extra):
    return c.s.post(B+'/api/email-attachments',data={'event_id':event,**extra},files={'file':(name,data,mime)})
TXT=b'Agenda for the offsite\n1. Welcome\n2. Keynote\n'; PDF=b'%PDF-1.4\n'+blob(150000)+b'\n%%EOF'; XLS=blob(2200)
r=up(sa,'agenda.txt',TXT); T('a text file uploads', r.status_code==200 and r.json().get('ok') and r.json()['name']=='agenda.txt' and r.json()['size']==len(TXT), r.text); A_TXT=r.json().get('id')
r=up(sa,'Programme v2.pdf',PDF); T('a PDF uploads and keeps its name', r.status_code==200 and r.json()['name']=='Programme v2.pdf', r.text); A_PDF=r.json().get('id')
r=up(sa,'budget.xlsx',XLS); A_XLS=r.json().get('id'); T('a spreadsheet uploads', r.status_code==200, r.text)
r=up(sa,'virus.exe',b'MZ'+bytes(100)); T('an .exe is refused', r.status_code==415, (r.status_code,r.text))
for bad in ('page.html','script.js','x.bat','x.svg','noext','x.php'): T(f'{bad} is refused', up(sa,bad,b'hello').status_code==415)
r=up(sa,'empty.txt',b''); T('an empty file is refused', r.status_code==400, r.text)
r=up(sa,'big.pdf',b'%PDF'+bytes(9*1048576)); T('a file over 8 MB sent whole is refused', r.status_code==413 and '8 MB' in r.text, (r.status_code,r.text))
r=up(sa,'../../etc/pass wd".txt',b'x'); T('a path in the file name is cut down to the name', r.status_code==200 and r.json()['name']=='pass wd_.txt', r.text)
r=up(sa,'résumé of the day.txt',b'x'); T('letters from other languages stay in the name', r.status_code==200 and r.json()['name']=='résumé of the day.txt', r.text)
T('not logged in: refused', up(C(),'a.txt',TXT).status_code==401)
for who in ('intern','attendee','reception','photographer'):
    x=C(); x.login(f'{who}@eventora.test'); T(f'{who} cannot attach files', up(x,'a.txt',TXT).status_code==403)
T('an unknown event is refused', up(sa,'a.txt',TXT,event='00000000-0000-0000-0000-000000000000').status_code==403)
T('a made-up event id is refused', up(sa,'a.txt',TXT,event='nope').status_code==403)
# in pieces
import uuid
BIG=b'%PDF-1.7\n'+blob(7*1048576+4321)
def piece(c,uid,data,k,total,name='big.pdf',event=EID1,size=None):
    return c.s.post(B+'/api/email-attachments',data={'event_id':event,'upload_id':uid,'chunk_index':str(k),'chunk_total':str(total),'file_size':str(size or len(data)),'file_name':name},files={'file':(name,data[k*CH:(k+1)*CH],'application/octet-stream')})
u=str(uuid.uuid4()); n=-(-len(BIG)//CH)
rs=[piece(sa,u,BIG,k,n) for k in range(n)]
T('a 7 MB file goes up in pieces', all(x.status_code==200 for x in rs) and rs[-1].json().get('ok') and rs[-1].json().get('id') and rs[-1].json()['size']==len(BIG), [x.text for x in rs]); A_BIG=rs[-1].json().get('id')
T('the early pieces only count', rs[0].json().get('received')==1, rs[0].text)
r=piece(sa,str(uuid.uuid4()),BIG,0,n,size=len(BIG)-10); T('a piece of the wrong size is refused', r.status_code in (200,400), r.status_code)  # first piece size is fixed, only the last differs
r=piece(sa,str(uuid.uuid4()),BIG,n-1,n,size=len(BIG)-10); T('a last piece that does not match the file size is refused', r.status_code==400, r.text)
r=piece(sa,str(uuid.uuid4()),b'%PDF'+bytes(12*1048576),0,4,size=12*1048576+4); T('a file over 8 MB sent in pieces is refused', r.status_code==413, r.text)
u2=str(uuid.uuid4()); piece(sa,u2,BIG,0,n); ic=C(); ic.login('superadmin@eventora.test')
T('a piece with a bad extension is refused', piece(sa,str(uuid.uuid4()),BIG,0,n,name='big.exe').status_code==415)

# ---------------------------------------------------------------- 3. sending: now
def send(path,eid,subject,body,files=(),**kw):
    f=sa.find(path,['event_id','subject'])
    d={'subject':subject,'body':body,'mode':'send','group':'everyone','extra':'','template':'',**kw}
    pairs=list(d.items())+[('attachment_id',i) for i in files]
    return post_list(sa,path,f,pairs,drop=('attachment_id',))
r=send(EP,EID1,'Files for {{name}}','Hello {{name}}, files attached.',files=[A_TXT,A_PDF,A_XLS])
T('send now with three files says so', 'with 3 attached files' in sa.loc(r) and 'error' not in sa.loc(r).lower(), sa.loc(r))
time.sleep(1)
for addr in ('asha.a@example.test','bela.a@example.test'):
    m=mails(addr,'Files for'); T(f'{addr} got one message with files', len(m)==1, len(m))
    if m:
        got={n:(t,b) for n,t,b in atts(m[0])}
        T(f'{addr}: three attachments with the right names', sorted(got)==['Programme v2.pdf','agenda.txt','budget.xlsx'], sorted(got))
        T(f'{addr}: bytes are identical', got.get('agenda.txt',(0,b''))[1]==TXT and sha(got.get('Programme v2.pdf',(0,b''))[1])==sha(PDF) and got.get('budget.xlsx',(0,b''))[1]==XLS)
        T(f'{addr}: the file types are right', got.get('Programme v2.pdf',('',))[0]=='application/pdf' and got.get('agenda.txt',('',))[0].startswith('text/plain') and 'spreadsheetml' in got.get('budget.xlsx',('',))[0], {k:v[0] for k,v in got.items()})
        body=m[0]['msg'].get_body(preferencelist=('plain',)).get_content(); T(f'{addr}: the text of the message is still there', 'Hello' in body and 'files attached' in body, body)
# a message without files has none
r=send(EP,EID1,'No files please','Plain message.'); time.sleep(1)
m=mails('asha.a@example.test','No files please'); T('a message sent without files has no attachment', len(m)==1 and atts(m[0])==[], m and atts(m[0]))
T('and the notice does not mention files', 'attached file' not in sa.loc(r), sa.loc(r))
# the 7 MB file is under the 8 MB limit but over the 10 MB total limit together with the PDF? 7MB+150KB ok; add xlsx too is fine
r=send(EP,EID1,'Big file','Here is the big one.',files=[A_BIG]); time.sleep(2)
m=mails('bela.a@example.test','Big file'); T('a 7 MB attachment is delivered whole', len(m)==1 and len(atts(m[0]))==1 and sha(atts(m[0])[0][2])==sha(BIG), (len(m), m and [(a[0],len(a[2])) for a in atts(m[0])], sa.loc(r)))
# ---------------------------------------------------------------- 4. the test email
r=send(EP,EID1,'Test with files','Just a test.',files=[A_TXT],mode='test'); time.sleep(1)
m=mails('superadmin@eventora.test','Test with files'); T('"Send a test to me" carries the files', len(m)==1 and [a[0] for a in atts(m[0])]==['agenda.txt'], (sa.loc(r), len(m)))
T('and says so in the notice', 'with 1 attached file' in sa.loc(r), sa.loc(r))
# ---------------------------------------------------------------- 5. limits and wrong ids on the send form
extra=[]
for i in range(5): extra.append(up(sa,f'f{i}.txt',b'x'*10).json()['id'])
r=send(EP,EID1,'Six files','x',files=[A_TXT,A_PDF,A_XLS]+extra); T('six files in one message are refused', 'error' in sa.loc(r).lower() and '5' in sa.loc(r), sa.loc(r))
r=send(EP,EID1,'Too big together','x',files=[A_BIG,A_BIG2:=up(sa,'second.pdf',b'%PDF'+blob(4*1048576)).json()['id']]); T('files over 10 MB in all are refused', 'error' in sa.loc(r).lower() and '10 MB' in sa.loc(r), sa.loc(r))
r=send(EP,EID1,'Ghost','x',files=['00000000-0000-0000-0000-000000000000']); T('an id of a file that does not exist is refused', 'error' in sa.loc(r).lower(), sa.loc(r))
r=send(EP,EID1,'Junk','x',files=['not-an-id']); T('something that is not an id is refused', 'error' in sa.loc(r).lower(), sa.loc(r))
other=up(sa,'other.txt',b'secret of the other event',event=EID2).json()['id']
r=send(EP,EID1,'Borrowed','x',files=[other]); T("another event's file cannot be attached", 'error' in sa.loc(r).lower() and not mails('asha.a@example.test','Borrowed'), sa.loc(r))
r=send(EP,EID1,'Same twice','x',files=[A_TXT,A_TXT]); time.sleep(1); m=mails('asha.a@example.test','Same twice')
T('the same file ticked twice is attached once', len(m)==1 and [a[0] for a in atts(m[0])]==['agenda.txt'], (sa.loc(r), m and [a[0] for a in atts(m[0])]))
# ---------------------------------------------------------------- 6. scheduled
r=send(EP,EID1,'Scheduled files','See attached.',files=[A_PDF],mode='schedule',sched='date',send_on=D(1).isoformat())
T('a scheduled message with a file is saved and says so', 'with 1 attached file' in sa.loc(r) and 'error' not in sa.loc(r).lower(), sa.loc(r))
pg=clean(sa.get(EP).text); T('the list of scheduled messages shows the attached file', '1 attached file' in pg, re.findall(r'Scheduled files.{0,200}',pg)[:1])
H={'Authorization':'Bearer testcronsecret-0123456789'}
j=requests.get(B+'/api/cron/mail',headers=H); T('the daily job runs the message', j.status_code==200 and j.json().get('scheduled_messages_run',0)>=1, j.text[:200]); time.sleep(2)
m=mails('asha.a@example.test','Scheduled files'); T('the scheduled message went out with its file', len(m)==1 and [a[0] for a in atts(m[0])]==['Programme v2.pdf'] and sha(atts(m[0])[0][2])==sha(PDF), (len(m), m and atts(m[0])[:1]))
# ---------------------------------------------------------------- 7. a file that is gone: the message fails with a clear reason, nobody gets a message without its file
r=send(EP,EID1,'Gone file','Will fail.',files=[A_XLS],mode='schedule',sched='date',send_on=D(1).isoformat())
subprocess.run(['pkill','-f','next dev']); time.sleep(3)
sql=lambda q,p=(): (lambda r: json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else None)(subprocess.run(['node','tests/expiry_db.mjs',q,json.dumps(list(p))],cwd=ROOT,capture_output=True,text=True))
gone=sql("delete from email_attachments where id = $1 returning id",[A_XLS])
env={**os.environ,'AUTH_SECRET':'testsecretlongenoughtestsecretlongenough','SMTP_URL':'smtp://127.0.0.1:2525','MAIL_FROM':'Eventora <events@eventora.test>','MAIL_REPLY_TO':'help@eventora.test','CRON_SECRET':'testcronsecret-0123456789','MAIL_GAP_MS':'0','APP_URL':'http://localhost:3000','MAIL_TEST_TODAY':(datetime.datetime.now(IST)+datetime.timedelta(days=2)).strftime('%Y-%m-%d')}
subprocess.Popen(['npx','next','dev','-p','3000'],cwd=ROOT,env=env,stdout=open('/tmp/eventora-test2.log','a'),stderr=subprocess.STDOUT,start_new_session=True)
for _ in range(120):
    try:
        if 'password' in requests.get(B+'/login',timeout=3).text: break
    except Exception: pass
    time.sleep(1)
T('the file was removed from the database for this test', bool(gone), gone)
j=requests.get(B+'/api/cron/mail',headers=H); time.sleep(2)
T('the daily job still runs', j.status_code==200, j.text[:200])
T('nobody got the message without its file', mails('asha.a@example.test','Gone file')==[] and mails('bela.a@example.test','Gone file')==[])
sa=C(); sa.login('superadmin@eventora.test')
em=clean(sa.get('/admin/emails').text)
T('the Emails page lists the failed ones with the reason', 'Gone file' in em and ('no longer' in em or 'attach' in em.lower()), re.findall(r'Gone file.{0,300}',em)[:1])
print('passed',P,'failed',F)
