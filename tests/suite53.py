import sys, re, os, json, time, subprocess, datetime, html, asyncio; sys.path.insert(0,'.')
from lib import *
# Patch 44: Requests. A guest (attendee portal) or a client (client board) asks the team for a cab, a hotel, a flight, food or anything else;
# the team approves or declines with a reply (Requests tab of the event); the bell tells the team about a new request and the person about the answer.
# Run with `bash tests/run.sh suite53`.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: html.unescape(t.replace('<!-- -->',''))
ad=C(); ad.login('admin@eventora.test'); sa=C(); sa.login('superadmin@eventora.test')
att=C(); att.login('attendee@eventora.test'); cl=C(); cl.login('client@eventora.test')
others={w:C() for w in ('intern','reception','vendor','photographer','hotelreception')}
for w,c in others.items(): c.login(f'{w}@eventora.test')
# An admin of another client: made here, the way suite29 does it.
PW='Bravo@12345'
r=sa.post('/admin/clients',['name','contact_name'],{'name':'Bravo Ltd'})
ids={}
for cid,name in re.findall(r'href="/admin/clients/([0-9a-f-]{36})"[^>]*><b>([^<]+)</b>',sa.get('/admin/clients').text): ids.setdefault(name,cid)
sa.post('/admin/clients/'+ids['Bravo Ltd'],['client_id','email','full_name'],{'full_name':'Ben Admin','email':'bravo.admin@eventora.test','password':PW})
bravo=C(); bl=bravo.login('bravo.admin@eventora.test',PW)
T('the other client\'s admin can log in', not bl.startswith('/login'), bl)
D='demo-summit-2027'; E='/admin/events/'+D; PR=f'/portal/{D}/requests'; CB=f'/client/{D}'; AR=E+'/requests'
page=lambda c,p: clean(c.get(p).text)
def rems(c,path):
    t=c.get(path).text.replace('<!-- -->','').replace('\\"','"'); out=[]
    for mm in re.finditer(r'\{[^{}]*"key":"[^"]*"[^{}]*\}',t):
        try: out.append(json.loads(mm.group(0)))
        except Exception: pass
    return out
def req_items(c,path,typ='request'): return [i for i in rems(c,path) if i.get('slug')==D and i.get('type')==typ]
def send(c,path,kind='cab',details='I need a cab from the airport on Friday evening',needed='',data=None):
    f=c.find(path,['kind','details','source'])
    assert f, f'no request form on {path}'
    payload={**f[1],'kind':kind,'details':details,'needed_on':needed,**(data or {})}
    files={f[0]:(None,'')}|{k:(None,str(v)) for k,v in payload.items()}
    return c.loc(c.s.post(B+path,files=files,allow_redirects=False))
def items_text(c,path):
    t=page(c,path)
    parts=re.split(r'<div class="rq-item ',t)[1:]
    return [(p.split(' ',1)[0].split('"',1)[0],re.sub(r'<[^>]+>',' ',p)) for p in parts]
def decide_first(decision,reply='',idx=0,client=None):
    c=client or ad
    fs=[x for x in c.forms(AR) if x[1].get('id') and 'reply' in x[1]]
    k,fl,_=fs[idx]
    files={k:(None,'')}|{a:(None,str(v)) for a,v in fl.items() if a!='reply'}|{'reply':(None,reply),'decision':(None,decision)}
    return c.loc(c.s.post(B+AR,files=files,allow_redirects=False)), fl['id']
def bell_n(c,path):
    t=clean(c.get(path).text); m=re.search(r'aria-label="Notifications, (\d+) new"',t)
    return int(m.group(1)) if m else (0 if 'aria-label="Notifications"' in t else None)

# ---------------------------------------------------------------- 1. the guest sees a Requests tab and a form
t=page(att,f'/portal/{D}')
T('the guest portal menu has a Requests tab', f'href="{PR}"' in t and '>Requests<' in t, '')
t=page(att,PR)
T('the Requests tab has the form: what, by when, details, send', 'New request' in t and 'name="kind"' in t and 'name="needed_on"' in t and 'name="details"' in t and 'Send request' in t, '')
T('the form offers cab, hotel, flight, food and something else', all(x in t for x in ('>Cab<','>Hotel or stay<','>Flight<','>Food or meals<','>Something else<')), '')
T('with nothing sent yet it says so', 'You have not sent any request yet.' in t, '')
T('the form sends the event and that it comes from a guest', re.search(r'name="source" value="guest"',t) is not None, '')
T('the admin Requests tab starts empty', 'No requests yet.' in page(ad,AR), page(ad,AR)[:100])
T('the admin menu has a Requests tab and no number yet', f'href="{AR}"' in page(ad,E) and 'class="tab-n"' not in page(ad,E), '')
for w,c in others.items():
    r=c.get(AR); T(f'{w} cannot open the team Requests tab', r.status_code in (302,303,307,404) and ('forbidden' in r.headers.get('location','') or r.status_code==404), (r.status_code,r.headers.get('location')))
T('an admin of another client cannot open it either', bravo.get(AR).status_code in (302,303,307,404) and '/login' not in bravo.get(AR).headers.get('location',''), (bravo.get(AR).status_code,bravo.get(AR).headers.get('location')))
T('the client board does not show the guest tab', cl.get(PR).status_code in (302,303,307,404), cl.get(PR).status_code)

# ---------------------------------------------------------------- 2. sending
loc=send(att,PR,'cab','I need a cab from the airport on Friday evening, two people with luggage','2027-03-05')
T('a guest sends a cab request', 'notice=' in loc and 'request+is+sent' in loc.replace(' ','+') or 'Your request is sent' in loc, loc)
t=page(att,PR); it=items_text(att,PR)
T('it shows in their list as waiting', len(it)==1 and it[0][0]=='pending' and 'Cab' in it[0][1] and 'Waiting for the team' in it[0][1] and 'two people with luggage' in it[0][1], it)
T('with the date it is needed by', 'needed by' in it[0][1] and '5 Mar' in it[0][1], it[0][1])
T('and a Cancel button while it waits', 'Cancel request' in t, '')
loc=send(att,PR,'hotel','x')
T('a request that says nothing is refused', 'error=' in loc and 'tell us what you need' in loc, loc)
T('and nothing was added', len(items_text(att,PR))==1, len(items_text(att,PR)))
loc=send(att,PR,'bogus-kind','Please add a late checkout for me on the last day')
it=items_text(att,PR)
T('an unknown kind falls back to Something else', 'notice=' in loc and any('Something else' in x[1] and 'late checkout' in x[1] for x in it), it)
loc=send(att,PR,'meals','No onion or garlic in my food please, and a jain meal on day 2')
loc=send(att,PR,'flight','Move my flight to the evening of the 6th')
T('the guest has four open requests', len([x for x in items_text(att,PR) if x[0]=='pending'])==4, len(items_text(att,PR)))
T('newest first', items_text(att,PR)[0][1].find('Flight')>=0, items_text(att,PR)[0][1][:60])

# a guest cannot send for someone who is not a confirmed guest, nor as a client
f=att.find(PR,['kind','details','source']); eid=f[1]['event_id']
r=att.s.post(B+PR,files={f[0]:(None,''),'event_id':(None,eid),'source':(None,'client'),'kind':(None,'cab'),'details':(None,'pretending to be the client')},allow_redirects=False)
T('a guest cannot send as the client', 'forbidden' in att.loc(r), att.loc(r))
cf=cl.find(CB,['kind','details','source'])
r=cl.s.post(B+CB,files={cf[0]:(None,''),'event_id':(None,eid),'source':(None,'guest'),'kind':(None,'cab'),'details':(None,'client posing as a guest')},allow_redirects=False)
T('a client without a registration cannot send as a guest', 'forbidden' in cl.loc(r), cl.loc(r))
for w,c in others.items():
    T(f'{w} has no request form to send from', not any('source' in x[1] and 'kind' in x[1] for x in c.forms('/profile')), '')
# the limit of open requests per person
n0=len([x for x in items_text(att,PR) if x[0]=='pending'])
for i in range(10-n0): send(att,PR,'other',f'extra request number {i+1} for the limit')
T('ten open requests is the most', len([x for x in items_text(att,PR) if x[0]=='pending'])==10, len(items_text(att,PR)))
loc=send(att,PR,'other','the eleventh one')
T('the eleventh is refused with a clear message', 'error=' in loc and '10 requests waiting' in loc, loc)

# ---------------------------------------------------------------- 3. the team sees them
t=page(ad,AR)
T('the team lists the open requests, newest first, with who asked', t.count('data-request="pending"')==10 and 'Rohan Attendee' in t and 'class="rq-src">Guest<' in t, t.count('data-request="pending"'))
T('each open one has a reply box and Approve and Decline', len(re.findall(r'<button[^>]*value="approve"',t))==10 and len(re.findall(r'<button[^>]*value="decline"',t))==10 and t.count('aria-label="Reply"')==10, (len(re.findall(r'<button[^>]*value="approve"',t)),t.count('aria-label="Reply"')))
T('the Requests tab shows how many wait', re.search(r'class="tab-n"[^>]*>10<',page(ad,E)) is not None, re.findall(r'class="tab-n"[^>]*>[^<]*',page(ad,E)))
T('the filter shows waiting and answered', 'Waiting (10)' in t and 'show=answered' in t, '')
T('the Waiting filter keeps only open ones', page(ad,AR+'?show=open').count('data-request="pending"')==10 and 'No requests yet' not in page(ad,AR+'?show=open'), '')
T('the Answered filter has nothing yet', 'Nothing to show here.' in page(ad,AR+'?show=answered'), '')
# bell: the team is told, the guest is not
ti=req_items(ad,'/admin/events')
T('the admin bell tells about a new request', len(ti)>=10 and all(i['kind']=='d0' and i['label']=='New request' and i['seen'] is False for i in ti), ti[:1])
T('and links to the Requests tab of the event', all(i['href']==AR for i in ti), ti[:1])
T('the wording names who asked and what for', any(i['title']=='Rohan Attendee asked for a cab' for i in ti) and any(i['title']=='Rohan Attendee asked for food' for i in ti) and any('two people with luggage' in i['sub'] for i in ti), [i['title'] for i in ti][:5])
T('the super admin is told too', len(req_items(sa,'/admin/events'))>=10, len(req_items(sa,'/admin/events')))
T('the guest is not told of their own request', not req_items(att,'/profile'), req_items(att,'/profile')[:1])
T('an admin of another client is not told', not req_items(bravo,'/admin/events'), req_items(bravo,'/admin/events')[:1])
for w in ('intern','reception','vendor','photographer','hotelreception'): T(f'{w} is not told', not req_items(others[w],'/profile'), '')
# marking it read
aid=action_id(clean(ad.get('/admin/events').text),'markSeen')
k0=ti[0]['key']
T('the team can mark one as read', (call_action(ad,'/admin/events',aid,[[k0]]) or {}).get('marked')==1, '')
T('it is seen, others are still new', [i for i in req_items(ad,'/admin/events') if i['key']==k0][0]['seen'] is True and sum(1 for i in req_items(ad,'/admin/events') if not i['seen'])==len(ti)-1, '')
T('the super admin still has it as new (a mark is per person)', all(i['seen'] is False for i in req_items(sa,'/admin/events')), '')

# ---------------------------------------------------------------- 4. the team answers
# cancel by the guest while it waits: the 'extra' ones go
def cancel_first(c,path,which=-1):
    fs=[x for x in c.forms(path) if set(x[1])=={'id'}]
    k,fl,_=fs[which]; r=c.s.post(B+path,files={k:(None,''),'id':(None,fl['id'])},allow_redirects=False); return c.loc(r),fl['id']
loc,cid=cancel_first(att,PR)
T('the guest takes a request back', 'notice=' in loc and 'cancelled' in loc, loc)
it=items_text(att,PR)
T('it shows as cancelled with no Cancel button of its own', sum(1 for x in it if x[0]=='cancelled')==1 and len([x for x in it if x[0]=='pending'])==9, [x[0] for x in it])
T('the team sees it as taken back and cannot answer it', 'took this request back' in page(ad,AR) and page(ad,AR).count('data-request="pending"')==9, '')
T('and it is gone from the team bell', len(req_items(ad,'/admin/events'))==9 and not any(i['id']=='req:'+cid for i in req_items(ad,'/admin/events')), len(req_items(ad,'/admin/events')))
# cancelling twice, or cancelling someone else's
fs=[x for x in att.forms(PR) if set(x[1])=={'id'}]
kc,flc,_=fs[0]
r=att.s.post(B+PR,files={kc:(None,''),'id':(None,cid)},allow_redirects=False)
T('a request that is already cancelled cannot be cancelled again', 'error=' in att.loc(r) and 'already answered' in att.loc(r), att.loc(r))
r=cl.s.post(B+CB,files={kc:(None,''),'id':(None,flc['id'])},allow_redirects=False)
T('someone else cannot cancel a guest\'s request', 'forbidden' in cl.loc(r), cl.loc(r))
r=ad.s.post(B+AR,files={kc:(None,''),'id':(None,flc['id'])},allow_redirects=False)
T('the team cannot cancel it for them either', 'forbidden' in ad.loc(r), ad.loc(r))

# approve the newest open one with a reply
before=len(req_items(ad,'/admin/events'))
loc,rid=decide_first('approve','Cab booked. The driver will call you 30 minutes before.',0)
T('the team approves with a reply', 'notice=' in loc and 'Rohan Attendee is told' in loc and 'approved' in loc, loc)
t=page(ad,AR)
T('the list now has an answered request with who and when', 'Approved by Aarav Admin' in t and 'Cab booked. The driver will call you' in t, re.sub(r'<[^>]+>',' ',t)[:300])
T('the bell of the team has one less', len(req_items(ad,'/admin/events'))==before-1, (len(req_items(ad,'/admin/events')),before))
T('the number on the tab went down', re.search(r'class="tab-n"[^>]*>8<',page(ad,E)) is not None, re.findall(r'class="tab-n"[^>]*>[^<]*',page(ad,E)))
# the guest sees the answer
it=items_text(att,PR)
T('the guest sees it approved with the reply', any(x[0]=='approved' and 'Reply from the team' in x[1] and 'driver will call you' in x[1] for x in it), [x[0] for x in it])
gi=req_items(att,'/profile')
T('the guest bell says it was approved', len(gi)==1 and gi[0]['label']=='Approved' and gi[0]['kind']=='d1' and 'was approved' in gi[0]['title'] and 'driver will call you' in gi[0]['sub'] and gi[0]['seen'] is False, gi)
T('and links to the Requests tab', gi and gi[0]['href']==PR, gi)
T('the guest bell count includes it', (bell_n(att,'/profile') or 0)>=1, bell_n(att,'/profile'))
aid=action_id(clean(att.get('/profile').text),'markSeen')
T('the guest marks it read', (call_action(att,'/profile',aid,[[gi[0]['key']]]) or {}).get('marked')==1 and req_items(att,'/profile')[0]['seen'] is True, '')
# decline another one without a reply
loc,rid2=decide_first('decline','',0)
T('the team declines one without a reply', 'notice=' in loc and 'declined' in loc, loc)
it=items_text(att,PR)
T('the guest sees it declined, with no reply line', any(x[0]=='declined' and 'Reply from the team' not in x[1] for x in it), [x[0] for x in it])
gi=[i for i in req_items(att,'/profile') if i['label']=='Declined']
T('and gets a Declined notification', len(gi)==1 and 'was declined' in gi[0]['title'] and gi[0]['seen'] is False, gi)
# an answered request cannot be answered again or cancelled
k,fl,_=[x for x in ad.forms(AR) if x[1].get('id') and 'reply' in x[1]][0]
r=ad.s.post(B+AR,files={k:(None,''),'id':(None,rid),'decision':(None,'decline'),'reply':(None,'second thoughts')},allow_redirects=False)
T('an answered request cannot be answered again', 'error=' in ad.loc(r) and 'already been answered' in ad.loc(r), ad.loc(r))
T('and its first answer stands', 'Approved by Aarav Admin' in page(ad,AR), '')
r=att.s.post(B+PR,files={kc:(None,''),'id':(None,rid)},allow_redirects=False)
T('the guest cannot cancel an answered request', 'error=' in att.loc(r) and 'already answered' in att.loc(r), att.loc(r))
T('it is still approved for the guest', any(x[0]=='approved' for x in items_text(att,PR)), '')
# a missing decision is refused
r=ad.s.post(B+AR,files={k:(None,''),'id':(None,fl['id']),'reply':(None,'x')},allow_redirects=False)
T('an answer needs Approve or Decline', 'error=' in ad.loc(r) and 'Choose Approve or Decline' in ad.loc(r), ad.loc(r))
# nobody else can answer
for w,c in list(others.items())+[('guest',att),('client',cl)]:
    r=c.s.post(B+AR,files={k:(None,''),'id':(None,fl['id']),'decision':(None,'approve'),'reply':(None,'sneaky')},allow_redirects=False)
    T(f'{w} cannot answer a request', 'forbidden' in c.loc(r) or r.status_code in (401,403,404,500), c.loc(r))
r=bravo.s.post(B+AR,files={k:(None,''),'id':(None,fl['id']),'decision':(None,'approve'),'reply':(None,'other client')},allow_redirects=False)
T('an admin of another client cannot answer it', 'forbidden' in bravo.loc(r), bravo.loc(r))
T('the open request is still waiting after all that', page(ad,AR).count('data-request="pending"')==7, page(ad,AR).count('data-request="pending"'))

# ---------------------------------------------------------------- 5. the client board
t=page(cl,CB)
T('the client board has the same box with its own source', 'New request' in t and re.search(r'name="source" value="client"',t) is not None and 'Your requests' in t, '')
T('the client board still shows the numbers and the guest list', 'Guest list' in t and 'Feedback summary' in t, '')
loc=send(cl,CB,'hotel','Please keep 3 rooms near the venue for our directors on the night of the 4th','2027-03-04')
T('the client sends a hotel request', 'notice=' in loc and loc.startswith(CB), loc)
t=page(cl,CB); it=items_text(cl,CB)
T('and sees it waiting on their board', len(it)==1 and it[0][0]=='pending' and 'Hotel or stay' in it[0][1] and 'directors' in it[0][1], it)
T('the notice shows on the client board after sending', 'Your request is sent' in page(cl,loc), '')
t=page(ad,AR)
T('the team sees it marked as coming from the client', 'Chitra Client' in t and 'class="rq-src">Client<' in t, '')
ci=[i for i in req_items(ad,'/admin/events') if 'Chitra Client' in i['title']]
T('the team bell names the client', len(ci)==1 and ci[0]['title']=='Chitra Client asked for a hotel', ci)
# answer the client's request: it is the newest open one, so first
loc,cid2=decide_first('approve','Three rooms held at the Grand Hotel, details by email.',0)
T('the team approves the client request', 'notice=' in loc and 'Chitra Client is told' in loc, loc)
it=items_text(cl,CB)
T('the client sees the answer on their board', it and it[0][0]=='approved' and 'Three rooms held' in it[0][1], it)
ci=req_items(cl,CB)
T('the client bell says approved and links to the client board', len(ci)==1 and ci[0]['label']=='Approved' and ci[0]['href']==CB and 'hotel request was approved' in ci[0]['title'], ci)
T('the client has no guest request in their bell', not [i for i in req_items(cl,CB) if i['href']==PR], '')
T('the guest does not see the client\'s request', 'directors' not in page(att,PR), '')
# the client can cancel their own
loc=send(cl,CB,'other','Add our logo to the welcome board please')
loc2,cid3=cancel_first(cl,CB,0)
T('the client takes a request back', 'notice=' in loc2 and loc2.startswith(CB), loc2)

# ---------------------------------------------------------------- 6. other places
t=page(sa,'/admin/audit')
T('the audit log has sentences for requests', 'Sent a cab request to the team' in t and "Approved Rohan Attendee's request with a reply" in t and "Declined Rohan Attendee's request" in t and 'Took back a' in t, re.findall(r'(?:Sent|Approved|Declined|Took back)[^<]{0,60}',t)[:6])
T('and one for a client request', 'from the client view' in t, '')
t=page(sa,'/admin/roles')
T('the Roles screen lists the two new permissions', 'Answer requests from guests and clients' in t and 'Send requests to the event team' in t, '')
em=C(); em.login('eventmanager@eventora.test'); T('the event manager can answer requests', em.get(AR).status_code==200 and 'Requests' in page(em,AR), em.get(AR).status_code)
T('and is told of new ones', len(req_items(em,'/admin/events'))>=1, len(req_items(em,'/admin/events')))

# ---------------------------------------------------------------- 7. cards never touch (the "flat" card keeps its gap when it stands alone)
css=open('../app/globals.css',encoding='utf-8').read()
T('a flat card keeps the normal gap below it', re.search(r'\.card\.flat \{ margin-bottom: 18px; \}',css) is not None, '')
T('and loses it only inside a grid or a row', '.grid > .card.flat, .row > .card.flat' in css, '')
try:
    from playwright.async_api import async_playwright
except Exception:
    async_playwright=None
    print('(Playwright is not installed: the browser checks are skipped)')
GAPJS = """() => {
  const vis=e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>60&&r.height>12&&cs.display!=='none'&&cs.visibility!=='hidden'};
  const boxed=e=>{const cs=getComputedStyle(e);return e.matches('.card,.alert,.grid')||parseFloat(cs.borderTopWidth)>0||cs.boxShadow!=='none'};
  const out=[];
  for (const e of document.querySelectorAll('.card, .grid, .alert, details, form')) {
    if(!vis(e)||!boxed(e)) continue;
    const n=e.nextElementSibling; if(!n||!vis(n)||!boxed(n)) continue;
    const a=e.getBoundingClientRect(), b=n.getBoundingClientRect();
    if (b.top < a.bottom - 1 || b.left>a.right-2 || a.left>b.right-2) continue;
    if (b.top-a.bottom<8) out.push((e.className||e.tagName)+' -> '+(n.className||n.tagName)+' '+Math.round(b.top-a.bottom));
  }
  return out;
}"""
async def gaps():
    ids=re.findall(r'href="/admin/users/([0-9a-f-]{36})"',sa.get('/admin/users').text)
    cid=re.findall(r'href="/admin/clients/([0-9a-f-]{36})"',sa.get('/admin/clients').text)
    pages=['/admin/emails',E+'/email','/reception/'+D,'/admin/users/'+ids[0],'/admin/platform',E+'/registrations',AR,CB]+(['/admin/clients/'+cid[0]] if cid else [])
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1280,'height':900})
        await pg.goto(B+'/login'); await pg.fill('#email','superadmin@eventora.test'); await pg.fill('#password','Eventora@123'); await pg.click('button:has-text("Log in")'); await pg.wait_for_timeout(3000)
        for u in pages:
            await pg.goto(B+u,wait_until='domcontentloaded'); await pg.wait_for_timeout(1200)
            bad=await pg.evaluate(GAPJS)
            T('no card touches the next one on '+u, bad==[], bad)
        await b.close()
if async_playwright:
    try: asyncio.run(gaps())
    except Exception as ex: T('the gap checks ran', False, repr(ex))

print('passed',P,'failed',F)
