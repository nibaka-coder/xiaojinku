import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'

// 子页统一外壳：默认左上角返回设置首页 + 标题；
// backTo={null} 用于已独立成一级模块的页面（如负债页），不显示返回设置
export default function SubPage({
  title,
  children,
  backTo = '/settings',
}: {
  title: string
  children: ReactNode
  backTo?: string | null
}) {
  return (
    <div className="prefs-sub space-y-4">
      <div className="prefs-heading flex items-center gap-2">
        {backTo && (
          <Link className="prefs-back" to={backTo} aria-label="返回设置">
            <Icon name="chevron" size={18} className="rotate-180"/>
          </Link>
        )}
        <h1 className="text-lg font-semibold text-main truncate">{title}</h1>
      </div>
      {children}
    </div>
  )
}

export function Row({
  label,
  value,
  valueColor,
}: {
  label: string
  value: string
  valueColor?: string
}) {
  return (
    <div className="flex justify-between items-center">
      <span className="text-sub">{label}</span>
      <span className="font-semibold" style={{ color: valueColor ?? 'var(--text)' }}>
        {value}
      </span>
    </div>
  )
}
