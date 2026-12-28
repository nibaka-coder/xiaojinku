// 使用全新的浏览器上下文、回环 PHP 服务和本地模拟网关。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const dir=process.argv[2]||'dist'
for (const f of ['sw.js','session-check.php']) {
  assert.deepEqual(readFileSync(`${dir}/${f}`), readFileSync(`public/${f}`))
}
const server = spawn(process.env.PHP_BIN || 'php', ['-S','127.0.0.1:0','-t',dir], {stdio:['ignore','ignore','pipe']})
try {
  const [line] = await once(server.stderr,'data')
  const origin = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert(origin)
  server.stderr.resume()
  assert.equal((await fetch(origin+'/session-check.php')).status,405)
  assert.equal((await fetch(origin+'/session-check.php',{method:'POST'})).status,400)
  for (const mobile of [false,true]) {
    const browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe'})
    try {
      const page = await browser.newPage()
      if (mobile) await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true})
      page.setDefaultTimeout(8000)
      let state = 'deny'
      let release
      const errors = []
      page.on('pageerror',e=>errors.push(e.message))
      await page.setRequestInterception(true)
      page.on('request',req=>{
        if (!req.url().startsWith(origin+'/')) return req.abort()
        if (req.url()===origin+'/' && state==='deny') return req.respond({status:200,contentType:'text/html',body:'<h1 id="portal">Login</h1>'})
        if (req.url()===origin+'/session-check.php') {
          assert.equal(req.method(),'POST')
          assert.equal(req.headers().accept,'application/json')
          if(state==='hold'){release=()=>req.continue();return}
          if (state==='deny') return req.respond({status:401,contentType:'application/json',body:'{"error":"unauthorized"}'})
          if (state==='down') return req.respond({status:503})
          if (state==='stale') return req.respond({status:200,contentType:'application/json',body:'{"check":"old"}'})
          if (state==='html') return req.respond({status:200,contentType:'text/html',body:'Login'})
        }
        return req.continue()
      })
      const locked = () => page.waitForSelector('#session-lock:not([hidden])')
      const unlocked = () => page.waitForSelector('#root:not([hidden]) nav')
      const event = name => page.evaluate(n=>window.dispatchEvent(new Event(n)),name)
      await page.goto(origin+'/manifest.webmanifest')
      await page.evaluate(async()=>{
        await caches.open('xiaojinku-v2')
        await caches.open('other-cache')
        await new Promise((resolve,reject)=>{
          const r=indexedDB.open('test-only')
          r.onupgradeneeded=()=>r.result.createObjectStore('test').put('intact','marker')
          r.onsuccess=()=>{r.result.close();resolve()}
          r.onerror=reject
        })
      })
      await page.goto(origin+'/index.html')
      await page.waitForSelector('#session-lock a:not([hidden])')
      assert.equal(await page.$eval('#root',e=>e.childElementCount),0)
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
      assert.deepEqual(await page.evaluate(()=>caches.keys()),['other-cache'])
      for (state of ['html','stale','down']) {
        await event('online')
        await page.waitForSelector('#session-lock button:not([hidden])')
        assert(await page.$eval('#root',e=>e.hidden))
      }
      state='ok'
      await event('online')
      await unlocked()
      await event('offline')
      await locked()
      await event('online')
      await unlocked()
      await event('pagehide')
      await locked()
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))
      await unlocked()
      const second = await browser.newPage()
      for(const delay of [1000,30000]){
        await second.bringToFront()
        await locked()
        await page.evaluate(ms=>{
          const real=Date.now
          Date.now=()=>real()+ms
        },delay)
        state='hold'
        const pending=page.waitForRequest(r=>r.url()===origin+'/session-check.php')
        await page.bringToFront()
        await pending
        assert.deepEqual(await page.$eval('#root',e=>[e.hidden,e.inert]),[delay>=30000,true])
        await locked()
        state='ok'
        await release()
        await unlocked()
        assert.equal(await page.$eval('#root',e=>e.inert),false)
      }
      console.log('PASS short read-only preview, slow response cutoff and 30s boundary')
      await second.bringToFront()
      await locked()
      state='deny'
      await page.bringToFront()
      await page.waitForSelector('#portal')
      assert.equal(await page.$eval('h1',e=>e.textContent),'Login')
      state='ok'
      await page.goto(origin+'/index.html')
      await unlocked()
      state='deny'
      await page.waitForSelector('#portal',{timeout:23000})
      assert.equal(await page.$eval('h1',e=>e.textContent),'Login')
      assert.equal(await page.$('#root'),null)
      assert.equal(await page.evaluate(()=>new Promise(resolve=>{
        const db=indexedDB.open('test-only')
        db.onsuccess=()=>{
          const req=db.result.transaction('test').objectStore('test').get('marker')
          req.onsuccess=()=>resolve(req.result)
        }
      })),'intact')
      assert.deepEqual(errors,[])
      console.log('PASS',mobile?'mobile':'desktop','first paint, PHP check, stale/HTML/503, offline, bfcache, tab and foreground logout, SW isolation, IndexedDB')
    } finally { await browser.close() }
  }
} finally {
  if (server.exitCode===null && server.kill()) await once(server,'exit')
}
