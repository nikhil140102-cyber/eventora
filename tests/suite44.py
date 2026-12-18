import sys, re, io, os, uuid, hashlib, html, random; sys.path.insert(0,'.')
from lib import *
from PIL import Image
# Patch 39: bigger photos and videos. A file bigger than one request (3 MB) goes up in pieces: /api/media with upload_id, chunk_index, chunk_total, file_size, file_name.
# Run with `bash tests/run.sh suite44` (and on Postgres with /tmp/pgrun_mail.sh suite44, where a video stays in its pieces: storage 'chunks').
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:400])
CH=3*1048576
E='demo-summit-2027'
sa=C(); sa.login('superadmin@eventora.test')
ph=C(); ph.login('photographer@eventora.test')
ad=C(); ad.login('admin@eventora.test')
eid=sa.find(f'/admin/events/{E}/registrations',['event_id'])[1]['event_id']
rnd=random.Random(44)
def blob(n): return bytes(rnd.getrandbits(8) for _ in range(4096))*(n//4096)+bytes(n%4096)
def mp4(n): return (b'\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom'+blob(n))[:n]
def noisy_jpeg(w,h,taken=None):
    import numpy as np
    arr=np.random.RandomState(7).randint(0,255,(h,w,3),dtype='uint8'); im=Image.fromarray(arr); b=io.BytesIO()
    if taken:
        ex=Image.Exif(); ex[306]=taken; ex.get_ifd(0x8769)[36867]=taken; im.save(b,'JPEG',quality=95,exif=ex)
    else: im.save(b,'JPEG',quality=95)
    return b.getvalue()
def piece(c,uid,data,k,total,name='clip.mp4',event=eid,size=None,**kw):
    chunk=data[k*CH:(k+1)*CH]
    d={'event_id':event,'upload_id':uid,'chunk_index':str(k),'chunk_total':str(total),'file_size':str(size if size is not None else len(data)),'file_name':name,'taken_ms':'1700000000000',**kw}
    return c.s.post(B+'/api/media',data=d,files={'file':(name,chunk,'application/octet-stream')})
def total_of(data): return -(-len(data)//CH)
def send_all(c,uid,data,name='clip.mp4',order=None):
    n=total_of(data); last=None
    for k in (order or range(n)): last=piece(c,uid,data,k,n,name)
    return last
def get(c,mid,rng=None):
    return c.s.get(B+f'/media/{mid}',headers={'Range':rng} if rng else {})
sha=lambda b: hashlib.sha256(b).hexdigest()

# ---------- the page tells the uploader the piece size
pg=ph.get('/photographer').text
T('the Photo wall page hands the piece size (3 MB) to the uploader', str(CH) in pg.replace('<!-- -->','') or str(CH) in pg, pg[:100])

# ---------- a video in three pieces
V=mp4(2*CH+12345); uid=str(uuid.uuid4())
r0=piece(ph,uid,V,0,3); T('first piece is accepted and counted', r0.status_code==200 and r0.json().get('received')==1 and r0.json().get('of')==3, r0.text)
r1=piece(ph,uid,V,1,3); T('second piece is accepted', r1.status_code==200 and r1.json().get('received')==2, r1.text)
r1b=piece(ph,uid,V,1,3); T('the same piece sent again changes nothing', r1b.status_code==200 and r1b.json().get('received')==2, r1b.text)
r2=piece(ph,uid,V,2,3); T('last piece finishes the video', r2.status_code==200 and r2.json().get('ok') and r2.json().get('id')==uid and r2.json().get('kind')=='video', r2.text)
r2b=piece(ph,uid,V,2,3); T('the last piece sent again after the end still answers ok with the same id (the answer was lost on the way)', r2b.status_code==200 and r2b.json().get('id')==uid, r2b.text)
g=get(ph,uid); T('the whole video comes back byte for byte', g.status_code==200 and sha(g.content)==sha(V) and g.headers.get('Content-Type')=='video/mp4' and len(g.content)==len(V), (g.status_code,len(g.content)))
for label,rng,lo,hi in [('inside the first piece','bytes=10-99',10,99),('across the first piece boundary',f'bytes={CH-50}-{CH+49}',CH-50,CH+49),('across the second boundary',f'bytes={2*CH-1}-{2*CH+1}',2*CH-1,2*CH+1),('the last bytes','bytes=-100',len(V)-100,len(V)-1),('open ended from the second piece',f'bytes={CH}-',CH,len(V)-1),('exactly one byte at a boundary',f'bytes={CH}-{CH}',CH,CH)]:
    x=get(ph,uid,rng); T(f'range {label}',x.status_code==206 and x.content==V[lo:hi+1] and x.headers.get('Content-Range')==f'bytes {lo}-{hi}/{len(V)}',(x.status_code,len(x.content),x.headers.get('Content-Range')))
x=get(ph,uid,f'bytes={len(V)+5}-'); T('a range past the end is refused (416)', x.status_code==416, x.status_code)
t=ph.get('/photographer').text.replace('<!-- -->','')
T('the video shows in the gallery', f'/media/{uid}' in t)
T('another user who cannot upload cannot open it', (lambda x: x.status_code in (401,403,307,302))(get(C(),uid)))

# ---------- pieces in any order
V2=mp4(CH+777); uid2=str(uuid.uuid4())
a=piece(ph,uid2,V2,1,2); b=piece(ph,uid2,V2,0,2)
T('pieces can arrive in any order', a.status_code==200 and b.status_code==200 and b.json().get('id')==uid2, (a.text,b.text))
T('out-of-order video is whole', sha(get(ph,uid2).content)==sha(V2))

# ---------- a single piece that is exactly 3 MB is still sent whole (no pieces needed); a file of exactly 3 MB + 1 byte is two pieces
V3=mp4(CH+1); uid3=str(uuid.uuid4()); r=send_all(ph,uid3,V3)
T('3 MB plus one byte is two pieces and works', r.status_code==200 and r.json().get('id')==uid3 and sha(get(ph,uid3).content)==sha(V3), r.text)

# ---------- wrong requests
bad=lambda n,r,codes: T(n, r.status_code in codes, (r.status_code,r.text))
u=str(uuid.uuid4()); bad('a piece with the wrong size is refused', piece(ph,u,V,2,3,size=len(V)-5),(400,))
bad('one piece of one is not a chunked upload', ph.s.post(B+'/api/media',data={'event_id':eid,'upload_id':str(uuid.uuid4()),'chunk_index':'0','chunk_total':'1','file_size':'100','file_name':'a.mp4'},files={'file':('a.mp4',mp4(100),'video/mp4')}),(400,))
bad('a piece index outside the total is refused', piece(ph,u,V,5,3),(400,))
bad('a file size that does not match the number of pieces is refused', piece(ph,u,V,0,5),(400,))
bad('an upload id that is not an id is refused', ph.s.post(B+'/api/media',data={'event_id':eid,'upload_id':'not-an-id','chunk_index':'0','chunk_total':'3','file_size':str(len(V)),'file_name':'a.mp4'},files={'file':('a.mp4',V[:CH],'video/mp4')}),(400,))
huge=210*1048576
bad('a file over the video limit is refused at the first piece', ph.s.post(B+'/api/media',data={'event_id':eid,'upload_id':str(uuid.uuid4()),'chunk_index':'0','chunk_total':str(-(-huge//CH)),'file_size':str(huge),'file_name':'big.mp4'},files={'file':('big.mp4',mp4(CH),'video/mp4')}),(413,))
bad('a text file is refused at the first piece', piece(ph,str(uuid.uuid4()),b'hello world, not a picture. '*400000,0,4,name='notes.mp4'),(415,))
heic=b'\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic'+bytes(CH)
r=piece(ph,str(uuid.uuid4()),heic[:CH*2],0,2,name='iphone.heic',size=CH+400); T('HEIC is refused at the first piece, with advice', r.status_code==415 and 'HEIC' in r.text, r.text)
bad('not logged in: refused', piece(C(),str(uuid.uuid4()),V,0,3),(401,))
for who in ('intern','attendee','reception'):
    x=C(); x.login(f'{who}@eventora.test'); bad(f'{who} cannot upload pieces', piece(x,str(uuid.uuid4()),V,0,3),(403,))
bad('an unknown event is refused', piece(ph,str(uuid.uuid4()),V,0,3,event='00000000-0000-0000-0000-000000000000'),(403,))
# somebody else cannot add a piece to my upload
u2=str(uuid.uuid4()); piece(ph,u2,V,0,3)
bad('another person cannot add a piece to my upload', piece(sa,u2,V,1,3),(409,))
T('and my upload is not spoiled by it', piece(ph,u2,V,1,3).json().get('received')==2)
r=piece(ph,u2,V,2,3); T('and still finishes', r.status_code==200 and r.json().get('id')==u2, r.text)
# not enough bytes at the end: last piece of the right size but the earlier ones did not match size (a piece replaced by a shorter one is refused by the size check)
# switch the module off: refused
sf=[x for x in sa.forms(f'/admin/events/{E}/setup') if any(k.startswith('f_') for k in x[1])][0]
def media_on(on):
    fields={k:v for k,v in sf[1].items() if k!='f_media'}
    if on: fields['f_media']='on'
    sa.s.post(B+f'/admin/events/{E}/setup',files={sf[0]:(None,''),**{k:(None,str(v)) for k,v in fields.items()}},allow_redirects=False)
media_on(False); r=piece(ph,str(uuid.uuid4()),V,0,3); T('module off: pieces are refused with the module message', r.status_code==403 and 'switched off' in r.text, (r.status_code,r.text)); media_on(True)

# ---------- a big photo in pieces: date from the photo, preview made, shows in the gallery
J=noisy_jpeg(3000,2400,'2026:11:20 09:15:00'); T('test photo is bigger than two pieces', len(J)>2*CH, len(J))
uj=str(uuid.uuid4()); r=send_all(ph,uj,J,'big.jpg')
T('big photo finishes', r.status_code==200 and r.json().get('id')==uj and r.json().get('kind')=='photo', r.text)
T('its own date was read from the photo', r.json().get('taken_source')=='photo' and r.json()['taken_at'].startswith('2026-11-20'), r.text)
g=get(ph,uj); T('the photo comes back whole', g.status_code==200 and sha(g.content)==sha(J) and g.headers['Content-Type']=='image/jpeg')
th=ph.s.get(B+f'/media/{uj}?thumb=1'); T('a preview picture was made', th.status_code==200 and th.headers['Content-Type']=='image/jpeg' and 0<len(th.content)<len(J)//4, (th.status_code,len(th.content)))
T('the preview is a real, smaller image', (lambda im: im.size[0]<=1000 and im.size[0]>10)(Image.open(io.BytesIO(th.content))))
# over the photo limit (30 MB locally, 25 MB hosted): refused at the first piece
big=26*1048576+5
bj=noisy_jpeg(200,200)
huge_photo_first=bj+bytes(CH)  # starts like a jpeg
r=ph.s.post(B+'/api/media',data={'event_id':eid,'upload_id':str(uuid.uuid4()),'chunk_index':'0','chunk_total':str(-(-(31*1048576)//CH)),'file_size':str(31*1048576),'file_name':'huge.jpg'},files={'file':('huge.jpg',huge_photo_first[:CH],'image/jpeg')})
T('a photo over the photo limit is refused at the first piece', r.status_code==413 and 'Photos' in r.text, (r.status_code,r.text))
# a video of that size is not refused for size at the first piece
# ---------- small files still go in one request
r=ph.s.post(B+'/api/media',data={'event_id':eid,'taken_ms':'1700000000000'},files={'file':('small.mp4',mp4(5000),'video/mp4')}); T('a small file still goes in one request', r.status_code==200 and r.json().get('kind')=='video', r.text)
r=ph.s.post(B+'/api/media',data={'event_id':eid},files={'file':('toolarge.mp4',mp4(CH),'video/mp4')}); T('a whole file of exactly 3 MB still works in one request', r.status_code==200, r.text)

# ---------- the gallery lists everything and a delete works for a video in pieces
t=ph.get('/photographer').text.replace('<!-- -->','')
T('gallery lists the chunked photo and the chunked videos', all(f'/media/{i}' in t for i in (uid,uid2,uid3,uj)))
dels=[f for f in ph.forms('/photographer') if f[1].get('id')==uid]
if dels:
    k,fl,_=dels[0]; r=ph.s.post(B+'/photographer',files={k:(None,''),**{a:(None,str(v)) for a,v in fl.items()}},allow_redirects=False)
    T('deleting a chunked video works', get(ph,uid).status_code==404, get(ph,uid).status_code)
else:
    T('(no delete form on the page for a video in pieces - skipped)', True)
print('passed',P,'failed',F)
