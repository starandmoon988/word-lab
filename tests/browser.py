"""Local end-to-end checks. Run from the repository root. No external requests."""
from pathlib import Path
import tempfile, os, subprocess, json, io
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
from docx import Document
from PIL import Image, ImageDraw, ImageFont
from openpyxl import load_workbook

def samples(folder):
    words=['collective','enquiry','departure','benefit','giant','issue']
    doc=Document()
    pdf=canvas.Canvas(str(folder/'sample.pdf'))
    img=Image.new('RGB',(760,540),'white')
    draw=ImageDraw.Draw(img)
    font=ImageFont.truetype('DejaVuSans.ttf',46)
    for i,w in enumerate(words):
        doc.add_paragraph(w)
        pdf.drawString(60,740-40*i,w)
        draw.text((65,20+i*80),w,fill='black',font=font)
    img.save(folder/'sample.png')
    pdf.save()
    doc.save(folder/'sample.docx')
    (folder/'sample.txt').write_text('\n'.join(words))

def check(browser,base,folder):
    errors=[]
    p=browser.new_page()
    p.set_default_timeout(6500)
    p.on('pageerror',lambda e:errors.append(str(e)))
    def route(r):
        if r.request.url.startswith(base+'/'):r.continue_()
        else:
            errors.append(r.request.url.split('?')[0])
            r.abort()
    p.route('**/*',route)
    ev=p.evaluate
    p.goto(base)
    p.wait_for_function('()=>sessionReady')
    for width in [320,375,430,768,1280]:
        p.set_viewport_size({'width':width,'height':850})
        for lang in ['ko','en','zh']:
            p.select_option('#lang-switch',lang)
            assert ev("""()=>[...document.querySelectorAll('header button, header select, #import-panel button,#shot-text')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)"""),(lang,width)
    print('Layout OK')
    p.click('#settings-open-btn')
    p.locator('#settings-modal-close').click()
    p.click('#plan-badge')
    p.click('#pro-modal-close')
    p.click('#fb-toggle-btn')
    p.fill('#fb-message','Internal test')
    p.once('dialog',lambda d:d.accept())
    p.click('#fb-submit-btn')
    p.get_by_text('反馈已发送。',exact=True).wait_for()
    p.click('#batch-fast')
    def answer():
        ev("""()=>{let n=0;while($('submit') && n++<45){
          const q=quiz[idx],i=[...evidence.keys()].indexOf(q.w);
          const miss=stage===1?idx===0:stage===2?[1,3].includes(i):stage===3?[2,3].includes(i):false;
          if(stage===1&&idx===4)$('unsure').click();
          if(q.type==='spell')$('spell').value=miss?'zzz':q.a;
          else{let a=q.type==='tf'?(q.a?0:1):q.a; $('opt'+(miss?(a+1)%q.opts.length:a)).click()}
          $('submit').click();$('next').click();
        }if(n>=45)throw Error('stalled')}""")
    answer()
    p.get_by_text('继续测听写和语境',exact=True).click()
    answer()
    p.locator('button[onclick="advanceQueue()"]').click()
    answer()
    assert ev('[...evidence.values()].map(diagnosis).slice(0,5)')==['meaning','spell','use','both','unsure']
    with p.expect_download() as report_dl:p.locator('button[onclick="exportReport()"]').click()
    report=load_workbook(io.BytesIO(report_dl.value.path().read_bytes())).active
    assert report.max_row==11 and report.cell(3,7).value=='假熟词 · 听写待加强'
    old=ev('[...evidence.keys()]')
    p.get_by_text('下一批新词',exact=True).click()
    assert not set(old).intersection(ev('quiz.map(q=>q.w)'))
    ev("goHome()")
    with p.expect_download() as dl:ev('exportExcel()')
    sheet=load_workbook(io.BytesIO(dl.value.path().read_bytes())).active
    assert sheet.max_row==5,sheet.max_row
    with p.expect_download() as dl:ev('backup()')
    data=json.loads(dl.value.path().read_text())
    assert data['version']==2 and 'feedbacks' not in data['progress']
    assert ev("""async()=>{const code='internal check only';const data=await cryptBackup(code);
        try{await cryptBackup('wrong password',data);return false}catch{}
        return (await cryptBackup(code,data)).progress.history.length===30}""")
    print('Feedback, results, next batch, downloads, encryption OK')
    for ext in ['txt','docx','pdf','png']:
        p.goto(base)
        p.wait_for_function('()=>sessionReady')
        p.evaluate("localStorage.clear()")
        p.reload()
        p.wait_for_function('()=>sessionReady')
        p.set_input_files('#shot-files' if ext=='png' else '#doc-file-input',str(folder/('sample.'+ext)))
        try:p.wait_for_function("()=>document.querySelector('#shot-text').value.includes('collective')",timeout=18000)
        except Exception:
            print(ext,p.inner_text('#shot-status'),p.input_value('#shot-text'),errors)
            raise
        print(ext,p.input_value('#shot-text').splitlines())
    p.goto(base)
    p.wait_for_function('()=>sessionReady')
    ev("localStorage.clear()")
    p.reload()
    p.wait_for_function('()=>sessionReady')
    p.click('#batch-generate')
    answer()
    p.locator('button[onclick="advanceQueue()"]').click()
    skipped=ev('quiz[idx].w')
    p.get_by_text('听不到，跳过',exact=True).click()
    answer()
    p.locator('button[onclick="advanceQueue()"]').click()
    answer()
    assert ev('w=>evidence.get(w).scores[1]===undefined',skipped)
    p.locator('button[onclick="retryGaps()"]').click()
    assert ev('quiz.length')==(4 if skipped=='collective' else 5)
    assert not errors,errors
    p.close()

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder=Path(tmp)
    samples(folder)
    base='http://127.0.0.1:3169'
    svc=subprocess.Popen(['node','--input-type=module','-e',"import {application} from './server.mjs'; application({PUBLIC_ORIGIN:'"+base+"',DATA_DIR:process.argv[1],FEEDBACK_ENABLED:'yes',METRICS_ENABLED:'yes',APP_SECRET:'x'.repeat(40)}).listen(3169,'127.0.0.1',()=>console.log('ready'))",tmp],stdout=subprocess.PIPE)
    try:
        assert svc.stdout.readline().strip()==b'ready'
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-gpu'])
        check(browser,base,folder)
        browser.close()
    finally:
        svc.terminate()
        svc.wait()

