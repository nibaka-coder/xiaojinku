import { useEffect, useState } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import QuickEntry from './components/QuickEntry'
import { useStore } from './store/useStore'
import { useSyncStore, startSyncWatcher } from './store/useSyncStore'
import Layout from './components/VaultLayout'
import Home from './pages/Home'
import LockScreen from './components/LockScreen'
import LoadingScreen from './components/LoadingScreen'
import SyncConflictDialog from './components/SyncConflictDialog'
import AddTransaction from './pages/AddTransaction'
import Transactions from './pages/Transactions'
import Statistics from './pages/Statistics'
import Settings from './pages/Settings'
import Balance from './pages/settings/Balance'
import Liabilities from './pages/Liabilities'
import CategoriesPage from './pages/settings/CategoriesPage'
import DataPage from './pages/settings/DataPage'
import Appearance from './pages/settings/Appearance'
import Lock from './pages/settings/Lock'
import Fx from './pages/settings/Fx'
import InvestSettings from './pages/settings/Invest'
import SyncSettings from './pages/settings/Sync'
import Holdings from './pages/Holdings'
import Trades from './pages/Trades'
import AddInvestTxn from './pages/AddInvestTxn'
import DividendAssistant from './pages/DividendAssistant'
import { useSWUpdate } from './hooks/useSWUpdate'

// 根据设置应用浅/暗主题
function useTheme() {
  const theme = useStore((s) => s.settings.theme)
  useEffect(() => {
    const root = document.documentElement
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
      root.classList.toggle('dark', dark)
    }
    apply()
    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener('change', apply)
      return () => mq.removeEventListener('change', apply)
    }
  }, [theme])
}

export default function App() {
  const location=useLocation()
  const navigate=useNavigate()
  const quick=location.pathname==='/add' && !new URLSearchParams(location.search).get('edit')
  const background=quick && location.state?.from
  const [hydrated, setHydrated] = useState(() => useStore.persist.hasHydrated())
  const appLockEnabled = useStore((s) => s.settings.appLockEnabled)
  const [unlocked, setUnlocked] = useState(false)
  const locked=appLockEnabled&&!unlocked
  const conflict = useSyncStore((s) => s.conflict)
  const syncStatus = useSyncStore((s) => s.status)
  const resolveWithRemote = useSyncStore((s) => s.resolveWithRemote)
  const resolveWithLocal = useSyncStore((s) => s.resolveWithLocal)
  const dismissConflict = useSyncStore((s) => s.dismissConflict)
  const { hasUpdate, applyUpdate, dismiss } = useSWUpdate()
  useTheme()

  useEffect(() => {
    const unsub = useStore.persist.onFinishHydration(() => setHydrated(true))
    setHydrated(useStore.persist.hasHydrated())
    return unsub
  }, [])

  // 本机账本加载且通过应用锁后才启动同步。
  useEffect(() => {
    if (!hydrated||locked) return
    const stop=startSyncWatcher()
    const sync = useStore.getState().settings.sync
    if (sync.enabled && sync.url) useSyncStore.getState().syncNow()
    return stop
  }, [hydrated,locked])

  if (!hydrated) return <LoadingScreen />
  if (locked) return <LockScreen onUnlock={() => setUnlocked(true)} />

  return (
    <>
      {hasUpdate && (
        <div
          className="fixed top-2 left-2 right-2 z-50 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm shadow-lg"
          style={{ background: 'var(--accent-strong)', color: '#fff' }}
        >
          <span>发现新版本，刷新后生效</span>
          <div className="flex items-center gap-2 shrink-0">
            <button className="underline" onClick={applyUpdate}>
              刷新
            </button>
            <button onClick={dismiss} className="opacity-70 text-xs">
              忽略
            </button>
          </div>
        </div>
      )}
      <Routes location={quick ? background || '/' : location}>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/add" element={<AddTransaction key={location.search} />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/statistics" element={<Statistics />} />
          <Route path="/liabilities" element={<Liabilities />} />
          <Route path="/invest" element={<Navigate to="/invest/holdings" replace />} />
          <Route path="/invest/holdings" element={<Holdings />} />
          <Route path="/invest/trades" element={<Trades />} />
          <Route path="/invest/add" element={<AddInvestTxn />} />
          <Route path="/invest/dividends" element={<DividendAssistant />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/balance" element={<Balance />} />
          <Route path="/settings/liabilities" element={<Navigate to="/liabilities" replace />} />
          <Route path="/settings/categories" element={<CategoriesPage />} />
          <Route path="/settings/data" element={<DataPage />} />
          <Route path="/settings/appearance" element={<Appearance />} />
          <Route path="/settings/lock" element={<Lock />} />
          <Route path="/settings/fx" element={<Fx />} />
          <Route path="/settings/invest" element={<InvestSettings />} />
          <Route path="/settings/sync" element={<SyncSettings />} />
          <Route path="*" element={<Navigate to="/add" replace />} />
        </Route>
      </Routes>
      {quick && <QuickEntry onClose={()=>background ? navigate(-1) : navigate('/',{replace:true})}/>}
      <SyncConflictDialog
        open={!!conflict}
        remote={conflict?.state}
        busy={syncStatus === 'syncing'}
        onUseRemote={resolveWithRemote}
        onUseLocal={resolveWithLocal}
        onCancel={dismissConflict}
      />
    </>
  )
}
