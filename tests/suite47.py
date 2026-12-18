import sys, re, os, json, time, base64, datetime, hashlib, random; sys.path.insert(0,'.')
from lib import *
# Patch 39, the Resend path for email attachments: run with `bash tests/run.sh suite47` (pretend Resend, tests/fakeresend.py).
# A file attached in the Email tab arrives in the payload sent to Resend as { filename, content (base64) }; a message without files has no attachments.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:400])
clean=lambda t: t.replace('<!-- -->','')
LOG='/tmp/resend.jsonl'
def reqs():
    out=[]
    try:
        for line in open(LOG):
            line=line.strip()
            if line: out.append(json.loads(line))
    except FileNotFoundError: pass
    return out
def to(addr,subject=None): return [r for r in reqs() if (r['body'].get('to') or [''])[0]==addr.lower() and (subject is None or subject in r['body'].get('subject',''))]
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST).date(); D=lambda n: today+datetime.timedelta(days=n)
sa=C(); sa.login('superadmin@eventora.test')
def post_list(c,path,form,pairs):
    names={n for n,_ in pairs}
    files=[(form[0],(None,''))]+[(k,(None,str(v))) for k,v in form[1].items() if k not in names]+[(n,(None,str(v))) for n,v in pairs]
    return c.s.post(B+path,files=files,allow_redirects=False)
f=sa.find('/admin/events',['title','starts_at','ends_at','venue'])
r=post_list(sa,'/admin/events',f,[('title','Resend Files Offsite'),('starts_at',f'{D(10)}T10:00'),('ends_at',f'{D(11)}T18:00'),('format','offline'),('venue','Grand Hotel'),('kind','mice'),('modules_sent','1')]+[('f_'+k,'on') for k in ALL_MODULES])
E=re.search(r'/admin/events/([a-z0-9-]+)',sa.loc(r)).group(1); EP=f'/admin/events/{E}/email'
EID=[x for x in sa.forms(EP) if 'subject' in x[1]][0][1]['event_id']
gf=[x for x in sa.forms(f'/admin/events/{E}/guests') if {'full_name','company','email'}<=set(x[1]) and 'id' not in x[1] and 'guest_id' not in x[1]][0]
sa.s.post(B+f'/admin/events/{E}/guests',files={gf[0]:(None,''),**{k:(None,str(v)) for k,v in {**gf[1],'full_name':'Rhea Resend','company':'RCo','email':'rhea.r@example.test','side':'guest'}.items() if k!='create_login'}},allow_redirects=False)
PDF=b'%PDF-1.4\n'+bytes(random.Random(3).getrandbits(8) for _ in range(2048))*40+b'\n%%EOF'
up=sa.s.post(B+'/api/email-attachments',data={'event_id':EID},files={'file':('Plan.pdf',PDF,'application/pdf')}); T('a file uploads', up.status_code==200 and up.json().get('ok'), up.text)
fid=up.json().get('id')
def send(subject,files=(),mode='send'):
    fm=sa.find(EP,['event_id','subject']); d={'subject':subject,'body':'Hi {{name}}, files.','mode':mode,'group':'everyone','extra':'','template':''}
    return post_list(sa,EP,fm,list(d.items())+[('attachment_id',i) for i in files])
r=send('Resend with file',[fid]); time.sleep(2)
T('send now says it was sent with a file', 'with 1 attached file' in sa.loc(r), sa.loc(r))
m=to('rhea.r@example.test','Resend with file'); T('Resend was called once for her', len(m)==1, len(m))
if m:
    at_=m[0]['body'].get('attachments') or []
    T('the payload has one attachment named Plan.pdf', len(at_)==1 and at_[0].get('filename')=='Plan.pdf', at_)
    T('its content is the file, base64', at_ and base64.b64decode(at_[0]['content'])==PDF, None)
send('Resend without file'); time.sleep(2)
m=to('rhea.r@example.test','Resend without file'); T('a message without files has no attachments key', len(m)==1 and not m[0]['body'].get('attachments'), m and m[0]['body'].keys())
r=send('Resend test file',[fid],mode='test'); time.sleep(1)
m=to('superadmin@eventora.test','Resend test file'); T('the test email carries the file too', len(m)==1 and len(m[0]['body'].get('attachments') or [])==1, (sa.loc(r),len(m)))
print('passed',P,'failed',F)
