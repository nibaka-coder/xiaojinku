import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { idbStorage } from '@/lib/storage'
import { uid } from '@/lib/id'
import { nowLocalISO } from '@/lib/date'
import {cashBalance, creditLiability} from '@/lib/calc'
import { hashPin } from '@/lib/pin'
import { getInitialState, type InitialState } from '@/lib/seed'
import { ledgerSettingsOf, deviceSettingsOf } from '@/lib/ledger'
import type {
  Liability,
  Category,
  Transaction,
  Settings,
  ExportData,
  Currency,
  FundSource,
  ThemeMode,
  SyncConfig,
} from '@/types'
// 注意：这是值不是类型，不能放进上面的 import type（否则运行时被擦除）
import { EXPORT_FORMAT_VERSION } from '@/types'

type NewLiability = Omit<Liability, 'id' | 'created_at' | 'updated_at'>
type UpdateLiability = Partial<NewLiability> & { id: string }
type NewCategory = Omit<Category, 'id' | 'order'>
type UpdateCategory = Partial<Omit<Category, 'id'>> & { id: string }
type NewTransaction = Omit<Transaction, 'id' | 'created_at' | 'updated_at'>
type UpdateTransaction = Partial<NewTransaction> & { id: string }

interface AppState extends InitialState {
  addLiability: (data: NewLiability) => void
  updateLiability: (data: UpdateLiability) => void
  deleteLiability: (id: string) => void

  addCategory: (data: NewCategory) => void
  updateCategory: (data: UpdateCategory) => void
  deleteCategory: (id: string) => void

  addTransaction: (data: NewTransaction) => void
  updateTransaction: (data: UpdateTransaction) => void
  deleteTransaction: (id: string) => void
  closeCredit: (actualCents:number) => void

  setDefaultCurrency: (c: Currency) => void
  setTheme: (t: ThemeMode) => void
  setCashOpening: (n: number) => void

  setPin: (pin: string) => void
  verifyPin: (pin: string) => boolean
  enableLock: (pin: string) => void
  disableLock: () => void

  exportData: () => ExportData
  importData: (d: ExportData) => void
  resetToSeed: () => void
  // 清空全部数据，保留一个空账本（不含示例数据）
  clearAllData: () => void

  // 云同步（自建服务器）
  setSyncConfig: (patch: Partial<SyncConfig>) => void
  markBackup: () => void
  markSynced: (version: number, baseline?:SyncConfig['baseline']) => void
  applyRemote: (d: ExportData, version: number, baseline?:SyncConfig['baseline']) => void
}

export type { SyncConfig }

const touch = () => nowLocalISO()

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...getInitialState(),

      addLiability: (data) =>
        set((s) => ({
          liabilities: [
            ...s.liabilities,
            { ...data, id: uid('liab_'), created_at: touch(), updated_at: touch() } as Liability,
          ],
          settings: { ...s.settings, isSeed: false },
        })),

      updateLiability: (data) =>
        set((s) => ({
          liabilities: s.liabilities.map((l) =>
            l.id === data.id ? ({ ...l, ...data, updated_at: touch() } as Liability) : l
          ),
        })),

      deleteLiability: (id) =>
        set((s) => ({ liabilities: s.liabilities.filter((l) => l.id !== id) })),

      addCategory: (data) =>
        set((s) => {
          const maxOrder = Math.max(0, ...s.categories.map((c) => c.order))
          return {
            categories: [
              ...s.categories,
              { ...data, id: uid('cat_'), order: maxOrder + 1 } as Category,
            ],
            settings: { ...s.settings, isSeed: false },
          }
        }),

      updateCategory: (data) =>
        set((s) => ({
          categories: s.categories.map((c) =>
            c.id === data.id ? ({ ...c, ...data } as Category) : c
          ),
        })),

      deleteCategory: (id) =>
        set((s) => ({
          categories: s.categories.filter((c) => c.id !== id),
          transactions: s.transactions.map((t) =>
            t.category_id === id ? { ...t, category_id: undefined } : t
          ),
        })),

      addTransaction: (data) =>
        set((s) => ({
          transactions: [
            ...s.transactions,
            { ...data, id: uid('txn_'), created_at: touch(), updated_at: touch() } as Transaction,
          ],
          settings: { ...s.settings, isSeed: false },
        })),

      updateTransaction: (data) =>
        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.id === data.id ? ({ ...t, ...data, updated_at: touch() } as Transaction) : t
          ),
        })),

      deleteTransaction: (id) =>
        set((s) => ({
          transactions: s.transactions.filter((t) => t.id !== id),
        })),

      closeCredit: (actualCents) => {
        const {transactions,liabilities,settings}=get()
        const delta=actualCents-Math.round(cashBalance(transactions,settings.cashOpening)*100)
        if(!Number.isSafeInteger(actualCents)||!Number.isSafeInteger(delta)
          ||creditLiability(transactions,Infinity,liabilities)<=0)return
        const now=touch()
        // 部分旧备份只有信用流水，没有对应的信用池记录。
        const archived:Liability[]=liabilities.some(l=>l.kind==='credit')
          ? liabilities.map(l=>l.kind==='credit'?{...l,creditClosedAt:now,updated_at:now}:l)
          : [...liabilities,{id:uid('liab_'),kind:'credit',name:'旧信用账户',balance:0,currency:'CNY',
              created_at:now,updated_at:now,creditClosedAt:now}]
        // 同一次持久化与同步提交停用时间和可选差额，不构造虚假还款。
        set({
          liabilities:archived,
          transactions:delta===0?transactions:[...transactions,{
            id:uid('txn_'),datetime:now,created_at:now,updated_at:now,
            type:delta>0?'income':'expense',amount:Math.abs(delta)/100,currency:'CNY',
            fund_source:'cash',is_balance_adjustment:true,note:'停止信用管理时校准现金',
          }],
          settings:{...settings,isSeed:false},
        })
      },

      setDefaultCurrency: (c) =>
        set((s) => ({ settings: { ...s.settings, defaultCurrency: c } })),

      setTheme: (t) => set((s) => ({ settings: { ...s.settings, theme: t } })),

      setCashOpening: (n) =>
        set((s) => ({ settings: { ...s.settings, cashOpening: n, isSeed:false } })),


      setPin: (pin) =>
        set((s) => ({
          settings: { ...s.settings, pinHash: hashPin(pin), appLockEnabled: true },
        })),

      verifyPin: (pin) => {
        const h = get().settings.pinHash
        if (!h) return false
        return h === hashPin(pin)
      },

      enableLock: (pin) =>
        set((s) => ({
          settings: { ...s.settings, pinHash: hashPin(pin), appLockEnabled: true },
        })),

      disableLock: () =>
        set((s) => ({
          settings: { ...s.settings, pinHash: undefined, appLockEnabled: false },
        })),

      exportData: () => {
        const s = get()
        return {
          app: 'xiaojinku',
          version: EXPORT_FORMAT_VERSION,
          exported_at: touch(),
          liabilities: s.liabilities,
          categories: s.categories,
          transactions: s.transactions,
          securities: s.securities,
          investTxns: s.investTxns,
          // 只带账本级设置：sync.token / pinHash / 应用锁 / 主题不进备份文件
          settings: ledgerSettingsOf(s.settings),
        }
      },

      importData: (d) =>
        set((s) => ({
          liabilities: d.liabilities ?? [],
          categories: d.categories ?? [],
          transactions: d.transactions ?? [],
          securities: d.securities ?? [],
          investTxns: d.investTxns ?? [],
          // 导入他人/他设备的数据时，账本字段采用导入值，设备本地配置一律保留本机：
          // sync（服务器地址与令牌）、lastBackupAt、pinHash、应用锁开关、主题、分红扫描时间。
          // 否则导入一份他设备的备份会把本机的同步凭证改掉、甚至用陌生 PIN 把用户锁在门外。
          settings: {
            ...(d.settings ?? getInitialState().settings),
            ...deviceSettingsOf(s.settings),
          },
        })),

      resetToSeed: () =>
        set((s) => {
          const seed=getInitialState()
          return {...seed,settings:{...seed.settings,...deviceSettingsOf(s.settings)}}
        }),

      // 清空全部数据，保留一个空账本（不重新生成示例数据）
      // 注意：保留分类——分类是账本结构而非记录，删掉会导致无法记账；
      // 同时保留同步/外观/应用锁等本机配置。
      clearAllData: () =>
        set((s) => ({
          liabilities: [],
          transactions: [],
          securities: [],
          investTxns: [],
          settings: {
            ...s.settings,
            cashOpening: 0,
            appLockEnabled: s.settings.appLockEnabled,
            pinHash: s.settings.pinHash,
            // 用户主动清空的账本不再是「未动过的示例数据」
            isSeed: false,
          },
        })),

      setSyncConfig: (patch) =>
        set((s) => {
          const sync={ ...s.settings.sync, ...patch }
          if(!sync.enabled||sync.url!==s.settings.sync.url||sync.token!==s.settings.sync.token)delete sync.baseline
          return {settings:{...s.settings,sync}}
        }),

      markBackup: () =>
        set((s) => ({ settings: { ...s.settings, lastBackupAt: touch() } })),

      markSynced: (version,baseline) =>
        set((s) => ({
          settings: {
            ...s.settings,
            sync: { ...s.settings.sync, version, baseline, lastSyncAt: touch() },
          },
        })),

      // 应用服务器数据（用于拉取/冲突时选择服务器版本）
      applyRemote: (d, version,baseline) =>
        set((s) => ({
          liabilities: d.liabilities ?? [],
          categories: d.categories ?? [],
          transactions: d.transactions ?? [],
          securities: d.securities ?? [],
          investTxns: d.investTxns ?? [],
          // 同 importData：账本字段取自远端，设备本地配置一律以本机为准，
          // 只更新同步版本号与时间。
          settings: {
            ...(d.settings ?? s.settings),
            ...deviceSettingsOf(s.settings),
            sync: { ...s.settings.sync, version, baseline, lastSyncAt: touch() },
          },
        })),
    }),
    {
      name: 'xiaojinku-store',
      version: 6,
      storage: createJSONStorage(() => idbStorage),
      // 版本升级时补默认值/修正旧数据，避免缺字段或废弃枚举导致崩溃（保留其余数据）
      migrate: (persisted: any, version: number) => {
        if (version < 3 && persisted?.settings) {
          persisted.settings.hkdRate =
            persisted.settings.hkdRate ?? { rate: 0.915, updated_at: new Date().toISOString(), manual: true }
        }
        // v4：投资交易类型「建仓(open)」已并入「买入(buy)」，旧数据迁移，否则持仓会漏算
        if (version < 4 && Array.isArray(persisted?.investTxns)) {
          persisted.investTxns = persisted.investTxns.map((t: any) =>
            t && t.type === 'open' ? { ...t, type: 'buy' } : t
          )
        }
        // v5：新增云同步配置与备份时间戳
        if (version < 5 && persisted?.settings) {
          persisted.settings.sync = persisted.settings.sync ?? {
            enabled: false,
            url: '',
            token: '',
            version: 0,
          }
          // 兼容早期把 lastBackupAt 放在 sync 里的情况
          if (!persisted.settings.lastBackupAt && persisted.settings.sync?.lastBackupAt) {
            persisted.settings.lastBackupAt = persisted.settings.sync.lastBackupAt
          }
          delete persisted.settings.sync.lastBackupAt
        }
        // v6：持仓成本口径 + 分红助手（分红现金计入净资产依赖这两项，缺字段需补默认值）
        if (version < 6 && persisted?.settings) {
          persisted.settings.costBasis = persisted.settings.costBasis ?? 'actual'
          persisted.settings.dividendIgnored = persisted.settings.dividendIgnored ?? []
        }
        return persisted
      },
      partialize: (s) => ({
        liabilities: s.liabilities,
        categories: s.categories,
        transactions: s.transactions,
        securities: s.securities,
        investTxns: s.investTxns,
        settings: s.settings,
      }),
    }
  )
)
