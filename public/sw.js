/**
 * Tech Genius JAMB Practice service worker.
 *
 * Purpose: the installed PWA must OPEN with no data and show the
 * student's downloaded offline packs. The old worker was
 * network-only, so a cold offline start hit Chrome's
 * ERR_FAILED page and the packs (in localStorage) were
 * unreachable.
 *
 * Strategy:
 * - Install: precache the app shell — /offline.html (a
 *   self-contained page that reads downloaded packs from
 *   localStorage and lets the student practise + queue answers
 *   for sync), the manifest and the icons.
 * - Navigations: network-first (fresh pages, sign-in, payments
 *   behave normally online). On network failure, serve the
 *   cached copy of that page if we have one, otherwise the
 *   precached /offline.html shell — never the browser error page.
 * - Static build assets (/_next/static/, icons, images):
 *   cache-first; they are content-hashed/immutable.
 * - API calls and non-GET requests: network only, never cached
 *   (exam answers, auth, subscriptions, payments untouched).
 */
const CACHE = "tg-jamb-shell-v7";
const SHELL = [
  "/offline.html",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512-maskable.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/manifest.json"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE).then((cache) => cache.put(request, copy)),
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE);
          // The self-contained shell always wins offline: a cached
          // app page can reference build chunks that were never
          // cached and render blank, while the shell needs nothing
          // from the network and shows the downloaded packs.
          const shell = await cache.match("/offline.html");
          if (shell) return shell;
          const cachedPage = await cache.match(request, { ignoreSearch: true });
          if (cachedPage) return cachedPage;
          return new Response(
            "You are offline. Open the app once with data to set up offline packs.",
            { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
          );
        }),
    );
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(
                caches.open(CACHE).then((cache) => cache.put(request, copy)),
              );
            }
            return response;
          }),
      ),
    );
  }
});

/* Push notifications (study reminders + chatroom): show the
 * notification, tap opens its page. Same-tag chat pushes
 * replace the previous one instead of stacking. */
self.addEventListener("push", (event) => {
  let data = { title: "Tech Genius JAMB Practice", body: "Time to practise.", url: "/practice", tag: "tg-study-reminder" };
  try { data = { ...data, ...event.data.json() }; } catch (e) { /* keep defaults */ }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || "tg-study-reminder",
      renotify: true,
      data: { url: data.url || "/practice" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/practice";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) { client.navigate(url); return client.focus(); }
      }
      return clients.openWindow(url);
    }),
  );
});
