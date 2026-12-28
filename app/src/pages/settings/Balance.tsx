import { useMemo, useState } from 'react'
import ConfirmDialog from '@/components/ConfirmDialog'
import { useStore } from '@/store/useStore'
import { cashBalance, netWorth } from '@/lib/calc'
import { nowLocalISO } from '@/lib/date'
import { fmtCNY } from '@/lib/money'
import SubPage, { Row } from './SubPage'

export default function Balance() {
  const transactions = useStore(s=>s.transactions)
  const liabilities = useStore(s=>s.liabilities)
  const opening = useStore(s=>s.settings.cashOpening)
  const cash = useMemo(()=>cashBalance(transactions,opening),[transactions,opening])
  const net = useMemo(()=>netWorth(transactions,liabilities,opening),[transactions,liabilities,opening])
  const [draft,setDraft]=useState<{base:number;text:string}>()
  const [note,setNote]=useState('')
  const [confirm,ask]=useState(false)
  const [saved,setSaved]=useState(false)
  const text=draft?.text??''
  const amount=Number(text)
  const cents=Math.round(amount*100)
  const delta=cents-Math.round(cash*100)
  const stale=!!draft&&draft.base!==cash
  const valid=/^-?(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(text)
    && Number.isSafeInteger(cents)&&Number.isSafeInteger(delta)
  const ready=valid&&!stale&&delta!==0
  const difference=fmtCNY(delta/100,{sign:true})
  function reset(){
    setDraft(undefined)
    setNote('')
  }
  function save(){
    const state=useStore.getState()
    if(!ready||cashBalance(state.transactions,state.settings.cashOpening)!==draft?.base)return
    state.addTransaction({
      datetime:nowLocalISO(),type:delta>0?'income':'expense',amount:Math.abs(delta)/100,
      fund_source:'cash',currency:'CNY',is_balance_adjustment:true,note:note.trim()||undefined,
    })
    reset()
    setSaved(true)
  }
  return <SubPage title="余额校准">
    <section className="card space-y-3">
      <h2 className="text-sm text-sub">当前现金余额</h2>
      <strong className="block text-3xl" data-cash>{fmtCNY(cash)}</strong>
      <Row label="净资产" value={fmtCNY(net)}/>
    </section>
    <section className="card space-y-4">
      <label className="block">实际现金余额（元）
        <input aria-label="实际现金余额" inputMode="decimal" className="input mt-2"
          placeholder="银行卡、微信、支付宝及现金合计" value={text}
          onChange={e=>{setSaved(false);setDraft({base:draft?.base??cash,text:e.target.value})}}/>
      </label>
      <input className="input" aria-label="校准备注" placeholder="备注（可选）" value={note}
        onChange={e=>{setSaved(false);setNote(e.target.value)}}/>
      {stale?<p role="alert">现金余额已变化，请取消修改后重新核对。</p>:
        text&&!valid?<p role="alert">请输入有效金额，最多两位小数。</p>:
        ready?<div className="space-y-2 text-sm">
          <Row label="校准差额" value={difference} valueColor="var(--accent-strong)"/>
          <Row label="校准后净资产" value={fmtCNY(net+delta/100)}/>
        </div>:valid&&<p role="status">余额一致，无需校准。</p>}
      <p className="text-sm text-sub">确认后按当前时间记录差额，不计入日常收支。可在流水中筛选「余额校准」并编辑或删除。</p>
      <div className="flex gap-2">
        {(draft||note)&&<button className="btn-ghost flex-1" onClick={reset}>取消修改</button>}
        <button className="btn-primary flex-1" disabled={!ready} onClick={()=>ask(true)}>校准余额</button>
      </div>
      {saved&&<p role="status">已校准，差额已记入流水。</p>}
    </section>
    <ConfirmDialog open={confirm} title="确认校准余额" message={stale?'余额已变化，本次校准不会保存。':
      `现金余额将从 ${fmtCNY(cash)} 调整为 ${fmtCNY(amount)}，新增一笔 ${difference} 的校准流水。`}
      confirmText="确认校准" onCancel={()=>ask(false)} onConfirm={save}/>
  </SubPage>
}
