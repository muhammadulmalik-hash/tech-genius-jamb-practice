/**
 * Minimal service worker for installability.
 *
 * It exists so the site meets the "has a service worker with a fetch
 * handler" installability signal. It never caches anything: every
 * request goes straight to the network, so mock/practice timers,
 * auto-submit, sign-in, subscriptions and payments behave exactly as
 * they do without a service worker.
 */
self.addEventListener("fetch", (event) => {
  event.respondWith(fetch(event.request));
});
