// 서비스 워커: 오프라인 실행 + 새 버전 배포 시 옛 캐시 정리.
// 배포할 때 VERSION을 올리면 옛 캐시가 지워진다. 올리는 것을 잊어도
// 온라인일 때는 항상 네트워크를 먼저 보므로 새 파일이 반영된다.
const VERSION = 'v1.2.0';
const CACHE = `habit-pet-${VERSION}`;
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/screens.js',
  'js/files.js',
  'js/days.js',
  'js/rng.js',
  'js/growth.js',
  'js/model.js',
  'js/store.js',
  'js/sdf.js',
  'js/petshape.js',
  'js/petmesh.js',
  'js/pet3d.js',
  'js/petview.js',
  'js/print.js',
  'js/lab.js',
  'js/combos.js',
  'vendor/three.module.min.js',
  'vendor/RoomEnvironment.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('habit-pet-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 네트워크 먼저(3초 제한), 실패하면 캐시. 받은 응답으로 캐시를 새로 고친다.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await Promise.race([
          fetch(req, { cache: 'no-cache' }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
        ]);
        if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      } catch {
        const hit = await cache.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === 'navigate') {
          const index = await cache.match('index.html');
          if (index) return index;
        }
        return new Response('오프라인이에요', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })(),
  );
});
