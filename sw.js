// AI 스마트 재난상황관리 시스템 — 네트워크 우선(타임아웃 캐시 폴백) Service Worker
// 동작 방식:
// 1) 먼저 서버에서 최신 버전을 받아 즉시 표시 + 캐시 최신화
// 2) 서버 응답이 2.5초를 넘기거나 오프라인/차단 시 저장된 캐시로 즉시 열림 (무한 로딩 방지)
// 3) 타임아웃 이후에도 백그라운드에서 최신 응답이 도착하면 캐시에 자동 저장
const CACHE_NAME = 'seoulfire119-app-cache-v2';
const NETWORK_TIMEOUT_MS = 2500;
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

            // 1) 항상 서버에서 최신 버전 요청 시작 + 도착 즉시 캐시 갱신
            const networkPromise = fetch(req, { cache: 'no-cache' })
                .then((networkRes) => {
                    if (networkRes && networkRes.ok && networkRes.type === 'basic') {
                        cache.put(req, networkRes.clone());
                        if (req.mode === 'navigate') {
                            cache.put('./', networkRes.clone());
                            cache.put('./index.html', networkRes.clone());
                        }
                        return networkRes;
                    }
                    return null;
                })
                .catch(() => null);

            // 2) 캐시가 있으면 2.5초 안에 최신 응답이 오면 최신본 사용, 넘기면 캐시 즉시 반환 + 백그라운드 캐시 저장 유지
            if (cached) {
                const timeoutPromise = new Promise((resolve) =>
                    setTimeout(() => resolve('TIMEOUT'), NETWORK_TIMEOUT_MS)
                );
                const raceResult = await Promise.race([networkPromise, timeoutPromise]);

                if (raceResult && raceResult !== 'TIMEOUT') {
                    return raceResult;
                }
                // 타임아웃 또는 실패 시: 캐시로 즉시 열고, 백그라운드에서 최신 응답 도착 시 캐시 저장
                event.waitUntil(networkPromise);
                return cached;
            }

            // 3) 첫 접속(캐시 없음)이면 네트워크 응답 대기, 실패 시 메인 페이지 캐시 폴백
            const fresh = await networkPromise;
            if (fresh) return fresh;
            if (req.mode === 'navigate') {
                return (await cache.match('./')) || (await cache.match('./index.html')) || Response.error();
            }
            return Response.error();
        })
    );
});