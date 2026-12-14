import time
from playwright.sync_api import sync_playwright
BASE='http://localhost:3000'; out='/home/claude/shots/'
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1366,'height':768})
    t=ctx.new_page(); t.goto(BASE); t.fill('input[type=email]','teacher@homerow.demo'); t.fill('input[type=password]','practice123'); t.click('button:has-text("Sign in")'); t.wait_for_selector('text=Current activity')
    t.click('button[role=tab]:has-text("Access")'); time.sleep(0.4)
    btns=t.locator('.card.row:has-text("Class 15") button'); 
    if 'Closed' in btns.inner_text(): btns.click(); time.sleep(0.5)
    t.click('text=Sign out') if t.locator('text=Sign out').count() else None
    ctx.clear_cookies()
    pg=ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.fill('input[type=email]','student2@homerow.demo'); pg.fill('input[type=password]','practice123'); pg.click('button:has-text("Sign in")'); pg.wait_for_selector('text=Continue learning')
    pg.goto(BASE+'/learn#exam'); time.sleep(0.6); pg.screenshot(path=out+'40_learn_exam.png')
    pg.click('button.act-pill:has-text("Form A")'); pg.wait_for_selector('.text-scroll .c'); pg.click('.text-panel')
    for ch in 'Every morning the school':
        pg.keyboard.press('Space' if ch==' ' else ch); time.sleep(0.1)
    time.sleep(0.3); pg.screenshot(path=out+'41_assessment.png')
    print('guides shown in assessment:', pg.locator('.kb').count())
    pg.goto(BASE+'/learn#exam'); time.sleep(0.5)
    pg.click('button.act-pill:has-text("Original response")'); pg.wait_for_selector('text=Start writing'); pg.click('text=Start writing')
    pg.fill('textarea[aria-label="Your answer"]','Technology can improve learning because students can research, collaborate and get quick feedback. For example, shared documents let classmates comment on each other\'s drafts.')
    pg.keyboard.press('Backspace'); time.sleep(2); pg.screenshot(path=out+'42_writing.png')
    pg.click('text=Submit answer'); pg.wait_for_selector('text=Response submitted'); pg.screenshot(path=out+'43_writing_done.png')
    b.close()
print('errors', errs)
