import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from './Icon'

const tabs = [
  ['/', '首页', 'home'], ['/transactions', '流水', 'receipt'], ['/add', '记账', 'plus'],
  ['/statistics', '统计', 'chart'], ['/liabilities', '负债', 'wallet'],
] as const
const legacy = [['holdings','持仓'],['trades','记录'],['add','交易'],['dividends','分红']]

export default function VaultLayout() {
  const location = useLocation()
  const {pathname} = location
  const investing = pathname.startsWith('/invest/')
  const title = pathname==='/' ? '小金库' : investing ? '投资' :
    tabs.find(([url])=>url===pathname)?.[1] ?? '设置'
  useEffect(()=>{window.scrollTo(0,0)},[pathname])
  return <>
    <header className="vault-bar">
      <div className="vault-width">
        <div className="flex items-center gap-4">
          {window.self===window.top && <a href="https://lifehub.19950920.xyz/" className="text-sm text-sub">‹ LifeHub</a>}
          <Link to="/" className="hidden md:flex items-center gap-2 font-semibold text-lg"><Icon name="wallet"/>小金库</Link>
        </div>
        <strong className="md:hidden absolute left-1/2 -translate-x-1/2">{title}</strong>
        <nav aria-label="主导航">{tabs.map(([url,label,icon])=>
          <NavLink key={url} to={url} end aria-label={label}
            state={url==='/add'?{from:{pathname,search:location.search,hash:location.hash}}:undefined}>
            <Icon name={icon} size={21}/><span>{label}</span>
          </NavLink>)}</nav>
        <Link to="/settings" aria-label="设置" className="p-2"><Icon name="gear" size={21}/></Link>
      </div>
    </header>
    <main className="vault-width">
      {investing && <div className="flex justify-around mb-4">{legacy.map(([path,label])=>
        <NavLink key={path} to={'/invest/'+path} className={({isActive})=>isActive?'font-bold text-accent':''}>{label}</NavLink>)}</div>}
      {pathname==='/settings' && <Link className="card flex justify-between mb-4" to="/invest/holdings">旧版投资记录 <span>›</span></Link>}
      <Outlet/>
    </main>
  </>
}
