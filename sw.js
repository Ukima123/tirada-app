// Tirada: guarda la app en el celular para que abra sin señal.
// La página se pide primero a internet (así llegan las versiones nuevas) y, si no hay señal, se usa la guardada.
const CACHE = "tirada-v1";
const BASE = ["./", "manifest.webmanifest", "icono-192.png", "icono-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE).catch(() => {})).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  // Pronóstico, librerías externas y todo lo que no es de este sitio: directo a internet
  if (u.origin !== location.origin) return;
  if (r.mode === "navigate") {
    e.respondWith(
      fetch(r).then(res => { const copia = res.clone(); caches.open(CACHE).then(c => c.put(r, copia)); return res; })
        .catch(() => caches.match(r).then(x => x || caches.match("./")))
    );
    return;
  }
  e.respondWith(caches.match(r).then(x => x || fetch(r).then(res => {
    if (res.ok) { const copia = res.clone(); caches.open(CACHE).then(c => c.put(r, copia)); }
    return res;
  })));
});
