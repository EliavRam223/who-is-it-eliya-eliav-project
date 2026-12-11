// Service worker of "מי זה?": saves the files on the phone, so the app opens even without internet after the first time.
//
// Our own files (index.html, model.tflite, labels.json, icons): from the internet first, so a new model is used at once.
//   Without internet, the saved copy.
// LiteRT.js (fixed version 2.6.0) and the Heebo font never change: the saved copy first, the internet only if missing.

const CACHE = "mi-ze-v1";
const OWN_FILES = ["./", "model.tflite", "labels.json", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"];
const SAVED_FIRST = ["https://cdn.jsdelivr.net/", "https://fonts.googleapis.com/", "https://fonts.gstatic.com/"];

const isSavedFirst = url => SAVED_FIRST.some(start => url.startsWith(start));

// The same file with ?v=2 or without it is saved once.
function keyOf(url) {
  const u = new URL(url);
  u.search = "";
  return u.href;
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(OWN_FILES.map(file => cache.add(file).catch(() => {})));  // a missing file does not stop the rest
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (isSavedFirst(req.url)) event.respondWith(savedFirst(req));
  else if (new URL(req.url).origin === self.location.origin) event.respondWith(internetFirst(req));
});

async function savedFirst(req) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") cache.put(req, res.clone());
  return res;
}

async function internetFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    // "no-cache": always ask the server if there is a newer file (cheap when nothing changed),
    // so a new model.tflite + labels.json are used together at once, and never an old copy of one of them.
    const res = await (req.mode === "navigate" ? fetch(req) : fetch(req, { cache: "no-cache" }));
    if (res.ok) cache.put(keyOf(req.url), res.clone());
    return res;
  } catch (err) {
    const saved = await cache.match(keyOf(req.url)) || (req.mode === "navigate" && await cache.match("./"));
    if (saved) return saved;
    throw err;
  }
}

// On the first visit the page already loaded LiteRT.js and the font before this file started working,
// so the page sends their addresses here, and they are saved now.
self.addEventListener("message", event => {
  if (!event.data || event.data.type !== "save" || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of event.data.urls) {
      if (!isSavedFirst(url) || await cache.match(url)) continue;
      await cache.add(url).catch(() => {});
    }
  })());
});
