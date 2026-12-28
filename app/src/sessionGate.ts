/// <reference types="vite/client" />
let verified=false
export const canSync=()=>verified && navigator.onLine && !document.hidden && !document.getElementById('root')?.hidden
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
  const quickWindow = 30000
  let lastVerified = -Infinity
  let departure: {wall:number; monotonic:number} | undefined
  let quickTimer:number

  function hide(text: string, action: 'retry' | 'login' | 'none' = 'none') {
    departure=undefined
    clearTimeout(quickTimer)
    const wasVerified=verified
    verified=false
    clearTimeout(timer)
    pending?.abort()
    pending = undefined
    root.hidden = true
    root.inert = true
    label.textContent = text
    retry.hidden = action !== 'retry'
    login.hidden = action !== 'login'
    screen.hidden = false
    if(wasVerified)window.dispatchEvent(new Event('xjk:locked'))
  }

  function show() {
    clearTimeout(quickTimer)
    if (!mounted) {
      mount(root)
      mounted = true
    }
    root.inert = false
    root.hidden = false
    screen.hidden = true
  }

  // Vite 开发服务器没有生产网关；生产构建始终要求联网校验。
  if (import.meta.env.DEV) { verified=true; show(); return }

  function offline() {
    hide('网络不可用，账本已隐藏。联网后将重新验证。', 'retry')
  }
  function pause() { hide('账本已隐藏。', 'retry') }
  function refresh() {
    if (document.hidden) return pause()
    if (!navigator.onLine) return offline()
    if(pending)return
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
  async function check(budget=0) {
    if (document.hidden) return pause()
    if (!navigator.onLine) return offline()
    if(pending)return
    clearTimeout(timer)
    timer=window.setTimeout(()=>{
      if(Date.now()-lastAction>=idleMs)pause()
    },Math.max(0,idleMs-(Date.now()-lastAction)))
    const started=performance.now()
    const controller = new AbortController()
    pending = controller
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    try {
      const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, '0')).join('')
      const request = fetch('/session-check.php', {
        method: 'POST', cache: 'no-store', redirect: 'manual', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-App-Check': nonce }, signal: controller.signal,
      })
      if(budget>0){
        // 只允许短暂查看；同步与编辑都等本次复核成功。
        show()
        root.inert=true
        quickTimer=window.setTimeout(()=>{
          if(pending!==controller)return
          root.hidden=true
          label.textContent='正在确认统一登录…'
          retry.hidden=login.hidden=true
          screen.hidden=false
        },Math.min(1000,budget))
      }
      const response=await request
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
      if(controller.signal.aborted||performance.now()-started>=5000)throw new Error()
      if(!navigator.onLine)return offline()
      if(document.hidden||Date.now()-lastAction>=idleMs)return pause()
      clearTimeout(timer)
      lastVerified=performance.now()
      pending = undefined
      show()
      if(!verified){
        verified=true
        window.dispatchEvent(new Event('xjk:verified'))
      }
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
    if (Date.now() - lastAction >= idleMs) { pause(); return refresh() }
    lastAction = Date.now()
  }
  retry.onclick = refresh
  window.addEventListener('pointerdown', activity, true)
  window.addEventListener('keydown', activity, true)
  window.addEventListener('wheel', activity, {passive:true})
  function resume(){
    if(document.hidden||pending||!root.hidden)return
    const left=departure
    departure=undefined
    if(left&&navigator.onLine){
      const now=Date.now()
      const elapsed=Math.max(now-left.wall,performance.now()-left.monotonic)
      if(now>=left.wall&&elapsed<quickWindow&&now-lastAction<idleMs){
        void check(quickWindow-elapsed)
        return
      }
    }
    refresh()
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)return resume()
    const eligible=verified&&mounted&&!root.hidden&&!root.inert&&!pending&&navigator.onLine&&
      Date.now()-lastAction<idleMs&&performance.now()-lastVerified<20000
    const stamp={wall:Date.now(),monotonic:performance.now()}
    pause()
    if(eligible)departure=stamp
  })
  window.addEventListener('pagehide', pause)
  window.addEventListener('pageshow', e => { if (e.persisted) resume() })
  window.addEventListener('offline', offline)
  window.addEventListener('online', refresh)
  window.addEventListener('focus', () => {
    if(document.hidden||pending)return
    if(root.hidden){if(departure)resume();return}
    if(Date.now()-lastAction>=idleMs)return pause()
    if(performance.now()-lastVerified>=300)void check()
  })
  refresh()
}
