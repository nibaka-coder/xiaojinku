import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { useStore } from '@/store/useStore'
import { useSyncStore } from '@/store/useSyncStore'

type Item = [url:string,label:string,icon:string,hint?:string]
function Rows({items}:{items:Item[]}) {
  return <div className="prefs-list">{items.map(([url,label,icon,hint])=>
    <Link key={url} to={url}>
      <span className="prefs-icon"><Icon name={icon} size={18}/></span>
      <span className="flex-1">{label}</span>
      {hint&&<small>{hint}</small>}
      <Icon name="chevron" size={16} className="text-sub"/>
    </Link>)}</div>
}

export default function Settings(){
  const {theme,appLockEnabled,lastBackupAt,sync,costBasis}=useStore(s=>s.settings)
  const {status,conflict,lastError}=useSyncStore()
  const syncHint=!sync.enabled?'未开启':!sync.url?'待配置':conflict?'同步冲突':
    status==='syncing'?'同步中':lastError?'同步异常':sync.lastSyncAt?'已开启':'待首次同步'
  const themeName={light:'浅色',dark:'深色',system:'跟随系统'}[theme]
  return <div className="prefs">
    <h1 className="hidden md:block text-2xl font-semibold">设置</h1>
    <div className="prefs-grid">
      <section>
        <h2>账本管理</h2>
        <Rows items={[
          ['/settings/balance','余额校准','wallet','核对现金余额'],
          ['/settings/categories','分类管理','folder','收入与支出'],
          ['/liabilities','负债账户','card','还款记录'],
        ]}/>
      </section>
      <section>
        <h2>同步与备份</h2>
        <Rows items={[
          ['/settings/sync','云同步','cloud',syncHint],
          ['/settings/data','备份与导入','box',lastBackupAt?`导出于 ${lastBackupAt.slice(0,10)}`:'尚未导出'],
        ]}/>
      </section>
      <section>
        <h2>外观与安全</h2>
        <Rows items={[
          ['/settings/appearance','外观与隐私','palette',themeName],
          ['/settings/lock','应用锁','lock',appLockEnabled?'已开启':'未开启'],
        ]}/>
      </section>
      <details className="prefs-legacy">
        <summary>旧版投资</summary>
        <Rows items={[
          ['/invest/holdings','投资记录','chart','小金库旧账'],
          ['/settings/invest','投资设置','gear',costBasis==='amortized'?'摊薄成本':'真实成本'],
          ['/settings/fx','汇率','exchange','美元与港元'],
        ]}/>
        <p>此处保留小金库原有投资数据，与 Portfolio 独立。</p>
      </details>
    </div>
  </div>
}
