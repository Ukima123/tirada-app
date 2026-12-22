// Tirada: guarda la app en el celular para que abra sin señal.
// v111 (G4):
// - Al abrir, la página se pide a internet, pero se espera como mucho 3,5 segundos: si no contesta,
//   se abre la copia guardada y la versión nueva se sigue bajando y queda guardada para la próxima.
// - Nunca se guarda una respuesta con error (404, 500, página de un wifi con login, redirecciones).
// - El nombre del caché cambia en cada versión: así se renuevan la página, el manifest y los íconos.
//   IMPORTANTE: en cada versión nueva de la app hay que cambiar VERSION acá y VERSION_APP en index.html (las dos iguales).
//   Con eso se renueva el caché y aparece el aviso «Hay una versión nueva» en las páginas viejas que estén abiertas.
// - v111 (ronda 1): si al instalar no se pudo guardar la página, la instalación falla y queda el service worker anterior
//   con su caché (el navegador lo reintenta más tarde). El caché viejo se borra solo si el nuevo tiene la página.
// - Las librerías de la constancia PDF, el Excel y los KMZ se guardan para usarlas sin señal.
// v112: las letras del diseño nuevo (Google Fonts) se guardan en un caché aparte, «tirada-fuentes-v1». Nunca frenan la app:
//   - La hoja de letras (fonts.googleapis.com): se pide a internet con tope de 3 s; si llega bien se guarda (así se renueva).
//     Si no llega a tiempo o falla: la guardada, y si no hay, una hoja vacía (la app sigue con la letra del sistema).
//   - Los archivos de letra (fonts.gstatic.com): primero los guardados; si no están, de internet con tope de 3 s.
//     Si se pasa el tiempo se sigue sin esa letra, pero la descarga termina y queda guardada para la próxima.
//   Nunca se guarda una respuesta con error.
const VERSION = "v125";
const CACHE = "tirada-" + VERSION;
const LIBS_CACHE = "tirada-libs-v1"; // aparte: no se vuelven a bajar en cada versión (la dirección ya trae el número de versión)
const FUENTES_CACHE = "tirada-fuentes-v1"; // v112: letras de Google Fonts, aparte para que no se bajen en cada versión
const FUENTES = ["fonts.googleapis.com", "fonts.gstatic.com"];
const TOPE_FUENTE = 3000;  // ms de espera a internet por las letras (v112, ronda 1)
const BASE = ["./", "manifest.webmanifest", "icono-192.png", "icono-512.png"];
// Las mismas direcciones que usa la app (LIBS en index.html)
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"
];
const TOPE_PAGINA = 3500;  // ms de espera a internet al abrir, si ya hay copia guardada
const TOPE_LIB = 30000;    // ms para bajar cada librería en segundo plano

// Respuesta que sirve para guardar: salió bien, no vino redirigida y no es opaca
const buena = res => !!res && res.ok && !res.redirected && res.type !== "opaque" && res.type !== "opaqueredirect";
const conTope = (p, ms) => Promise.race([p, new Promise((_, mal) => setTimeout(() => mal(new Error("tope")), ms))]);

async function guardarBase() {
  const c = await caches.open(CACHE);
  // La página («./») es obligatoria: si no se pudo guardar, se tira error y la instalación falla.
  // Manifest e íconos: si fallan, se siguen usando los de antes (se buscan en todos los cachés).
  await Promise.all(BASE.map(u => fetch(new Request(u, { cache: "reload" }))
    .then(res => { if (buena(res)) return c.put(u, res); if (u === "./") throw new Error("página: " + res.status); })
    .catch(err => { if (u === "./") throw err; })));
  if (!(await c.match("./"))) throw new Error("sin página");
}
async function guardarLibs(urls) {
  const c = await caches.open(LIBS_CACHE);
  await Promise.all(urls.filter(u => LIBS.includes(u)).map(async u => {
    if (await c.match(u)) return;
    try { const res = await conTope(fetch(u, { mode: "cors", credentials: "omit" }), TOPE_LIB); if (buena(res)) await c.put(u, res); } catch (_) {}
  }));
}

self.addEventListener("install", e => {
  // Las librerías se intentan bajar acá, pero si no hay señal no frenan la instalación
  e.waitUntil(guardarBase()
    .catch(err => caches.delete(CACHE).then(() => { throw err; })) // no deja un caché a medias
    .then(() => { guardarLibs(LIBS); }).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.match("./")).then(tiene => tiene ? caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== LIBS_CACHE && k !== FUENTES_CACHE).map(k => caches.delete(k)))) : null)
    .then(() => self.clients.claim()));
});

// La app avisa cuando hay señal: se bajan las librerías que falten
self.addEventListener("message", e => {
  const m = e.data || {};
  if (m.tipo === "libs" && Array.isArray(m.urls)) e.waitUntil(guardarLibs(m.urls));
  if (m.tipo === "version" && e.ports && e.ports[0]) e.ports[0].postMessage({ version: VERSION }); // para el aviso de versión nueva
});

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);

  // Librerías: primero la guardada; si no está, de internet (y se guarda si salió bien)
  if (LIBS.includes(u.href)) {
    e.respondWith((async () => {
      const c = await caches.open(LIBS_CACHE), g = await c.match(u.href);
      if (g) return g;
      const res = await fetch(u.href, { mode: "cors", credentials: "omit" });
      if (buena(res)) { const copia = res.clone(); e.waitUntil(c.put(u.href, copia).catch(() => {})); }
      return res;
    })());
    return;
  }
  // v112: letras (ver arriba). La descarga sigue aunque se pase el tope, y se guarda si salió bien.
  if (FUENTES.includes(u.hostname)) {
    e.respondWith((async () => {
      const c = await caches.open(FUENTES_CACHE), g = await c.match(u.href);
      const hoja = u.hostname === "fonts.googleapis.com";
      if (g && !hoja) return g; // archivo de letra ya guardado: no cambia nunca (la dirección trae la versión)
      const red = fetch(new Request(u.href, { mode: "cors", credentials: "omit" })).then(async res => {
        if (buena(res)) { try { await c.put(u.href, res.clone()); } catch (_) {} }
        return res;
      });
      e.waitUntil(red.catch(() => {}));
      try {
        const res = await conTope(red, TOPE_FUENTE);
        if (res.ok || !g) return res;
      } catch (_) {}
      if (g) return g;
      if (hoja) return new Response("", { headers: { "Content-Type": "text/css" } }); // sin letras: la del sistema
      return Response.error();
    })());
    return;
  }
  // Pronóstico y todo lo demás que no es de este sitio: directo a internet
  if (u.origin !== location.origin) return;

  if (r.mode === "navigate") {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const guardada = (await c.match(r, { ignoreSearch: true })) || (await c.match("./")) || (await caches.match("./"));
      const red = fetch(r).then(res => {
        if (buena(res)) { const copia = res.clone(); return c.put("./", copia).then(() => res, () => res); }
        return res;
      });
      e.waitUntil(red.catch(() => {})); // aunque se muestre la guardada, la nueva se termina de bajar y queda para la próxima
      if (!guardada) return red; // primera vez: no hay otra que esperar a internet
      try {
        const res = await conTope(red, TOPE_PAGINA);
        if (res.ok) return res;    // llegó a tiempo y bien
      } catch (_) {}
      return guardada;             // sin señal, señal floja o error del servidor: la copia guardada
    })());
    return;
  }

  // Manifest, íconos y demás archivos del sitio: lo guardado al instante y se renueva en segundo plano
  e.respondWith((async () => {
    const c = await caches.open(CACHE), g = (await c.match(r, { ignoreSearch: true })) || (await caches.match(r, { ignoreSearch: true }));
    const red = fetch(r).then(res => {
      if (buena(res)) { const copia = res.clone(); return c.put(r, copia).then(() => res, () => res); }
      return res;
    });
    if (g) { e.waitUntil(red.catch(() => {})); return g; }
    return red;
  })());
});
