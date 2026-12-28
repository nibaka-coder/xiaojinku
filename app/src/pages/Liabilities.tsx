import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Glyph, Icon } from '@/components/Icon'
import { useStore } from '@/store/useStore'
import { cashBalance, creditLiability, liabilitiesTotal, liabilityCurrentBalance } from '@/lib/calc'
import { fmtDate, monthRange, ym } from '@/lib/date'
import { fmtCNY } from '@/lib/money'
import { hideSummary } from '@/lib/privacy'
import Modal from '@/components/Modal'
import ConfirmDialog from '@/components/ConfirmDialog'
import type { Liability, Transaction } from '@/types'

const icons = [['🚗','汽车'],['🏠','住房'],['🎓','教育'],['💊','医疗'],['💼','工作'],['📦','其他']]
const validMoney=(v:string)=>/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(v)&&Number.isSafeInteger(Math.round(Number(v)*100))
const paidSum=(rows:Transaction[])=>rows.reduce((sum,t)=>sum+t.amount,0)

function LoanEditor({loan,close}:{loan?:Liability;close:()=>void}){
  const [name,setName]=useState(loan?.name??'')
  const [principal,setPrincipal]=useState(String(loan?.balance??''))
  const [monthly,setMonthly]=useState(String(loan?.monthly_payment??''))
  const [terms,setTerms]=useState(String(loan?.remaining_terms??''))
  const [note,setNote]=useState(loan?.note??'')
  const [icon,setIcon]=useState(loan?.icon??'🚗')
  const [confirm,setConfirm]=useState(false)
  const {transactions,liabilities,addLiability,updateLiability,deleteLiability}=useStore()
  const payments=loan?transactions.filter(t=>t.is_repayment&&t.liability_id===loan.id):[]
  const repaid=paidSum(payments)
  const changed=loan&&liabilities.find(l=>l.id===loan.id)!==loan
  const problem=changed?'账户已变化，请关闭后重新打开。':
    !name.trim()?'请填写账户名称':
    !validMoney(principal)||+principal<=0?'初始本金须大于零，最多保留两位小数':
    Math.round(+principal*100)<Math.round(repaid*100)&&+principal!==loan?.balance?'本金不能低于已登记的还款总额':
    monthly&&!validMoney(monthly)?'月供须为非负金额，最多保留两位小数':
    terms&&(!/^\d+$/.test(terms)||!Number.isSafeInteger(+terms))?'剩余期数须为非负整数':''
  function save(){
    if(problem||useStore.getState().transactions!==transactions||useStore.getState().liabilities!==liabilities)return
    const data={name:name.trim(),balance:+principal,monthly_payment:monthly?+monthly:undefined,
      remaining_terms:terms?+terms:undefined,note:note.trim()||undefined,icon}
    if(loan)updateLiability({...data,id:loan.id})
    else addLiability({...data,kind:'loan',currency:'CNY'})
    close()
  }
  if(confirm&&loan)return <ConfirmDialog open title="删除负债" danger confirmText="确认删除"
    message={`删除「${loan.name}」后，总负债和净资产会变化。此操作无法撤销。`}
    onCancel={()=>setConfirm(false)} onConfirm={()=>{
      const state=useStore.getState()
      if(state.liabilities.find(l=>l.id===loan.id)!==loan||state.transactions.some(t=>t.is_repayment&&t.liability_id===loan.id))return
      deleteLiability(loan.id)
      close()
    }}/>
  return <Modal title={loan?'编辑负债':'添加负债'} onClose={close} footer={<>
    {loan&&<button className="btn btn-ghost mr-auto" style={{color:'var(--danger-text)'}} disabled={!!payments.length||!!changed}
      onClick={()=>setConfirm(true)}>删除</button>}
    <button className="btn btn-ghost" onClick={close}>取消</button>
    <button className="btn btn-primary" disabled={!!problem} onClick={save}>保存</button>
  </>}>
    <div className="loan-form space-y-3">
      <label>账户名称<input className="input" value={name} placeholder="如：车贷" onChange={e=>setName(e.target.value)}/></label>
      <div className="flex justify-between">{icons.map(([value,label])=>
        <button key={value} aria-label={label} aria-pressed={value===icon} onClick={()=>setIcon(value)}><Glyph value={value}/></button>)}</div>
      <label>初始本金（元）<input className="input" inputMode="decimal" value={principal} placeholder="请输入初始本金" onChange={e=>setPrincipal(e.target.value)}/></label>
      {loan&&validMoney(principal)&&<small>已还 {fmtCNY(repaid)} · 剩余 {fmtCNY(Math.max(0,+principal-repaid))}</small>}
      <div className="grid grid-cols-2 gap-3">
        <label>月供（元）<input className="input" inputMode="decimal" placeholder="可选" value={monthly} onChange={e=>setMonthly(e.target.value)}/></label>
        <label>剩余期数（手动）<input className="input" inputMode="numeric" placeholder="可选" value={terms} onChange={e=>setTerms(e.target.value)}/></label>
      </div>
      <label>备注<input className="input" placeholder="如：每月 15 日还款" value={note} onChange={e=>setNote(e.target.value)}/></label>
      {!!payments.length&&<small>已有还款流水，保留账户以便核对历史记录。</small>}
      {problem&&(changed||principal||monthly||terms)&&<p role="alert" className="field-error">{problem}</p>}
    </div>
  </Modal>
}

function Payments({rows,hidden}:{rows:Transaction[];hidden:boolean}){
  if(!rows.length)return null
  return <details className="loan-history">
    <summary>还款记录 · {rows.length} 笔</summary>
    {rows.map(t=><div key={t.id}><span>{fmtDate(t.datetime)}</span>
      <span className="flex-1 truncate">{hidden?'':t.note}</span><b>{hidden?'••••':fmtCNY(t.amount)}</b></div>)}
  </details>
}

function CloseCredit({close}:{close:()=>void}){
  const {transactions,liabilities,settings}=useStore()
  const [base]=useState(()=>({transactions,liabilities,opening:settings.cashOpening}))
  const [value,input]=useState('')
  const cash=cashBalance(base.transactions,base.opening)
  const loans=liabilitiesTotal(base.liabilities,base.transactions)
  const credit=creditLiability(base.transactions,Infinity,base.liabilities)
  const stale=transactions!==base.transactions||liabilities!==base.liabilities||settings.cashOpening!==base.opening
  const cents=Math.round(Number(value)*100)
  const difference=cents-Math.round(cash*100)
  const valid=!stale&&validMoney(value.replace(/^-/,''))
    &&Number.isSafeInteger(cents)&&Number.isSafeInteger(difference)
  function save(){
    const s=useStore.getState()
    if(!valid||s.transactions!==base.transactions||s.liabilities!==base.liabilities||s.settings.cashOpening!==base.opening)return
    s.closeCredit(cents)
    close()
  }
  return <Modal title="停止信用管理" onClose={close} footer={<>
    <button className="btn btn-ghost" onClick={close}>取消</button>
    <button className="btn btn-primary" disabled={!valid} onClick={save}>确认停用</button>
  </>}>
    <div className="space-y-3 text-sm">
      <p>停用后，旧信用待还 {fmtCNY(credit)} 将从总负债中移除。历史流水保留，不会补记还款。</p>
      <p className="text-sub">今后刷卡直接记普通支出，归还这笔卡款时无需再记。如果仍有欠款，请先核对，避免高估净资产。</p>
      <div className="debt-line">账面现金<b>{fmtCNY(cash)}</b></div>
      <label className="block">实际现金余额（元）
        <input className="input mt-2" aria-label="停用时实际现金余额" inputMode="decimal"
          value={value} placeholder="银行卡、微信、支付宝及现金合计" onChange={e=>input(e.target.value)}/>
      </label>
      {stale?<p role="alert">账本已变化，请取消后重新核对。</p>:valid?<div className="space-y-2">
        <p>{difference?`新增一笔余额校准 ${fmtCNY(difference/100,{sign:true})}，不计入收支。`:'现金不变，不新增流水。'}</p>
        <div className="debt-line">停用后总负债<b>{fmtCNY(loans)}</b></div>
        <div className="debt-line">停用后净资产<b>{fmtCNY(cents/100-loans)}</b></div>
      </div>:value&&<p role="alert">请输入有效余额，最多两位小数。</p>}
      <small className="block">停用会随账本同步，无法直接撤销。请先导出备份。</small>
    </div>
  </Modal>
}

export default function Liabilities(){
  const liabilities=useStore(s=>s.liabilities)
  const transactions=useStore(s=>s.transactions)
  const [hidden,hide]=useState(hideSummary)
  const [editor,edit]=useState<{loan?:Liability}>()
  const [closing,setClosing]=useState(false)
  const current=ym(new Date())
  const {loans,credit,total,byId,monthly,other}=useMemo(()=>{
    const loans=liabilities.filter(l=>l.kind==='loan')
    const credit=creditLiability(transactions,Infinity,liabilities)
    const total=liabilitiesTotal(loans,transactions)+credit
    const {start,end}=monthRange(current)
    const byId=new Map<string,Transaction[]>()
    const other:Transaction[]=[]
    const ids=new Set(loans.map(l=>l.id))
    let monthly=0
    const payments=transactions.filter(t=>t.is_repayment).sort((a,b)=>Date.parse(b.datetime)-Date.parse(a.datetime))
    for(const t of payments){
      const ts=Date.parse(t.datetime)
      const id=t.liability_id??'credit_pool'
      if(id!=='credit_pool'&&ts>=start&&ts<=end)monthly+=t.amount
      if(id!=='credit_pool'&&!ids.has(id)){other.push(t);continue}
      if(!byId.has(id))byId.set(id,[])
      byId.get(id)!.push(t)
    }
    return {loans,credit,total,byId,monthly,other}
  },[liabilities,transactions,current])
  const creditRows=byId.get('credit_pool')??[]
  const hasCredit=Math.round(credit*100)>0
  const money=(v:number)=>hidden?'••••':fmtCNY(v)
  return <div className="debt-page">
    <section className="card debt-total">
      <button aria-label="隐藏负债金额" aria-pressed={hidden} onClick={()=>hide(!hidden)}>总负债
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>{hidden&&<path d="M3 3L21 21"/>}
        </svg>
      </button>
      <strong>{money(total)}</strong>
      <div className="debt-line"><span>本月已还</span><b>{money(monthly)}</b></div>
    </section>
    <div className="debt-line"><h2>负债账户</h2><small>共 {loans.length+Number(hasCredit)} 个</small></div>
    <div className="debt-grid">
      {loans.map(l=>{
        const rows=byId.get(l.id)??[]
        const left=Math.round(liabilityCurrentBalance(l,transactions)*100)/100
        const principalCents=Math.round(l.balance*100)
        const paidCents=Math.max(0,principalCents-Math.round(left*100))
        const progress=principalCents>0?paidCents*100/principalCents:0
        const percent=left>0?Math.min(99.9,Math.round(progress*10)/10):100
        const info=[l.monthly_payment?`月供 ${money(l.monthly_payment)}`:'',left>0&&l.remaining_terms!=null?`剩 ${l.remaining_terms} 期`:''].filter(Boolean)
        return <section className="card loan-card" key={l.id}>
          <button className="loan-title" aria-label={`编辑${l.name}`} disabled={hidden} onClick={()=>edit({loan:l})}>
            <span className="loan-icon"><Glyph value={l.icon||'box'} size={21}/></span>
            <span className="min-w-0 flex-1"><b className="block truncate">{l.name}</b>
              {info.length>0&&<small>{info.join(' · ')}</small>}</span>
            {!hidden&&<Icon name="chevron" size={17}/>}
          </button>
          {l.note&&!hidden&&<small className="block mt-2">{l.note}</small>}
          <div className="debt-line loan-left">剩余本金 <b>{money(left)}</b></div>
          <progress aria-label={`${l.name}还款进度`} max={100} value={progress}/>
          <div className="debt-line"><small>{left>0?`已还 ${percent}%`:'已结清'}</small>
            <small>初始本金 {money(l.balance)}</small></div>
          <div className="loan-actions">
            <Payments rows={rows} hidden={hidden}/>
            {left>0&&!hidden&&<Link to="/add" state={{from:{pathname:'/liabilities'},loanId:l.id}}>记还款 <Icon name="chevron" size={14}/></Link>}
          </div>
        </section>
      })}
      {hasCredit&&<section className="card credit-card">
        <div className="loan-title"><span className="loan-icon"><Icon name="card"/></span>
          <div><b>旧信用账户</b><small className="block">按历史信用消费和还款汇总</small></div></div>
        <div className="debt-line loan-left">待还金额 <b>{money(credit)}</b></div>
        <Payments rows={creditRows} hidden={hidden}/>
        {!hidden&&<button className="mt-3 text-sm font-medium text-accent" data-close-credit onClick={()=>setClosing(true)}>停止信用管理 ›</button>}
      </section>}
    </div>
    {!loans.length&&!hasCredit&&<p className="card text-center text-sub text-sm">暂无负债账户</p>}
    {!!other.length&&<section className="card"><b>未关联账户的历史还款</b>
      <Payments rows={other} hidden={hidden}/></section>}
    <button className="debt-add" onClick={()=>edit({})}><Icon name="plus" size={18}/>添加负债</button>
    {editor&&<LoanEditor loan={editor.loan} close={()=>edit(undefined)}/>}
    {closing&&!hidden&&<CloseCredit close={()=>setClosing(false)}/>}
  </div>
}
