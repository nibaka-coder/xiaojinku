import { useMemo, useState } from 'react'
import ConfirmDialog from '@/components/ConfirmDialog'
import { useStore } from '@/store/useStore'
import { cashBalance, creditLiability, liabilitiesTotal, netWorth } from '@/lib/calc'
import { fmtMoney } from '@/lib/money'
import SubPage, { Row } from './SubPage'

export default function Balance() {
  const transactions = useStore((s) => s.transactions)
  const liabilities = useStore((s) => s.liabilities)
  const cashOpening = useStore((s) => s.settings.cashOpening)
  const setCashOpening = useStore((s) => s.setCashOpening)
  const [draft,setDraft]=useState<{base:number;text:string}>()
  const [confirm,ask]=useState(false)
  const text=draft?.text??String(cashOpening)
  const amount=Number(text)
  const valid=/^-?(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(text)&&Number.isSafeInteger(Math.round(amount*100))
  const stale=!!draft&&draft.base!==cashOpening
  const ready=valid&&!stale&&amount!==cashOpening

  const cash = useMemo(() => cashBalance(transactions, cashOpening), [transactions, cashOpening])
  const credit = useMemo(() => creditLiability(transactions), [transactions])
  const liabTotal = useMemo(
    () => liabilitiesTotal(liabilities, transactions),
    [liabilities, transactions]
  )
  const nw = useMemo(
    () => netWorth(transactions, liabilities, cashOpening),
    [transactions, liabilities, cashOpening]
  )

  return (
    <SubPage title="资产与余额">
      <section className="card space-y-3">
        <Row label="现金余额" value={fmtMoney(cash, 'CNY')} />
        <Row label="信用贷款负债" value={fmtMoney(credit, 'CNY')} valueColor="var(--credit-text)" />
        <Row label="长期负债（车贷等）" value={fmtMoney(liabTotal, 'CNY')} valueColor="var(--danger-text)" />
        <div className="border-t border-soft pt-3 flex justify-between items-center">
          <span className="text-main font-medium">净资产</span>
          <span className="font-semibold text-main">{fmtMoney(nw, 'CNY')}</span>
        </div>
      </section>

      <section className="card space-y-2">
        <h2 className="font-medium text-main">期初现金余额</h2>
        <p className="text-xs text-sub">
          开始记账那天，你银行卡 / 微信 / 支付宝里已有的钱。之后每一笔收支都会在此基础上加减。
        </p>
        <input
          aria-label="期初现金余额"
          inputMode="decimal"
          className="input"
          value={text}
          onChange={e=>setDraft({base:draft?.base??cashOpening,text:e.target.value})}
        />
        {stale?<p role="alert">期初余额已变化，请取消修改后重新核对。</p>:
          !valid?<p role="alert">请输入有效金额，最多两位小数。</p>:
          ready&&<p className="text-sm text-sub">调整后现金 {fmtMoney(cash+amount-cashOpening,'CNY')} · 净资产 {fmtMoney(nw+amount-cashOpening,'CNY')}</p>}
        {draft&&<div className="flex gap-2">
          <button className="btn-ghost flex-1" onClick={()=>setDraft(undefined)}>取消修改</button>
          <button className="btn-primary flex-1" disabled={!ready} onClick={()=>ask(true)}>保存余额</button>
        </div>}
      </section>
      <ConfirmDialog open={confirm} title="调整期初现金" message={stale?'期初余额已变化，本次修改不会保存。':
        `期初现金将从 ${fmtMoney(cashOpening,'CNY')} 改为 ${fmtMoney(amount,'CNY')}。历史现金和净资产会一起变化，已有流水保持不变。`}
        confirmText="确认保存" onCancel={()=>ask(false)} onConfirm={()=>{
          if(!ready||useStore.getState().settings.cashOpening!==draft?.base)return
          setCashOpening(amount)
          setDraft(undefined)
        }}/>
    </SubPage>
  )
}
