/* Service worker for the standalone (GitHub Pages) build.
 *
 * Copied next to the standalone index.html at export time (see
 * README.md in this folder). The game code registers it only
 * when top-level on https, so the Muse space WebView never
 * installs it.
 *
 * Strategy:
 * - Navigations: network-first, so a new deploy is picked up
 *   immediately; the cached page is only an offline fallback.
 * - Other same-origin GETs (hashed JS/CSS, images, BGM):
 *   cache-first with background refresh, so repeat launches
 *   are fast and work offline once played.
 * - Range requests (audio seeking) bypass the worker entirely:
 *   answering them from cache breaks media playback in some
 *   browsers.
 * Bump CACHE_VERSION when this file's logic changes; asset
 * updates flow through the background refresh on their own.
 */
const CACHE_VERSION = "sengoku-action-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const cache = await caches.open(CACHE_VERSION);
          cache.put(request, response.clone());
          return response;
        } catch {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          throw new Error("offline and no cached page");
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      const cached = await cache.match(request);
      const refresh = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(refresh);
        return cached;
      }
      const response = await refresh;
      if (response) return response;
      throw new Error("offline and not cached: " + url.pathname);
    })(),
  );
});
