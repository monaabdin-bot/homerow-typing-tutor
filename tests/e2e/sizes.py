import time
from playwright.sync_api import sync_playwright
BASE='http://localhost:3000'; out='/home/claude/shots/'
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx=b.new_context(viewport={'width':1366,'height':768})
    pg=ctx.new_page()
    pg.goto(BASE); pg.fill('input[type=email]','student2@homerow.demo'); pg.fill('input[type=password]','practice123'); pg.click('button:has-text("Sign in")')
    pg.wait_for_selector('text=Continue learning')
    pg.screenshot(path=out+'10_dash_hero.png', clip={'x':0,'y':0,'width':1366,'height':420})
    pg.click('a:has-text("Start")'); pg.click("text=I'm ready"); pg.wait_for_selector('.text-scroll .c')
    pg.click('.text-panel')
    for ch in 'f j d k f':
        pg.keyboard.press('Space' if ch==' ' else ch); time.sleep(0.08)
    for w,h,name in [(1366,768,'11_practice_1366x768'),(1280,720,'12_practice_1280x720'),(1024,768,'13_practice_ipad_1024x768'),(1920,1080,'14_practice_1920')]:
        pg.set_viewport_size({'width':w,'height':h}); time.sleep(0.3); pg.screenshot(path=out+name+'.png')
        ov = pg.evaluate("document.documentElement.scrollHeight - innerHeight")
        hx = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
        print(name, 'vertical overflow', ov, 'horizontal overflow', hx)
    pg.evaluate("document.documentElement.dataset.theme='dark'"); pg.set_viewport_size({'width':1366,'height':768}); time.sleep(0.2)
    pg.screenshot(path=out+'15_practice_dark.png')
    b.close()
