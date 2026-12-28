import { useState } from 'react'
import { useStore } from '@/store/useStore'
import { useSyncStore } from '@/store/useSyncStore'
import { pull,listHistory,type HistoryRow } from '@/lib/syncService'
import SubPage from './SubPage'
import ConfirmDialog from '@/components/ConfirmDialog'
import {fmtDate,fmtTime} from '@/lib/date'

export default function Sync() {
  const sync = useStore((s) => s.settings.sync)
  const setSyncConfig = useStore((s) => s.setSyncConfig)
  const syncStatus = useSyncStore((s) => s.status)
  const syncError = useSyncStore((s) => s.lastError)
  const {review,restore,syncNow}=useSyncStore()
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState('')
  const [history,setHistory]=useState<HistoryRow[]>()
  const [selected,select]=useState<HistoryRow>()
  const busy=testing||syncStatus==='syncing'

  const test = async () => {
    setTesting(true)
    setTestMsg('')
    try{
      const r=await pull(sync)
      setTestMsg(r.data?'连接成功（服务器已有数据）':'连接成功（服务器暂无数据）')
    }catch{setTestMsg('连接失败，请核对地址、令牌及接口版本')}
    finally{setTesting(false)}
  }

  return (
    <SubPage title="云同步">
      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-medium text-main">自建服务器</h2>
          <button
            role="switch" aria-label="启用云同步" aria-checked={sync.enabled} disabled={busy}
            onClick={() => {setHistory(undefined);setTestMsg('');setSyncConfig({ enabled: !sync.enabled })}}
            className="text-xs px-2 py-1 rounded-full"
            style={{
              background: sync.enabled ? 'var(--accent-soft)' : 'var(--card-2)',
              color: sync.enabled ? 'var(--accent-strong)' : 'var(--text-faint)',
            }}
          >
            {sync.enabled ? '已启用' : '已关闭'}
          </button>
        </div>

        <details className="space-y-3">
        <summary className="cursor-pointer text-sm">连接设置</summary>
        <div>
          <label className="label">接口地址</label>
          <input
            className="input"
            placeholder="https://money.example.com/sync/api.php"
            disabled={sync.enabled||busy}
            value={sync.url}
            onChange={(e) => setSyncConfig({ url: e.target.value })}
          />
        </div>
        <div>
          <label className="label">访问令牌</label>
          <input
            className="input"
            type="password"
            disabled={sync.enabled||busy}
            placeholder="服务器上 token.txt 里的令牌"
            value={sync.token}
            onChange={(e) => setSyncConfig({ token: e.target.value })}
          />
        </div>
        {sync.enabled&&<p className="text-sm text-sub">修改连接信息前请关闭云同步。</p>}
        <button className="btn-outline w-full" onClick={test} disabled={busy||!sync.url}>测试连接</button>
        </details>

        <div className="flex gap-2">
          <button
            className="btn-outline flex-1"
            onClick={() => review()}
            disabled={!sync.enabled||!sync.url||busy}
          >
            核对版本
          </button>
          <button
            className="btn-outline flex-1"
            onClick={() => syncError?review():syncNow()}
            disabled={!sync.enabled||!sync.url||busy}
          >
            {syncStatus==='syncing'?'同步中…':'立即同步'}
          </button>
        </div>

        {testMsg && (
          <p
            className="text-xs"
            style={{ color: testMsg.startsWith('连接成功') ? 'var(--income-text)' : 'var(--danger-text)' }}
          >
            {testMsg}
          </p>
        )}
        {syncError && (
          <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
            同步失败：{syncError}
          </p>
        )}
        <p className="text-xs text-faint">
          {sync.lastSyncAt
            ? `最近同步：${sync.lastSyncAt.slice(0, 10)} ${sync.lastSyncAt.slice(11, 16)} · 服务器版本 ${sync.version}`
            : '尚未同步。首次连接时请选择要保留的账本。'}
        </p>
      </section>

      {sync.enabled&&sync.baseline&&<section className="card space-y-3">
        <h2>云端历史版本</h2>
        <button className="btn-outline w-full" disabled={busy} onClick={async()=>{
          setTesting(true)
          try{setHistory(await listHistory(sync));setTestMsg('')}
          catch{setTestMsg('读取历史版本失败，请重新核对连接')}
          finally{setTesting(false)}
        }}>查看最近 20 个版本</button>
        {history?.length===0&&<p className="text-sm text-sub">暂无可恢复版本</p>}
        {history?.map(row=><button key={row.revision} disabled={busy} className="btn-outline w-full"
          onClick={()=>select(row)}>版本 {row.version} · {row.updatedAt?`${fmtDate(row.updatedAt)} ${fmtTime(row.updatedAt)}`:'时间未知'} · {row.count} 笔</button>)}
      </section>}
      <ConfirmDialog open={!!selected} title="恢复历史版本" danger
        message={`将用版本 ${selected?.version} 的账本替换本机和云端记录，生成新版本。请先导出备份。`}
        confirmText="已备份，确认恢复" onCancel={()=>select(undefined)} onConfirm={()=>{
          if(!busy&&selected){setHistory(undefined);void restore(selected.revision)}
        }}/>
      <section className="card space-y-2">
        <p className="text-xs text-faint">
          登录验证通过后，打开、返回前台、修改账本及前台每 30 秒自动核对。两端都修改时暂停同步。云端账本和历史文件均为明文，请妥善保护。关闭同步后需重新核对版本。
        </p>
      </section>
    </SubPage>
  )
}
