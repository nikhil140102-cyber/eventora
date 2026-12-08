import lib, re, requests, urllib.parse
from lib import C, B
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1; print('PASS',n)
    else: F+=1; print('FAIL',n,str(x)[:240])
loc=lambda r: urllib.parse.unquote_plus(r.headers.get('location',''))
ad=C(); ad.login('admin@eventora.test'); at=C(); at.login('attendee@eventora.test')
E='/admin/events/demo-summit-2027'
D=E+'/documents'
pg=ad.get(D); T('Documents tab opens', pg.status_code==200, pg.status_code)
t=pg.text.replace('<!-- -->','')
T('has Document 1 (identity) and Document 2 (address) columns and the Checked column (no Agreed box)', all(x in t for x in ('Document 1','Identity verification','Document 2','Address verification','Pre-check-in done</th>')))
ups=[x for x in ad.forms(D) if 'doc_type' in x[1] and 'guest_id' in x[1]]
T('two upload forms per guest (one per document)', len(ups)>=10, len(ups))
k,fields,_=ups[0]
png=b'\x89PNG\r\n\x1a\n'+b'\x00'*64
def up(fields,**o):
    fl={k:(None,'')}; fl.update({a:(None,v) for a,v in fields.items() if a not in o.get('drop',[])})
    fl['doc_type']=(None,o.get('type','identity_proof')); 
    if o.get('consent',True): fl['consent']=(None,'on')
    if o.get('verified'): fl['verified']=(None,'on')
    fl['file']=(o.get('name','id.png'),o.get('data',png),'image/png')
    return ad.s.post(B+D,files=fl,allow_redirects=False)
r=up(fields,consent=False,drop=['consent']); T('no consent refused', 'agreed' in loc(r), loc(r))
r=up(fields,data=b'MZ\x90\x00'+b'\x00'*50,name='x.exe'); T('exe refused', 'PDF, JPG or PNG' in loc(r), loc(r))
r=up(fields); T('team upload ok', 'Document 1 (Identity verification) uploaded' in loc(r), loc(r))
t=ad.get(D).text.replace('<!-- -->',''); T('shows with uploaded status and View link', 'id.png' in t and re.search(r'href="/documents/[0-9a-f-]{36}"',t) is not None)
ids=re.findall(r'/documents/([0-9a-f-]{36})',t)
d=ad.get('/documents/'+ids[0]); T('team can open it', d.status_code==200 and d.content.startswith(b'\x89PNG'), d.status_code)
fields2=[x for x in ad.forms(D) if x[1].get('guest_id')==fields['guest_id'] and 'doc_type' in x[1]][0][1]
r=up(fields2,type='address_proof',verified=True,name='aad.png'); T('upload and mark verified', 'verified' in loc(r), loc(r))
t=ad.get(D).text.replace('<!-- -->',''); T('verified badge', 'aad.png' in t and 'verified' in t)
r=up({**fields,'guest_id':'00000000-0000-0000-0000-000000000000'}); T('unknown guest refused', 'Choose a guest' in loc(r), loc(r))
# attendee cannot use the admin action
fl={k:(None,''),**{a:(None,v) for a,v in fields.items()},'doc_type':(None,'identity_proof'),'consent':(None,'on'),'file':('hack.png',png,'image/png')}
r=at.s.post(B+D,files=fl,allow_redirects=False); T('attendee cannot post to the team upload', 'hack.png' not in ad.get(D).text and (r.status_code in (302,303,307,401,403,404) or 'forbidden' in loc(r)), r.status_code)
# guest portal sees it
T('guest still sees upload form in portal', any('doc_type' in x[1] for x in at.forms('/portal/demo-summit-2027/documents')))
print(f'PASSED {P} FAILED {F}')
