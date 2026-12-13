const CACHE_IMAGES = 'fishao-images-v1';
const CACHE_STATIC = 'fishao-static-v9';
const IS_LOCAL_DEV = (self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1');
const MUTABLE_IMAGE_RE = /\/images\/(og-preview\.png|herb\.svg|ben\.webp)$/i;

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => {
            if (IS_LOCAL_DEV) return k !== CACHE_IMAGES;
            return k !== CACHE_IMAGES && k !== CACHE_STATIC;
          })
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

function buildServiceFallbackResponse(url) {
  const pathMatch = (url && url.pathname ? url.pathname : '/').match(/^\/(en|pl|nl|ro|tr)(\/|$)/i);
  let lang = pathMatch ? pathMatch[1].toLowerCase() : '';
  if (!lang && self.navigator) {
    const langs = self.navigator.languages || [self.navigator.language || ''];
    for (let i = 0; i < langs.length; i++) {
      const code = String(langs[i] || '').toLowerCase().slice(0, 2);
      if (['cs', 'en', 'pl', 'nl', 'ro', 'tr'].includes(code)) {
        lang = code;
        break;
      }
    }
  }
  const copy = {
    cs: {
      title: 'Web se právě aktualizuje',
      desc: 'Server vrátil dočasně prázdnou odpověď nebo jsi offline. Zkus stránku za chvilku obnovit.',
      reload: 'Obnovit stránku',
      alt: 'Otevřít index.html'
    },
    en: {
      title: 'Site is updating',
      desc: 'The server returned a temporary empty response or you are offline. Please try reloading in a moment.',
      reload: 'Reload page',
      alt: 'Open index.html'
    },
    pl: {
      title: 'Serwis jest w trakcie aktualizacji',
      desc: 'Serwer zwrócił chwilowo pustą odpowiedź lub jesteś offline. Spróbuj odświeżyć stronę za chwilę.',
      reload: 'Odśwież stronę',
      alt: 'Otwórz index.html'
    },
    nl: {
      title: 'De site wordt bijgewerkt',
      desc: 'De server gaf tijdelijk een leeg antwoord of je bent offline. Probeer de pagina zo opnieuw te laden.',
      reload: 'Pagina vernieuwen',
      alt: 'Open index.html'
    },
    ro: {
      title: 'Site-ul se actualizează',
      desc: 'Serverul a returnat temporar un răspuns gol sau ești offline. Încearcă să reîncarci pagina în câteva clipe.',
      reload: 'Reîncarcă pagina',
      alt: 'Deschide index.html'
    },
    tr: {
      title: 'Site güncelleniyor',
      desc: 'Sunucu geçici olarak boş yanıt döndürdü veya çevrimdışısın. Lütfen biraz sonra sayfayı yenile.',
      reload: 'Sayfayı yenile',
      alt: 'index.html aç'
    }
  };
  const resolvedLang = copy[lang] ? lang : 'cs';
  const s = copy[resolvedLang];
  const altHref = resolvedLang === 'cs' ? '/index.html' : ('/' + resolvedLang + '/index.html');
  const html = `<!DOCTYPE html><html lang="${resolvedLang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${s.title} – FISHAO Tracker</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0c1320;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}.box{max-width:460px;width:100%;background:#121b2b;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:28px 24px;text-align:center}h1{font-size:20px;margin:0 0 10px}p{font-size:14px;color:#cbd5e1;line-height:1.5;margin:0 0 20px}.row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}.btn{height:38px;padding:0 16px;border-radius:8px;font-size:13.5px;font-weight:700;border:1px solid rgba(255,255,255,.15);background:#1a2538;color:#f8fafc;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}.btn.p{background:#0284c7;border-color:#38bdf8;color:#fff}</style></head><body><main class="box"><h1>🎣 ${s.title}</h1><p>${s.desc}</p><div class="row"><button class="btn p" onclick="location.reload()">🔄 ${s.reload}</button><a class="btn" href="${altHref}">${s.alt}</a></div></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '10' }
  });
}

self.addEventListener('fetch', (event) => {
  if (IS_LOCAL_DEV) return;
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache version.json or sw.js
  if (url.pathname.endsWith('/version.json') || url.pathname === '/version.json' || url.pathname.endsWith('/sw.js')) {
    return;
  }

  // HTML / navigation: Network-First (bypass 10-min GitHub Pages HTTP cache on reload)
  // Cache under canonical URL without query params so ?tab=/?lang=/?fish= don't bloat cache.
  // Guard against transient 0-byte CDN responses: never cache them, retry explicit index.html or use cache/fallback.
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    const navCacheKey = url.origin + url.pathname;
    const isEmptyHtmlResponse = (res) => {
      if (!res || !res.ok) return false;
      const cl = res.headers.get('content-length');
      return cl !== null && Number(cl) === 0;
    };
    const fallbackFromCache = () =>
      caches.match(navCacheKey).then((match) => match || caches.match(req, { ignoreSearch: true }) || caches.match('./'));

    event.respondWith(
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => {
          if (isEmptyHtmlResponse(res)) {
            const altUrl = url.pathname.endsWith('/') ? (url.origin + url.pathname + 'index.html') : null;
            const retry = altUrl
              ? fetch(altUrl, { cache: 'no-cache', credentials: 'same-origin' })
                  .then((altRes) => (altRes && altRes.ok && !isEmptyHtmlResponse(altRes) ? altRes : null))
                  .catch(() => null)
              : Promise.resolve(null);
            return retry.then((altRes) => {
              if (altRes) {
                const copy = altRes.clone();
                caches.open(CACHE_STATIC).then((cache) => cache.put(navCacheKey, copy));
                return altRes;
              }
              return fallbackFromCache().then((cached) => cached || buildServiceFallbackResponse(url));
            });
          }
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_STATIC).then((cache) => cache.put(navCacheKey, copy));
          }
          return res;
        })
        .catch(() => fallbackFromCache().then((cached) => cached || buildServiceFallbackResponse(url)))
    );
    return;
  }

  // Lazy unhashed i18n bundles: Stale-While-Revalidate so edits propagate without breaking offline
  if (url.pathname.includes('/data/i18n/')) {
    event.respondWith(
      caches.open(CACHE_STATIC).then((cache) =>
        cache.match(req).then((cached) => {
          const networkPromise = fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
    return;
  }

  // Images: Stale-While-Revalidate for mutable banners/icons; Cache-First for fish/bait/location WebP assets
  if (url.pathname.includes('/images/')) {
    if (MUTABLE_IMAGE_RE.test(url.pathname)) {
      event.respondWith(
        caches.open(CACHE_IMAGES).then((cache) =>
          cache.match(req).then((cached) => {
            const networkPromise = fetch(req).then((res) => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            }).catch(() => cached);
            return cached || networkPromise;
          })
        )
      );
      return;
    }
    event.respondWith(
      caches.open(CACHE_IMAGES).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Hashed /dist/ CSS & JS bundles: Cache-First (content hash changes on every build)
  if (url.pathname.includes('/dist/') && /\.(css|js)$/.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_STATIC).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Unhashed same-origin CSS/JS (e.g. firebase-config.js or raw dev files): Stale-While-Revalidate
  if (/\.(css|js)(\?.*)?$/.test(url.pathname + url.search)) {
    event.respondWith(
      caches.open(CACHE_STATIC).then((cache) =>
        cache.match(req).then((cached) => {
          const networkPromise = fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
  }
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'PRUNE_STATIC' || !Array.isArray(data.activeAssets)) return;
  const activeSet = new Set(data.activeAssets);
  event.waitUntil(
    caches.open(CACHE_STATIC).then((cache) =>
      cache.keys().then((requests) =>
        Promise.all(
          requests.map((req) => {
            try {
              const u = new URL(req.url);
              const p = u.pathname;
              if (p.includes('/dist/') && !activeSet.has(p)) {
                return cache.delete(req);
              }
              if ((p === '/' || p.endsWith('/index.html') || p.endsWith('/')) && u.search) {
                return cache.delete(req);
              }
            } catch (e) {}
            return Promise.resolve(false);
          })
        )
      )
    )
  );
});
