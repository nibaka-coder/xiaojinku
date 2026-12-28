import { useEffect, useId, useMemo, useState } from 'react'
import { Glyph } from '@/components/Icon'
import type { EChartsOption } from 'echarts'
import { useStore } from '@/store/useStore'
import {
  actualPeriodSummary,
  actualCategoryBreakdownRange,
  actualTrend,
  periodSummary,
  topExpenses,
  isAmortized,
  amortizedExpenseInMonth,
} from '@/lib/calc'
import { lastNMonths, ym, monthRange, monthsBetween, fmtDate } from '@/lib/date'
import { fmtMoney } from '@/lib/money'
import EChart from '@/components/EChart'

const INCOME = '#059669'
const EXPENSE = '#efa85f'

type RangeKey = 'month' | '3m' | '6m' | '1y' | 'custom'

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'month', label: '本月' },
  { key: '3m', label: '近3月' },
  { key: '6m', label: '近6月' },
  { key: '1y', label: '近1年' },
  { key: 'custom', label: '自定义' },
]

// 图表为 canvas 绘制，颜色需随 <html class="dark"> 切换重新给出
function useDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const ro = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')))
    ro.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => ro.disconnect()
  }, [])
  return dark
}

function DetailTitle({title,help,id}:{title:string;help:string;id?:string}) {
  const [open,setOpen]=useState(false)
  const hint=useId()
  return <>
    <h2 id={id} className="stats-heading">
      {title}
      <button type="button" aria-label={`${title}说明`} aria-controls={hint} aria-expanded={open}
        onClick={()=>setOpen(!open)} onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
        <span aria-hidden="true">?</span>
      </button>
    </h2>
    <p className="stats-hint" id={hint} hidden={!open}>{help}</p>
  </>
}

export default function Statistics() {
  const transactions = useStore((s) => s.transactions)
  const categories = useStore((s) => s.categories)

  const curYm = ym(new Date())
  const [range, setRange] = useState<RangeKey>('month')
  const [details, setDetails] = useState(false)
  const [allRanks,setAllRanks]=useState(false)
  function openDetail(id:string) {
    setDetails(true)
    requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:'start'}))
  }
  const [customStart, setCustomStart] = useState(curYm)
  const [customEnd, setCustomEnd] = useState(curYm)

  const { months, rangeStart, rangeEnd } = useMemo(() => {
    let m: string[]
    if (range === 'month') m = [curYm]
    else if (range === '3m') m = lastNMonths(3)
    else if (range === '6m') m = lastNMonths(6)
    else if (range === '1y') m = lastNMonths(12)
    else m = monthsBetween(customStart, customEnd)
    if (m.length === 0) m = [customStart]
    const { start } = monthRange(m[0])
    const { end } = monthRange(m[m.length - 1])
    return { months: m, rangeStart: start, rangeEnd: end }
  }, [range, customStart, customEnd, curYm])

  const trendMonths = useMemo(()=>months.length===1
    ? lastNMonths(6,new Date(monthRange(months[0]).start)) : months,[months])
  const crossYear = trendMonths[0].slice(0,4)!==trendMonths[trendMonths.length-1].slice(0,4)
  const labelOf = (ymStr: string) =>
    crossYear ? ymStr.replace('-', '/') : `${Number(ymStr.split('-')[1])}月`

  // 主口径：实际收付。收入 / 支出 / 结余、趋势、分类占比均按这笔钱实际发生的当期计算
  const actual = useMemo(
    () => actualPeriodSummary(rangeStart, rangeEnd, transactions),
    [rangeStart, rangeEnd, transactions]
  )
  const slices = useMemo(
    () => actualCategoryBreakdownRange(rangeStart, rangeEnd, transactions, categories),
    [rangeStart, rangeEnd, transactions, categories]
  )
  const trendData = useMemo(() => actualTrend(trendMonths, transactions), [trendMonths, transactions])
  const topList = useMemo(
    () => topExpenses(rangeStart, rangeEnd, transactions, 10),
    [rangeStart, rangeEnd, transactions]
  )

  // 现金口径对账：长期负债还款为筹资性流出，单独汇总，不进收入/支出/收支结余
  const loanRepayment = useMemo(() => {
    let sum = 0
    for (const t of transactions) {
      if (!t.is_repayment || !t.liability_id || t.liability_id === 'credit_pool') continue
      const ts = new Date(t.datetime).getTime()
      if (ts >= rangeStart && ts <= rangeEnd) sum += t.amount
    }
    return sum
  }, [transactions, rangeStart, rangeEnd])

  // 成本口径（单独展示）：支出按摊销分摊后的金额
  const costExpense = useMemo(
    () => periodSummary(rangeStart, rangeEnd, transactions).expense,
    [rangeStart, rangeEnd, transactions]
  )
  const amortItems = useMemo(
    () =>
      transactions
        .filter((t) => t.type === 'expense' && !t.is_repayment && !t.is_investment_transfer && !t.is_balance_adjustment && isAmortized(t))
        .map((t) => ({
          t,
          perMonth: t.amount / (t.amortize_months || 1),
          inRange: months.reduce((s, m) => s + amortizedExpenseInMonth(t, m), 0),
        }))
        .filter((x) => x.inRange > 0),
    [transactions, months]
  )

  const periodLabel = range === 'month' ? '本月' : range === 'custom' ? '区间' : `近${months.length}月`
  const periodDisplay = useMemo(
    () =>
      range === 'month'
        ? `${months[0].slice(0, 4)} 年 ${Number(months[0].slice(5))} 月`
        : `${months[0]} ~ ${months[months.length - 1]}`,
    [range, months]
  )

  const trendOption = useMemo<EChartsOption>(
    () => ({
      color: [INCOME, EXPENSE],
      tooltip: { trigger: 'axis', confine:true, valueFormatter:v=>fmtMoney(Number(v),'CNY') },
      legend: { data: ['收入', '支出'], top: 0, right:0, icon:'circle',itemWidth:9,textStyle: { color: '#828998' } },
      grid: { left: 0, right: 4, top: 35, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        data: trendData.map((t) => labelOf(t.ym)),
        axisLine: { lineStyle: { color: '#cfccd6' } },
        axisLabel: { color: '#7c7884' },
      },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: (v: number) => Math.abs(v)>=10000?`${v/10000}万`:String(v), color: '#828998' },
        splitLine: { lineStyle: { color: 'rgba(46,44,51,0.06)' } },
      },
      series: [
        { name: '收入', type: 'bar', barMaxWidth:18, itemStyle:{borderRadius:[4,4,0,0]}, data: trendData.map(t=>t.income) },
        { name: '支出', type: 'bar', barMaxWidth:18, itemStyle:{borderRadius:[4,4,0,0]}, data: trendData.map(t=>t.expense) },
      ],
    }),
    [trendData, crossYear]
  )

  const dark = useDark()
  const distribution=useMemo(()=>{
    const groups=slices.length<=4?slices.map(s=>({name:s.category.name,amount:s.amount})):
      [...slices.slice(0,3).map(s=>({name:s.category.name,amount:s.amount})),
        {name:'其余分类',amount:slices.slice(3).reduce((sum,s)=>sum+s.amount,0)}]
    return groups.map((g,i)=>({...g,color:[INCOME,'#76cbb3',EXPENSE,'#a4b6db'][i]}))
  },[slices])
  const pieOption = useMemo<EChartsOption>(() => {
    const cardBg = dark ? '#27262c' : '#ffffff'
    const data = distribution.map((s) => ({
      name: s.name,
      value: Number(s.amount.toFixed(2)),
      itemStyle: { color: s.color, borderColor: cardBg, borderWidth: 2 },
    }))
    return {
      tooltip: { trigger: 'item', renderMode:'richText', confine:true, formatter: '{b}\n¥{c} ({d}%)' },
      series: [
        {
          type: 'pie',
          radius: ['68%', '93%'],
          center: ['50%', '50%'],
          label: {show:false},
          labelLine: { show: false },
          labelLayout: { hideOverlap: true },
          data,
        },
      ],
    }
  }, [distribution, dark])

  return (
    <div className="vault-stats space-y-4">
      <div className="stats-controls flex justify-between items-center gap-2">
        <select aria-label="统计周期" className="bg-transparent font-semibold text-sm" value={range} onChange={e=>setRange(e.target.value as RangeKey)}>
          {RANGES.map(r=><option key={r.key} value={r.key}>{r.key==='month'?periodDisplay:r.label}</option>)}
        </select>
        <div className="seg" aria-label="统计视图">
          {['概览','明细'].map((name,i)=><button key={name} aria-pressed={details===!!i}
            className={`seg-item ${details===!!i?'seg-item-active':''}`} onClick={()=>{setDetails(!!i);window.scrollTo(0,0)}}>{name}</button>)}
        </div>
      </div>

      {range === 'custom' && (
        <div className="card grid gap-2 text-sm sm:grid-cols-2">
          <label className="min-w-0">
          起始月
          <input
            type="month"
            className="input flex-1"
            value={customStart}
            max={customEnd}
            onChange={(e) => {if(e.target.value && e.target.value<=customEnd)setCustomStart(e.target.value)}}
          />
          </label>
          <label className="min-w-0">结束月
          <input
            type="month"
            className="input flex-1"
            value={customEnd}
            min={customStart}
            onChange={(e) => {if(e.target.value && e.target.value>=customStart)setCustomEnd(e.target.value)}}
          />
          </label>
        </div>
      )}

      {!details ? <div className="stats-overview">
        <section className="card stats-total">
          <div><small>{periodLabel}支出</small><strong>{fmtMoney(actual.expense,'CNY')}</strong></div>
          <div><small>收入</small><b>{fmtMoney(actual.income,'CNY')}</b></div>
          <div><small>收支结余</small><b>{fmtMoney(actual.net,'CNY')}</b></div>
        </section>
        <section className="card">
          <div className="flex justify-between items-center"><h2>支出分布</h2>
            <button className="text-xs text-sub" onClick={()=>openDetail('stats-categories')}>全部分类 ›</button></div>
          {!actual.expense?<p className="text-sub text-center py-10">本期暂无支出</p>:
            <div className="stats-pie">
              <div className="relative min-w-0">
                <EChart option={pieOption} height={156}/>
                <div className="absolute inset-0 pointer-events-none flex flex-col justify-center items-center text-xs">
                  <small>支出</small><b>{fmtMoney(actual.expense,'CNY',{compact:true})}</b>
                </div>
              </div>
              <div>{distribution.map((g,i)=><div key={i} className="flex items-center gap-2 py-1.5 text-sm">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{background:g.color}}/>
                <span className="truncate flex-1">{g.name}</span><b>{Math.round(g.amount/actual.expense*100)}%</b>
              </div>)}</div>
            </div>}
        </section>
        <section className="card">
          <div className="flex justify-between items-center"><h2>收支趋势</h2>
            <small>{months.length===1?`截至 ${months[0]} · 近6月`:periodDisplay}</small></div>
          <EChart option={trendOption} height={170}/>
        </section>
        <button className="card flex justify-between text-sm" onClick={()=>openDetail('stats-cash')}>
          现金净结余 <b>{fmtMoney(actual.net-loanRepayment,'CNY')} ›</b>
        </button>
      </div> : <div className="stats-detail" key={`${rangeStart}-${rangeEnd}`}>
      <section className="card">
        <DetailTitle title="收支汇总" help="按交易发生时间统计。收入减去支出就是收支结余。投资划转和还款不计入日常收支，分期摊销的支出在付款时全额计入。"/>
        <div className="stats-amounts">
        <div>
          <div className="text-xs text-faint">{periodLabel}收入</div>
          <div className="font-semibold" style={{ color: 'var(--income-text)' }}>{fmtMoney(actual.income, 'CNY')}</div>
        </div>
        <div>
          <div className="text-xs text-faint">{periodLabel}支出</div>
          <div className="font-semibold" style={{ color: 'var(--expense-text)' }}>{fmtMoney(actual.expense, 'CNY')}</div>
        </div>
        <div>
          <div className="text-xs text-faint">收支结余</div>
          <div className="font-semibold" style={{ color: actual.net >= 0 ? 'var(--accent)' : 'var(--danger-text)' }}>
            {fmtMoney(actual.net, 'CNY', { sign: true })}
          </div>
        </div>
        </div>
      </section>

      {/* 现金净结余：还款作为显式减数单独列示，不动收支结余与成本口径 */}
      <section className="card">
        <DetailTitle id="stats-cash" title="现金净结余" help="现金净结余 = 收支结余 − 长期负债还款。信用消费已在消费时计入支出，还信用卡时不会重复扣减。投资划转会改变现金余额，不计入此项。"/>
        <div className="flex justify-between text-sm pt-2">
          <span className="text-sub">收支结余</span>
          <span className="tabular-nums">{fmtMoney(actual.net, 'CNY', { sign: true })}</span>
        </div>
        <div className="flex justify-between text-sm pt-2">
          <span className="text-sub">减：长期负债还款</span>
          <span className="tabular-nums">{loanRepayment > 0 ? '−' : ''}{fmtMoney(loanRepayment, 'CNY')}</span>
        </div>
        <div className="flex justify-between text-sm pt-2 font-semibold">
          <span className="text-main">现金净结余</span>
          <span
            className="tabular-nums"
            style={{ color: actual.net - loanRepayment >= 0 ? 'var(--accent)' : 'var(--danger-text)' }}
          >
            {fmtMoney(actual.net - loanRepayment, 'CNY', { sign: true })}
          </span>
        </div>

      </section>

      {/* 摊销成本明细：结构化成本口径表，紧跟三格与现金净结余 */}
      <section className="card">
        <DetailTitle title="摊销成本明细" help="本期成本 = 实际支出 + 摊销调整。比如年费 1,200 元分 12 个月摊销，每月计入 100 元。摊销只用于分析成本，不改变现金余额、收支结余或净资产。"/>
        <div className="flex justify-between text-sm pt-2">
          <span className="text-sub">本期成本</span>
          <span className="font-semibold tabular-nums">{fmtMoney(costExpense, 'CNY')}</span>
        </div>
        <div className="flex justify-between text-sm pt-2">
          <span className="text-sub">实际支出</span>
          <span className="tabular-nums">{fmtMoney(actual.expense, 'CNY')}</span>
        </div>
        <div className="flex justify-between text-sm pt-2">
          <span className="text-sub">摊销调整</span>
          <span className="tabular-nums">{fmtMoney(costExpense - actual.expense, 'CNY', { sign: true })}</span>
        </div>

        {amortItems.length>0 ? <details className="stats-fold">
          <summary>摊销项目 · {amortItems.length} 笔</summary>
          <div className="flex justify-between text-xs text-faint">
            <span>摊销项目</span>
            <span>每月 / 期数 · 本期计入</span>
          </div>
            <div className="mt-1 space-y-1">
              {amortItems.map(({ t, perMonth, inRange }) => (
                <div key={t.id} className="flex items-start justify-between gap-3 text-sm py-1">
                  <div className="min-w-0">
                    <div className="text-main truncate">
                      {t.note || t.payee || categories.find((c) => c.id === t.category_id)?.name || '交易'}
                    </div>
                    <div className="text-xs text-faint">{t.amortize_start_ym} 起</div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-xs text-sub">
                      {fmtMoney(perMonth, 'CNY')} × {t.amortize_months}
                    </div>
                    <div className="text-main">{fmtMoney(inRange, 'CNY')}</div>
                  </div>
                </div>
              ))}
            </div>
        </details> : <small className="block mt-3">本期无摊销项目</small>}
      </section>

      <section className="card">
        <DetailTitle id="stats-categories" title="全部分类" help="按实际支出从高到低排列。占比以所选期间的日常总支出为基数，概览中合并的分类在这里逐项列出。"/>
        {slices.length === 0 ? (
          <div className="text-center text-faint py-10">该区间暂无支出记录</div>
        ) : (
          <>
            <div className="mt-3 space-y-0.5">
              {slices.map((s) => (
                <div key={s.category.id} className="flex items-center gap-2 py-1 text-sm">
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{ background: s.category.color }}
                  />
                  <span className="flex-1 min-w-0 truncate text-sub">{s.category.name}</span>
                  <small>{actual.expense?(s.amount/actual.expense*100).toFixed(1):0}%</small>
                  <span className="tabular-nums text-main shrink-0">{fmtMoney(s.amount, 'CNY')}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* 支出排行：单笔流水 TOP10（不按分类、不摊销） */}
      <section className="card">
        <DetailTitle title="单笔支出排行" help="按实际支付金额列出最高的 10 笔支出。分期摊销的项目按付款全额排名，每月分摊金额可在摊销成本明细中查看。"/>
        {topList.length === 0 ? (
          <div className="text-center text-faint py-8">该区间暂无支出记录</div>
        ) : (
          <div className="space-y-1">
            {topList.slice(0,allRanks?10:3).map((t, i) => {
              const cat = t.category_id ? categories.find((c) => c.id === t.category_id) : undefined
              const isAm = isAmortized(t)
              return (
                <div key={t.id} className="flex items-center gap-3 py-1.5">
                  <span
                    className="w-5 text-center text-xs font-semibold shrink-0"
                    style={{ color: i < 3 ? 'var(--expense-text)' : 'var(--text-faint)' }}
                  >
                    {i + 1}
                  </span>
                  <span className="shrink-0" style={{ color: 'var(--accent-strong)' }}><Glyph value={cat?.icon ?? 'wallet'} size={18} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-main truncate">
                      {t.note || t.payee || cat?.name || '交易'}
                    </div>
                    <div className="text-xs text-faint">
                      {fmtDate(t.datetime)}
                      {isAm && ` · 摊销${t.amortize_months}期`}
                    </div>
                  </div>
                  <span className="text-sm font-semibold shrink-0" style={{ color: 'var(--expense-text)' }}>
                    {fmtMoney(t.amount, 'CNY')}
                  </span>
                </div>
              )
            })}
            {topList.length>3 && <button className="stats-more" aria-expanded={allRanks} onClick={()=>setAllRanks(!allRanks)}>
              {allRanks?'收起排行':`查看其余 ${topList.length-3} 笔`}
            </button>}
          </div>
        )}
      </section>

      {/* 保留逐月结余和精确金额 */}
      <section className="card">
        <details className="stats-fold">
        <summary>逐月收支 · {trendMonths.length} 个月</summary>
        {[...trendData].reverse().map(t=><div key={t.ym} className="py-2 border-b border-soft text-sm">
          <div className="flex justify-between"><b>{t.ym}</b>结余 {fmtMoney(t.net,'CNY')}</div>
          <small>收入 {fmtMoney(t.income,'CNY')} · 支出 {fmtMoney(t.expense,'CNY')}</small>
        </div>)}
        </details>
      </section>
      </div>}
    </div>
  )
}
