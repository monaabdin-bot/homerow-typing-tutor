import time, json
from playwright.sync_api import sync_playwright
BASE='http://localhost:3000'; out='/home/claude/shots/'
log=[]
def say(*a): print(*a, flush=True)
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1366,'height':800})
    pg.goto(BASE); pg.fill('input[type=email]','fresh@homerow.demo'); pg.fill('input[type=password]','practice123'); pg.click('button:has-text("Sign in")')
    pg.wait_for_selector('text=Continue learning')
    def pills():
        pg.goto(BASE+'/learn'); pg.wait_for_selector('.act-pill'); time.sleep(0.4)
        return pg.evaluate("""Array.from(document.querySelectorAll('.lesson-card')).slice(0,3).map(c=>[c.querySelector('h3').textContent, Array.from(c.querySelectorAll('.act-pill')).map(b=>b.textContent.replace(/\\s+/g,' ').trim()+(b.disabled?' [LOCKED]':' [open]'))])""")
    def course():
        return pg.evaluate("fetch('/api/course').then(r=>r.json())")
    def act_id(code):
        c=course(); return [a['id'] for u in c['units'] for a in u['activities'] if a['code']==code][0]
    def attempt(code, errors=0, ms=60, label=''):
        pg.goto(BASE+'/practice/'+act_id(code))
        pg.wait_for_selector('.text-scroll .c, .prep-item')
        if pg.locator("text=I'm ready").count(): pg.click("text=I'm ready")
        pg.wait_for_selector('.text-scroll .c'); pg.click('.text-panel')
        text=pg.evaluate("Array.from(document.querySelectorAll('.text-scroll .c')).map(e=>e.classList.contains('sp')?' ':e.classList.contains('nl')?'\\n':e.textContent).join('')")
        for i,ch in enumerate(text):
            k='Space' if ch==' ' else ('Enter' if ch=='\n' else ch)
            if i < errors*7 and i % 7 == 3: k = 'q' if ch!='q' else 'w'
            pg.keyboard.press(k); time.sleep(ms/1000)
        pg.wait_for_selector('text=What you typed', timeout=30000); time.sleep(0.4)
        head=pg.inner_text('.result-head'); nxt=pg.locator('button:has-text("Next:")').count()
        stats=pg.inner_text('.grid.g4').replace('\n',' ')
        say(f'{label:<38}', '|', head.replace('\n',' ')[:110], '| Next button:', 'YES' if nxt else 'no')
        say(' '*40, stats[:150])
        return head
    say('START', pills())
    attempt('L01-lesson', errors=8, label='L01 lesson: 8 errors (accuracy fail)')
    say('AFTER FAIL', pills())
    attempt('L01-lesson', errors=0, ms=70, label='L01 lesson: success 1')
    attempt('L01-lesson', errors=6, ms=70, label='L01 lesson: 6 errors (limit 5)')
    attempt('L01-lesson', errors=0, ms=70, label='L01 lesson: success 2')
    say('AFTER 2 SUCCESSES', pills())
    # try to go directly to locked activities by URL
    for code in ['L01-practice1','L02-lesson']:
        pg.goto(BASE+'/practice/'+act_id(code)); time.sleep(1.5)
        say('Direct URL to', code, '->', pg.inner_text('body')[:120].replace('\n',' '))
    attempt('L01-lesson', errors=0, ms=880, label='L01 lesson: accurate but ~13 WPM')
    attempt('L01-lesson', errors=0, ms=70, label='L01 lesson: success 3')
    say('AFTER 3 SUCCESSES', pills())
    pg.goto(BASE+'/practice/'+act_id('L01-practice2')); time.sleep(1.5)
    say('Direct URL to L01-practice2 ->', pg.inner_text('body')[:100].replace('\n',' '))
    b.close()
