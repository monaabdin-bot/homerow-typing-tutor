import sys, time, json
from playwright.sync_api import sync_playwright
BASE='http://localhost:3000'
out='/home/claude/shots/'
errors=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    pg=b.new_page(viewport={'width':1366,'height':800})
    pg.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(BASE); pg.wait_for_selector('text=Sign in')
    pg.screenshot(path=out+'01_login.png')
    pg.fill('input[type=email]','student1@homerow.demo'); pg.fill('input[type=password]','practice123'); pg.click('button:has-text("Sign in")')
    pg.wait_for_selector('text=Continue learning', timeout=15000)
    time.sleep(0.5); pg.screenshot(path=out+'02_dashboard.png', full_page=True)
    pg.click('a:has-text("Start")')
    pg.wait_for_selector("text=Before you start"); pg.screenshot(path=out+'03_prep.png')
    pg.click("text=I'm ready")
    pg.wait_for_selector('.text-scroll .c'); time.sleep(0.4)
    pg.screenshot(path=out+'04_practice_ready.png')
    text=pg.evaluate("Array.from(document.querySelectorAll('.text-scroll .c')).map(e=>e.classList.contains('sp')?' ':e.classList.contains('nl')?'\\n':e.textContent).join('')")
    print('len',len(text))
    pg.click('.text-panel')
    for i,ch in enumerate(text):
        k = 'Space' if ch==' ' else ch
        if i==20: k='z'  # one deliberate error
        pg.keyboard.press(k); time.sleep(0.09)
        if i==40: pg.screenshot(path=out+'05_practice_typing.png')
        if i==30:
            pg.keyboard.press('Backspace')  # must be blocked
    pg.wait_for_selector('text=What you typed', timeout=15000); time.sleep(0.4)
    pg.screenshot(path=out+'06_result.png', full_page=True)
    print('result title:', pg.inner_text('.result-head h1'))
    print('stats:', pg.inner_text('.grid.g4')[:200].replace('\n',' | '))
    pg.click('text=Back to lessons'); pg.wait_for_selector('text=Touch-Typing Essentials'); time.sleep(0.3)
    pg.screenshot(path=out+'07_learn.png')
    pg.goto(BASE+'/mastery'); pg.wait_for_selector('.kb.heat'); time.sleep(0.3); pg.screenshot(path=out+'08_mastery.png', full_page=True)
    pg.goto(BASE+'/report'); pg.wait_for_selector('text=Proficiency level'); time.sleep(0.3); pg.screenshot(path=out+'09_report.png', full_page=True)
    b.close()
print('errors:', errors[:10])
