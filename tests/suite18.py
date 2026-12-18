import sys, re; sys.path.insert(0,'.')
from lib import *
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:240])
sa=C(); sa.login('superadmin@eventora.test'); an=C()
E='demo-summit-2027'
# Patch 40: how many places are left shows on the public page only when the event's Details switch is on.
sa.post(f'/admin/events/{E}',['title','status'],{'show_places':'on'})
pg=lambda s=E: an.get(f'/e/{s}').text.replace('<!-- -->','')
d=pg()
# structure of the new page
T('page loads with hero, facts, about and register card', all(k in d for k in ('class="ev-hero"','class="ev-facts"','About this event','id="register"','Reserve your place')))
T('hero shows title, type chip and Register now button', 'Eventora Demo Summit 2027' in d and 'class="ev-chip"' in d and 'href="#register"' in d)
T('no cover set: designed artwork is drawn', 'class="ev-art"' in d and 'class="ev-cover"' not in d)
T('key facts show when, where, format, places', all(k in d for k in ('>When<','>Where<','>Format<','>Places<')) and 'Main Hall' in d)
T('capacity shows seats left', re.search(r'\d+ left',d) is not None and 'places left' in d, d[d.find('Reserve'):d.find('Reserve')+400])
T('agenda drawn as a timeline', 'class="ev-time"' in d and 'class="ev-slot"' in d)
T('venue card links to maps', 'google.com/maps/search' in d and 'Open in Maps' in d)
T('add to calendar link', 'calendar.google.com/calendar/render?action=TEMPLATE' in d)
T('help contacts are tap-to-call or email', 'href="tel:' in d or 'href="mailto:' in d)
T('registration form fields unchanged, and no password boxes', all(f'name="{n}"' in d for n in ('slug','full_name','email','phone','company','job_title')) and 'name="password"' not in d and 'name="confirm"' not in d)
T('Eventora footer', 'Hosted on' in d)
T('page title and share text use the event', '<title>Eventora Demo Summit 2027' in d and 'og:title' in d)
# cover picture (set from the Public page tab, see suite21 for the full set of checks)
PUB=f'/admin/events/{E}?open=public'
T('event details form no longer has the cover link field', 'name="cover_url"' not in sa.get(f'/admin/events/{E}').text)
r=sa.post(PUB,['cover_url'],{'cover_url':'http://insecure.example/a.jpg'})
T('http cover link refused', 'https://' in sa.loc(r) and 'error' in sa.loc(r), sa.loc(r))
r=sa.post(PUB,['cover_url'],{'cover_url':'javascript:alert(1)'})
T('script link refused', 'error' in sa.loc(r), sa.loc(r))
r=sa.post(PUB,['cover_url'],{'cover_url':'https://images.example.com/summit.jpg'})
T('https cover link saved', 'saved' in sa.loc(r), sa.loc(r))
d=pg()
T('cover picture shown in the hero', 'class="ev-cover"' in d and 'https://images.example.com/summit.jpg' in d and 'class="ev-art"' not in d)
T('cover used for link previews', 'og:image' in d)
# clearing the cover goes back to artwork
f=[x for x in sa.forms(PUB) if 'Remove the picture' in x[2]]
r=sa.s.post(B+PUB,files={f[0][0]:(None,''),**{k:(None,str(v)) for k,v in f[0][1].items()}},allow_redirects=False) if f else None
T('cover can be cleared', r is not None and 'class="ev-art"' in pg(), r and sa.loc(r))
# closed event
sa.post(f'/admin/events/{E}',['title','status'],{'status':'closed'})
c=pg()
T('closed event shows closed card, no form', 'Registration is closed' in c and 'name="full_name"' not in c and 'Registration for this event is closed' in c)
sa.post(f'/admin/events/{E}',['title','status'],{'status':'open'})
# online event does not leak the join link and shows Online
fd=sa.find(f'/admin/events/{E}',['title','status'])
sa.post(f'/admin/events/{E}',['title','status'],{'format':'online','online_url':'https://meet.example.com/secret'})
o=pg()
T('online event: badge shown, link hidden, no map', 'Online' in o and 'meet.example.com' not in o and 'Open in Maps' not in o and 'Link sent after you register' in o)
sa.post(f'/admin/events/{E}',['title','status'],{'format':'offline','online_url':''})
# capacity full
sa.post(f'/admin/events/{E}',['title','status'],{'capacity':'1'})
T('full event says all places taken', 'All taken' in pg() or 'All places are taken' in pg())
sa.post(f'/admin/events/{E}',['title','status'],{'capacity':'150'})
# no-capacity wording
sa.post(f'/admin/events/{E}',['title','status'],{'capacity':''})
T('no limit wording', 'Open to all' in pg())
# draft is still hidden, bad slug 404
T('unknown slug is 404', an.get('/e/no-such-event').status_code==404)
# registering from the new form still works and shows the thank-you note
g=C(); r=g.post(f'/e/{E}',['full_name','email'],{'full_name':'Page Tester','email':'page.tester@example.test'})
T('registration works from the new page', 'registered=1' in g.loc(r), g.loc(r))
T('thank-you note shown', 'You are registered' in an.get(g.loc(r)).text or 'We have your registration' in an.get(g.loc(r)).text)
# the agenda parser: headings and speaker lines
sa.post(f'/admin/events/{E}',['title','status'],{'agenda':'Day 1\n09:00 Welcome (Host Name)\n10:30 - 11:30 Workshop\nDay 2\n9:00 AM Breakfast'})
a=pg()
T('agenda headings, speakers and time ranges', 'class="ev-day">Day 1<' in a and 'class="ev-day">Day 2<' in a and '>Host Name<' in a and '>10:30 - 11:30<' in a and '>9:00 AM<' in a, a[a.find('ev-time'):a.find('ev-time')+900])
print(f'PASSED {P} FAILED {F}')
