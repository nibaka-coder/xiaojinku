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
    if(r.url().split('#')[0]==='http://localhost/')return r.respond({contentType:'text/html',body:html})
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
    for(const [i,name] of ['居家','医疗','学习','旅行','通讯'].entries()){
      categories.push({...categories[1],name,id:`extra${i}`,order:i+6,icon:['home','box','book','car','card'][i]})
    }
    categories[1].icon='car'
    categories[2].icon='bowl'
    categories[3].name='通勤'
    categories[3].icon='bus'
    categories[4].icon='game'
    categories[5].icon='bag'
    const transactions=rows.map(([type,amount,payee],i)=>({
      id:String(i),datetime:`${month}-${i<2?'01':i===3?'02':'03'}T12:0${i}:00`,type,amount,payee,
      ...(i===4?{amortize_start_ym:month,amortize_months:12}:{}),
      currency:'CNY',fund_source:i===2?'credit':'cash',category_id:String(i),is_investment_transfer:i===3
    }))
    const liabilities=[{id:'loan',name:'模拟贷款',kind:'loan',balance:3000,monthly_payment:300,currency:'CNY',created_at:`${month}-01T00:00:00`}]
    tx.objectStore('keyval').put(JSON.stringify({version:6,state:{transactions,liabilities,categories}}),'xiaojinku-store')
    await new Promise(resolve=>tx.oncomplete=resolve)
  })
  await page.reload()
  await page.waitForSelector('.vault-row')
  for(const width of [320,390,768,1440]){
    await page.setViewport({width,height:width<768?844:960})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const text=await page.$eval('.vault-home',e=>e.innerText)
    assert.match(text,/317,650\.00/)
    assert.match(text,/18,125\.00/)
    if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/${width}.png`})
    await page.click('[aria-label="隐藏首页金额"]')
    assert(!await page.$eval('.vault-home',e=>e.innerText.includes('650.00')))
    await page.click('[aria-label="隐藏首页金额"]')
    for(const path of ['/transactions','/add','/statistics','/liabilities','/settings','/']){
      await page.click(`.vault-bar ${path==='/settings'?'':'nav '}a[href="#${path}"]`)
      await page.waitForFunction(p=>location.hash==='#'+p&&!!document.querySelector('main>*'),{timeout:2500},path)
        .catch(async e=>{console.error(path,page.url(),errors);throw e})
      if(path==='/transactions'){
        await page.waitForSelector('.ledger-row')
        assert.equal(await page.$$eval('.ledger-day',els=>els.length),3)
        assert.match(await page.$eval('.ledger-totals',e=>e.innerText),/支出\s*¥375\.00/)
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/ledger-${width}.png`})
        await page.click('.ledger-search button')
        await page.select('.ledger-filters select','2')
        assert.equal(await page.$$eval('.ledger-row',els=>els.length),1)
        await page.click('.ledger-filters .btn-primary')
        await page.click('.ledger-tag')
        await page.type('.ledger-search input','会员')
        assert.match(await page.$eval('.ledger-row',e=>e.innerText),/摊销12期/)
        await page.keyboard.press('Escape')
        await page.select('.ledger-period select','custom')
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        await page.select('.ledger-period select','month')
      }
      if(path==='/add'){
        await page.waitForSelector('.entry-sheet',{visible:true,timeout:2000})
        assert(await page.$eval('.entry-sheet',e=>e.scrollWidth<=e.clientWidth))
        assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'金额')
        await page.keyboard.type('128.00')
        await page.click('.entry-cats button:nth-child(2)')
        assert.equal(await page.$eval('.entry-save button',b=>b.disabled),false)
        if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/entry-${width}.png`})
        if(width===390){
          await page.setViewport({width,height:370})
          await page.waitForFunction(()=>document.querySelector('.entry-save button').getBoundingClientRect().bottom<=370,{timeout:2000})
          await page.evaluate(()=>window.dispatchEvent(new Event('offline')))
          assert(await page.$eval('.entry-sheet',e=>!e.getClientRects().length))
          await page.evaluate(()=>window.dispatchEvent(new Event('online')))
          await page.waitForSelector('.entry-sheet',{visible:true,timeout:2500})
          assert.equal(await page.$eval('.entry-amount input',i=>i.value),'128.00')
          await page.setViewport({width,height:844})
          await page.waitForFunction(()=>document.querySelector('.entry-shade').clientHeight===844,{timeout:2000})
        }
        await page.click('.entry-cats [aria-expanded=false]')
        assert.equal(await page.$$eval('.entry-cats [aria-pressed]',a=>a.length),10)
        await page.click('.entry-close')
        await page.keyboard.press('Escape')
        assert.equal(await page.$eval('.entry-amount input',i=>i.value),'128.00')
        await page.click('.entry-close')
        await page.click('.entry-sheet .btn-ghost')
        await page.waitForFunction(()=>location.hash==='#/transactions'&&!document.querySelector('.entry-sheet'),{timeout:2500})
      }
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
  const openEntry=async()=>{
    await page.click('.vault-bar nav a[href="#/add"]')
    await page.waitForSelector('.entry-sheet',{timeout:2500})
  }
  const save=async()=>{
    await page.click('.entry-save button:enabled')
    await page.waitForSelector('.entry-sheet',{hidden:true,timeout:2500})
  }
  await page.setViewport({width:390,height:844})
  await page.click('.vault-bar nav a[href="#/statistics"]')
  await page.select('.vault-stats select','6m')
  await page.click('.stats-controls .seg button:last-child')
  await page.evaluate(()=>window.scrollTo(0,180))
  const scroll=await page.evaluate(()=>scrollY)
  await openEntry()
  await page.keyboard.type('123.456')
  await page.click('.entry-cats button:first-child')
  assert(await page.$eval('.entry-save button',b=>b.disabled))
  await page.focus('.entry-amount input')
  await page.keyboard.press('Backspace')
  await page.click('.entry-options summary')
  await page.click('.entry-options button[aria-pressed]')
  await save()
  assert.equal(await page.$eval('.vault-stats select',s=>s.value),'6m')
  assert(await page.$('.stats-detail'))
  assert.equal(await page.evaluate(()=>scrollY),scroll)
  await openEntry()
  await page.click('.entry-sheet .seg-quiet button:nth-child(2)')
  await page.type('.entry-amount input','99.90')
  await page.click('.entry-cats button:first-child')
  await save()
  await openEntry()
  await page.click('.entry-sheet .seg-quiet button:last-child')
  assert.equal(await page.$eval('.entry-amount input',i=>i.value),'300')
  await save()
  assert.equal(await page.evaluate(()=>location.hash),'#/statistics')
  await page.reload()
  await page.waitForSelector('.vault-stats',{timeout:3000}).catch(async e=>{
    console.error(page.url(),errors,await page.evaluate(()=>document.body.innerText.slice(0,120)))
    throw e
  })
  const saved=await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('keyval-store');r.onsuccess=()=>resolve(r.result)})
    const r=db.transaction('keyval').objectStore('keyval').get('xiaojinku-store')
    return new Promise(resolve=>{r.onsuccess=()=>resolve(JSON.parse(r.result).state.transactions)})
  })
  assert.equal(saved.length,9)
  assert.deepEqual(saved.slice(-3).map(t=>t.amount),[123.45,99.9,300])
  assert.equal(saved[6].amortize_months,12)
  assert.equal(saved[7].type,'income')
  assert.equal(saved[8].is_repayment,true)
  assert.equal(saved[8].liability_id,'loan')
  await page.click('.vault-bar nav a[href="#/transactions"]')
  await page.waitForSelector('.ledger-row')
  assert.match(await page.$eval('.ledger-totals',e=>e.innerText),/支出\s*¥498\.45/)
  assert.match(await page.$eval('.ledger-totals',e=>e.innerText),/还款\s*¥300\.00/)
  for(const term of ['餐饮','投资划转','模拟贷款']){
    await page.evaluate(()=>window.scrollTo(0,0))
    await page.$eval('.ledger-search input',e=>{e.focus();e.select()})
    await page.keyboard.press('Backspace')
    await page.keyboard.type(term)
    await page.waitForSelector('.ledger-row',{timeout:2000}).catch(async e=>{
      console.log(term,await page.$eval('.ledger-search input',el=>el.value),await page.$eval('.ledger',el=>el.innerText))
      throw e
    })
    assert.equal(await page.$$eval('.ledger-row',a=>a.length),1)
    await page.click('.ledger-row')
    await page.click('.ledger-info button')
    await page.type('.ledger-info input[placeholder="可选"]','模拟备注')
    await page.$eval('.ledger-info .btn-primary',e=>e.scrollIntoView({block:'center'}))
    await page.click('.ledger-info .btn-primary')
    await page.waitForSelector('.ledger-info',{hidden:true,timeout:2000})
    assert.equal(await page.$eval('.ledger-search input',e=>e.value),term)
    assert.match(await page.$eval('.ledger-row',e=>e.innerText),/模拟备注/)
  }
  await page.click('.ledger-row')
  await page.click('.ledger-info button:last-child')
  await page.click('.ledger .btn-ghost')
  assert(await page.$('.ledger-row'))
  await page.reload()
  await page.waitForSelector('.ledger-row',{timeout:3000})
  const after=await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('keyval-store');r.onsuccess=()=>resolve(r.result)})
    const r=db.transaction('keyval').objectStore('keyval').get('xiaojinku-store')
    return new Promise(resolve=>{r.onsuccess=()=>resolve(JSON.parse(r.result).state.transactions)})
  })
  assert.equal(after.length,saved.length)
  for(const i of [2,3,8]){
    assert.equal(after[i].note,'模拟备注')
    assert.deepEqual(after[i],{...saved[i],note:'模拟备注',updated_at:after[i].updated_at})
  }
  console.log('PASS ledger grouping, filters, payment isolation, edit fidelity, cancellation and reload')
  await page.goto('http://localhost/#/add?edit=0')
  await page.waitForSelector('main input[inputmode=decimal]',{timeout:2500})
  assert.equal(await page.$('.entry-sheet'),null)
  console.log('PASS quick entry, discard, amount validation, repayment, persistence, return state and edit route')
  assert.deepEqual(errors,[])
} finally {await browser.close()}
