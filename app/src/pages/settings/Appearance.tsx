import { useStore } from '@/store/useStore'
import { Glyph } from '@/components/Icon'
import SubPage from './SubPage'
import type { ThemeMode } from '@/types'
import { useState } from 'react'
import { hideSummary,setHideSummary } from '@/lib/privacy'

export default function Appearance() {
  const theme = useStore((s) => s.settings.theme)
  const setTheme = useStore((s) => s.setTheme)
  const [masked,mask]=useState(hideSummary)
  const [error,showError]=useState(false)

  return (
    <SubPage title="外观与隐私">
      <section className="card space-y-3">
        <h2>显示主题</h2>
        <div className="prefs-themes">
          {(
            [
              ['light', '浅色', 'sun'],
              ['dark', '深色', 'moon'],
              ['system', '跟随系统', 'smartphone'],
            ] as [ThemeMode, string, string][]
          ).map(([m, label, icon]) => (
            <button
              key={m}
              onClick={() => setTheme(m)}
              aria-pressed={theme===m}
            >
              <Glyph value={icon} size={15} /> {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-faint">
          「跟随系统」会随手机 / 电脑的深浅色设置自动切换。
        </p>
      </section>
      <section className="card space-y-3">
        <button className="prefs-toggle" role="switch" aria-checked={masked} onClick={()=>{
          try{setHideSummary(!masked);mask(!masked);showError(false)}catch{showError(true)}
        }}>默认隐藏首页和负债金额<span/></button>
        <p className="text-xs text-sub">仅在本机生效。点眼睛可临时查看，重新进入页面时恢复默认。流水、统计及余额设置仍会显示金额。</p>
        {error&&<p role="alert">浏览器未允许保存偏好，请检查本机存储权限。</p>}
      </section>
    </SubPage>
  )
}
