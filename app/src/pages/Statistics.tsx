import { useEffect, useMemo, useState } from 'react'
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

const ACCENT = '#5fa896'
const INCOME = '#7cc6a6'
const EXPENSE = '#ec9a8e'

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

export default function Statistics() {
  const transactions = useStore((s) => s.transactions)
  const categories = useStore((s) => s.categories)

  const curYm = ym(new Date())
  const [range, setRange] = useState<RangeKey>('month')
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

  const crossYear = useMemo(() => new Set(months.map((x) => x.slice(0, 4))).size > 1, [months])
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
  const trendData = useMemo(() => actualTrend(months, transactions), [months, transactions])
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
        .filter((t) => t.type === 'expense' && !t.is_repayment && !t.is_investment_transfer && isAmortized(t))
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
      color: [INCOME, EXPENSE, ACCENT],
      tooltip: { trigger: 'axis' },
      legend: { data: ['收入', '支出', '结余'], bottom: 0, textStyle: { color: '#7c7884' } },
      grid: { left: 8, right: 8, top: 16, bottom: 36, containLabel: true },
      xAxis: {
        type: 'category',
        data: trendData.map((t) => labelOf(t.ym)),
        axisLine: { lineStyle: { color: '#cfccd6' } },
        axisLabel: { color: '#7c7884' },
      },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: (v: number) => `${v / 1000}k`, color: '#7c7884' },
        splitLine: { lineStyle: { color: 'rgba(46,44,51,0.06)' } },
      },
      series: [
        { name: '收入', type: 'line', smooth: true, data: trendData.map((t) => Math.round(t.income)) },
        { name: '支出', type: 'line', smooth: true, data: trendData.map((t) => Math.round(t.expense)) },
        { name: '结余', type: 'bar', data: trendData.map((t) => Math.round(t.net)), barWidth: '40%' },
      ],
    }),
    [trendData, crossYear]
  )

  const dark = useDark()
  // 环形图：中心显示总支出，扇区显示整数百分比，分类明细改用下方 HTML 图例（含金额）
  const pieOption = useMemo<EChartsOption>(() => {
    const cardBg = dark ? '#27262c' : '#ffffff'
    const data = slices.map((s) => ({
      name: s.category.name,
      value: Math.round(s.amount),
      itemStyle: { color: s.category.color, borderColor: cardBg, borderWidth: 2 },
    }))
    return {
      tooltip: { trigger: 'item', formatter: '{b}: ¥{c} ({d}%)' },
      series: [
        {
          type: 'pie',
          radius: ['56%', '78%'],
          center: ['50%', '50%'],
          minAngle: 2,
          label: {
            show: true,
            position: 'inside',
            formatter: (p: any) => (Number(p.percent) >= 4 ? `${Math.round(p.percent)}%` : ''),
            color: '#ffffff',
            fontSize: 11,
            fontWeight: 600,
            textBorderColor: 'rgba(0,0,0,0.32)',
            textBorderWidth: 2,
          },
          labelLine: { show: false },
          labelLayout: { hideOverlap: true },
          data,
        },
      ],
    }
  }, [slices, dark])

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold text-main hidden md:block">统计</h1>

      <div className="flex gap-2 text-sm overflow-x-auto">
        {RANGES.map((r) => (
          <button
            key={r.key}
            onClick={() => setRange(r.key)}
            className={`chip whitespace-nowrap ${range === r.key ? 'chip-active' : ''}`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {range === 'custom' && (
        <div className="card flex items-center gap-3 text-sm">
          <label className="text-sub">起始月</label>
          <input
            type="month"
            className="input flex-1"
            value={customStart}
            max={customEnd}
            onChange={(e) => setCustomStart(e.target.value)}
          />
          <span className="text-faint">至</span>
          <label className="text-sub">结束月</label>
          <input
            type="month"
            className="input flex-1"
            value={customEnd}
            min={customStart}
            onChange={(e) => setCustomEnd(e.target.value)}
          />
        </div>
      )}

      <section className="card grid grid-cols-3 gap-2 text-center">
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
      </section>
      <p className="text-xs text-faint -mt-2">按实际收付计算；还款与摊销成本另表列示。</p>

      {/* 现金净结余：还款作为显式减数单独列示，不动收支结余与成本口径 */}
      <section className="card">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-medium text-main">现金净结余</h2>
          <span className="text-xs text-faint shrink-0 tabular-nums">{periodDisplay}</span>
        </div>
        <div className="text-xs text-faint mt-0.5">现金口径 · 实际收付</div>

        <div className="flex justify-between text-xs text-faint mt-3 pb-1.5 border-b border-card-2">
          <span>项目</span>
          <span>金额</span>
        </div>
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

        <div className="mt-3 pt-3 border-t border-card-2 text-xs text-faint">
          筹资性流出，冲减负债，不计入支出与摊销成本。
        </div>
      </section>

      {/* 摊销成本明细：结构化成本口径表，紧跟三格与现金净结余 */}
      <section className="card">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-medium text-main">摊销成本明细</h2>
          <span className="text-xs text-faint shrink-0 tabular-nums">{periodDisplay}</span>
        </div>
        <div className="text-xs text-faint mt-0.5">成本口径 · 备查</div>

        <div className="flex justify-between text-xs text-faint mt-3 pb-1.5 border-b border-card-2">
          <span>项目</span>
          <span>金额</span>
        </div>
        <div className="flex justify-between text-sm pt-2">
          <span className="text-sub">本期摊销成本</span>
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

        <div className="mt-3 pt-3 border-t border-card-2">
          <div className="flex justify-between text-xs text-faint">
            <span>摊销项目</span>
            <span>每月 / 期数 · 本期计入</span>
          </div>
          {amortItems.length > 0 ? (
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
          ) : (
            <div className="text-center text-faint text-sm py-5">本期无摊销记录</div>
          )}
        </div>

        <div className="mt-3 pt-3 border-t border-card-2 text-xs text-faint">
          本表为成本口径备查，不影响结余、现金及净资产。
        </div>
      </section>

      {/* 分类占比：环形图 + 中心总支出 + 分类明细图例 */}
      <section className="card">
        <h2 className="font-medium text-main mb-2">{periodLabel}支出分类占比</h2>
        {slices.length === 0 ? (
          <div className="text-center text-faint py-10">该区间暂无支出记录</div>
        ) : (
          <>
            <div className="relative">
              <EChart option={pieOption} height={240} />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className="w-[124px] h-[124px] rounded-full flex flex-col items-center justify-center"
                  style={{ background: 'var(--card-2)' }}
                >
                  <div
                    className="text-sm font-semibold text-main tabular-nums"
                    title={fmtMoney(actual.expense, 'CNY')}
                  >
                    {fmtMoney(actual.expense, 'CNY', { compact: true })}
                  </div>
                  <div className="text-xs text-faint mt-0.5">支出</div>
                </div>
              </div>
            </div>
            <div className="mt-3 space-y-0.5">
              {slices.map((s) => (
                <div key={s.category.id} className="flex items-center gap-2 py-1 text-sm">
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{ background: s.category.color }}
                  />
                  <span className="flex-1 min-w-0 truncate text-sub">{s.category.name}</span>
                  <span className="tabular-nums text-main shrink-0">{fmtMoney(s.amount, 'CNY')}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* 支出排行：单笔流水 TOP10（不按分类、不摊销） */}
      <section className="card">
        <h2 className="font-medium text-main mb-2">{periodLabel}支出排行 TOP10</h2>
        {topList.length === 0 ? (
          <div className="text-center text-faint py-8">该区间暂无支出记录</div>
        ) : (
          <div className="space-y-1">
            {topList.map((t, i) => {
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
          </div>
        )}
        {topList.some((t) => isAmortized(t)) && (
          <p className="text-xs text-faint mt-2">
            标注「摊销」的支出此处显示实际支付金额，其按月分摊后的成本见上方。
          </p>
        )}
      </section>

      {/* 收支趋势置于最下 */}
      <section className="card">
        <h2 className="font-medium text-main mb-2">
          {months.length > 1 ? `${periodLabel}收支趋势` : '收支趋势'}
        </h2>
        {months.length > 1 ? (
          <EChart option={trendOption} />
        ) : (
          <div className="text-center text-faint py-10">选择更长时间区间（近3月及以上）查看收支趋势</div>
        )}
      </section>
    </div>
  )
}
