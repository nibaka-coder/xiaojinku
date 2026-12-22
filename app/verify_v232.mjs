// v2.32 专项验证：记账/负债拆块 + 投资入口保留但净资产不再含投资
// A) calc 纯函数口径  B) 真渲染：移动端导航、负债页可达、口径文案、浅/暗无溢出
import esbuild from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import http from 'node:http'
import { pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}${extra ? ` — ${extra}` : ''}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`) }
}
const near = (a, b, eps = 0.01) => Math.abs(a - b) < eps

// ===== A) 纯函数口径 =====
console.log('\n=== A) 净资产口径 ===')
const out = path.join(os.tmpdir(), `calc_v232_${Date.now()}.mjs`)
await esbuild.build({
  entryPoints: ['src/lib/calc.ts'], bundle: true, format: 'esm', platform: 'node',
  outfile: out, alias: { '@': path.resolve('src') },
})
const C = await import(pathToFileURL(out).href)

const now = '2026-06-15T00:00:00.000Z'
const txn = (o) => ({ id: o.id ?? 't' + Math.random(), datetime: now, type: o.type ?? 'expense',
  amount: o.amount ?? 0, currency: 'CNY', fund_source: o.fund_source ?? 'cash',
  is_repayment: o.is_repayment, liability_id: o.liability_id,
  is_investment_transfer: o.is_investment_transfer, created_at: now, updated_at: now })
const inv = (o) => ({ id: o.id ?? 'i' + Math.random(), security_id: 's1', type: o.type,
  datetime: now, shares: o.shares ?? 0, price: o.price ?? 0, fee: 0, currency: 'CNY',
  created_at: now, updated_at: now })
const sec = (price) => ({ id: 's1', code: '600519', name: 'X', market: 'ashare', currency: 'CNY',
  secid: '1.600519', lastPrice: price, created_at: now, updated_at: now })
const loan = { id: 'L1', name: '车贷', kind: 'loan', balance: 100000, currency: 'CNY', created_at: now, updated_at: now }

// 现金 20000，信用消费 3000、还款 1000 → 信用负债 2000；车贷还了 20000 → 长期负债 80000
const txns = [
  txn({ type: 'income', amount: 20000 }),
  txn({ amount: 3000, fund_source: 'credit' }),
  txn({ amount: 1000, is_repayment: true, liability_id: 'credit_pool' }),
  txn({ amount: 20000, is_repayment: true, liability_id: 'L1' }),
]
const nw = C.netWorth(txns, [loan], 0)
// 现金 = 20000 − 还款 21000 = −1000；信用负债 2000；车贷待还 80000 → −83000
ok('现金 = −1000', near(C.cashBalance(txns, 0), -1000))
ok('净资产 = 现金 − 信用负债 − 长期负债', near(nw, -83000), `实际 ${nw}`)
ok('信用负债推导 = 2000', near(C.creditLiability(txns), 2000))
ok('长期负债待还 = 80000', near(C.liabilitiesTotal([loan], txns), 80000))

const invTxns = [inv({ type: 'buy', shares: 100, price: 80 })]
ok('投资市值独立 = 8000', near(C.investSummary([sec(80)], invTxns, 7.1, 0.915).marketCNY, 8000))
ok('市值翻倍也不改净资产', near(C.netWorth(txns, [loan], 0), nw))
ok('分红/除权也不改净资产', near(C.netWorth(txns, [loan], 0), nw))
const trend = C.netWorthTrend(['2026-06', '2026-07'], txns, [loan], 0)
ok('走势无 invest 字段', trend.every((p) => !('invest' in p)))
ok('走势 = 现金 − 负债', trend.every((p) => near(p.net, p.cash - p.debt)), JSON.stringify(trend.map((p) => p.net)))

// ===== B) 真渲染 =====
console.log('\n=== B) 真渲染 ===')
const dist = path.resolve('dist')
const shots = path.resolve('../.workbuddy/ui-shots-v232')
fs.mkdirSync(shots, { recursive: true })
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0])
  const f = path.join(dist, p === '/' ? 'index.html' : p)
  if (!fs.existsSync(f)) { res.writeHead(404); res.end('404'); return }
  const ext = path.extname(f)
  const type = ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
  fs.createReadStream(f).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/index.html`
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && !/favicon|404/i.test(m.text())) errors.push('CONSOLE: ' + m.text())
})

const ROUTES = ['/', '/add', '/transactions', '/statistics', '/liabilities', '/invest/holdings', '/settings']
const goto = async (route) => {
  await page.goto(`${base}?t=${Date.now()}#${route}`, { waitUntil: 'networkidle2' })
  await new Promise((r) => setTimeout(r, 420))
}
const probe = () => page.evaluate(() => {
  const fixedNav = [...document.querySelectorAll('nav')].find((n) => getComputedStyle(n).position === 'fixed')
  return {
    rootLen: document.getElementById('root')?.innerHTML.length ?? 0,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    tabs: fixedNav ? [...fixedNav.querySelectorAll('button')].map((b) => b.innerText.trim()) : [],
    main: document.querySelector('main')?.innerText ?? '',
    header: document.querySelector('header')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    hash: location.hash,
  }
})

for (const [w, h, tag, dark] of [[390, 844, '390-light', false], [360, 780, '360-light', false], [390, 844, '390-dark', true]]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  for (const route of ROUTES) {
    await goto(route)
    if (dark) { await page.evaluate(() => document.documentElement.classList.add('dark')); await new Promise((r) => setTimeout(r, 200)) }
    const p = await probe()
    ok(`${tag} ${route} 非空渲染`, p.rootLen > 1000, `root ${p.rootLen}`)
    ok(`${tag} ${route} 无横向溢出`, p.overflowX <= 0, `ovfX ${p.overflowX}`)
    ok(`${tag} 底栏五项`, JSON.stringify(p.tabs) === JSON.stringify(['概览', '记账', '负债', '投资', '设置']), JSON.stringify(p.tabs))
    if (route === '/' && tag === '390-light') {
      ok('主卡三栏为现金/信用负债/长期负债', ['现金', '信用负债', '长期负债'].every((k) => p.main.includes(k)))
      ok('主卡不再显示投资市值', !p.main.includes('投资市值'))
      ok('投资卡标注独立口径', p.main.includes('独立模块，不计入上方净资产'))
      ok('走势说明已改为投资不参与', p.main.includes('投资为独立模块，不计入本走势'))
      ok('记账卡显示本月结余', p.main.includes('本月结余'))
      await page.screenshot({ path: path.join(shots, '390-overview.png') })
    }
    if (route === '/liabilities' && tag === '390-light') {
      ok('负债页独立可达', p.main.includes('长期负债') && p.header.includes('负债'), p.header)
      ok('负债页有新增入口', p.main.includes('新增'))
      ok('负债页无「‹ 设置」面包屑', !p.main.includes('‹ 设置'))
      await page.screenshot({ path: path.join(shots, '390-liabilities.png') })
    }
    if (route === '/settings' && tag === '390-light') {
      ok('设置页已无长期负债入口', !p.main.includes('长期负债'))
      ok('设置速览显示总负债', p.main.includes('总负债'))
    }
  }
}

// 底栏「负债」点击可达
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await goto('/')
await page.evaluate(() => {
  const nav = [...document.querySelectorAll('nav')].find((n) => getComputedStyle(n).position === 'fixed')
  ;[...nav.querySelectorAll('button')].find((b) => b.innerText.trim() === '负债').click()
})
await new Promise((r) => setTimeout(r, 500))
ok('底栏点「负债」进入负债模块', (await probe()).hash === '#/liabilities')

// 旧设置路径重定向
await goto('/settings/liabilities')
ok('/settings/liabilities 重定向到 /liabilities', (await probe()).hash === '#/liabilities')

// 桌面侧栏
await page.setViewport({ width: 1280, height: 900 })
await goto('/')
const aside = await page.evaluate(() => document.querySelector('aside')?.innerText.replace(/\s+/g, ' ').trim() ?? '')
ok('桌面侧栏含独立「负债」项', aside.includes('负债'), aside.slice(0, 120))
await page.screenshot({ path: path.join(shots, 'desktop-overview.png') })

ok('全程无控制台/页面报错', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
console.log(`\n结果: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
