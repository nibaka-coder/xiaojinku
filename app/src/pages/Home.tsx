import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '@/store/useStore'
import { actualMonthlySummary, cashBalance, creditLiability, liabilitiesTotal, netWorthTrend } from '@/lib/calc'
import { lastNMonths, monthLabel, monthRange, ym } from '@/lib/date'
import { fmtCNY } from '@/lib/money'
import { Glyph } from '@/components/Icon'
import { hideSummary } from '@/lib/privacy'

export default function Home(){
  const {transactions, liabilities, categories, settings} = useStore()
  const [hidden, hide] = useState(hideSummary)
  const [count, range] = useState(6)
  const [selected, select] = useState('')
  const current = ym(new Date())
  const month = selected || current
  const {start,end} = monthRange(month)
  const {income,expense,net} = actualMonthlySummary(month,transactions)
  const paid = transactions.reduce((sum,t)=>{
    if(!t.is_repayment || !t.liability_id || t.liability_id==='credit_pool') return sum
    const ts = Date.parse(t.datetime)
    return ts>=start && ts<=end ? sum+t.amount : sum
  },0)
  const cash = cashBalance(transactions,settings.cashOpening)
  const debt = creditLiability(transactions,Infinity,liabilities)+liabilitiesTotal(liabilities,transactions)
  const series = netWorthTrend(lastNMonths(count),transactions,liabilities,settings.cashOpening)
  const values = series.map(p=>p.net)
  const min = Math.min(...values)
  const span = Math.max(...values)-min
  const points = values.map((v,i)=>`${300*i/(count-1)},${span ? 69-62*(v-min)/span : 38}`)
  const recent = [...transactions].sort((a,b)=>Date.parse(b.datetime)-Date.parse(a.datetime)).slice(0,5)
  const money = (v:number)=>hidden?'••••':fmtCNY(v)
  return <div className="vault-home">
    <section className="card">
      <div className="flex justify-between items-center">
        <button onClick={()=>hide(!hidden)} aria-pressed={hidden} aria-label="隐藏首页金额">净资产
          <svg className="inline ml-2" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>{hidden&&<path d="M3 3L21 21"/>}
          </svg>
        </button>
        <select aria-label="趋势周期" value={count} onChange={e=>range(+e.target.value)}>
          <option value={3}>近三月</option><option value={6}>近半年</option><option value={12}>近一年</option>
        </select>
      </div>
      <strong className="block text-3xl mt-2 tracking-tight">{money(cash-debt)}</strong>
      <svg viewBox="0 0 300 80" preserveAspectRatio="none" className="w-full h-20 md:h-32 mt-2" role="img" aria-label="月末净资产走势">
        <defs><linearGradient id="mint" x2="0" y2="1"><stop stopColor="#059669" stopOpacity=".23"/><stop offset="1" stopColor="#059669" stopOpacity="0"/></linearGradient></defs>
        <path d="M0 12H300M0 39H300M0 66H300" stroke="var(--border)" strokeDasharray="3 4"/>
        <polygon points={`0,80 ${points.join(' ')} 300,80`} fill="url(#mint)"/>
        <polyline points={points.join(' ')} stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none"/>
      </svg>
      <div className="flex justify-between text-xs text-sub mb-3">{series.map((p,i)=>
        (count<12 || i%2===0 || i===11) && <span key={p.ym}>{monthLabel(p.ym)}</span>)}</div>
      <div className="vault-grid border-t border-soft pt-3">
        <Link to="/settings/balance">现金资产<b>{money(cash)}</b></Link>
        <Link to="/liabilities">总负债<b>{money(debt)}</b></Link>
      </div>
    </section>
    <section className="card">
      <div className="flex justify-between mb-4"><h2>{month===current?'本月收支':'月度收支'}</h2>
        <select aria-label="收支月份" value={selected} onChange={e=>select(e.target.value)}>
          <option value="">{monthLabel(current)}</option>
          {lastNMonths(12).reverse().slice(1).map(m=><option key={m}>{m}</option>)}
        </select>
      </div>
      <div className="vault-grid">
        <div>收入<b style={{color:'var(--income-text)'}}>{money(income)}</b></div>
        <div>支出<b style={{color:'var(--expense-text)'}}>{money(expense)}</b></div>
        <div>收支结余<b>{money(net)}</b></div>
        <div>现金净结余<b>{money(net-paid)}</b></div>
      </div>
    </section>
    <section className="md:col-span-2">
      <div className="flex justify-between mb-3"><h2>最近流水</h2><Link className="text-sm text-accent" to="/transactions">查看全部 ›</Link></div>
      <div className="card">
        {!recent.length && <Link to="/add" className="block py-5 text-center text-sub">还没有流水，记下第一笔 ›</Link>}
        {recent.map(t=>{
          const category=categories.find(c=>c.id===t.category_id)
          const label=t.is_balance_adjustment?'余额校准':t.is_repayment?'还款':t.is_investment_transfer?'投资划转':category?.name??(t.type==='income'?'收入':'支出')
          return <div key={t.id} className="vault-row">
            <span><Glyph value={category?.icon||'wallet'} size={19}/></span>
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{t.payee||t.note||label}</div>
              <small className="text-sub">{label} · {t.datetime.slice(5,16).replace('T',' ')}</small></div>
            <b style={{color:t.type==='income'?'var(--income-text)':undefined}}>{hidden?'••••':fmtCNY(t.type==='income'?t.amount:-t.amount,{sign:true})}</b>
          </div>
        })}
      </div>
    </section>
  </div>
}
