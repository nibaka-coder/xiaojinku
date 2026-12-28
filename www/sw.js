// v2.38：受保护的入口始终走网络。没有 fetch 拦截，不缓存登录页、同步或行情。
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  const upgrading = !!self.registration.active && !!self.registration.waiting
  const names = await caches.keys()
  const legacy = names.filter(name => /^xiaojinku-v\d+$/.test(name))
  await Promise.all(legacy.map(name => caches.delete(name)))
  await self.clients.claim()
  if (upgrading || legacy.length) {
    const pages = await self.clients.matchAll({type: 'window'})
    for (const page of pages) page.postMessage({type: 'SW_UPDATED'})
  }
})()))
