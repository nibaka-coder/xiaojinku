// In-memory origin, fresh Chromium profile, synthetic rows only.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'

const old=execFileSync('git',['show','bc775cf353f8b80eb06b9f4334220bfaabf42903:app/dist/index.html'],{maxBuffer:5_000_000})
const next=readFileSync(process.argv[2])
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  let html=old
  await page.setRequestInterception(true)
  page.on('request',r=>{
    if(r.url().split('#')[0]==='http://localhost/')return r.respond({contentType:'text/html',body:html})
    if(r.url()==='http://localhost/session-check.php')return r.respond({contentType:'application/json',body:JSON.stringify({check:r.headers()['x-app-check']})})
    return r.abort()
  })
  await page.evaluateOnNewDocument(()=>{
    // Inspect the export dialog without downloading a file.
    const click=HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click=function(){if(!this.download)click.call(this)}
    window.fixture=async replacement=>{
      const db=await new Promise((resolve,reject)=>{
        const r=indexedDB.open('keyval-store')
        r.onsuccess=()=>resolve(r.result)
        r.onerror=()=>reject(r.error)
      })
      const tx=db.transaction('keyval',replacement?'readwrite':'readonly')
      const store=tx.objectStore('keyval')
      const req=replacement?store.put(JSON.stringify(replacement),'xiaojinku-store'):store.get('xiaojinku-store')
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)})
      db.close()
      return replacement||JSON.parse(req.result)
    }
  })
  const exportJSON=async()=>{
    await page.waitForSelector('input[type=file]')
    await page.evaluate(()=>Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='导出 JSON').click())
    await page.waitForSelector('textarea[readonly]')
    return page.$eval('textarea[readonly]',e=>JSON.parse(e.value))
  }
  await page.goto('http://localhost/#/settings/data')
  await exportJSON()
  const fixture=await page.evaluate(()=>window.fixture())
  assert.equal(fixture.version,6)
  const s=fixture.state
  s.settings.sync={enabled:false,version:12,token:'fixture-only',url:'/fixture'}
  s.settings.isSeed=false
  s.settings.costBasis='amortized'
  s.settings.dividendIgnored=['fixture-dividend']
  s.settings.fxRate.rate=7.03
  s.settings.hkdRate.rate=0.92
  const entry={...s.transactions.find(t=>t.type==='expense'),fund_source:'cash',datetime:'2024-02-29T19:20:21'}
  s.transactions.push(
    {...entry,id:'out',amount:599.99,is_investment_transfer:true},
    {...entry,id:'in',amount:29.13,type:'income',is_investment_transfer:true},
    {...entry,id:'loan',amount:101.1,is_repayment:true,liability_id:s.liabilities.find(l=>l.kind==='loan').id},
    {...entry,id:'credit',amount:27.5,fund_source:'credit'},
    {...entry,id:'cost',amount:299.99,amortize_start_ym:'2024-02',amortize_months:12})
  const buy=s.investTxns[0]
  s.investTxns.push(
    {...buy,id:'batch',shares:10,price:100,fee:1},
    {...buy,id:'sell',type:'sell',shares:3,matchedLots:[{lotId:'batch',shares:3}]},
    {...buy,id:'div',type:'dividend',shares:0,price:16.5,fee:0.2},
    {...buy,id:'split',type:'split',shares:5,price:0,fee:0})
  await page.evaluate(f=>window.fixture(f),fixture)
  await page.reload()
  const baseline=await exportJSON()
  assert.deepEqual(baseline.transactions,s.transactions)
  assert.deepEqual(baseline.investTxns,s.investTxns)
  const stored=await page.evaluate(()=>window.fixture())
  html=next
  await page.reload()
  await page.waitForSelector('.prefs-sub input[type=file]')
  assert.deepEqual(await page.evaluate(()=>window.fixture()),stored,'mount must not rewrite the original store')
  const compare=out=>{
    assert.deepEqual({...out,exported_at:null},{...baseline,exported_at:null})
    assert(!JSON.stringify(out).includes('fixture-only'))
  }
  compare(await exportJSON())
  await page.reload()
  await page.waitForSelector('.prefs-sub input[type=file]')
  const choose=d=>page.evaluate(file=>{
    const dt=new DataTransfer()
    dt.items.add(new File([JSON.stringify(file)],'fixture.json',{type:'application/json'}))
    const input=document.querySelector('input[type=file]')
    input.files=dt.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
  },d)
  const damaged=structuredClone(baseline)
  damaged.investTxns.at(-3).matchedLots[0].shares='invalid'
  await choose(damaged)
  await page.waitForFunction(()=>document.body.innerText.includes('未导入'))
  assert.equal(await page.$('.prefs-sub .btn-danger'),null)
  await choose({...baseline,settings:{...baseline.settings,sync:{enabled:true,token:'foreign'},theme:'dark',appLockEnabled:true,pinHash:'foreign'}})
  await page.waitForSelector('.prefs-sub .btn-danger')
  await page.click('.prefs-sub .btn-danger')
  await page.waitForFunction(()=>document.body.innerText.includes('已导入'))
  await page.reload()
  compare(await exportJSON())
  const after=await page.evaluate(()=>window.fixture())
  for(const k of ['sync','theme','appLockEnabled','pinHash'])assert.deepEqual(after.state.settings[k],stored.state.settings[k])
  assert.deepEqual(errors,[])
  console.log('PASS v2.38 IndexedDB unchanged on V3 load, exact export and restore, ordered lots, transfers, FX, malformed backup refusal and device settings')
}finally{await browser.close()}
