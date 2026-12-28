import { useMemo, useState } from 'react'
import { useStore } from '@/store/useStore'
import Modal from '@/components/Modal'
import { Icon, Glyph } from '@/components/Icon'
import { fmtDate, fmtTime, lastNMonths, ym, monthRange, todayDateISO } from '@/lib/date'
import { fmtMoney } from '@/lib/money'
import { isAmortized } from '@/lib/calc'
import type { Transaction } from '@/types'
import AddTransaction from './AddTransaction'

const types = {all:'全部',expense:'支出',income:'收入',repay:'还款',transfer:'投资划转',adjust:'余额校准'} as const
const periods = {month:'本月','3':'近3月','6':'近6月','12':'近1年',custom:'自定义'} as const
type Kind=keyof typeof types
type Period=keyof typeof periods
const kind=(t:Transaction)=>t.is_balance_adjustment?'adjust':t.is_investment_transfer?'transfer':t.is_repayment?'repay':t.type
const money=(n:number)=>fmtMoney(n,'CNY')
function dateLabel(day:string) {
  const [y,m,d]=day.split('-').map(Number)
  const yesterday=new Date()
  yesterday.setDate(yesterday.getDate()-1)
  const prefix=day===todayDateISO()?'今天 · ':day===fmtDate(yesterday.toISOString())?'昨天 · ':''
  return `${prefix}${y===new Date().getFullYear()?'':y+'年'}${m}月${d}日`
}

function sums(items:Transaction[]) {
  const totals={expense:0,income:0,repay:0,transferIn:0,transferOut:0,adjust:0}
  for(const t of items){
    const key=kind(t)
    if(key==='transfer')totals[t.type==='income'?'transferIn':'transferOut']+=t.amount
    else if(key==='adjust')totals.adjust+=Math.round(t.amount*100)*(t.type==='income'?1:-1)
    else totals[key]+=t.amount
  }
  return totals
}

export default function Transactions() {
  const transactions=useStore(s=>s.transactions)
  const categories=useStore(s=>s.categories)
  const liabilities=useStore(s=>s.liabilities)
  const remove=useStore(s=>s.deleteTransaction)
  const now=ym(new Date())
  const [period,periodChange]=useState<Period>('month')
  const [start,setStart]=useState(now)
  const [end,setEnd]=useState(now)
  const [type,setType]=useState<Kind>('all')
  const [category,setCategory]=useState('')
  const [search,setSearch]=useState('')
  const [filters,setFilters]=useState(false)
  const [selected,select]=useState('')
  const [editing,edit]=useState('')
  const [pending,ask]=useState<Transaction>()
  const [notice,notify]=useState('')
  const [limit,setLimit]=useState(60)
  const from=period==='custom'?start:period==='month'?now:lastNMonths(Number(period))[0]
  const to=period==='custom'?end:now
  const count=Number(type!=='all')+Number(!!category)
  function reset(){
    setSearch('');setCategory('');setType('all');periodChange('month')
    setStart(now);setEnd(now);setFilters(false);setLimit(60);select('');edit('')
  }
  const rows=useMemo(()=>{
    const catMap=new Map(categories.map(c=>[c.id,c]))
    const loans=new Map(liabilities.map(l=>[l.id,l.name]))
    const lo=monthRange(from).start,hi=monthRange(to).end
    const query=search.trim().toLowerCase()
    return transactions.flatMap(t=>{
      const ts=Date.parse(t.datetime)
      const k=kind(t)
      if(!(ts>=lo&&ts<=hi)||(type!=='all'&&type!==k)||(category&&category!==t.category_id))return []
      const cat=catMap.get(t.category_id||'')
      const repayment=!t.liability_id||t.liability_id==='credit_pool'?'信用还款':`${loans.get(t.liability_id)??'贷款'}还款`
      const label=k==='repay'?repayment:k==='transfer'?(t.type==='income'?'投资回收':'投资转出'):cat?.name||types[k]
      const title=t.note||t.payee||label
      if(query){
        const fields=[label,types[k],t.note,t.payee,cat?.name,t.amount.toFixed(2),isAmortized(t)?'摊销':'']
        if(!fields.some(v=>v?.toLowerCase().includes(query)))return []
      }
      const icon=k==='repay'?'card':k==='transfer'?(t.type==='income'?'inbox':'outbox'):cat?.icon||'wallet'
      return [{t,ts,k,label,title,icon,color:cat?.color}]
    }).sort((a,b)=>b.ts-a.ts)
  },[transactions,categories,liabilities,from,to,type,category,search])
  const totals=useMemo(()=>sums(rows.map(r=>r.t)),[rows])
  const groups=useMemo(()=>{
    const days=new Map<string,typeof rows>()
    for(const row of rows){
      const day=fmtDate(row.t.datetime)
      if(!days.has(day))days.set(day,[])
      days.get(day)!.push(row)
    }
    let shown=0
    const visible=[]
    for(const [day,items] of days){
      if(shown>=limit)break
      const subset=items.slice(0,limit-shown)
      const daily=sums(subset.map(r=>r.t))
      visible.push({day,daily,items:subset,partial:subset.length<items.length})
      shown+=subset.length
    }
    return visible
  },[rows,limit])
  const adjusted=rows.some(r=>r.k==='adjust')
  const special=totals.repay||totals.transferIn||totals.transferOut||adjusted
  return <div className="ledger">
    <div className="ledger-period">
      <select value={period} aria-label="流水周期" onChange={e=>{periodChange(e.target.value as Period);setLimit(60)}}>
        {(['month','3','6','12','custom'] as Period[]).map(p=>
          <option key={p} value={p}>{p==='month'?`${now.slice(0,4)}年${+now.slice(5)}月`:periods[p]}</option>)}
      </select>
      <span>{rows.length} 笔</span>
    </div>
    {period==='custom'&&<div className="ledger-range">
      <input type="month" aria-label="起始月" value={start} max={end} onChange={e=>{if(e.target.value&&e.target.value<=end)setStart(e.target.value)}}/>
      至
      <input type="month" aria-label="结束月" value={end} min={start} onChange={e=>{if(e.target.value&&e.target.value>=start)setEnd(e.target.value)}}/>
    </div>}
    <div className="ledger-search">
      <Icon name="search" size={18}/>
      <input type="search" aria-label="搜索流水" placeholder="搜索流水" value={search} onChange={e=>{setSearch(e.target.value);setLimit(60)}}/>
      <button aria-expanded={filters} onClick={()=>setFilters(!filters)}><Icon name="filter" size={17}/>筛选{count>0&&` (${count})`}</button>
    </div>
    {filters&&<div className="card ledger-filters">
      <div className="flex gap-2 flex-wrap">{(Object.keys(types) as Kind[]).map(k=>
        <button key={k} className="chip" aria-pressed={type===k} onClick={()=>{setType(k);setCategory('');setLimit(60)}}>{types[k]}</button>)}</div>
      <div className="flex items-center justify-between gap-3 mt-3">
        {type!=='transfer'&&type!=='repay'&&type!=='adjust'&&<select className="input min-w-0" aria-label="流水分类" value={category} onChange={e=>{setCategory(e.target.value);setLimit(60)}}>
          <option value="">全部分类</option>
          {categories.filter(c=>type==='all'||c.type===type).map(c=><option key={c.id} value={c.id}>{c.name} · {types[c.type]}</option>)}
        </select>}
        <button className="shrink-0" onClick={reset}>重置</button>
        <button className="btn btn-primary shrink-0" onClick={()=>setFilters(false)}>完成</button>
      </div>
    </div>}
    {!filters&&count>0&&<button className="ledger-tag" onClick={()=>{setType('all');setCategory('')}}>
      {category?categories.find(c=>c.id===category)?.name:types[type]} ×
    </button>}
    {rows.length>0&&<div className="ledger-totals">
      {(totals.expense>0||!special)&&<span>支出 <b>{money(totals.expense)}</b></span>}
      {(totals.income>0||!special)&&<span>收入 <b className="ledger-income">{money(totals.income)}</b></span>}
      {totals.repay>0&&<span>还款 <b>{money(totals.repay)}</b></span>}
      {adjusted&&<span>校准净额 <b>{totals.adjust>0?'+':''}{money(totals.adjust/100)}</b></span>}
      {totals.transferIn>0&&<span>投资回收 <b>{money(totals.transferIn)}</b></span>}
      {totals.transferOut>0&&<span>投资转出 <b>{money(totals.transferOut)}</b></span>}
    </div>}
    {notice&&<p role="status">{notice}</p>}
    {groups.map(({day,items,daily,partial})=><section key={day}>
      <div className="ledger-day"><h2>{dateLabel(day)}</h2>
        <small>{partial?'当天还有更多记录':[daily.expense>0&&`支出 ${money(daily.expense)}`,daily.income>0&&`收入 ${money(daily.income)}`].filter(Boolean).join(' · ')}</small>
      </div>
      <div className="card ledger-list">{items.map(({t,k,title,icon,label,color})=>{
        const open=selected===t.id
        const tint=k==='repay'?'#9160bf':k==='transfer'?'#64748b':k==='income'?'#059669':color||'#d48c36'
        return <div key={t.id}>
          <button className="ledger-row" aria-expanded={open} onClick={()=>{select(open?'':t.id);edit('')}}>
            <span className="ledger-icon" style={{color:tint,background:`color-mix(in srgb, ${tint} 13%, var(--card))`}}><Glyph value={icon} size={20}/></span>
            <span className="min-w-0 flex-1"><strong className="block truncate">{title}</strong>
              <small>{label!==title?`${label} · `:''}{fmtTime(t.datetime)}{isAmortized(t)&&<span className="whitespace-nowrap"> · 摊销{t.amortize_months}期</span>}</small>
            </span>
            <b className={t.type==='income'?'ledger-income':''}>{t.type==='income'?'+':'−'}{money(t.amount)}</b>
          </button>
          {open&&<div className="ledger-info">
            {editing===t.id?<AddTransaction inlineId={t.id} onFinish={()=>{edit('');select('')}}/>:<>
              {t.payee&&<p>商户 / 对方：{t.payee}</p>}
              {t.note&&<p>备注：{t.note}</p>}
              {isAmortized(t)&&<p>{t.amortize_start_ym} 起 · 每月约 {money(t.amount/(t.amortize_months||1))}</p>}
              <div className="flex items-center gap-4">
                <span className="flex-1">{t.fund_source==='credit'?'信用':'现金'} · {label}</span>
                <button onClick={()=>edit(t.id)}>编辑</button>
                <button style={{color:'var(--danger-text)'}} onClick={()=>ask(t)}>删除</button>
              </div>
            </>}
          </div>}
        </div>
      })}</div>
    </section>)}
    {rows.length>limit&&<button className="stats-more" onClick={()=>setLimit(limit+60)}>加载更多 · 剩余 {rows.length-limit} 笔</button>}
    {!rows.length&&<div className="card py-10 text-center">
      {count||search||period!=='month'?<><p>没有匹配的流水</p><button className="stats-more" onClick={reset}>清除筛选，回到本月</button></>:<p>本月暂无流水，点击「＋」记一笔</p>}
    </div>}
    {pending&&<Modal title="删除交易" onClose={()=>ask(undefined)} footer={<>
      <button className="btn btn-ghost" onClick={()=>ask(undefined)}>取消</button>
      <button className="btn btn-danger" onClick={()=>{
        if(useStore.getState().transactions.find(t=>t.id===pending.id)===pending){remove(pending.id);notify('')}
        else notify('记录已变化，未删除，请重新核对。')
        ask(undefined);select('')
      }}>确认删除</button>
    </>}>
      <p className="break-words">{fmtDate(pending.datetime)} · {pending.note||pending.payee||types[kind(pending)]} · {money(pending.amount)}</p>
      <p className="text-sm text-sub mt-2">{pending.is_balance_adjustment?
        `删除这笔校准后，现金余额将${pending.type==='income'?'减少':'增加'} ${money(pending.amount)}，日常收支不变。`:
        '删除后无法撤销，余额和统计将随之更新。'}</p>
    </Modal>}
  </div>
}
