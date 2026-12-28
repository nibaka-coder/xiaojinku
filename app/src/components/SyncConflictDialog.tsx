import { useMemo } from 'react'
import { Icon } from '@/components/Icon'
import Modal from '@/components/Modal'
import { fmtMoney } from '@/lib/money'
import { isDailyExpense } from '@/lib/calc'
import { useStore } from '@/store/useStore'

function agoText(iso?: string | null): string {
  if (!iso) return '未知时间'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '未知时间'
  const mins = Math.floor((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins} 分钟前`
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} 小时前`
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function summarize(data: any) {
  const txns: any[] = data?.transactions ?? []
  const expense = txns
    .filter(isDailyExpense)
    .reduce((s, t) => s + (t.amount || 0), 0)
  return {
    txnCount: txns.length,
    secCount: (data?.securities ?? []).length,
    expense,
  }
}

// 冲突裁决：绝不静默覆盖，必须由用户二选一
export default function SyncConflictDialog({
  open,
  remote,
  busy,
  onUseRemote,
  onUseLocal,
  onCancel,
}: {
  open: boolean
  remote: any
  busy: boolean
  onUseRemote: () => void
  onUseLocal: () => void
  onCancel: () => void
}) {
  const info = useMemo(() => summarize(remote?.data), [remote])
  const local=useStore(s=>s.transactions.length)
  const example=useStore(s=>s.settings.isSeed===true)
  const remoteAt = remote?.updatedAt
  return (
    <Modal open={open} title="核对账本版本" onClose={onCancel}>
      <div className="space-y-3">
        <p className="text-sm text-sub">
          {remote?.data?'请选择保留哪份完整账本。两端记录不会自动合并。':'云端暂无账本。请确认是否将本机账本上传。'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="card-2 p-3">
            <div className="text-xs text-faint">云端版本 {remote?.version}</div>
            <div className="text-sm font-medium text-main">
              {info.txnCount} 笔流水 · {info.secCount} 只证券
            </div>
            <div className="text-xs text-faint">
              支出 {fmtMoney(info.expense, 'CNY')} · {agoText(remoteAt)}
            </div>
          </div>
          <div className="card-2 p-3">
            <div className="text-xs text-faint">本设备版本</div>
            <div className="text-sm font-medium text-main">{example?'示例账本 · ':''}{local} 笔流水</div>
          </div>
        </div>
        <div className="text-xs" style={{ color: 'var(--danger-text)' }}>
          <Icon name="warning" size={14} style={{ verticalAlign: '-2px' }} /> 选择后未被选中的一方数据将被覆盖，此操作不可撤销。建议先各导出一份备份。
        </div>
      </div>
      <div className="flex gap-2 mt-4">
        <button className="btn-ghost flex-1" onClick={onCancel} disabled={busy}>
          稍后处理
        </button>
        <button className="btn-danger flex-1" onClick={onUseRemote} disabled={busy||!remote?.data}>
          采用云端
        </button>
        <button className="btn-primary flex-1" onClick={onUseLocal} disabled={busy||!!remote?.data&&example}>
          上传本机
        </button>
      </div>
    </Modal>
  )
}
