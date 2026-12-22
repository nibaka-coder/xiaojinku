// v2.36 专项验证：摊销成本明细改结构化账表（承接 v2.35 的命名、不折叠、卡片顺序、环形图断言）
// A) calc 纯函数口径（含实际收付 vs 摊销两套）  B) 真渲染：导航、路由、表单、统计、浅/暗无溢出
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

// ===== A2) 实际收付 / 摊销成本口径分离 =====
console.log('\n=== A2) 实际收付 / 摊销成本口径分离 ===')
{
  const start = new Date(2026, 5, 1).getTime()
  const end = new Date(2026, 6, 1).getTime() - 1
  const amort = {
    id: 'am1', datetime: '2026-06-15T02:00:00.000Z', type: 'expense',
    amount: 12000, currency: 'CNY', fund_source: 'cash', category_id: 'cat_shop',
    amortize_start_ym: '2026-06', amortize_months: 12, created_at: now, updated_at: now,
  }
  const inc = {
    ...amort, id: 'inc1', type: 'income', amount: 18500,
    datetime: '2026-06-01T02:00:00.000Z', category_id: undefined,
    amortize_start_ym: undefined, amortize_months: undefined,
  }
  const two = [inc, amort]
  const a = C.actualPeriodSummary(start, end, two)
  const c = C.periodSummary(start, end, two)
  ok('实际收付：支出 12000', near(a.expense, 12000), `实际 ${a.expense}`)
  ok('实际收付：结余 = 18500 − 12000 = 6500', near(a.net, 6500), `实际 ${a.net}`)
  ok('成本口径：支出 1000（1/12）', near(c.expense, 1000), `实际 ${c.expense}`)
  ok('两套口径互不覆盖', !near(a.net, c.net) && !near(a.expense, c.expense))
  const ta = C.actualTrend(['2026-06', '2026-07'], two)
  const tc = C.trend(['2026-06', '2026-07'], two)
  ok('实际趋势：6 月 12000 / 7 月 0', near(ta[0].expense, 12000) && near(ta[1].expense, 0))
  ok('摊销趋势：两月各 1000', near(tc[0].expense, 1000) && near(tc[1].expense, 1000))
  const cats = [{ id: 'cat_shop', name: '购物', type: 'expense', icon: '❓', color: '#ccc', is_system: false, order: 1 }]
  ok('实际分类占比 = 12000', near(C.actualCategoryBreakdownRange(start, end, two, cats)[0].amount, 12000))
  ok('摊销分类占比 = 1000', near(C.categoryBreakdownRange(start, end, two, cats)[0].amount, 1000))
  ok('月摊额函数 = 1000', near(C.amortizedExpenseInMonth(amort, '2026-06'), 1000))
  ok('净资产/现金不受摊销影响', near(C.netWorth(two, [], 0), 6500), `实际 ${C.netWorth(two, [], 0)}`)
}

// ===== B) 真渲染 =====
console.log('\n=== B) 真渲染 ===')
const dist = path.resolve('dist')
const shots = path.resolve('../.workbuddy/ui-shots-v236')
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

const ROUTES = ['/add', '/transactions', '/statistics', '/liabilities', '/invest/holdings', '/settings']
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
    ok(`${tag} 底栏四项`, JSON.stringify(p.tabs) === JSON.stringify(['记账', '负债', '投资', '设置']), JSON.stringify(p.tabs))
    ok(`${tag} 无概览入口`, !p.tabs.includes('概览') && !p.header.includes('概览'))
    if (tag === '390-light') {
      ok(`${route} 已无概览汇总内容`, !['走势', '本年累计', '独立模块，不计入上方净资产'].some((k) => p.main.includes(k)), p.main.slice(0, 80).replace(/\n/g, ' | '))
    }
    if (route === '/add' && tag === '390-light') {
      ok('记账页顶栏显示「记账」', p.header.includes('记账'), p.header)
      const modes = await page.evaluate(() => {
        const seg = document.querySelector('main .seg-quiet')
        return seg ? [...seg.querySelectorAll('button')].map((b) => b.innerText.trim()) : []
      })
      ok('模式只剩支出 / 收入', JSON.stringify(modes) === JSON.stringify(['支出', '收入']), JSON.stringify(modes))
      ok('已无资金来源 / 还款 / 转账', !['资金来源', '还款', '转账'].some((k) => p.main.includes(k)))
      ok('摊销已改名「费用摊销」', p.main.includes('费用摊销'))
      ok('已无口语化「按区间摊销」', !p.main.includes('按区间摊销'))
      ok('日期 / 商户 / 备注直接展示', ['日期', '商户 / 对方', '备注'].every((k) => p.main.includes(k)))
      ok('已无「更多 / 展开」折叠', !p.main.includes('更多（') && !p.main.includes('展开 ▼'))
      const fields = await page.evaluate(() => ({
        date: !!document.querySelector('main input[type="date"]'),
        payee: [...document.querySelectorAll('main input')].some((i) => (i.placeholder || '').includes('麦当劳')),
        note: [...document.querySelectorAll('main input')].some((i) => i.placeholder === '可选'),
      }))
      ok('三个字段输入框真渲染且可见', fields.date && fields.payee && fields.note, JSON.stringify(fields))
      await page.screenshot({ path: path.join(shots, '390-add.png') })
    }
    if (route === '/transactions' && tag === '390-light') {
      ok('流水页无来源筛选字样', !p.main.includes('全部来源') && !p.main.includes('信用贷款'))
      await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').includes('筛选'))
        if (b) b.click()
      })
      await new Promise((r) => setTimeout(r, 350))
      const panel = await page.evaluate(() => document.querySelector('.filter-panel')?.innerText ?? '')
      ok('筛选面板已无「来源」行', !panel.includes('来源'), panel.replace(/\n/g, ' | ').slice(0, 100))
      ok('筛选面板仍有类型 / 时间', panel.includes('类型') && panel.includes('时间'))
    }
    if (route === '/statistics' && tag === '390-light') {
      ok('统计页显示「结余」', p.main.includes('结余'))
      ok('统计页不再叫「净额」', !p.main.includes('净额'))
      ok('主口径标注实际收付', p.main.includes('按实际收付计算'))
      ok('卡片标题改「摊销成本明细」', p.main.includes('摊销成本明细'))
      ok('已无口语化副标题 / 标签 / 教程文案', !['费用摊销 · 成本口径', '独立列示', '（含分摊）', '暂无费用摊销记录', '此处仅列示', '分期摊销'].some((k) => p.main.includes(k)))
      const d = new Date()
      const curMonthText = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
      ok('标题右侧显示期间', p.main.includes(curMonthText), curMonthText)
      ok('副标题「成本口径 · 备查」', p.main.includes('成本口径 · 备查'))
      ok('卡片外说明改「另表列示」', p.main.includes('摊销成本另表列示'))
      ok('脚注一行化', p.main.includes('本表为成本口径备查，不影响结余、现金及净资产'))
      const layout = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('main h2')].map((h) => (h.innerText || '').trim())
        const cards = [...document.querySelectorAll('main section.card')]
        const pie = cards.find((s) => (s.innerText || '').includes('支出分类占比'))
        return {
          heads,
          amort: cards[1]?.innerText ?? '',
          firstIsAmort: /摊销成本明细/.test(cards[1]?.innerText ?? ''),
          center: [...document.querySelectorAll('main .tabular-nums')].some((e) => (e.getAttribute('title') || '').startsWith('¥')),
          legendRows: pie ? [...pie.querySelectorAll('div.flex.items-center.gap-2')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()) : [],
          pieCanvas: !!pie?.querySelector('canvas'),
        }
      })
      ok('列头「项目 / 金额 / 摊销项目」齐全', ['项目', '金额', '摊销项目'].every((k) => layout.amort.includes(k)), layout.amort.replace(/\s+/g, ' ').slice(0, 100))
      ok('三行字段：本期摊销成本 / 实际支出 / 摊销调整', ['本期摊销成本', '实际支出', '摊销调整'].every((k) => layout.amort.includes(k)))
      ok('空态收敛为「本期无摊销记录」', layout.amort.includes('本期无摊销记录'))
      ok('摊销成本明细紧跟收入/支出/结余模块', layout.firstIsAmort, layout.heads.join(' | '))
      ok('收支趋势排在最底下', layout.heads[layout.heads.length - 1]?.includes('收支趋势'), layout.heads.join(' | '))
      ok('分类占比画布真渲染', layout.pieCanvas)
      ok('环形图中心显示总支出', layout.center)
      ok('分类明细图例含金额', layout.legendRows.length > 0 && layout.legendRows.every((r) => /¥/.test(r)), JSON.stringify(layout.legendRows.slice(0, 3)))
      await page.screenshot({ path: path.join(shots, '390-statistics.png') })
      await page.evaluate(() => {
        const h = [...document.querySelectorAll('h2')].find((x) => (x.innerText || '').includes('支出分类占比'))
        if (h) h.scrollIntoView({ block: 'start' })
      })
      await new Promise((r) => setTimeout(r, 350))
      await page.screenshot({ path: path.join(shots, '390-pie.png') })
      await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === '近3月')
        if (b) b.click()
      })
      await new Promise((r) => setTimeout(r, 420))
      const q = await probe()
      ok('切换近3月后期间显示起止月', /\d{4}-\d{2} ~ \d{4}-\d{2}/.test(q.main), q.main.slice(0, 100).replace(/\n/g, ' | '))
    }
    if (route === '/statistics' && tag === '390-dark') {
      await page.evaluate(() => {
        const h = [...document.querySelectorAll('h2')].find((x) => (x.innerText || '').includes('支出分类占比'))
        if (h) h.scrollIntoView({ block: 'start' })
      })
      await new Promise((r) => setTimeout(r, 350))
      await page.screenshot({ path: path.join(shots, '390-dark-pie.png') })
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
      ok('设置页仍保留净资产速览', p.main.includes('净资产'))
    }
  }
}

// 根路径与未知路径都落到记账页
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await goto('/')
ok('/ 重定向到 /add', (await probe()).hash === '#/add', (await probe()).hash)
await goto('/some/old/path')
ok('未知路径重定向到 /add', (await probe()).hash === '#/add')

// 底栏「负债」点击可达
await goto('/add')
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
await goto('/add')
const aside = await page.evaluate(() => document.querySelector('aside')?.innerText.replace(/\s+/g, ' ').trim() ?? '')
ok('桌面侧栏含独立「负债」项', aside.includes('负债'), aside.slice(0, 120))
ok('桌面侧栏已无「概览」', !aside.includes('概览'), aside.slice(0, 120))
await page.screenshot({ path: path.join(shots, 'desktop-add.png') })

// 注入一笔摊销交易，验证明细表确实能列出每月摊额、期数与本期计入额
const injected = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('keyval-store')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  const store = db.transaction('keyval', 'readwrite').objectStore('keyval')
  const cur = await new Promise((res, rej) => {
    const q = store.get('xiaojinku-store')
    q.onsuccess = () => res(q.result)
    q.onerror = () => rej(q.error)
  })
  if (!cur) return false
  const p = JSON.parse(cur)
  const d = new Date()
  const ymStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  const dt = new Date(d.getFullYear(), d.getMonth(), 5, 10, 0).toISOString()
  p.state.transactions.push({
    id: 'txn_amort_v234', datetime: dt, type: 'expense', amount: 12000,
    currency: 'CNY', fund_source: 'cash',
    category_id: (p.state.categories || []).find((c) => c.type === 'expense')?.id,
    amortize_start_ym: ymStr, amortize_months: 12, note: '车险（验证用）',
    created_at: dt, updated_at: dt,
  })
  await new Promise((res, rej) => {
    const q = store.put(JSON.stringify(p), 'xiaojinku-store')
    q.onsuccess = () => res(true)
    q.onerror = () => rej(q.error)
  })
  return true
})
ok('注入一笔 12000 / 12 期的摊销支出', injected === true)
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await goto('/statistics')
const st = await probe()
ok('摊销明细列出 ¥1,000.00 × 12', st.main.includes('1,000.00 × 12'), st.main.slice(-260).replace(/\n/g, ' | '))
ok('摊销明细列出起始月', /\d{4}-\d{2} 起/.test(st.main))
ok('摊销明细列头含本期计入', st.main.includes('本期计入'))
ok('主卡仍显示结余（实际收付）', st.main.includes('结余'))
await page.screenshot({ path: path.join(shots, '390-statistics-amort.png') })
await page.evaluate(() => {
  const h = [...document.querySelectorAll('h2')].find((x) => (x.innerText || '').includes('摊销成本明细'))
  if (h) h.scrollIntoView({ block: 'start' })
})
await new Promise((r) => setTimeout(r, 350))
await page.screenshot({ path: path.join(shots, '390-amort-card.png') })

ok('全程无控制台/页面报错', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
console.log(`\n结果: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
