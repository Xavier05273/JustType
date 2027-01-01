// JustType Service Worker - Offline support and caching
// 快取名稱與下方的 ?v= 由 stamp_version.py 自動更新，請勿手改
const CACHE_NAME = "justtype-cache-ebdf59e395";

const CORE_ASSETS = [
  "./",
  "index.html",
  "style.css?v=ebdf59e395",
  "app.js?v=ebdf59e395",
  "js/constants.js?v=ebdf59e395",
  "js/queue.js?v=ebdf59e395",
  "js/cin-parser.js?v=ebdf59e395",
  "js/storage.js?v=ebdf59e395",
  "js/bottlenecks.js?v=ebdf59e395",
  "js/weakness.js?v=ebdf59e395",
  "js/chart.js?v=ebdf59e395",
  "js/keyboard.js?v=ebdf59e395",
  "js/decomp-wheel.js?v=ebdf59e395",
  "js/zhuyin.js?v=ebdf59e395",
  "js/chat-mode.js?v=ebdf59e395",
  "js/carousel.js?v=ebdf59e395",
  "js/feedback.js?v=ebdf59e395",
  "js/custom-texts.js?v=ebdf59e395",
  "manifest.webmanifest",
  "data/data.json",
  "data/zhuyin.json",
  "data/cangjie.json",
  "assets/favicon.svg",
  "assets/favicon.png",
  "assets/favicon-16.png",
  "assets/favicon-32.png",
  "assets/favicon-64.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/chat/girlfriend.jpg"
];

// Install: Cache all core assets safely
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        CORE_ASSETS.map((asset) => cache.add(new Request(asset, { cache: "no-cache" })).catch(() => null))
      );
    }).then(() => {
      return self.skipWaiting();
    })
  );
});

// Activate: Clean up old cache versions
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => {
      return self.clients.claim();
    })
  );
});

// Fetch:
// - Navigation (HTML): Network-First for prompt updates, fallback to cache offline.
// - Static assets (CSS/JS/JSON/Images): Stale-While-Revalidate for instant load.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  const isNavigation = request.mode === "navigate" || url.pathname.endsWith(".html") || url.pathname.endsWith("/");
  // 程式碼與資料也走 Network-First：Stale-While-Revalidate 會讓部署後第一次載入仍跑舊版 app.js，
  // 導致已修好的 bug（例如鍵位提示提前跳字）在剛打開時重現、重整後才消失。
  const isCode = /\.(js|css|json|webmanifest)$/.test(url.pathname);

  if (isNavigation || isCode) {
    // Network-First for HTML / JS / CSS / JSON
    // no-cache：一律向伺服器確認有無新版，否則 fetch 仍可能拿到瀏覽器快取裡的舊檔
    event.respondWith(
      fetch(request, { cache: "no-cache" })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(() => caches.match(request).then((cached) => cached || (isNavigation ? caches.match("index.html") : Response.error())))
    );
    return;
  }

  // Stale-While-Revalidate for other static assets
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
