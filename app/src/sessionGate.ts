/// <reference types="vite/client" />
// 客户端遮挡仅用于保护已加载的页面；服务器访问控制由站点统一网关承担。
export function protectPage(mount: (root: HTMLElement) => void) {
  const root = document.getElementById('root')!
  const screen = document.getElementById('session-lock')!
  const label = screen.querySelector('p')!
  const retry = screen.querySelector('button')!
  const login = screen.querySelector('a')!
  let mounted = false
  let pending: AbortController | undefined
  let timer: number
  let lastAction = Date.now()
  const idleMs = 60000

  function hide(text: string, action: 'retry' | 'login' | 'none' = 'none') {
    clearTimeout(timer)
    pending?.abort()
    pending = undefined
    root.hidden = true
    root.inert = true
    label.textContent = text
    retry.hidden = action !== 'retry'
    login.hidden = action !== 'login'
    screen.hidden = false
  }

  function show() {
    if (!mounted) {
      mount(root)
      mounted = true
    }
    root.inert = false
    root.hidden = false
    screen.hidden = true
  }

  // Vite 开发服务器没有生产网关；生产构建始终要求联网校验。
  if (import.meta.env.DEV) { show(); return }

  function offline() {
    hide('网络不可用，账本已隐藏。联网后将重新验证。', 'retry')
  }
  function pause() { hide('账本已隐藏。', 'retry') }
  function refresh() {
    if (document.hidden) return pause()
    if (!navigator.onLine) return offline()
    lastAction = Date.now()
    hide('正在确认统一登录…')
    void check()
  }
  function schedule(delay: number) {
    // 停止闲置页面的定时请求，避免长期续期统一会话。
    const left = idleMs - (Date.now() - lastAction)
    timer = window.setTimeout(() => {
      if (Date.now() - lastAction >= idleMs) return pause()
      void check()
    }, Math.min(delay, Math.max(0, left)))
  }
  async function check() {
    if (document.hidden) return pause()
    if (!navigator.onLine) return offline()
    const controller = new AbortController()
    pending = controller
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    try {
      const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, '0')).join('')
      const response = await fetch('/session-check.php', {
        method: 'POST', cache: 'no-store', redirect: 'manual', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-App-Check': nonce }, signal: controller.signal,
      })
      if (pending !== controller) return
      if (response.status === 401 || response.type === 'opaqueredirect') {
        hide('统一登录已结束，请重新登录。', 'login')
        // 仅已打开的页面主动回到网关，避免旧 HTML 与持续 401 之间循环重载。
        if (mounted && window.top === window) window.location.replace('/')
        return
      }
      if (response.status !== 200 || !response.headers.get('Content-Type')?.startsWith('application/json')
          || (await response.json()).check !== nonce) throw new Error()
      if (pending !== controller) return
      if (controller.signal.aborted || document.hidden) return pause()
      pending = undefined
      show()
      schedule(15000)
    } catch {
      if (pending !== controller) return
      hide('暂时无法确认登录，账本已隐藏。', 'retry')
      schedule(15000)
    } finally {
      clearTimeout(timeout)
    }
  }

  function activity() {
    if (root.hidden) return
    if (Date.now() - lastAction >= idleMs) return refresh()
    lastAction = Date.now()
  }
  retry.onclick = refresh
  window.addEventListener('pointerdown', activity, true)
  window.addEventListener('keydown', activity, true)
  window.addEventListener('wheel', activity, {passive:true})
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('pagehide', pause)
  window.addEventListener('pageshow', e => { if (e.persisted) refresh() })
  window.addEventListener('offline', offline)
  window.addEventListener('online', refresh)
  window.addEventListener('focus', () => { if (!document.hidden && !pending) refresh() })
  refresh()
}
