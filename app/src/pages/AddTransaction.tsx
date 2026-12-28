import { useEffect, useMemo, useRef, useState } from 'react'
import { Glyph, Icon } from '@/components/Icon'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '@/store/useStore'
import Modal from '@/components/Modal'
import { todayDateISO, nowLocalISO } from '@/lib/date'
import { fmtMoney } from '@/lib/money'
import { liabilityCurrentBalance } from '@/lib/calc'

type TxnType = 'expense' | 'income'
type Mode = TxnType | 'repayment'

const MODES: { key: Mode; label: string }[] = [
  { key: 'expense', label: '支出' },
  { key: 'income', label: '收入' },
  { key: 'repayment', label: '还款' },
]

interface EntryProps {
  onSaved?:()=>void
  markDirty?:()=>void
  inlineId?:string
  onFinish?:()=>void
}
export default function AddTransaction({onSaved,markDirty,inlineId,onFinish}:EntryProps={}) {
  const quick=!!onSaved
  const submitted=useRef(false)
  const [expanded,expand]=useState(false)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const editId = inlineId ?? params.get('edit')

  const categories = useStore((s) => s.categories)
  const transactions = useStore((s) => s.transactions)
  const liabilities = useStore((s) => s.liabilities)
  const location=useLocation()
  const requestedLoan=quick ? location.state?.loanId : undefined
  const initialLoan=liabilities.find(l=>l.kind==='loan'&&l.id===requestedLoan)
  const addTransaction = useStore((s) => s.addTransaction)
  const updateTransaction = useStore((s) => s.updateTransaction)
  const deleteTransaction = useStore((s) => s.deleteTransaction)

  const [mode, setMode] = useState<Mode>(requestedLoan?'repayment':'expense')
  // 还款档写出的交易仍是 expense，仅以 is_repayment + liability_id 区分
  const type: TxnType = mode === 'income' ? 'income' : 'expense'
  const [amountStr, setAmountStr] = useState(()=>initialLoan?.monthly_payment?String(initialLoan.monthly_payment):'')
  const [categoryId, setCategoryId] = useState('')
  const [repayLiabilityId, setRepayLiabilityId] = useState<string>(initialLoan?.id??'')
  const [payee, setPayee] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(todayDateISO())
  // 摊销：车险/年度会员等一次性支出，按区间分摊到每月成本（仅影响统计的成本口径）
  const [amortizeOn, setAmortizeOn] = useState(false)
  const [amortizeStartYm, setAmortizeStartYm] = useState(() => todayDateISO().slice(0, 7))
  const [amortizeMonths, setAmortizeMonths] = useState('12')
  const [showDelConfirm, setShowDelConfirm] = useState(false)

  const loanLiabilities = useMemo(
    () => liabilities.filter((l) => l.kind !== 'credit'),
    [liabilities]
  )
  const selectedLiability = loanLiabilities.find((l) => l.id === repayLiabilityId)

  // 历史上已有还款 / 投资转账交易：编辑时保留其标记，避免一保存就把旧账的口径改掉
  const [original]=useState(()=>transactions.find(t=>t.id===editId))
  const special=!!(original?.is_repayment||original?.is_investment_transfer||original?.is_balance_adjustment)
  const stale=!!editId&&(!original||transactions.find(t=>t.id===editId)!==original)

  useEffect(() => {
    const t = original
    if (!t) return
    setMode(t.type)
    setAmountStr(String(t.amount))
    setCategoryId(t.category_id || '')
    setRepayLiabilityId(t.liability_id || '')
    setPayee(t.payee || '')
    setNote(t.note || '')
    setDate(t.datetime.slice(0, 10))
    setAmortizeOn(!!t.amortize_months && !!t.amortize_start_ym)
    setAmortizeStartYm(t.amortize_start_ym || t.datetime.slice(0, 7))
    setAmortizeMonths(t.amortize_months ? String(t.amortize_months) : '12')
  }, [original])

  const expenseCats = useMemo(
    () => categories.filter((c) => c.type === 'expense').sort((a, b) => a.order - b.order),
    [categories]
  )
  const incomeCats = useMemo(
    () => categories.filter((c) => c.type === 'income').sort((a, b) => a.order - b.order),
    [categories]
  )
  const activeCats = type === 'income' ? incomeCats : expenseCats
  const compact=quick && activeCats.length>8
  const shown=compact&&!expanded ? activeCats.slice(0,7) : activeCats

  const amount = parseFloat(amountStr) || 0
  const isRepayMode = mode === 'repayment'
  // 历史特殊交易没有分类，也允许保存修改
  const validAmount=/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(amountStr)&&Number.isSafeInteger(Math.round(amount*100))
  const canAmortize = !special && amortizeOn && mode === 'expense'
  const validSchedule = !!amortizeStartYm && Number.isSafeInteger(+amortizeMonths) && +amortizeMonths>0 &&
    Number(amortizeStartYm.slice(0,4))*12+Number(amortizeStartYm.slice(5))+Number(amortizeMonths)-1<=120000
  const validSelection = isRepayMode ? !!selectedLiability : activeCats.some(c=>c.id===categoryId)
  // 修改还款时先扣除这笔旧记录，再核对可还金额。历史超额记录仍允许改备注或调低。
  const limit=useMemo(()=>{
    if(!selectedLiability)return undefined
    if(isRepayMode)return liabilityCurrentBalance(selectedLiability,transactions)
    if(!original?.is_repayment)return undefined
    return Math.max(original.amount,liabilityCurrentBalance(selectedLiability,transactions.filter(t=>t.id!==original.id)))
  },[selectedLiability,isRepayMode,original,transactions])
  const excess=limit!==undefined&&Math.round(amount*100)>Math.round(limit*100)
  const canSave = !excess && !stale && amount>0 && validAmount && !!date && (special || validSelection ||
    (!!original && original.type===type && !original.category_id && !categoryId)) && (!canAmortize || validSchedule)
  const months = Math.max(1, Math.floor(Number(amortizeMonths) || 0))
  const perMonth = canAmortize && months > 0 ? amount / months : 0
  const endYm = (() => {
    if (!canAmortize) return ''
    const [y, m] = amortizeStartYm.split('-').map(Number)
    const d = new Date(y, m - 1 + months - 1, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })()

  const switchMode = (m: Mode) => {
    if(m===mode)return
    expand(false)
    setMode(m)
    setCategoryId('')
    setAmortizeOn(false)
    if (m === 'repayment') {
      const first = loanLiabilities[0]
      setRepayLiabilityId((cur) => cur || first?.id || '')
      if (!amountStr) {
        const l = loanLiabilities.find((x) => x.id === repayLiabilityId) || first
        if (l?.monthly_payment) {setAmountStr(String(l.monthly_payment));markDirty?.()}
      }
    }
  }

  const chooseLiability = (l: (typeof loanLiabilities)[number]) => {
    markDirty?.()
    setRepayLiabilityId(l.id)
    if(l.id!==repayLiabilityId)setAmountStr(l.monthly_payment?String(l.monthly_payment):'')
  }

  const submit = () => {
    if (!canSave || submitted.current) return
    if(limit!==undefined&&(useStore.getState().liabilities!==liabilities||useStore.getState().transactions!==transactions))return
    if(editId && useStore.getState().transactions.find(t=>t.id===editId)!==original)return
    const dt = original ? date+original.datetime.slice(10) : `${date}T${nowLocalISO().slice(11)}`
    const base = {
      type,
      amount,
      currency: original?.currency ?? 'CNY' as const,
      fund_source: original?.fund_source ?? 'cash' as const,
      category_id: isRepayMode ? undefined : categoryId || undefined,
      payee: type === 'income' || isRepayMode ? original?.payee : payee || undefined,
      note: note || undefined,
      datetime: dt,
      ...(isRepayMode ? { is_repayment: true, liability_id: repayLiabilityId } : {}),
      amortize_start_ym: canAmortize ? amortizeStartYm : undefined,
      amortize_months: canAmortize ? months : undefined,
    }
    if (editId) {
      updateTransaction(special ? {id:editId,amount,datetime:dt,note:note||undefined} : { ...base, id: editId })
      if(onFinish)onFinish()
      else navigate('/transactions')
    } else {
      submitted.current=quick
      addTransaction(base)
      if(onSaved){onSaved();return}
      setAmountStr('')
      setPayee('')
      setNote('')
      setCategoryId('')
      setAmortizeOn(false)
    }
  }

  const onDelete = () => {
    if (!editId) return
    setShowDelConfirm(true)
  }

  return (
    <div className="space-y-3">
      {!quick&&<div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-main hidden md:block">{editId ? '编辑交易' : '记账'}</h1>
        {onFinish?<button onClick={onFinish} className="text-sm">取消编辑</button>:editId && (
          <button onClick={onDelete} className="text-sm" style={{ color: 'var(--danger-text)' }}>
            删除
          </button>
        )}
      </div>}

      {stale&&<p role="alert">记录已变化，请退出编辑后重新核对。</p>}
      {special?<p className="text-sm">{original?.is_balance_adjustment?
        `余额校准 · 编辑${original.type==='income'?'调增':'调减'}差额，金额为正数`:
        `${original?.is_repayment?'还款':'投资划转'} · 保留原交易类型和账户`}</p>:<div className="seg-quiet">
        {MODES.filter(m=>!editId||m.key!=='repayment').map((m) => (
          <button
            key={m.key}
            aria-pressed={mode===m.key}
            onClick={() => switchMode(m.key)}
            className={`seg-quiet-item whitespace-nowrap ${mode === m.key ? 'seg-quiet-item-active' : ''}`}
          >
            {m.label}
          </button>
        ))}
      </div>}

      {/* 金额输入 */}
      <div className={quick?'entry-amount':'card-2 px-4 py-3'}>
        <div className="flex items-center gap-2">
          <span className="text-2xl font-semibold text-main">¥</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="金额"
            aria-invalid={!!amountStr&&!validAmount}
            className="flex-1 min-w-0 bg-transparent text-3xl font-semibold text-main outline-none tabular-nums"
            placeholder="0.00"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
          />
        </div>
        {amountStr&&!validAmount&&<p className="field-error">请输入有效金额，最多保留两位小数</p>}
        {excess&&<p role="alert" className="field-error">还款金额超过剩余本金，请核对金额。</p>}
      </div>

      {special?null:isRepayMode ? (
        <div>
          <label className="label">偿还负债</label>
          {loanLiabilities.length === 0 ? (
            <p className="text-xs text-faint mt-1">暂无长期负债，请先到「负债」页添加</p>
          ) : (
            <>
              <div className="space-y-2">
                {loanLiabilities.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={repayLiabilityId===l.id}
                    onClick={() => chooseLiability(l)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-sm text-left"
                    style={
                      repayLiabilityId === l.id
                        ? {
                            borderColor: 'var(--accent)',
                            background: 'var(--accent-soft)',
                            color: 'var(--accent-strong)',
                          }
                        : { borderColor: 'var(--border)', color: 'var(--text-sub)' }
                    }
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Glyph value={l.icon ?? 'box'} size={18} />
                      <span className="truncate">{l.name}</span>
                    </span>
                    <span className="text-xs text-faint shrink-0 tabular-nums">
                      待还 {fmtMoney(liabilityCurrentBalance(l, transactions), 'CNY')}
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-faint mt-1.5">
                {selectedLiability?.monthly_payment?`参考月供 ${fmtMoney(selectedLiability.monthly_payment,'CNY')}，请核对还款金额`:'请填写实际还款金额'}
              </p>
            </>
          )}
        </div>
      ) : (
        <div>
          {!quick&&<label className="label">分类</label>}
          <div className="entry-cats grid grid-cols-4 gap-2">
            {shown.map((c) => (
              <button
                key={c.id}
                aria-pressed={categoryId===c.id}
                onClick={() => {setCategoryId(c.id);markDirty?.()}}
                className={`flex flex-col items-center gap-1 py-2 rounded-xl border text-xs transition ${
                  categoryId === c.id ? 'border-0 text-white' : 'border-soft text-sub hover:bg-card-2'
                }`}
                style={
                  !quick && categoryId === c.id
                    ? { background: 'var(--accent)', boxShadow: '0 4px 14px var(--accent-soft)' }
                    : undefined
                }
              >
                <span className="text-xl"><Glyph value={c.icon} size={20} /></span>
                <span>{c.name}</span>
              </button>
            ))}
            {compact&&<button aria-expanded={expanded} onClick={()=>expand(!expanded)}>
              <span>{expanded?<Icon name="chevronDown" size={20}/>:<svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.6">
                <rect x="2" y="2" width="16" height="16" rx="4"/><path d="M10 2v16M2 10h16"/>
              </svg>}</span>
              {expanded?'收起':'更多'}
            </button>}
          </div>
          {compact&&!expanded&&categoryId&&!shown.some(c=>c.id===categoryId)&&
            <small>已选：{activeCats.find(c=>c.id===categoryId)?.name}</small>}
          {activeCats.length === 0 && (
            <p className="text-xs text-faint mt-1">暂无分类，请到「设置 → 分类管理」添加</p>
          )}
        </div>
      )}

      {quick&&<div className="entry-fields">
        <label><Icon name="wallet" size={18}/>资金账户<span>现金</span></label>
        <label><Icon name="receipt" size={18}/>日期
          <input type="date" value={date} onChange={e=>{
            setDate(e.target.value)
            if(!amortizeOn&&e.target.value)setAmortizeStartYm(e.target.value.slice(0,7))
          }}/>
        </label>
        <label><Icon name="pin" size={18}/>备注<input placeholder="添加备注" value={note} onChange={e=>setNote(e.target.value)}/></label>
      </div>}
      <details className={quick?'entry-options':'contents'} open={!quick||undefined} hidden={special||(quick&&mode!=='expense')}>
      <summary className={quick?'':'hidden'}>商户与费用摊销{amortizeOn?' · 已启用':''}</summary>
      {quick&&<label className="entry-merchant">商户 / 对方<input value={payee} placeholder="可选" onChange={e=>setPayee(e.target.value)}/></label>}
      {/* 费用摊销：一次性支出按期间分摊为每月成本（仅支出；收入与还款不显示） */}
      {!special && mode === 'expense' && (
        <div className="space-y-2">
          <button
            type="button"
            aria-pressed={amortizeOn}
            onClick={() => {markDirty?.();setAmortizeOn((v) => !v)}}
            className="flex w-full items-center justify-between"
          >
            <span className="label">费用摊销</span>
            <span
              className="text-xs px-2 py-1 rounded-full"
              style={{
                background: amortizeOn ? 'var(--accent-soft)' : 'var(--card-2)',
                color: amortizeOn ? 'var(--accent-strong)' : 'var(--text-faint)',
              }}
            >
              {amortizeOn ? '已启用' : '未启用'}
            </span>
          </button>
          {amortizeOn && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">起始月份</label>
                  <input
                    type="month"
                    className="input"
                    value={amortizeStartYm}
                    onChange={(e) => setAmortizeStartYm(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">摊销期数（月）</label>
                  <input
                    type="number"
                    min={1}
                    className="input"
                    value={amortizeMonths}
                    onChange={(e) => setAmortizeMonths(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="12"
                  />
                </div>
              </div>
              {!validSchedule?<p className="field-error">请填写有效的起始月份和摊销期数</p>:<div
                className="card-2 text-sm"
                style={{ color: 'var(--accent-strong)', background: 'var(--accent-soft)' }}
              >
                <Icon name="pin" size={14} style={{ verticalAlign: '-2px' }} /> {amortizeStartYm} ~ {endYm} 共 {months} 个月，每月计入成本{' '}
                <strong>{fmtMoney(perMonth, 'CNY')}</strong>
                {amount > 0 && `（总额 ${fmtMoney(amount, 'CNY')}）`}。
                <br />
                结余、流水与现金余额仍按实际支付 <strong>{fmtMoney(amount, 'CNY')}</strong> 计算，费用摊销仅在统计页按成本口径单独列示。
              </div>}
            </>
          )}
        </div>
      )}

      </details>
      {!quick&&<div className="space-y-3">
        <div>
          <label className="label">日期</label>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {!special && mode === 'expense' && (
          <div>
            <label className="label">商户 / 对方</label>
            <input
              className="input"
              placeholder="如：麦当劳、房东"
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
            />
          </div>
        )}
        <div>
          <label className="label">备注</label>
          <input
            className="input"
            placeholder="可选"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>}

      <div className={quick?'entry-save':''}>
        <button onClick={submit} disabled={!canSave} className="btn-primary w-full h-12 text-base">
          {editId ? '保存修改' : isRepayMode ? '记录还款' : quick?'保存记录':'保存并继续记账'}
        </button>
      </div>

      {showDelConfirm && (
        <Modal
          title="删除交易"
          onClose={() => setShowDelConfirm(false)}
          footer={
            <>
              <button className="btn-ghost" onClick={() => setShowDelConfirm(false)}>
                取消
              </button>
              <button
                className="btn-primary"
                style={{ background: 'var(--danger)' }}
                onClick={() => {
                  if (!editId||stale||useStore.getState().transactions.find(t=>t.id===editId)!==original) return
                  deleteTransaction(editId)
                  setShowDelConfirm(false)
                  navigate('/transactions')
                }}
              >
                删除
              </button>
            </>
          }
        >
          <p className="text-sm text-sub">确定删除这笔交易吗？删除后不可恢复。</p>
        </Modal>
      )}
    </div>
  )
}
