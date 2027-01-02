const prefix = `expedition:${self.registration.scope}:`;
const shell = prefix + version;
const clues = prefix + 'clues';
const paths = new Set(files.map(file => new URL(file, self.registration.scope).href));
const readingAssets = new Set([...paths].filter(url => /\/(zhuyinFont-[^/]+\.js|campus-zhuyin-[^/]+\.woff2)$/.test(url)));
const deferredAssets = new Set([...paths].filter(url => readingAssets.has(url) || /\/\d{2}-[^/]+\.png$/.test(url)));

async function loadDeferredAsset(url) {
  const cache = await caches.open(shell);
  const hit = await cache.match(url);
  if (hit) return hit;
  const response = await fetch(url);
  if (response.ok && !response.headers.get('Content-Type')?.includes('text/html')) {
    await cache.put(url, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(caches.open(shell).then(cache => cache.addAll([...paths].filter(url => !deferredAssets.has(url)).map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== shell && key !== clues);
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'zhuyin') {
    const requested = [...readingAssets].filter(url => event.data.url ? url === event.data.url :
      url.endsWith('.js') || url.includes('/campus-zhuyin-core-'));
    event.waitUntil(Promise.allSettled(requested.map(loadDeferredAsset)));
    return;
  }
  if (event.data?.type !== 'clues' || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(clues);
    await Promise.allSettled([...new Set(event.data.urls)].map(async path => {
      const url = new URL(path, self.registration.scope).href;
      if (!/^https?:/i.test(url) || await cache.match(url)) return;
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (response.ok && /^(image\/|audio\/|application\/pdf)/i.test(response.headers.get('Content-Type'))) await cache.put(url, response);
    }));
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('x-goog-api-key')) return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && [self.registration.scope, new URL('index.html', self.registration.scope).href].includes(url.origin + url.pathname)) {
    const cached = () => caches.match(new URL('index.html', self.registration.scope).href, { cacheName: shell });
    event.respondWith(self.navigator.onLine === false ? cached() : fetch(request, { signal: AbortSignal.timeout(3500) }).then(response => {
      if (!response.ok) throw new Error();
      return response;
    }).catch(cached));
  } else if (deferredAssets.has(request.url)) {
    event.respondWith(loadDeferredAsset(request.url));
  } else if (paths.has(request.url)) {
    event.respondWith(caches.match(request, { cacheName: shell }).then(hit => hit || fetch(request)));
  } else if (['image', 'audio', 'document'].includes(request.destination)) {
    event.respondWith(caches.match(request, { cacheName: clues }).then(hit => hit || fetch(request)));
  }
});
