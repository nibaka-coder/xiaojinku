import { useState } from 'react'
import { useStore } from '@/store/useStore'
import Modal from '@/components/Modal'
import ConfirmDialog from '@/components/ConfirmDialog'
import SubPage from './SubPage'
import { useSyncStore } from '@/store/useSyncStore'
import { EXPORT_FORMAT_VERSION, type ExportData } from '@/types'

function checkBackup(d:ExportData){
  if(d?.app!=='xiaojinku'||d.version!==EXPORT_FORMAT_VERSION||!Number.isFinite(Date.parse(d.exported_at))
    ||!Number.isFinite(d.settings?.cashOpening)||!Number.isFinite(d.settings?.fxRate?.rate)
    ||!Number.isFinite(d.settings?.hkdRate?.rate))return false
  for(const rows of [d.transactions,d.categories,d.liabilities,d.securities,d.investTxns]){
    if(!Array.isArray(rows)||rows.some(r=>typeof r?.id!=='string'||!r.id)
      ||new Set(rows.map(r=>r.id)).size!==rows.length)return false
  }
  return d.transactions.every(t=>Number.isFinite(t.amount)&&Number.isFinite(Date.parse(t.datetime))
    &&['income','expense'].includes(t.type)&&['cash','credit'].includes(t.fund_source))
    &&d.categories.every(c=>typeof c.name==='string'&&typeof c.icon==='string'&&['income','expense'].includes(c.type))
    &&d.liabilities.every(l=>typeof l.name==='string'&&Number.isFinite(l.balance)&&['loan','credit'].includes(l.kind))
    &&d.securities.every(s=>typeof s.name==='string'&&typeof s.code==='string')
    &&d.investTxns.every(t=>Number.isFinite(t.shares)&&Number.isFinite(t.price)&&Number.isFinite(Date.parse(t.datetime)))
}

function canReplace(){
  const {status,conflict}=useSyncStore.getState()
  return !useStore.getState().settings.sync.enabled && status==='idle'&&!conflict
}

export default function DataPage() {
  const exportData = useStore((s) => s.exportData)
  const importData = useStore((s) => s.importData)
  const resetToSeed = useStore((s) => s.resetToSeed)
  const clearAllData = useStore((s) => s.clearAllData)
  const lastBackupAt = useStore((s) => s.settings.lastBackupAt)
  const enabled=useStore(s=>s.settings.sync.enabled)
  const busy=useSyncStore(s=>s.status==='syncing'||!!s.conflict)
  const blocked=enabled||busy
  const [preview,setPreview]=useState<{data:ExportData;before:ReturnType<typeof useStore.getState>}>()

  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [exportText, setExportText] = useState('')
  const [toast, setToast] = useState('')
  const showToast = (m: string) => {
    setToast(m)
    setTimeout(() => setToast(''), 2200)
  }
  const copyText = (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(
          () => showToast('已复制到剪贴板'),
          () => fallbackCopy(text)
        )
      } else fallbackCopy(text)
    } catch {
      fallbackCopy(text)
    }
  }
  const fallbackCopy = (text: string) => {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
      showToast('已复制到剪贴板')
    } catch {
      showToast('复制失败，请手动选择文本复制')
    }
  }
  const onImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file||!canReplace())return
    const before=useStore.getState()
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const d = JSON.parse(String(reader.result))
        if(checkBackup(d))setPreview({data:d,before})
        else showToast('需要完整的小金库格式 3 备份，未导入')
      } catch {
        showToast('解析失败，请检查文件')
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }
  const handleExport = () => {
    const data = exportData()
    const json = JSON.stringify(data, null, 2)
    try {
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `xiaojinku-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      /* 受限环境下载被拦截，改用弹窗复制 */
    }
    useStore.getState().markBackup()
    setExportText(json)
  }
  const backupText = lastBackupAt
    ? `${lastBackupAt.slice(0, 10)}（${Math.floor(
        (Date.now() - new Date(lastBackupAt).getTime()) / 86400000
      )} 天前）`
    : '从未备份'

  return (
    <SubPage title="数据备份与导入">
      <section className="card space-y-3">
        <h2>本机备份</h2>
        <p className="text-sm text-sub">导出文件包含明文账本和旧版投资记录，请妥善保存。导出后请检查文件是否下载成功。</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-outline" onClick={handleExport}>
            导出 JSON
          </button>
          <label className="btn-outline text-center cursor-pointer" aria-disabled={blocked}>
            导入 JSON
            <input
              type="file"
              disabled={blocked}
              accept="application/json"
              className="hidden"
              onChange={onImportFile}
            />
          </label>
        </div>
        <p className="text-xs text-faint">上次导出：{backupText}</p>
        {blocked&&<p className="text-sm text-sub">导入或重置前请先完成同步并关闭云同步，避免覆盖其他设备的记录。</p>}
      </section>

      <details className="card space-y-3">
        <summary className="cursor-pointer">清空与重置</summary>
        <p className="text-sm text-sub">以下操作会替换当前账本，无法撤销。请先导出备份。</p>
        <button
          disabled={blocked}
          className="btn-outline w-full text-red-500"
          onClick={() => setConfirmClear(true)}
        >
          清空全部数据（留空账本）
        </button>
        <button disabled={blocked} className="btn-outline w-full" onClick={() => setConfirmReset(true)}>
          清空并恢复示例数据
        </button>
      </details>
      {preview&&<ConfirmDialog open title="确认替换本机账本" danger
        message={`备份日期 ${preview.data.exported_at.slice(0,10)}，含 ${preview.data.transactions.length} 笔流水、${preview.data.liabilities.length} 个负债账户、${preview.data.investTxns.length} 笔投资交易。将替换本机记录，请先备份。`}
        confirmText="已备份，确认替换" onCancel={()=>setPreview(undefined)} onConfirm={()=>{
          if(!canReplace()||useStore.getState()!==preview.before)return showToast('本机状态有变化，请重新选择文件')
          importData(preview.data)
          showToast('已导入，请核对账本')
        }}/>}

      {exportText && (
        <Modal title="导出数据（JSON）" onClose={() => setExportText('')}>
          <p className="text-xs text-faint mb-2">
            若上方未自动下载，可点击下方「复制」并在本机保存为 <code>.json</code> 文件。
          </p>
          <textarea
            readOnly
            value={exportText}
            className="input h-56 w-full font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="flex gap-2 mt-3">
            <button className="btn-primary flex-1" onClick={() => copyText(exportText)}>
              复制全部
            </button>
            <button className="btn-ghost flex-1" onClick={() => setExportText('')}>
              关闭
            </button>
          </div>
        </Modal>
      )}

      {toast && (
        <div className="fixed left-1/2 top-20 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-sage-600 text-white text-sm shadow-lg">
          {toast}
        </div>
      )}

      <ConfirmDialog
        open={confirmReset}
        title="清空并恢复示例数据"
        danger
        message="将清空全部数据并恢复为示例数据，此操作不可撤销。确定继续吗？"
        confirmText="确认清空"
        onConfirm={()=>{if(canReplace())resetToSeed()}}
        onCancel={() => setConfirmReset(false)}
      />
      <ConfirmDialog
        open={confirmClear}
        title="清空全部数据"
        danger
        message="将删除全部流水、负债与投资记录，保留分类设置，得到一个可以直接开始记账的空账本。此操作不可撤销，建议先导出备份。"
        confirmText="确认清空"
        onConfirm={()=>{if(canReplace())clearAllData()}}
        onCancel={() => setConfirmClear(false)}
      />
    </SubPage>
  )
}
