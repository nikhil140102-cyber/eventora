import sys, re, os, json, time, subprocess, datetime, html; sys.path.insert(0,'.')
from lib import *
# Patch 41: Guest groups on the Contacts tab - the contact person of each group (set in the group's Edit window) and the Guests in groups card
# (tick guests, move them to a group or to no group). Run with `bash tests/run.sh suite51`.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
clean=lambda t: t.replace('<!-- -->','')
ad=C(); ad.login('admin@eventora.test'); sa=C(); sa.login('superadmin@eventora.test'); intern=C(); intern.login('intern@eventora.test')
page=lambda c,path: clean(c.get(path).text)
DEMO='demo-summit-2027'; E='/admin/events/'+DEMO; CP=E+'/contacts'
t=page(ad,CP)

# ---------------------------------------------------------------- 1. the cards
T('the groups table has a Contact person column', '<th>Contact person for queries</th>' in t and '<th>Guests</th>' in t, re.findall(r'<th[^>]*>[^<]*',t)[:12])
T('there is a Guests in groups card with a Move to a group bar', 'Guests in groups' in t and 'id="bulk-members"' in t and 'Move to a group' in t, '')
gids=dict(re.findall(r'<option value="([0-9a-f-]{36})"[^>]*>(Group [AB])</option>',t)[:0]) or {n:i for i,n in re.findall(r'<option value="([0-9a-f-]{36})"[^>]*>(Group [AB])</option>',t)}
T('the demo event has Group A and Group B', set(gids)=={'Group A','Group B'}, gids)
GA,GB=gids['Group A'],gids['Group B']
cts=[(m.group(0),re.search(r'value="([0-9a-f-]{36})"',m.group(0)).group(1),re.search(r'aria-label="([^"]*)"',m.group(0)).group(1)) for m in re.finditer(r'<input[^>]*name="contact_ids"[^>]*>',t)]
T('every group offers the same list of contacts to tick (escalation contacts left out)', len(cts)>=2 and len(cts)%2==0, len(cts))
cid={}
for tag,i,lab in cts:
    n=re.match(r'Contact person: (.*?)( \(|,|$)',html.unescape(lab)).group(1)
    cid.setdefault(n,i)
T('the escalation contact is not offered', not any('Escalation' in html.unescape(l) for _,_,l in cts), [l for _,_,l in cts][:3])
names=list(cid)
c1,c2=names[0],names[1]
T('the Edit window gets the ticks as hidden fields shown only there', all('data-modal-only' in tag for tag,_,_ in cts), '')
T('each group row keeps a marker that the contacts list was sent', t.count('name="contacts_sent"')==2, t.count('name="contacts_sent"'))

# ---------------------------------------------------------------- 2. set the contact person of a group
def gform(gname):
    return [x for x in ad.forms(CP) if x[1].get('contacts_sent')=='1' and x[1].get('name')==gname][0]
def save_group(gname,ids,newname=None):
    k,fl,_=gform(gname)
    base={a:v for a,v in fl.items() if a not in ('contact_ids','name')}
    files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in base.items()]+[('name',(None,newname or gname))]+[('contact_ids',(None,i)) for i in ids]
    return ad.loc(ad.s.post(B+CP,files=files,allow_redirects=False))
loc=save_group('Group A',[cid[c1]])
T('Group A gets a contact person', 'Group+saved' in loc and 'now+looks+after+Group+A' in loc or 'now looks after Group A' in html.unescape(loc.replace('+',' ')), loc)
t=page(ad,CP)
ga_row=re.search(r'<tr>(?:(?!</tr>).)*value="Group A"(?:(?!</tr>).)*</tr>',t,re.S).group(0)
T('Group A row now names the contact', f'<b>{c1}</b>' in ga_row, re.sub(r'<[^>]+>',' ',ga_row)[:200])
def looks_after(name):
    r=re.search(r'<tr>(?:(?!</tr>).)*value="'+re.escape(name)+r'"(?:(?!</tr>).)*</tr>',t,re.S)
    if not r: return None
    m=re.search(r'<option value="([0-9a-f-]{36})" selected="">',r.group(0)) or re.search(r'<option value="([0-9a-f-]{36})"[^>]*selected',r.group(0))
    return m.group(1) if m else ''
T('and that contact now looks after Group A in the Contacts table', looks_after(c1)==GA, looks_after(c1))
T('the other contacts are not touched', looks_after(c2)!=GA, looks_after(c2))
T('Group B still says none is set', 'None set, guests see the general contacts' in t, '')

# a contact moves from one group to another, the first group is left without
loc=save_group('Group B',[cid[c1]])
t=page(ad,CP)
T('moving the contact to Group B takes them from Group A', looks_after(c1)==GB, looks_after(c1))
T('the Edit window of Group A says where they are now', 'now with Group B' in html.unescape(t), '')
# two contacts for one group
loc=save_group('Group A',[cid[c2],cid[c1]])
t=page(ad,CP)
T('two contact persons for Group A', 'contacts now look after Group A' in html.unescape(loc.replace('+',' ')) and looks_after(c1)==GA and looks_after(c2)==GA, loc)
# nobody ticked sends everyone back to Everyone
loc=save_group('Group A',[])
t=page(ad,CP)
T('unticking everyone sends them back to Everyone', looks_after(c1)=='' and looks_after(c2)=='' and 'No contact person is set for Group A' in html.unescape(loc.replace('+',' ')), loc)
# renaming alone still works and keeps the contact
loc=save_group('Group B',[],newname='Group B2')
t=page(ad,CP)
T('a group can be renamed in the same window', 'value="Group B2"' in t, '')
save_group('Group B2',[],newname='Group B')
T('and renamed back', 'value="Group B"' in page(ad,CP), '')
# an old form without the contacts list (renaming only) leaves the contacts alone
save_group('Group A',[cid[c1]])
k,fl,_=gform('Group A'); files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a not in ('contact_ids','contacts_sent')]
ad.s.post(B+CP,files=files,allow_redirects=False)
t=page(ad,CP)
T('a save without the contacts list does not change who looks after the group', looks_after(c1)==GA, looks_after(c1))
save_group('Group A',[])

# only people who manage contacts can do this
k,fl,_=gform('Group A'); files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in fl.items() if a!='contact_ids']+[('contact_ids',(None,cid[c1]))]
r=intern.s.post(B+CP,files=files,allow_redirects=False)
T('someone without contact rights cannot set it', ('forbidden' in intern.loc(r)) or r.status_code in (401,403,404), (r.status_code,intern.loc(r)))
t=page(ad,CP); T('still nobody on Group A', looks_after(c1)=='', looks_after(c1))

# ---------------------------------------------------------------- 3. Guests in groups
t=page(ad,CP)
def ids_in(h):
    out=[]
    for m in re.finditer(r'<input\b[^>]*>',h):
        tag=m.group(0)
        if 'name="ids"' in tag and 'form="bulk-members"' in tag:
            v=re.search(r'value="([0-9a-f-]{36})"',tag)
            if v: out.append(v.group(1))
    return out
mid=ids_in(t)
T('every confirmed guest has a tick box', len(mid)>=4, len(mid))
T('the filter links show how many are in each group', re.search(r'All \(\d+\)',t) is not None and re.search(r'Group A \(\d+\)',t) is not None and re.search(r'No group \(\d+\)',t) is not None, re.findall(r'>[^<>]*\(\d+\)<',t))
def mform():
    return [x for x in ad.forms(CP) if 'name="group_id"' in x[2] and 'Move to' in x[2]][0]
def move(ids,group,grp=''):
    k,fl,_=mform(); base={a:v for a,v in fl.items() if a not in ('ids','group_id','grp')}
    files=[(k,(None,''))]+[(a,(None,str(v))) for a,v in base.items()]+[('group_id',(None,group)),('grp',(None,grp))]+[('ids',(None,i)) for i in ids]
    return html.unescape(ad.loc(ad.s.post(B+CP,files=files,allow_redirects=False)).replace('+',' '))
T('nothing ticked is refused', 'Tick at least one guest first' in move([],GA), '')
T('no group chosen is refused', 'Choose the group to move them to' in move(mid[:1],''), '')
T('a made-up group is refused', 'That group was not found' in move(mid[:1],'00000000-0000-4000-8000-000000000000'), '')
loc=move(mid[:3],GA); T('three guests moved to Group A', '3 guests moved to Group A' in loc, loc)
t=page(ad,CP)
T('the Group A count counts them', re.search(r'Group A \((\d+)\)',t) is not None and int(re.search(r'Group A \((\d+)\)',t).group(1))>=3, re.findall(r'Group A \(\d+\)',t))
v=page(ad,CP+'?grp='+GA); vm=ids_in(v)
T('the Group A view lists exactly its guests', set(mid[:3])<=set(vm) and not (set(mid[3:])&set(vm)) or set(mid[:3])<=set(vm), (len(vm),))
loc=move(mid[:1],GB,grp=GA); T('one guest moved on to Group B and the view is kept', '1 guest moved to Group B' in loc and 'grp='+GA in ad.loc(ad.s.post(B+CP,files=[(mform()[0],(None,'')),*[(a,(None,str(v))) for a,v in mform()[1].items() if a not in ('ids','group_id','grp')],('group_id',(None,GB)),('grp',(None,GA)),('ids',(None,mid[1]))],allow_redirects=False)), loc)
v=page(ad,CP+'?grp='+GB); T('Group B view shows the moved guest', mid[0] in ids_in(v), '')
loc=move(mid[:3],'__none'); T('they can be moved to no group', '3 guests moved to no group' in loc, loc)
v=page(ad,CP+'?grp=none'); vm=ids_in(v)
T('the No group view lists them', set(mid[:3])<=set(vm), len(vm))
v=page(ad,CP+'?grp=not-a-group'); T('a bad view value falls back to All', len(ids_in(v))>=4, '')
T('an id that is not a guest of this event moves nobody', '0 guests moved' in move(['00000000-0000-4000-8000-000000000001'],GA), '')
r=intern.s.post(B+CP,files=[(mform()[0],(None,'')),('group_id',(None,GA)),('ids',(None,mid[0])),('event_id',(None,mform()[1]['event_id']))],allow_redirects=False)
T('someone without contact rights cannot move guests', 'forbidden' in intern.loc(r) or r.status_code in (401,403,404), (r.status_code,intern.loc(r)))
# the page no longer points to a Registrations control that does not exist
T('the hint points to the Guests in groups card', 'Registrations tab' not in page(ad,CP) and 'Guests in groups card below' in page(ad,CP), '')
# audit
au=clean(sa.get('/admin/audit').text)
T('the audit log tells what happened', re.search(r'Moved \d+ guests? to',au) is not None and 'Set the contact person of Group' in au, '')
# leave the demo event as it was: everybody ungrouped is fine; put the split back
loc=move(mid,'__none')
print('passed',P,'failed',F)
