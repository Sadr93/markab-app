/* Markab service worker.
 *
 * Vite fingerprints every asset, so instead of precaching a generated list this
 * caches whatever the app actually asks for and serves it instantly next time.
 * Hashed filenames make stale entries impossible for JS/CSS; the HTML shell is
 * revalidated in the background so a deploy is picked up on the next launch.
 */
// Bumped from v2 so an error page cached as the shell by the old worker is dropped.
const CACHE = 'markab-v5'
// Relative to this file, so the app also works when served from a folder.
const SHELL = './index.html'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(['./', SHELL, './manifest.webmanifest'])),
  )
  // No skipWaiting here on purpose: a fresh install activates on its own since
  // nothing is controlling the page yet, but an *update* — where an old worker
  // is already active — parks in 'waiting' until the page asks for it. That
  // pause is what makes the "update available" prompt possible; skipping it
  // would swap the app out from under someone mid-session with no warning.
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // The API is served from this same origin in production. Caching it would
  // hand people yesterday's mileage; it must always go to the network.
  if (url.pathname.startsWith('/v1/') || url.pathname === '/health' || url.pathname === '/live') return

  // Navigations: cached shell first so the app opens offline and instantly.
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match(SHELL).then((cached) => {
        const network = fetch(request)
          .then((res) => {
            // Only a real app shell may replace the cached one. A 502 from the
            // platform mid-deploy would otherwise become the app, offline too.
            const isShell = res.ok && (res.headers.get('content-type') ?? '').includes('text/html')
            if (isShell) {
              const copy = res.clone()
              caches.open(CACHE).then((c) => c.put(SHELL, copy))
            }
            return res
          })
          .catch(() => cached)
        return cached || network
      }),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(request, copy))
          }
          return res
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})
