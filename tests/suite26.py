import sys, re, io, os, time, datetime, html; sys.path.insert(0,'.')
from lib import *
from PIL import Image
# Patch 16: the photographer uploads photos and videos for an event and sorts them by the date taken or the date uploaded.
# Patch 17: every upload is tagged with an event chosen in the Upload pop-up, and the wall filters event by event.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:300])
E='demo-summit-2027'; D=f'/admin/events/{E}'
ROOT=os.path.abspath('..')
sa=C(); sa.login('superadmin@eventora.test')
ad=C(); ad.login('admin@eventora.test')
ph=C(); ph.login('photographer@eventora.test')
eid=sa.find(D+'/registrations',['event_id'])[1]['event_id']

def jpeg(color,taken=None,size=(640,480)):
    im=Image.new('RGB',size,color); b=io.BytesIO()
    if taken:
        ex=Image.Exif(); ex[306]=taken; ex.get_ifd(0x8769)[36867]=taken
        im.save(b,'JPEG',exif=ex)
    else: im.save(b,'JPEG')
    return b.getvalue()
def png(color):
    b=io.BytesIO(); Image.new('RGB',(200,100),color).save(b,'PNG'); return b.getvalue()
MP4=b'\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom'+bytes(range(256))*20
def ms(y,mo,d,h,mi): # a time in India, as the browser's file date (milliseconds)
    return int(datetime.datetime(y,mo,d,h,mi,tzinfo=datetime.timezone(datetime.timedelta(hours=5,minutes=30))).timestamp()*1000)
def up(c,name,data,mime,taken_ms=None,event=eid):
    d={'event_id':event}
    if taken_ms is not None: d['taken_ms']=str(taken_ms)
    return c.s.post(B+'/api/media',data=d,files={'file':(name,data,mime)})
def gallery(c,**q):
    qs='&'.join(f'{k}={v}' for k,v in q.items())
    t=c.get('/photographer'+('?'+qs if qs else '')).text.replace('<!-- -->','')
    return t,[(m.group(1),html.unescape(m.group(2))) for m in re.finditer(r'<a[^>]*href="/media/([0-9a-f-]{36})"[^>]*title="([^"]*)"',t)]
OTHERS=('sharma-wedding-celebration','annual-partner-conference-2027','launch-night-2027','product-launch-webinar','founders-meetup-2027','leadership-offsite-goa')
def set_media(c,slug,on):
    sf=[x for x in c.forms(f'/admin/events/{slug}/setup') if any(k.startswith('f_') for k in x[1])][0]
    fields={k:v for k,v in sf[1].items() if k!='f_media'}
    if on: fields['f_media']='on'
    r=c.s.post(B+f'/admin/events/{slug}/setup',files={sf[0]:(None,''),**{k:(None,str(v)) for k,v in fields.items()}},allow_redirects=False)
    return r.status_code in (302,303)
def names(c,**q): return [n for _,n in gallery(c,**q)[1]]
for slug in OTHERS: set_media(sa,slug,False)  # start with the demo event only, so the early tests see one event

# ---------- who can open the page and upload
T('the photographer opens the Photo wall', ph.get('/photographer').status_code==200)
pg=ph.get('/photographer').text
T('it has an Upload button for photos and videos, not the old placeholder', 'Upload photos and videos' in pg and 'next phase' not in pg and 'video/mp4' in pg, pg[:200])
T('with one event the strip shows just that event (no "All events" button) and the upload pop-up lists it', 'media-events' in pg and 'All events' not in pg and 'Eventora Demo Summit 2027' in pg)
T('and a sort menu', all(x in pg for x in ('Date taken, newest first','Date taken, oldest first','Date uploaded, newest first','Date uploaded, oldest first')))
for who in ('intern','attendee','reception'):
    x=C(); x.login(f'{who}@eventora.test'); T(f'{who} cannot open the Photo wall', x.get('/photographer').status_code in (302,307))
    r=up(x,'x.jpg',jpeg('red'),'image/jpeg'); T(f'{who} cannot upload', r.status_code==403, r.text)
T('no login: upload refused', up(C(),'x.jpg',jpeg('red'),'image/jpeg').status_code==401)
T('an unknown event is refused', up(ph,'x.jpg',jpeg('red'),'image/jpeg',event='00000000-0000-0000-0000-000000000000').status_code==403)

# ---------- uploads (uploaded in a different order from the dates they were taken)
r=up(ph,'c-video.mp4',MP4,'video/mp4',ms(2026,11,22,14,0)); T('upload a video', r.status_code==200 and r.json().get('kind')=='video' and r.json().get('taken_source')=='file', r.text); time.sleep(1.2)
r=up(ph,'a-exif.jpg',jpeg('blue','2026:11:20 09:15:00'),'image/jpeg',ms(2025,1,1,0,0)); T('a photo with its own date uses it, not the file date', r.status_code==200 and r.json().get('taken_source')=='photo' and r.json()['taken_at'].startswith('2026-11-20T03:45'), r.text); time.sleep(1.2)
r=up(ph,'d-nodate.png',png('green'),'image/png',0); T('a file with no date falls back to the upload time', r.status_code==200 and r.json().get('taken_source')=='upload', r.text); time.sleep(1.2)
r=up(ph,'b-file.jpg',jpeg('orange'),'image/jpeg',ms(2026,11,21,10,0)); T('a photo without a date uses the file date', r.status_code==200 and r.json().get('taken_source')=='file' and r.json()['taken_at'].startswith('2026-11-21T04:30'), r.text)
r=up(ph,'future.jpg',jpeg('red'),'image/jpeg',ms(2031,1,1,0,0)); T('a date in the future is not believed', r.status_code==200 and r.json().get('taken_source')=='upload', r.text)
fid=r.json().get('id')
r=up(ph,'notes.txt',b'hello world, not a picture','text/plain'); T('a text file is refused', r.status_code==415, r.text)
r=up(ph,'fake.jpg',b'this is not a jpeg at all','image/jpeg'); T('a file pretending to be a photo is refused', r.status_code==415, r.text)
r=up(ph,'iphone.heic',b'\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic'+bytes(100),'image/heic'); T('HEIC is refused with advice', r.status_code==415 and 'HEIC' in r.text, r.text)
r=up(ph,'empty.jpg',b'','image/jpeg'); T('an empty file is refused', r.status_code==400, r.text)
r=up(ph,'huge.jpg',b'\xff\xd8\xff'+bytes(31*1024*1024),'image/jpeg'); T('a photo over 30 MB is refused', r.status_code==413, r.status_code)

# ---------- sorting
T('date taken, newest first', names(ph,event=E,sort='taken_desc')[:5]==['future.jpg','d-nodate.png','c-video.mp4','b-file.jpg','a-exif.jpg'], names(ph,event=E,sort='taken_desc'))
T('date taken, oldest first', names(ph,event=E,sort='taken_asc')[:3]==['a-exif.jpg','b-file.jpg','c-video.mp4'], names(ph,event=E,sort='taken_asc'))
T('date uploaded, oldest first', names(ph,event=E,sort='uploaded_asc')[:5]==['c-video.mp4','a-exif.jpg','d-nodate.png','b-file.jpg','future.jpg'], names(ph,event=E,sort='uploaded_asc'))
T('date uploaded, newest first', names(ph,event=E,sort='uploaded_desc')[:5]==['future.jpg','b-file.jpg','d-nodate.png','a-exif.jpg','c-video.mp4'], names(ph,event=E,sort='uploaded_desc'))
T('the default is date taken, newest first', names(ph,event=E)==names(ph,event=E,sort='taken_desc'))
T('an unknown sort falls back to the default', names(ph,event=E,sort='nonsense')==names(ph,event=E,sort='taken_desc'))
T('photos only', names(ph,event=E,type='photo') and 'c-video.mp4' not in names(ph,event=E,type='photo') and 'a-exif.jpg' in names(ph,event=E,type='photo'))
T('videos only', names(ph,event=E,type='video')==['c-video.mp4'], names(ph,event=E,type='video'))
t,_=gallery(ph,event=E,sort='taken_asc')
T('items are grouped under the day they were taken', 'Friday, 20 November 2026' in t and 'Saturday, 21 November 2026' in t and 'Sunday, 22 November 2026' in t, re.findall(r'<h3>([^<]*)',t))
T('the time taken is shown', '9:15 am' in t or '9:15 AM' in t, re.findall(r'Taken</b> ([^<]*)',t)[:4])
t2,_=gallery(ph,event=E,sort='uploaded_asc')
IST=datetime.timezone(datetime.timedelta(hours=5,minutes=30)); today=datetime.datetime.now(IST); todayl=f"{today.strftime('%A')}, {today.day} {today.strftime('%B %Y')}"
T('sorted by upload date, the day heading is the day they were uploaded', re.findall(r'<h3>([^<]*)',t2)==[todayl+' '], (re.findall(r'<h3>([^<]*)',t2),todayl))
T('the page counts photos and videos', '4 photos · 1 video' in t, re.findall(r'\d+ photos? · \d+ videos?[^<]*',t))
T('a note says when the date is only the upload time', 'no date on the file' in t)

# ---------- viewing the files
_,items=gallery(ph,event=E,sort='taken_asc'); ids={n:i for i,n in items}
r=ph.s.get(B+f'/media/{ids["a-exif.jpg"]}'); T('the photo opens', r.status_code==200 and r.headers['Content-Type']=='image/jpeg' and r.content[:3]==b'\xff\xd8\xff', r.status_code)
th=ph.s.get(B+f'/media/{ids["a-exif.jpg"]}?thumb=1'); T('a preview picture is served', th.status_code==200 and th.headers['Content-Type']=='image/jpeg' and len(th.content)>0 and Image.open(io.BytesIO(th.content)).size[0]<=480)
v=ph.s.get(B+f'/media/{ids["c-video.mp4"]}'); T('the video opens whole', v.status_code==200 and v.headers['Content-Type']=='video/mp4' and v.content==MP4 and v.headers.get('Accept-Ranges')=='bytes')
v=ph.s.get(B+f'/media/{ids["c-video.mp4"]}',headers={'Range':'bytes=0-99'}); T('the video plays in parts (range)', v.status_code==206 and v.headers['Content-Range']==f'bytes 0-99/{len(MP4)}' and v.content==MP4[:100], (v.status_code,v.headers.get('Content-Range')))
v=ph.s.get(B+f'/media/{ids["c-video.mp4"]}',headers={'Range':'bytes=-50'}); T('the end of the video (suffix range)', v.status_code==206 and v.content==MP4[-50:])
v=ph.s.get(B+f'/media/{ids["c-video.mp4"]}',headers={'Range':'bytes=100000-'}); T('a range past the end is refused', v.status_code==416)
T('download option', 'attachment' in ph.s.get(B+f'/media/{ids["c-video.mp4"]}?download=1').headers.get('Content-Disposition',''))
T('not logged in: files are private', requests.get(B+f'/media/{ids["a-exif.jpg"]}').status_code==401)
for who in ('intern','attendee','reception'):
    x=C(); x.login(f'{who}@eventora.test'); T(f'{who} cannot open a file', x.s.get(B+f'/media/{ids["a-exif.jpg"]}').status_code==403)
T('the event admin can open a file', ad.s.get(B+f'/media/{ids["a-exif.jpg"]}').status_code==200)
T('a made-up id is not found', ph.s.get(B+'/media/00000000-0000-0000-0000-000000000000').status_code==404)
T('the bytes are kept in a file on localhost', os.path.exists(os.path.join(ROOT,'data','media',ids['a-exif.jpg'])))

# ---------- removing
f=ph.forms('/photographer?event='+E)
rm=[x for x in f if x[1].get('id')==fid]
T('the photographer sees Remove on their own upload', len(rm)==1)
ik=C(); ik.login('intern@eventora.test')
if rm:
    r=ik.s.post(B+'/photographer',files={rm[0][0]:(None,''),'id':(None,fid)},allow_redirects=False); T('someone else cannot remove it', 'forbidden' in ik.loc(r) or r.status_code in (302,303,307) and 'removed' not in ik.loc(r).lower(), ik.loc(r))
    T('it is still there', ph.s.get(B+f'/media/{fid}').status_code==200)
    r=ph.s.post(B+'/photographer',files={rm[0][0]:(None,''),'id':(None,fid)},allow_redirects=False); T('the photographer removes their own file', 'removed' in ph.loc(r).lower(), ph.loc(r))
    T('it is gone, and so is its file', ph.s.get(B+f'/media/{fid}').status_code==404 and not os.path.exists(os.path.join(ROOT,'data','media',fid)))
    other=ids['b-file.jpg']
    r=ad.s.post(B+'/photographer',files={rm[0][0]:(None,''),'id':(None,other)},allow_redirects=False); T('the event admin can remove any file', 'removed' in ad.loc(r).lower() and ph.s.get(B+f'/media/{other}').status_code==404, ad.loc(r))

# ---------- patch 17: a second event, an Upload pop-up that asks which event, and an event filter on the wall
r=ad.post('/admin/events',['title','starts_at'],{'title':'Photo Meetup','starts_at':'2027-05-05T10:00','ends_at':'2027-05-05T18:00','kind':'evening','venue':'Hall'})
E2='photo-meetup'; eid2=sa.find(f'/admin/events/{E2}/registrations',['event_id'])[1]['event_id']
T('a second event exists', E2 in ad.loc(r), ad.loc(r))
T('a new event with the module on is offered to the photographer straight away, with nobody assigned', 'Photo Meetup' in ph.get('/photographer').text and eid2 in ph.get('/photographer').text)
users=sa.get('/admin/users').text; pid=None
for u in set(re.findall(r'/admin/users/([0-9a-f-]{36})',users)):
    if 'photographer@eventora.test' in sa.get('/admin/users/'+u).text: pid=u; break
pp=sa.get('/admin/users/'+pid).text if pid else ''
T('the photographer is a whole-organisation role, not tied to one event', 'Whole organisation' in pp and 'Event: ' not in pp.split('Add a role')[0].split('Photographer')[-1][:400], pp[:200])
r=up(ph,'m1.jpg',jpeg('red','2026:12:01 10:00:00'),'image/jpeg',event=eid2); T('an upload can be tagged with the second event', r.status_code==200, r.text); time.sleep(1.1)
r=up(ph,'m2-video.mp4',MP4,'video/mp4',ms(2026,12,2,11,0),event=eid2); T('a video too', r.status_code==200 and r.json().get('kind')=='video', r.text); time.sleep(1.1)
r=up(ph,'m3.png',png('purple'),'image/png',ms(2026,12,3,9,30),event=eid2); T('and a third file', r.status_code==200, r.text)
mid=r.json().get('id')
r=up(ph,'no-event.jpg',jpeg('red'),'image/jpeg',event=''); T('an upload with no event chosen is refused and says why', r.status_code==400 and 'Choose the event' in r.text, (r.status_code,r.text))
T('the file landed in the second event only, not the first', 'm1.jpg' not in names(ph,event=E) and 'a-exif.jpg' not in names(ph,event=E2))
pg=ph.get('/photographer').text.replace('<!-- -->','')
T('with two events the default view is all of them', 'm1.jpg' in names(ph) and 'a-exif.jpg' in names(ph) and 'c-video.mp4' in names(ph))
T('the filter strip lists All events and each event', 'media-events' in pg and 'All events' in pg and 'Eventora Demo Summit 2027' in pg and 'Photo Meetup' in pg)
cnt={m.group(1):int(m.group(2)) for m in re.finditer(r'media-ev[^"]*"[^>]*>([^<]+?) <span>(\d+)</span>',pg)}
T('each event shows how many files it holds', cnt.get('Photo Meetup')==3 and cnt.get('Eventora Demo Summit 2027')>=3 and cnt.get('All events')==cnt.get('Photo Meetup')+cnt.get('Eventora Demo Summit 2027'), cnt)
T('choosing an event shows only its files', set(names(ph,event=E2))=={'m1.jpg','m2-video.mp4','m3.png'}, names(ph,event=E2))
T('the first event does not show the second one\'s files', not {'m1.jpg','m2-video.mp4','m3.png'} & set(names(ph,event=E)))
T('the strip marks the chosen event', re.search(r'media-ev on"[^>]*>Photo Meetup',ph.get('/photographer?event='+E2).text.replace('<!-- -->','')) is not None)
T('"all" is a valid filter', 'm1.jpg' in names(ph,event='all') and 'a-exif.jpg' in names(ph,event='all'))
T('an unknown event falls back to all', 'm1.jpg' in names(ph,event='no-such-event') and 'a-exif.jpg' in names(ph,event='no-such-event'))
t,_=gallery(ph,event='all')
T('in the all view each file shows its event name', t.count('class="media-evtag"')==len(names(ph,event='all')) and 'title="Photo Meetup"' in t and 'title="Eventora Demo Summit 2027"' in t)
t,_=gallery(ph,event=E2)
T('in one event the tag is left off (the heading already says it)', 'media-evtag' not in t)
T('the toolbar names the event and totals follow the filter', 'Photo Meetup' in t and '2 photos · 1 video' in t.replace('<!-- -->',''), re.findall(r'\d+ photos? · \d+ videos?[^<]*',t))
T('the filter combines with photos only', set(names(ph,event=E2,type='photo'))=={'m1.jpg','m3.png'}, names(ph,event=E2,type='photo'))
T('and with videos only in all events', set(names(ph,event='all',type='video'))=={'c-video.mp4','m2-video.mp4'}, names(ph,event='all',type='video'))
T('and with the sort', names(ph,event=E2,sort='taken_asc')==['m1.jpg','m2-video.mp4','m3.png'] and names(ph,event=E2,sort='taken_desc')==['m3.png','m2-video.mp4','m1.jpg'], names(ph,event=E2,sort='taken_asc'))
T('the strip keeps the sort and the photo/video choice', 'sort=taken_asc' in ph.get('/photographer?event='+E2+'&sort=taken_asc&type=photo').text and 'type=photo' in ph.get('/photographer?event='+E2+'&sort=taken_asc&type=photo').text)
pgs=ph.get('/photographer?event=all&sort=taken_asc').text
T('the Upload pop-up knows both events', eid in pgs and eid2 in pgs)
# removing from a filtered view returns to the same filter
f=ph.forms('/photographer?event='+E2); rm=[x for x in f if x[1].get('id')==mid]
T('the Remove form carries the event filter', len(rm)==1 and rm[0][1].get('event')==E2, rm and rm[0][1])
if rm:
    r=ph.s.post(B+'/photographer',files={rm[0][0]:(None,''),**{k:(None,str(v)) for k,v in rm[0][1].items()}},allow_redirects=False)
    T('removing returns to the same event', f'event={E2}' in ph.loc(r) and 'removed' in ph.loc(r).lower(), ph.loc(r))
f=ph.forms('/photographer?event=all'); rm=[x for x in f if x[1].get('id')==ids['a-exif.jpg']]
T('from the all view the filter stays "all"', len(rm)==1 and rm[0][1].get('event')=='all', rm and rm[0][1])
# the event admin sees it too
T('the event admin can open a file of the second event', ad.s.get(B+f'/media/{gallery(ph,event=E2)[1][0][0]}').status_code==200)
# someone without the second event cannot reach it through the page or the API
tmp=C(); tmp.login('intern@eventora.test')
T('another team member cannot upload to the second event', up(tmp,'z.jpg',jpeg('red'),'image/jpeg',event=eid2).status_code==403)

# ---------- patch 18: the admin team has a Photo wall tab and can upload for any event
adm=ad.get('/admin').text
T('the admin sees a Photo wall tab in the left panel', 'href="/photographer"' in adm and 'Photo wall' in adm)
ow=C(); ow.login('superadmin@eventora.test'); T('so does the Super Admin', 'href="/photographer"' in ow.get('/admin').text)
T('the photographer still sees it', 'Photo wall' in ph.get('/photographer').text)
for who in ('intern','attendee','reception'):
    x=C(); x.login(f'{who}@eventora.test'); T(f'{who} has no Photo wall tab', 'href="/photographer"' not in x.get('/'+('portal' if who=='attendee' else 'staff' if who=='intern' else 'reception')).text)
T('the admin opens the Photo wall', ad.get('/photographer').status_code==200)
r=up(ad,'admin-1.jpg',jpeg('teal','2026:12:04 08:00:00'),'image/jpeg',event=eid); T('the admin uploads to the first event', r.status_code==200, r.text); a1=r.json().get('id'); time.sleep(1.1)
r=up(ad,'admin-2.jpg',jpeg('navy','2026:12:05 08:00:00'),'image/jpeg',event=eid2); T('and to the second event', r.status_code==200, r.text)
r=up(ad,'admin-3.mp4',MP4,'video/mp4',ms(2026,12,6,9,0),event=eid2); T('and a video', r.status_code==200 and r.json().get('kind')=='video', r.text)
T('the admin files show under their own event', 'admin-1.jpg' in names(ad,event=E) and 'admin-1.jpg' not in names(ad,event=E2) and {'admin-2.jpg','admin-3.mp4'}<=set(names(ad,event=E2)))
for slug in OTHERS: set_media(sa,slug,True)
pa=ad.get('/photographer').text.replace('<!-- -->','')
T('with many events the admin gets a drop-down menu instead of buttons', '<select name="event"' in pa and 'media-events' not in pa and 'All events (' in pa, re.findall(r'<select name="event".{0,200}',pa)[:1])
T('the menu lists the second event with its count', re.search(r'<option[^>]*value="photo-meetup"[^>]*>Photo Meetup \((\d+)\)',pa) is not None, re.findall(r'<option[^>]*>Photo Meetup[^<]*',pa))
T('the pop-up offers every event to the admin', eid in pa and eid2 in pa and 'Photo Meetup' in pa and 'Founders Meetup 2027' in pa)
T('the admin can remove any file', any(f[1].get('id')==a1 for f in ad.forms('/photographer?event='+E)))
T('the photographer sees the admin\'s file in the shared event', 'admin-1.jpg' in names(ph,event=E))
eid3=sa.find('/admin/events/founders-meetup-2027/registrations',['event_id'])[1]['event_id']
T('turning the module on for Founders Meetup makes it appear for the photographer, nobody assigned', 'Founders Meetup 2027' in ph.get('/photographer').text and eid3 in ph.get('/photographer').text)
r=up(ph,'founders-1.jpg',jpeg('maroon','2026:12:06 12:00:00'),'image/jpeg',event=eid3); T('and the photographer can upload to it', r.status_code==200, r.text)
set_media(sa,'founders-meetup-2027',False)
r=up(ph,'sneaky.jpg',jpeg('red'),'image/jpeg',event=eid3); T('with its module off the photographer cannot upload to it', r.status_code==403, r.text)
set_media(sa,'founders-meetup-2027',True)
rp=sa.get('/admin/roles').text
T('the permission is named for the Photo wall on the Roles page', 'Upload photos and videos (Photo wall)' in rp or 'Upload photos and videos (Photo wall)' in html.unescape(rp))

# ---------- patch 19: only events with the Pictures and videos module switched on are offered
sp=ad.get(f'/admin/events/{E2}/setup').text.replace('<!-- -->','')
card=sp[sp.index('name="f_media"'):sp.index('name="f_media"')+700]
T('Setup has the Pictures and videos module, no longer marked "Coming soon"', 'Pictures and videos' in card and 'Coming soon' not in card and 'Photo wall' in card, card[:300])
T('the second event has the module on', re.search(r'name="f_media"[^>]*checked',sp) is not None or re.search(r'checked[^>]*name="f_media"',sp) is not None)
T('switching the module off is saved', set_media(ad,E2,False))
pg=ph.get('/photographer').text.replace('<!-- -->','')
T('the event with the module off is not offered on the wall', 'Photo Meetup' not in pg and 'Eventora Demo Summit 2027' in pg, re.findall(r'media-ev[^>]*>([^<]*)',pg))
T('with one event left the wall opens on it', 'm1.jpg' not in names(ph) and 'a-exif.jpg' in names(ph))
r=up(ph,'late.jpg',jpeg('red'),'image/jpeg',event=eid2); T('an upload to it is refused and says why', r.status_code==403 and 'module is switched off' in r.text, (r.status_code,r.text))
r=up(ad,'late.jpg',jpeg('red'),'image/jpeg',event=eid2); T('even for the admin', r.status_code==403 and 'module is switched off' in r.text, (r.status_code,r.text))
pa=ad.get('/photographer').text.replace('<!-- -->','')
T('the admin is not offered it either', 'Photo Meetup' not in pa)
T('the files already uploaded are kept', set_media(ad,E2,True) and {'m1.jpg','m2-video.mp4'}<=set(names(ph,event=E2)), names(ph,event=E2))
T('and it is offered again once the module is on', 'Photo Meetup' in ph.get('/photographer').text)
r=up(ph,'back.jpg',jpeg('red','2026:12:07 10:00:00'),'image/jpeg',event=eid2); T('uploads work again', r.status_code==200, r.text)
# no event has the module: the page explains how to switch it on
set_media(ad,E,False); set_media(ad,E2,False)
for slug in OTHERS: set_media(sa,slug,False)
pg=ph.get('/photographer').text.replace('<!-- -->','')
T('with no module on, the photographer is told to ask the event team', 'switched on yet' in pg and 'Ask the event team' in pg and 'media-up-btn' not in pg, re.findall(r'class="empty">(.{0,200})',pg))
pa=ad.get('/photographer').text.replace('<!-- -->','')
T('the admin is told where to switch it on', 'switched on yet' in pa and ('/admin/events"' in pa or f'/admin/events/{E}/setup' in pa) and 'media-up-btn' not in pa)
T('files are still safe on the server', ph.s.get(B+f'/media/{ids["a-exif.jpg"]}').status_code==200)
set_media(ad,E,True); set_media(ad,E2,True)
T('switching both back on brings the wall back', 'media-up-btn' in ph.get('/photographer').text and 'a-exif.jpg' in names(ph))
aum=sa.get('/admin/audit?area=media&q=uploaded').text.replace('<!-- -->',''); aud=sa.get('/admin/audit?area=media&q=deleted').text.replace('<!-- -->','')
T('uploads and removals are in the audit log, in plain words', re.search(r'Uploaded an? (photo|video)',aum) is not None and re.search(r'Removed an? (photo|video)',aud) is not None, (aum[:0]))
print(f'PASSED {P} FAILED {F}')
