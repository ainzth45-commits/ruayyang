// ส่วนเสริม service worker: รับ Web Push แจ้งเตือนวันฝึก (ฟิตยัง?) — ถูกโหลดผ่าน workbox importScripts
// iOS: ทุก push ต้องแสดงแจ้งเตือนเสมอ (userVisibleOnly) ไม่งั้นเครื่องจะยกเลิกการรับแจ้งเตือน
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = {} }
  const title = typeof data.title === 'string' ? data.title : 'ฟิตยัง?'
  const tasks = [
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: 'fit-reminder',
      icon: 'icon-192.png',
      data: { url: typeof data.url === 'string' ? data.url : './#fit-today' },
    }),
  ]
  const nav = self.navigator
  if (typeof data.badge === 'number' && nav && 'setAppBadge' in nav) {
    tasks.push(data.badge > 0 ? nav.setAppBadge(data.badge) : nav.clearAppBadge())
  }
  event.waitUntil(Promise.all(tasks).catch(() => {}))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || './#fit-today', self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if ('navigate' in client) client.navigate(url).catch(() => {})
          return client.focus()
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})
