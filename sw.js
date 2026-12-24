// AI 스마트 재난상황관리 시스템 — 오프라인 우선 캐시 Service Worker (Stale-While-Revalidate)
// GitHub Pages(index.html)와 같은 폴더에 업로드해 주세요.
const CACHE_NAME = 'seoulfire119-app-cache-v1';
const PRECACHE_URLS = [
    './',
    './index.html',
    './icon.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            Promise.allSettled(
                PRECACHE_URLS.map((url) =>
                    fetch(url, { cache: 'no-cache' })
                        .then((res) => (res && res.ok ? cache.put(url, res.clone()) : null))
                        .catch(() => null)
                )
            )
        ).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    // 외부 API(건축물대장·소방시설·지도·CDN 등)는 캐시하지 않고 실시간 통신 유지
    if (url.origin !== self.location.origin) return;
    // sw.js 자체는 항상 최신 버전 확인
    if (url.pathname.endsWith('/sw.js')) return;

    event.respondWith(
        caches.open(CACHE_NAME).then(async (cache) => {
            const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });

            const networkPromise = fetch(req, { cache: 'no-cache' })
                .then((networkRes) => {
                    if (networkRes && networkRes.ok && networkRes.type === 'basic') {
                        cache.put(req, networkRes.clone());
                        // 루트 경로('./')와 './index.html' 캐시 동기화
                        if (req.mode === 'navigate') {
                            cache.put('./', networkRes.clone());
                            cache.put('./index.html', networkRes.clone());
                        }
                    }
                    return networkRes;
                })
                .catch(() => null);

            // 캐시가 있으면 GitHub 서버 응답을 기다리지 않고 0.1초 만에 즉시 표시 (백그라운드에서 최신화)
            if (cached) {
                event.waitUntil(networkPromise);
                return cached;
            }

            // 첫 접속(캐시 없음)이면 네트워크 응답 대기, 실패 시 캐시된 메인 페이지 반환
            const fresh = await networkPromise;
            if (fresh) return fresh;
            if (req.mode === 'navigate') {
                return (await cache.match('./')) || (await cache.match('./index.html')) || Response.error();
            }
            return Response.error();
        })
    );
});