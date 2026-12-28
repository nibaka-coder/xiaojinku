import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import puppeteer from 'puppeteer-core'

const root=mkdtempSync(join(process.env.TEST_TMP||tmpdir(),'xjk-cloud-'))
const web=join(root,'web'),data=join(root,'data')
mkdirSync(web);mkdirSync(data)
for(const file of ['index.html','session-check.php','sw.js'])copyFileSync(join(process.argv[2],file),join(web,file))
copyFileSync('deploy/api.php',join(web,'api.php'))
writeFileSync(join(data,'token.txt'),'fixture')
const server=spawn(process.env.PHP_BIN||'php',['-S','127.0.0.1:0','-t',web],
  {env:{...process.env,XJK_DATA_DIR:data},stdio:['ignore','ignore','pipe']})
let browser
try{
  const [line]=await once(server.stderr,'data')
  const origin=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert(origin)
  server.stderr.resume()
  const url=origin+'/api.php?protocol=3'
  const headers={'X-Sync-Token':'fixture'}
  const head=async()=>{const r=await fetch(url,{headers});assert.equal(r.status,200);return r.json()}
  const send=(base,body,extra={})=>fetch(url,{method:'POST',headers,
    body:JSON.stringify({baseVersion:base.version,baseRevision:base.revision,data:body,...extra})})
  assert.equal((await fetch(url)).status,401)
  assert.equal((await fetch(origin+'/api.php',{method:'POST',headers})).status,426)
  assert.equal((await head()).version,0)
  browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
  const p=await browser.newPage()
  await p.setViewport({width:390,height:844})
  p.setDefaultTimeout(6500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.setRequestInterception(true)
  let fail=true,posts=0
  p.on('request',r=>{
    if(!r.url().startsWith(origin+'/'))return r.abort()
    if(r.url().startsWith(url)){
      if(r.method()==='POST')posts++
      if(fail)return r.respond({status:503})
    }
    return r.continue()
  })
  const route=async(name,selector)=>{
    await p.evaluate(n=>{location.hash='/settings/'+n},name)
    await p.waitForSelector(selector)
  }
  const click=async selector=>{
    await p.waitForSelector(selector,{visible:true})
    await p.$eval(selector,e=>e.click())
  }
  const text=msg=>p.waitForFunction(m=>document.body.innerText.includes(m),{},msg)
  const version=v=>text('服务器版本 '+v)
  const adjust=async value=>{
    await route('balance','[data-cash]')
    await p.type('[aria-label="实际现金余额"]',String(value))
    await click('.prefs-sub .btn-primary')
    await click('.prefs-sub .fixed .btn-primary')
    await text('已校准')
  }
  const sync=()=>route('sync','[role=switch]')
  const review='.prefs-sub section:first-of-type .flex.gap-2 button:first-child'
  const now='.prefs-sub section:first-of-type .flex.gap-2 button:last-child'
  const accept='.fixed .btn-primary'
  await p.goto(origin+'/index.html#/settings/sync')
  await click('.prefs-sub summary')
  await p.type('.prefs-sub details input:not([type=password])',origin+'/api.php')
  await p.type('.prefs-sub input[type=password]','fixture')
  await click('.prefs-sub summary')
  await click('[role=switch]')
  await text('同步失败')
  assert.equal(posts,0)
  fail=false
  await click(review)
  await text('核对账本版本')
  assert.equal(posts,0)
  await click(accept)
  await version(1)
  const first=await head()
  assert.deepEqual(first.data.securities,[])
  assert.deepEqual(first.data.investTxns,[])
  assert(!('sync' in first.data.settings))
  assert.equal((await send(first,first.data,{force:true})).status,400)
  await adjust(12345)
  await sync()
  await version(2)
  const second=await head()
  assert.equal(second.data.transactions.at(-1).is_balance_adjustment,true)
  assert.equal((await send(first,first.data)).status,409)
  assert.equal((await send(second,second.data,{baseRevision:first.revision})).status,409)
  const remote=structuredClone(second.data)
  remote.settings.cashOpening+=100
  remote.liabilities.push({id:'credit_pool',kind:'credit',name:'旧信用账户',balance:0,currency:'CNY'})
  remote.transactions.push({id:'legacy-card',type:'expense',amount:150,currency:'CNY',fund_source:'credit',datetime:'2025-07-10T12:00:00'})
  remote.securities=[{id:'fixture',code:'X',name:'模拟旧持仓',currency:'HKD',market:'hk',secid:'116.X'}]
  const trade={security_id:'fixture',datetime:'2025-06-11T15:00:00',currency:'HKD',price:5.24,fee:0.1}
  remote.investTxns=[
    {...trade,id:'buy',type:'buy',shares:50},
    {...trade,id:'sale',type:'sell',shares:2,matchedLots:[{lotId:'buy',shares:2}]},
    {...trade,id:'div',type:'dividend',shares:48,price:0.12},
  ]
  assert.equal((await send(second,remote)).status,200)
  await click(now)
  await version(3)
  await route('balance','[data-cash]')
  await text('12,445.00')
  await p.evaluate(()=>{location.hash='/liabilities'})
  await click('[data-close-credit]')
  await p.type('[aria-label="停用时实际现金余额"]','15000')
  await click('.debt-page .fixed .btn-primary')
  assert.equal(await p.$('.credit-card'),null)
  const concurrent=await head()
  assert.equal((await send(concurrent,remote)).status,200)
  await text('核对账本版本')
  const changed=await head()
  assert.equal((await send(changed,remote)).status,200)
  await click(accept)
  await p.waitForFunction(()=>document.body.innerText.includes('云端版本 5'))
  assert.equal((await head()).version,5)
  await click(accept)
  await p.waitForFunction(()=>!document.body.innerText.includes('核对账本版本'))
  await sync()
  await version(6)
  const retained=await head()
  assert(retained.data.liabilities.at(-1).creditClosedAt)
  assert.deepEqual(retained.data.transactions.slice(0,-1),remote.transactions)
  assert.equal(retained.data.transactions.at(-1).amount,2555)
  assert.equal(retained.data.transactions.at(-1).is_balance_adjustment,true)
  console.log('PASS credit retirement and one adjustment sync together without altering legacy rows')
  assert.deepEqual(retained.data.securities,remote.securities)
  assert.deepEqual(retained.data.investTxns,remote.investTxns)
  assert.deepEqual(retained.data.settings.hkdRate,remote.settings.hkdRate)
  console.log('PASS clean seed and legacy investment round trip through cloud and local edit')
  await click('.prefs-sub section:nth-of-type(2) button')
  await text('版本 5 ·')
  if(process.env.SHOTS)await p.screenshot({path:join(process.env.SHOTS,'cloud-390.png')})
  await click('.prefs-sub section:nth-of-type(2) button:nth-of-type(2)')
  await click('.prefs-sub .fixed .btn-danger')
  await version(7)
  assert.deepEqual((await head()).data,remote)
  await p.reload()
  await version(7)
  await click(now)
  await p.waitForFunction(()=>document.body.innerText.includes('立即同步'))
  assert.equal((await head()).version,7)
  const beforeOffline=await head()
  await adjust(16000)
  await p.evaluate(()=>window.dispatchEvent(new Event('offline')))
  await p.waitForSelector('#root[hidden]')
  await new Promise(resolve=>setTimeout(resolve,2200))
  assert.equal((await head()).version,7)
  await p.evaluate(()=>window.dispatchEvent(new Event('online')))
  await p.waitForSelector('#root:not([hidden])')
  await sync()
  await version(8)
  assert.equal((await head()).data.transactions.length,beforeOffline.data.transactions.length+1)
  await route('lock','.prefs-sub input[type=password]')
  await p.type('.prefs-sub input[type=password]','1234')
  await p.type('.prefs-sub input:nth-of-type(2)','1234')
  await click('.prefs-sub .btn-primary')
  await text('请输入 PIN 解锁')
  await p.reload()
  await text('请输入 PIN 解锁')
  assert.equal(await p.$('.prefs-sub'),null)
  await p.type('[placeholder=PIN]','1234')
  await p.keyboard.press('Enter')
  await text('已启用 PIN 保护')
  await sync()
  await version(8)
  const file=join(data,'xiaojinku.json')
  const legacy={version:8,updatedAt:new Date().toISOString(),data:remote}
  writeFileSync(file,JSON.stringify(legacy))
  await click(now)
  await text('账本标识或版本异常')
  const adopted=await head()
  assert.equal(adopted.version,8)
  assert.equal((await send(adopted,remote)).status,200)
  const migrated=await head()
  assert.equal(migrated.ledgerId,adopted.ledgerId)
  assert.deepEqual(migrated.data,remote)
  writeFileSync(file,'{')
  assert.equal((await send(migrated,remote)).status,500)
  console.log('PASS offline queue, resume, PIN hydration, wrong ledger stop, legacy adoption and corrupt state refusal')
  assert.deepEqual(errors,[])
  console.log('PASS isolated PHP, old client rejection, failed initial pull, first consent, auto upload, clean download, conflicting edits, stale decision, history restore and reload')
}finally{
  await browser?.close()
  if(server.exitCode===null&&server.kill())await once(server,'exit')
  rmSync(root,{recursive:true,force:true})
}
