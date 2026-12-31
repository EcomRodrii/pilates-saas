import { decisionEnAppManager, esAppManager } from './lib/app-manager/reglas';
import { COOKIE_PANEL_COMPLETO, CABECERA_DEMO, claseEnOrdenador, esMovilDelEquipo, pantallaEnMovil } from '@/lib/gestion/direcciones';
import { NextResponse, type NextRequest } from 'next/server';
import { debeRedirigirPanelAAdmin, raizDeAdmin } from '@/lib/auth/admin-host';
import { destinoDeSubdominio } from '@/lib/subdominio-estudio';
import {
  destinoDeDocs, destinoDeHostConCopia, destinoDeSeccionPublica, destinoPublicoDesdeAdmin, esAperturaDePagina, esLectura, esPrivado,
} from '@/lib/seo/host-publico';
import { urlDe } from '@/lib/seo/paginas';
import { decidirPuerta, RUTA_CERRADA } from '@/lib/editions/puerta';
import { COOKIE_VISTA_PREVIA } from '@/lib/editions/vista-previa';

// 51ª pasada de auditoría (2026-09-10), hallazgo #1: ninguna ruta del repo
// mandaba X-Frame-Options ni Content-Security-Policy: frame-ancestors —
// next.config.ts solo define Cache-Control para /widget.js, y no existía
// ningún proxy.ts (el fichero se llamaba `middleware.ts` hasta Next 15; este
// repo va en Next 16, donde el nombre es `proxy.ts` — ver AGENTS.md, «esta
// versión tiene cambios importantes»). El propio modelo de negocio del Growth
// Widget exige
// que /reservar/:slug SÍ sea embebible en la web del estudio (Modo A, ver
// components/configuracion/tab-api.tsx:633 y lib/reservar/snippet-embed.ts),
// así que la protección no puede ser un `headers()` global sin excepción:
// tiene que distinguir esa ruta del resto del panel.
//
// Sin esta cabecera, cualquier pantalla de staff (Configuración → API/
// Widgets, donde vive el propio Builder; aprobar una penalización;
// desconectar Stripe...) se puede embeber en un iframe invisible ajeno y
// clickjackear a una propietaria con sesión ya abierta — la sesión (cookie o
// JWT en localStorage) viaja con el iframe igual, con independencia del
// framing.
//
// app/tema-publicado/[slug]/[[...ruta]]/route.ts y
// app/api/theme/importado/[id]/[[...ruta]]/route.ts quedan fuera a
// propósito: ya ponen su propia Content-Security-Policy: sandbox +
// frame-ancestors 'self' por respuesta (lib/theme-import/cabeceras.ts,
// 39ª pasada de auditoría) — duplicarla aquí solo arriesga pisarla.
//
// public/widget.js no necesita exclusión: es un script, no un documento, y
// la cabecera de framing no se aplica a peticiones que no son de navegación
// de nivel superior — pero además el matcher de abajo ya lo deja fuera al
// excluir explícitamente los estáticos.
// Auditoría 2026-09-16 (AUTH-5): además del anti-clickjacking de arriba, no
// se mandaba NINGUNA otra cabecera de seguridad. Las tres que se añaden aquí
// no cambian ningún comportamiento de la app:
//   · `Referrer-Policy` — sin ella, las URLs del panel (que llevan el id de
//     una socia en el path: /clientas/<id>) viajan enteras en el `Referer`
//     hacia cualquier tercero cargado desde la página.
//   · `X-Content-Type-Options: nosniff` — impide que un fichero subido y
//     servido desde origen propio se reinterprete como otro tipo.
//   · `Permissions-Policy` — cámara/micro/geo solo para el propio origen, nunca
//     para un marco ajeno. `()` a secas las apagaba TAMBIÉN para nosotros (2-oct-2026):
//     sin lector QR del pase y de la lista de clase, sin notas de voz, sin «cerca de mí».
// HSTS queda FUERA a propósito: algún estudio puede servir su dominio propio
// por HTTP, y `max-age` es irreversible desde el navegador durante su vigencia
// — eso es una decisión de infraestructura, no un parche de auditoría.
//
// 22-sep-2026: la app de la alumna (`/portal/…`) admite marco, pero SOLO de
// nuestro propio origen. Lo necesita la vista previa de «Apariencia de tu app»
// (`/configuracion/apariencia`), que la monta en un iframe para enseñar la app
// REAL con el estilo que la propietaria está probando. `'self'` sigue cerrando
// la puerta a cualquier web ajena, que es contra lo que protege esta cabecera.
/** Lo mismo que `next.config.ts` (las dos tienen que decir lo mismo). */
const POLITICA_PERMISOS = 'camera=(self), microphone=(self), geolocation=(self)';

export async function proxy(req: NextRequest) {
  // La app Tentare Manager (iOS) no abre compras ni altas (lib/app-manager/reglas.ts).
  const enAppManager = esAppManager(req.headers.get('user-agent'));
  if (enAppManager) {
    const d = decisionEnAppManager(req.nextUrl.pathname, req.method);
    if (d?.tipo === 'prohibido') return NextResponse.json({ error: 'No disponible en la app.' }, { status: 403 });
    if (d?.tipo === 'ir') return NextResponse.redirect(new URL(d.ruta, req.url));
  }

  // Lo público que se abre en admin va a su dirección de www. En la app Manager no: la sacaría de su sesión. Y con la vista
  // previa de Editions abierta tampoco: su cookie es de este host.
  const abrePagina = esAperturaDePagina(req.method, req.headers) && !req.cookies.has(COOKIE_VISTA_PREVIA);
  const publico = (esLectura(req.method) ? destinoPublicoDesdeAdmin(req.nextUrl.hostname, req.nextUrl.pathname) : null)
    ?? (abrePagina && !enAppManager ? destinoDeSeccionPublica(req.nextUrl.hostname, req.nextUrl.pathname) : null);
  if (publico) {
    const destino = new URL(publico);
    destino.search = req.nextUrl.search;
    return NextResponse.redirect(destino, 308);
  }

  // `<slug>.tentare.app`: dirección corta de la app de un estudio.
  const app = destinoDeSubdominio(req.nextUrl.hostname, req.nextUrl.pathname);
  if (app) {
    const destino = new URL(app);
    destino.search = req.nextUrl.search;
    return NextResponse.redirect(destino);
  }

  // `dashboard` e `imports`: cada página, en su host. Temporal (307) a propósito: el navegador no la guarda y se puede deshacer.
  const propio = abrePagina ? destinoDeHostConCopia(req.nextUrl.hostname, req.nextUrl.pathname) : null;
  if (propio) {
    const destino = new URL(propio);
    destino.search = req.nextUrl.search;
    return NextResponse.redirect(destino);
  }

  // docs.tentare.app no tiene sitio propio: lleva al centro de ayuda de www (308, conserva los parámetros).
  const docs = destinoDeDocs(req.nextUrl.hostname, req.nextUrl.pathname);
  if (docs) {
    const destino = new URL(docs);
    destino.search = req.nextUrl.search;
    return NextResponse.redirect(destino, 308);
  }

  // La API pública mantiene internamente /api/v1 y /api/health. En su host
  // dedicado se exponen como /v1 y /health; /api/* sigue funcionando para
  // integraciones antiguas y rutas internas.
  if (req.nextUrl.hostname.toLowerCase() === 'api.tentare.app') {
    const destino = req.nextUrl.clone();
    destino.pathname = req.nextUrl.pathname === '/'
      ? '/api/health'
      : req.nextUrl.pathname === '/api' || req.nextUrl.pathname.startsWith('/api/')
        ? req.nextUrl.pathname
        : `/api${req.nextUrl.pathname}`;
    return NextResponse.rewrite(destino);
  }

  // Todo el panel y el flujo de acceso (login/registro) usan un único host
  // para que cookies y navegación no se queden repartidas entre dominios.
  if (debeRedirigirPanelAAdmin(req.nextUrl.hostname, req.nextUrl.pathname)) {
    const destino = req.nextUrl.clone();
    destino.protocol = 'https:';
    destino.hostname = 'admin.tentare.app';
    destino.port = '';
    return NextResponse.redirect(destino);
  }

  const raiz = raizDeAdmin(req.nextUrl.hostname, req.nextUrl.pathname, req.headers.get('user-agent'));
  if (raiz) return NextResponse.redirect(raiz === 'panel' ? new URL('/dashboard', req.url) : new URL(urlDe('/')));

  // En el móvil, el panel es Tentare Manager en sus mismas direcciones: se reescribe por dentro y la barra no cambia.
  const movil = esMovilDelEquipo(req.headers.get('user-agent')) && !req.headers.has(CABECERA_DEMO);
  const enMovil = movil ? pantallaEnMovil(req.nextUrl.pathname, req.nextUrl.searchParams, req.cookies.get(COOKIE_PANEL_COMPLETO)?.value === '1') : null;
  const otra = enMovil?.tipo === 'ir' ? enMovil.ruta : movil ? null : claseEnOrdenador(req.nextUrl.pathname);
  if (otra) return NextResponse.redirect(new URL(otra, req.url));

  // Tentare Editions (lib/editions/publicacion.ts): una edición no existe para nadie hasta su fecha Y la aprobación del
  // fundador; antes solo la ve quien tiene la vista previa privada, y sin indexar. Va aquí y no en la página para que la
  // página siga siendo estática (rápida) y la puerta se abra en el minuto exacto sin esperar a ningún despliegue. Cubre
  // también las imágenes de public/editions/…, que pasan por este proxy.
  const puerta = await decidirPuerta(req.nextUrl.pathname, req.cookies.get(COOKIE_VISTA_PREVIA)?.value, process.env, Date.now());
  if (puerta === 'cerrada') return NextResponse.rewrite(new URL(RUTA_CERRADA, req.url));

  const res = enMovil?.tipo === 'pintar' ? NextResponse.rewrite(new URL(enMovil.ruta + req.nextUrl.search, req.url)) : NextResponse.next();
  if (esPrivado(req.nextUrl.hostname, req.nextUrl.pathname)) res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (puerta === 'vista-previa') {
    res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.headers.set('Cache-Control', 'private, no-store');
  }
  const enMarcoPropio = req.nextUrl.pathname.startsWith('/portal/');
  res.headers.set('X-Frame-Options', enMarcoPropio ? 'SAMEORIGIN' : 'DENY');
  res.headers.set('Content-Security-Policy', enMarcoPropio ? "frame-ancestors 'self'" : "frame-ancestors 'none'");
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Permissions-Policy', POLITICA_PERMISOS);
  return res;
}

export const config = {
  matcher: [
    // Todo salvo: /reservar (Modo A embebible a propósito), los assets de
    // Next, y las rutas de tema-publicado/theme-importado que ya ponen su
    // propia cabecera por respuesta. El resto de estáticos (iconos,
    // manifest) no necesitan exclusión — la cabecera de framing es un
    // no-op ahí, pero tampoco hace falta que el proxy los procese.
    // /widget-fuentes/ (la letra de la integración sin marco) también fuera:
    // son ficheros estáticos que se piden desde la web de cada estudio, con
    // sus cabeceras en next.config.ts, y no hay por qué pasarlos por aquí.
    '/((?!reservar|_next/static|_next/image|tema-publicado|api/theme/importado|widget-fuentes/).*)',
  ],
};
