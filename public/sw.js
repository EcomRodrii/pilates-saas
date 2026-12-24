/* Service Worker de Tentare.

   DOS responsabilidades, y conviene no confundirlas:

   1. Web Push (Notification Engine, PR2) — lo de siempre, intacto: muestra la
      notificación al recibir un push y abre su deep link al pulsarla.

   2. La pantalla de «sin conexión» de la Student PWA (app/portal/<slug>).

   ⚠️ REGLA QUE NO SE TOCA: aquí no se guarda ninguna página ni respuesta de
   nadie. Una reserva servida de caché sería una reserva inventada.
*/

// ───────────────────────────────────────────────────────────────────────────
// 1. Web Push
// ───────────────────────────────────────────────────────────────────────────

// Avisa al servidor de que ESTE dispositivo mostró (`shown`) o pulsó (`click`) el
// aviso. Es lo que permite contestar «¿llegó de verdad?». Nunca puede impedir
// que la notificación se muestre: el fallo se traga.
function avisarServidor(evento, nid) {
  if (!nid) return Promise.resolve();
  return fetch('/api/notifications/receipt', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nid, evento }),
    keepalive: true,
  }).catch(() => {});
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = data.title || 'Tentare';
  const options = {
    body: data.body || '',
    // El icono era SIEMPRE el genérico de Tentare. El servidor manda ya
    // siempre uno propio del estudio (su logo si lo subió, si no un monograma
    // con su inicial y su color de marca — lib/monograma-estudio.ts): este
    // fallback a `/icon-192.png` solo cubre un payload viejo o incompleto, no
    // el camino normal. El badge (icono pequeño de Android, normalmente lo
    // enmascara el propio sistema) se queda con el genérico a propósito — no
    // aporta nada personalizarlo ahí.
    icon: data.icon || '/icon-192.png',
    badge: '/icon-192.png',
    // Una etiqueta por aviso (la pone el servidor): dos del mismo tipo ya no se pisan.
    tag: data.tag || undefined,
    data: { url: data.url || '/', nid: data.nid || null },
  };
  // El aviso al servidor va DENTRO del waitUntil (si no, el navegador puede dar
  // por terminado el evento y matar el fetch), pero después de mostrarla.
  event.waitUntil(
    self.registration.showNotification(title, options).then(() => avisarServidor('shown', data.nid)),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const datos = event.notification.data || {};
  const url = datos.url || '/';
  // URL absoluta y del propio origen: un `url` externo o mal formado no puede
  // sacar a la usuaria de Tentare.
  let destino;
  try {
    destino = new URL(url, self.location.origin);
    if (destino.origin !== self.location.origin) destino = new URL('/', self.location.origin);
  } catch { destino = new URL('/', self.location.origin); }

  event.waitUntil(Promise.all([
    avisarServidor('click', datos.nid),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (wins) => {
      // Una ventana ya en esa pantalla: solo se enfoca. Cualquier otra ventana
      // de Tentare se lleva a la pantalla del aviso (antes solo se enfocaba si su
      // URL «contenía» la del aviso, y si no, se abría OTRA ventana).
      const misma = wins.find((w) => w.url === destino.href);
      if (misma && 'focus' in misma) return misma.focus();
      for (const w of wins) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        try {
          const c = 'navigate' in w ? await w.navigate(destino.href) : null;
          if (c && 'focus' in c) return c.focus();
          if ('focus' in w) return w.focus();
        } catch { /* cliente no controlado: se abre una ventana nueva */ }
      }
      if (self.clients.openWindow) return self.clients.openWindow(destino.href);
    }),
  ]));
});

// ───────────────────────────────────────────────────────────────────────────
// 2. Sin conexión (Student PWA)
//
// Solo se guarda `/portal/offline`, que no lleva datos de nadie. Las páginas NO:
// una portada con clave de acceso se vería sin red después de caducar el pase o
// de cambiar de sesión, y guardadas no servían (sin `_next` ni datos).
// ───────────────────────────────────────────────────────────────────────────

// Cambiar el nombre borra en `activate` lo que las versiones anteriores guardaron.
const CACHE = 'tentare-student-v2';
const OFFLINE_URL = '/portal/offline';

self.addEventListener('install', (event) => {
  // La pantalla offline es un extra: si no se puede guardar (red caída al instalar,
  // 404 puntual), el SW se instala igual. Con `addAll` un fallo aquí abortaba la
  // instalación ENTERA y la alumna se quedaba sin avisos push.
  event.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE_URL)).catch(() => {}));
  // La pantalla offline tiene que estar disponible desde la primera visita.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Solo las navegaciones de la app de la alumna; todo lo demás va a la red tal cual.
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/portal/')) return;

  event.respondWith(
    fetch(request).catch(() => caches.match(OFFLINE_URL).then((r) => r || Response.error())),
  );
});
