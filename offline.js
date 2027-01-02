const version = 'cf2aebed1ac91f2d', files = ["assets/atlas-B2C1SXn8.svg","assets/manor-DlHwJS4n.svg","assets/archive-BucOdQ2r.svg","assets/cyber-CrQDjLA_.svg","assets/01-library-DWor7mT3.png","assets/05-publish-Cd3YkYE-.png","assets/10-route-CwEbSwYA.png","assets/12-hint-D3kSIAz4.png","assets/11-question-Cm0aLiU6.png","assets/13-reward-Bufv_O9Q.png","assets/15-console-9lNJPdSh.png","assets/03-assistant-CqPc-3_0.png","assets/02-editor-Ce6UNgjQ.png","assets/04-checklist-Df_klwCJ.png","assets/07-team-BZ1PObrw.png","assets/06-join-Cm8IzNpH.png","assets/08-lobby-DbmcsoHb.png","assets/09-map-C4ppLBlL.png","assets/14-badges-B2h8tZ77.png","assets/16-projector-BF10G5qa.png","assets/17-results-SCQY5FCh.png","assets/campus-CK7xK8ax.svg","assets/campus-zhuyin-20000-3FFFF-11KICjAl.woff2","assets/campus-zhuyin-5000-5FFF-DrjyLyJt.woff2","assets/campus-zhuyin-6000-6FFF-Ct0lX7pF.woff2","assets/campus-zhuyin-3000-3FFF-o7FpCV3H.woff2","assets/campus-zhuyin-8000-8FFF-BTncq8yj.woff2","assets/campus-zhuyin-7000-7FFF-x5PN7lgu.woff2","assets/campus-zhuyin-9000-9FFF-DzE8zGpS.woff2","assets/campus-zhuyin-core-f5lB6Z5N.woff2","assets/campus-zhuyin-4000-4FFF-DmvLtflA.woff2","assets/campus-zhuyin-common-CBgLdqzV.woff2","assets/index-Jya1vyKf.css","assets/PlayerManual-B4wwtphh.css","assets/PlayPage-2WeZSZ6O.css","assets/host-BpGI_QzU.css","assets/Standings-CkCvEj7E.css","assets/GameBackdrop-CXgfEJ8t.css","assets/three-BcpJiU2A.js","assets/index-C2S1gfqT.js","assets/PlayerManual-BY901uLy.js","assets/PlayPage-Dm-NrtrJ.js","assets/log-out-DKuRvlb6.js","assets/BadgeEmblem-5izqC6cf.js","assets/shield-check-CBHJBlqC.js","assets/studioTime-ByvMKX4W.js","assets/printer-YJsDYraB.js","assets/pause-B6Y9tweY.js","assets/monitor-play-DAyYGpFV.js","assets/play-D4rnwGX3.js","assets/arrow-left-D6aJH0Mv.js","assets/flag-8-T31S1r.js","assets/map-pin-dd_8w4nr.js","assets/Standings-DxjtJXBI.js","assets/QrCodeCanvas-BuWjbUOR.js","assets/award-D-3rXpvk.js","assets/backend-xnG-rNZJ.js","assets/GameBackdrop-AiDIUctT.js","assets/offlineGame-C3_C2gyr.js","assets/offlineRules-D_oxr2cQ.js","assets/zhuyinFont-B5PdQKow.js","assets/esm-DvRuxNVd.js","assets/scene-BstMIsu5.js","assets/regions-BAuY1khG.js","assets/circle-check-CTzu-fpu.js","index.html"];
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
