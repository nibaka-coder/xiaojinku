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
    const rows=[['income',18500,'工资'],['expense',350,'加油'],['expense',25,'午餐'],['expense',500,'投资划转']]
    const transactions=rows.map(([type,amount,payee],i)=>({
      id:String(i),datetime:new Date(Date.now()-i*1000).toISOString(),type,amount,payee,
      currency:'CNY',fund_source:'cash',is_investment_transfer:i===3
    }))
    tx.objectStore('keyval').put(JSON.stringify({version:6,state:{transactions,liabilities:[]}}),'xiaojinku-store')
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
    }
    await page.waitForSelector('.vault-home')
    console.log('PASS',width,'navigation, totals, transfer exclusion, masking and width')
  }
  assert.deepEqual(errors,[])
} finally {await browser.close()}
