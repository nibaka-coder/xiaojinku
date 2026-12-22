import { useEffect, useMemo, useState } from 'react'
import { Glyph, Icon } from '@/components/Icon'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '@/store/useStore'
import Modal from '@/components/Modal'
import { todayDateISO, nowLocalISO } from '@/lib/date'
import { fmtMoney } from '@/lib/money'

type TxnType = 'expense' | 'income'

const MODES: { key: TxnType; label: string }[] = [
  { key: 'expense', label: '支出' },
  { key: 'income', label: '收入' },
]

export default function AddTransaction() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const editId = params.get('edit')

  const categories = useStore((s) => s.categories)
  const transactions = useStore((s) => s.transactions)
  const addTransaction = useStore((s) => s.addTransaction)
  const updateTransaction = useStore((s) => s.updateTransaction)
  const deleteTransaction = useStore((s) => s.deleteTransaction)

  const [type, setType] = useState<TxnType>('expense')
  const [amountStr, setAmountStr] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [payee, setPayee] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(todayDateISO())
  // 摊销：车险/年度会员等一次性支出，按区间分摊到每月成本（仅影响统计的成本口径）
  const [amortizeOn, setAmortizeOn] = useState(false)
  const [amortizeStartYm, setAmortizeStartYm] = useState(() => todayDateISO().slice(0, 7))
  const [amortizeMonths, setAmortizeMonths] = useState('12')
  const [showMore, setShowMore] = useState(false)
  const [showDelConfirm, setShowDelConfirm] = useState(false)

  // 历史上已有还款 / 投资转账交易：编辑时保留其标记，避免一保存就把旧账的口径改掉
  const legacyFlags = useMemo(() => {
    const t = transactions.find((x) => x.id === editId)
    if (!t) return {}
    return {
      is_repayment: t.is_repayment,
      liability_id: t.liability_id,
      is_investment_transfer: t.is_investment_transfer,
    }
  }, [editId, transactions])

  useEffect(() => {
    if (!editId) return
    const t = transactions.find((x) => x.id === editId)
    if (!t) return
    setType(t.type)
    setAmountStr(String(t.amount))
    setCategoryId(t.category_id || '')
    setPayee(t.payee || '')
    setNote(t.note || '')
    setDate(t.datetime.slice(0, 10))
    setAmortizeOn(!!t.amortize_months && !!t.amortize_start_ym)
    setAmortizeStartYm(t.amortize_start_ym || t.datetime.slice(0, 7))
    setAmortizeMonths(t.amortize_months ? String(t.amortize_months) : '12')
  }, [editId, transactions])

  const expenseCats = useMemo(
    () => categories.filter((c) => c.type === 'expense').sort((a, b) => a.order - b.order),
    [categories]
  )
  const incomeCats = useMemo(
    () => categories.filter((c) => c.type === 'income').sort((a, b) => a.order - b.order),
    [categories]
  )
  const activeCats = type === 'income' ? incomeCats : expenseCats

  const amount = parseFloat(amountStr) || 0
  // 历史特殊交易没有分类，也允许保存修改
  const canSave = amount > 0 && (!!categoryId || !!legacyFlags.is_repayment || !!legacyFlags.is_investment_transfer)
  const canAmortize = amortizeOn && type === 'expense'
  const months = Math.max(1, Math.floor(Number(amortizeMonths) || 0))
  const perMonth = canAmortize && months > 0 ? amount / months : 0
  const endYm = (() => {
    if (!canAmortize) return ''
    const [y, m] = amortizeStartYm.split('-').map(Number)
    const d = new Date(y, m - 1 + months - 1, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })()

  const submit = () => {
    if (!canSave) return
    const dt = `${date}T${nowLocalISO().slice(11)}`
    const base = {
      type,
      amount,
      currency: 'CNY' as const,
      fund_source: 'cash' as const,
      category_id: categoryId || undefined,
      payee: type === 'income' ? undefined : payee || undefined,
      note: note || undefined,
      datetime: dt,
      ...legacyFlags,
      amortize_start_ym: canAmortize ? amortizeStartYm : undefined,
      amortize_months: canAmortize ? months : undefined,
    }
    if (editId) {
      updateTransaction({ ...base, id: editId })
      navigate('/transactions')
    } else {
      addTransaction(base)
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
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-main hidden md:block">{editId ? '编辑交易' : '记账'}</h1>
        {editId && (
          <button onClick={onDelete} className="text-sm" style={{ color: 'var(--danger-text)' }}>
            删除
          </button>
        )}
      </div>

      <div className="seg-quiet">
        {MODES.map((m) => (
          <button
            key={m.key}
            onClick={() => {
              setType(m.key)
              setCategoryId('')
            }}
            className={`seg-quiet-item whitespace-nowrap ${type === m.key ? 'seg-quiet-item-active' : ''}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* 金额输入 */}
      <div className="card-2 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-2xl font-semibold text-main">¥</span>
          <input
            type="text"
            inputMode="decimal"
            className="flex-1 min-w-0 bg-transparent text-3xl font-semibold text-main outline-none tabular-nums"
            placeholder="0.00"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.]/g, ''))}
          />
        </div>
      </div>

      <div>
        <label className="label">分类</label>
        <div className="grid grid-cols-4 gap-2">
          {activeCats.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategoryId(c.id)}
              className={`flex flex-col items-center gap-1 py-2 rounded-xl border text-xs transition ${
                categoryId === c.id ? 'border-0 text-white' : 'border-soft text-sub hover:bg-card-2'
              }`}
              style={
                categoryId === c.id
                  ? { background: 'var(--accent)', boxShadow: '0 4px 14px var(--accent-soft)' }
                  : undefined
              }
            >
              <span className="text-xl"><Glyph value={c.icon} size={20} /></span>
              <span>{c.name}</span>
            </button>
          ))}
        </div>
        {activeCats.length === 0 && (
          <p className="text-xs text-faint mt-1">暂无分类，请到「设置 → 分类管理」添加</p>
        )}
      </div>

      {/* 摊销：车险 / 年度会员等按区间分摊成本（仅支出；收入不显示） */}
      {type === 'expense' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setAmortizeOn((v) => !v)}
            className="flex w-full items-center justify-between"
          >
            <span className="label">按区间摊销（车险 / 会员等）</span>
            <span
              className="text-xs px-2 py-1 rounded-full"
              style={{
                background: amortizeOn ? 'var(--accent-soft)' : 'var(--card-2)',
                color: amortizeOn ? 'var(--accent-strong)' : 'var(--text-faint)',
              }}
            >
              {amortizeOn ? '已开启' : '关闭'}
            </span>
          </button>
          {amortizeOn && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">起摊月</label>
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
                    placeholder="如 12"
                  />
                </div>
              </div>
              <div
                className="card-2 text-sm"
                style={{ color: 'var(--accent-strong)', background: 'var(--accent-soft)' }}
              >
                <Icon name="pin" size={14} style={{ verticalAlign: '-2px' }} /> {amortizeStartYm} ~ {endYm} 共 {months} 个月，每月计入成本{' '}
                <strong>{fmtMoney(perMonth, 'CNY')}</strong>
                {amount > 0 && `（总额 ${fmtMoney(amount, 'CNY')}）`}。
                <br />
                结余、流水与现金余额仍按今日实际支出 <strong>{fmtMoney(amount, 'CNY')}</strong> 计算，摊销只在统计页单独展示成本口径。
              </div>
            </>
          )}
        </div>
      )}

      {/* 更多（日期 / 商户 / 备注），默认收起 */}
      <div>
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className="label flex w-full items-center justify-between"
        >
          <span>更多（日期{type === 'income' ? '' : ' / 商户'} / 备注）</span>
          <span className="text-faint">{showMore ? '收起 ▲' : '展开 ▼'}</span>
        </button>
        {showMore && (
          <div className="space-y-3 mt-2">
            <div>
              <label className="label">日期</label>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            {type !== 'income' && (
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
          </div>
        )}
      </div>

      <button onClick={submit} disabled={!canSave} className="btn-primary w-full h-12 text-base">
        {editId ? '保存修改' : '保存并继续记账'}
      </button>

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
                  if (!editId) return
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
