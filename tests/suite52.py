import sys, re, os, json, time, asyncio; sys.path.insert(0,'.')
from lib import *
# Patch 42: busy feedback (micro interactions). A static part checks that every page carries the progress bar and that the hook and its
# styles are in place. A browser part (only when Playwright is installed) slows the server down and checks, in a real Chrome, that a pressed
# button shows it is busy, that a second press is ignored, that the progress bar runs and that nothing stays stuck afterwards.
# Run with `bash tests/run.sh suite52`.
P=F=0
def T(n,c,x=''):
    global P,F
    if c: P+=1
    else: F+=1; print('FAIL',n,str(x)[:500])
ROOT=os.path.abspath('..')
rd=lambda p: open(os.path.join(ROOT,p),encoding='utf-8').read()
DEMO='demo-summit-2027'; E='/admin/events/'+DEMO; CP=E+'/contacts'

# ---------------------------------------------------------------- 1. every kind of page carries the bar
ad=C(); ad.login('admin@eventora.test')
T('the login page has the progress bar', 'id="fb-bar"' in requests.get(B+'/login').text, '')
T('an admin page has the progress bar', 'id="fb-bar"' in ad.get(CP).text, '')
T('the public event page has the progress bar', 'id="fb-bar"' in requests.get(B+'/e/'+DEMO).text, '')
T('the bar is hidden from screen readers', 'id="fb-bar" aria-hidden="true"' in ad.get(CP).text, '')

# ---------------------------------------------------------------- 2. the hook and the styles
js=rd('components/Feedback.js'); css=rd('app/globals.css'); lay=rd('app/layout.js')
T('the layout mounts Feedback after the confirm pop-up', lay.index('<ConfirmGuard />')<lay.index('<Feedback />'), '')
T('a busy form ignores a second submit', "form.dataset.fbBusy" in js and "stopImmediatePropagation" in js and "window.addEventListener('submit', guard, true)" in js, '')
T('only server actions and page changes are tracked', "'next-action'" in js and "'next-router-prefetch'" in js, '')
T('a cancelled confirm is not treated as busy', 'e.defaultPrevented' in js, '')
T('nothing stays busy forever', 'HARD_CAP' in js and 'pageshow' in js and 'popstate' in js, '')
for sel in ['#fb-bar','html.fb-busy #fb-bar','button[data-busy]','button[data-busy-show]::before','button[data-done]::before','html.fb-nav .page','a[data-pending]','.alert.ok','.modal-back','.bulk-body:not([hidden])']:
    T('style for '+sel, sel in css, '')
T('reduced motion keeps the spinner', 'prefers-reduced-motion: reduce) {\n  button[data-busy-show]::before' in css, '')
T('the busy spinner uses ::before (the hover sheen uses ::after)', 'button[data-busy-show]::before' in css and 'button[data-busy-show]::after' not in css, '')

# ---------------------------------------------------------------- 3. the browser part
try:
    from playwright.async_api import async_playwright
except Exception:
    async_playwright=None
    print('(Playwright is not installed: the browser checks are skipped)')
async def browser():
    posts=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1300,'height':800})
        await pg.goto(B+'/login'); await pg.wait_for_timeout(6000)
        await pg.fill('#email','admin@eventora.test'); await pg.fill('#password','Eventora@123'); await pg.click('button:has-text("Log in")'); await pg.wait_for_url('**/admin**',timeout=30000); await pg.wait_for_timeout(2000)
        async def slow(route):
            r=route.request; h=r.headers
            if r.method=='POST' and 'next-action' in h: posts.append(1); await asyncio.sleep(2.0)
            elif h.get('rsc')=='1' and 'next-router-prefetch' not in h and r.method=='GET': await asyncio.sleep(1.5)
            await route.continue_()
        await pg.route('**/*', slow)
        await pg.goto(B+CP); await pg.wait_for_timeout(6000); posts.clear()
        state=lambda: pg.evaluate("({cls:document.documentElement.className, busy:document.querySelectorAll('[data-busy]').length, shown:document.querySelectorAll('[data-busy-show]').length, locked:document.querySelectorAll('[data-fb-busy]').length, bar:getComputedStyle(document.getElementById('fb-bar')).opacity})")
        # a page change: bar, dimmed page, pulsing link, then all clear
        await pg.locator('nav.tabs a:has-text("Hosts")').click(); await pg.wait_for_timeout(700)
        s=await state(); pend=await pg.evaluate("document.querySelectorAll('a[data-pending]').length"); dim=await pg.evaluate("getComputedStyle(document.querySelector('.page')).opacity")
        T('a link press runs the bar and dims the page', 'fb-nav' in s['cls'] and s['bar']=='1' and float(dim)<0.9 and pend==1, (s,dim,pend))
        await pg.wait_for_url('**/hosts',timeout=20000); await pg.wait_for_timeout(1500)
        s=await state(); T('after the page arrived nothing is busy', s['cls']=='' and s['busy']==0 and float(await pg.evaluate("getComputedStyle(document.querySelector('.page')).opacity"))>0.99, s)
        # a form: spinner, one request only, then tick and the notice
        await pg.goto(B+CP); await pg.wait_for_timeout(5500); posts.clear()
        await pg.fill('input[name=name][placeholder="Team A"]','Busy test'); btn=pg.locator('button:has-text("Add group")'); await btn.scroll_into_view_if_needed(); await btn.click()
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(900)
        s=await state()
        T('a pressed button is busy, shows a spinner and the form is locked', s['busy']==1 and s['shown']==1 and s['locked']==1 and s['bar']=='1', s)
        await pg.wait_for_timeout(5500)
        s=await state(); T('the action ran once although it was pressed twice', len(posts)==1, len(posts))
        T('afterwards nothing is busy or locked', s['busy']==0 and s['locked']==0 and s['cls']=='', s)
        T('the group was added once', (await pg.evaluate("[...document.querySelectorAll('input[value=\"Busy test\"]')].length"))==1, '')
        T('the notice is shown with its tick', 'Group added' in await pg.inner_text('.alert.ok'), '')
        # a cancelled confirm leaves nothing busy; a confirmed one shows the spinner
        row=pg.locator('tr:has(input[value="Busy test"])').first
        await row.locator('button.danger').click(); await pg.wait_for_timeout(300)
        await pg.locator('.confirm button:has-text("Cancel")').click(); await pg.wait_for_timeout(300)
        s=await state(); T('cancelling the confirm leaves nothing busy', s['busy']==0 and s['locked']==0 and len(posts)==1, (s,len(posts)))
        await row.locator('button.danger').click(); await pg.wait_for_timeout(300); await pg.locator('.confirm button.solid').click(); await pg.wait_for_timeout(900)
        s=await state(); T('a confirmed delete shows the spinner', s['busy']==1 and s['shown']==1, s)
        await pg.wait_for_timeout(5500)
        s=await state(); T('the delete finished and nothing is stuck', s['busy']==0 and s['cls']=='' and (await pg.evaluate("[...document.querySelectorAll('input[value=\"Busy test\"]')].length"))==0, s)
        await pg.go_back(); await pg.wait_for_timeout(2500); s=await state(); T('the Back button leaves nothing busy', s['busy']==0 and s['cls']=='', s)
        await b.close()
if async_playwright:
    try: asyncio.run(browser())
    except Exception as ex: T('the browser checks ran', False, repr(ex))
print('passed',P,'failed',F)
