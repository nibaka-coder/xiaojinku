import puppeteer from 'puppeteer-core'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const html=readFileSync(process.argv[2] || 'dist/index.html')
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.setRequestInterception(true)
  page.on('request',r=>{
    if(r.url()==='http://localhost/')return r.respond({contentType:'text/html',body:html})
    if(r.url()==='http://localhost/session-check.php')return r.respond({contentType:'application/json',body:JSON.stringify({check:r.headers()['x-app-check']})})
    return r.abort()
  })
  await page.goto('http://localhost/')
  await page.waitForSelector('.vault-home')
  await page.evaluate(async ()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('keyval-store')
      req.onsuccess=()=>resolve(req.result)
    })
    const tx=db.transaction('keyval','readwrite')
    const now=new Date()
    const month=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`
    const rows=[['income',18500,'工资'],['expense',180,'加油'],['expense',25,'午餐'],['expense',500,'投资划转'],['expense',120,'会员年费'],['expense',50,'日用品']]
    const categories=['工资','交通','餐饮','划转','娱乐','购物'].map((name,i)=>({id:String(i),name,type:rows[i][0],icon:'wallet',color:['#059669','#059669','#a4b6db','#859199','#76cbb3','#efa85f'][i],order:i,is_system:false}))
    const transactions=rows.map(([type,amount,payee],i)=>({
      id:String(i),datetime:`${month}-01T12:0${i}:00`,type,amount,payee,
      ...(i===4?{amortize_start_ym:month,amortize_months:12}:{}),
      currency:'CNY',fund_source:'cash',category_id:String(i),is_investment_transfer:i===3
    }))
    tx.objectStore('keyval').put(JSON.stringify({version:6,state:{transactions,liabilities:[],categories}}),'xiaojinku-store')
    await new Promise(resolve=>tx.oncomplete=resolve)
  })
  await page.reload()
  await page.waitForSelector('.vault-row')
  for(const width of [320,390,768,1440]){
    await page.setViewport({width,height:width<768?844:960})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const text=await page.$eval('.vault-home',e=>e.innerText)
    assert.match(text,/317,625\.00/)
    assert.match(text,/18,125\.00/)
    if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/${width}.png`})
    await page.click('[aria-label="隐藏首页金额"]')
    assert(!await page.$eval('.vault-home',e=>e.innerText.includes('625.00')))
    await page.click('[aria-label="隐藏首页金额"]')
    for(const path of ['/transactions','/add','/statistics','/liabilities','/settings','/']){
      await page.click(`.vault-bar ${path==='/settings'?'':'nav '}a[href="#${path}"]`)
      await page.waitForFunction(p=>location.hash==='#'+p&&!!document.querySelector('main>*'),{timeout:2500},path)
        .catch(async e=>{console.error(path,page.url(),errors);throw e})
      if(path==='/statistics'){
        await page.waitForFunction(()=>document.querySelectorAll('.stats-overview canvas').length===2)
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        assert.match(await page.$eval('.stats-total',e=>e.innerText),/375\.00/)
        if(process.env.SHOTS){
          await page.waitForFunction(()=>{
            const img=Array.from(document.querySelectorAll('.stats-overview canvas'),c=>c.toDataURL()).join()
            const done=img===window.lastFrame
            window.lastFrame=img
            return done
          },{polling:150,timeout:5000})
          await page.screenshot({path:`${process.env.SHOTS}/stats-${width}.png`})
        }
        await page.click('.stats-overview section button')
        await page.waitForSelector('#stats-categories')
        await page.waitForFunction(()=>{const y=document.querySelector('#stats-categories').getBoundingClientRect().top;return y>100&&y<innerHeight-80},{timeout:2500})
        await page.click('.stats-controls .seg button:first-child')
        await page.select('.vault-stats select','3m')
        await page.click('.vault-stats .seg button:last-child')
        await page.waitForSelector('#stats-cash')
        assert.match(await page.$eval('.vault-stats',e=>e.innerText),/摊销成本明细/)
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        assert.equal(await page.$$eval('.stats-hint:not([hidden])',els=>els.length),0)
        await page.evaluate(()=>window.scrollTo(0,0))
        if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/detail-${width}.png`})
        await page.click('#stats-cash button')
        assert.match(await page.$eval('.stats-hint:not([hidden])',e=>e.innerText),/长期负债还款/)
        await page.keyboard.press('Escape')
        assert.equal(await page.$('#stats-cash button[aria-expanded=true]'),null)
        const expand=async selector=>{
          const el=await page.$(selector)
          await el.evaluate(e=>e.scrollIntoView({block:'center'}))
          await el.click()
        }
        await expand('.stats-fold summary')
        assert.match(await page.$eval('.stats-fold[open]',e=>e.innerText),/10\.00/)
        await expand('.stats-more')
        assert.match(await page.$eval('.stats-detail',e=>e.innerText),/午餐/)
        await expand('.stats-detail section:last-child summary')
        assert.equal(await page.$$eval('.stats-detail section:last-child details[open]>div',els=>els.length),3)
        await page.click('.vault-stats .seg button:first-child')
        assert.equal(await page.$eval('.vault-stats select',e=>e.value),'3m')
      }
    }
    await page.waitForSelector('.vault-home')
    console.log('PASS',width,'navigation, totals, transfer exclusion, masking and width')
  }
  assert.deepEqual(errors,[])
} finally {await browser.close()}
