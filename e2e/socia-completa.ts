import { type Page, type Route } from '@playwright/test';
import { SLUG, STUDIO_ID, SOCIO_ID, SESION_ID, AHORA, PLAN_MENSUAL, fixtureSociaLista } from './socia-lista';

// ─────────────────────────────────────────────────────────────────────────────
// «Socia completa» — el andamiaje que contesta a TODO lo que la app pregunta.
//
// ⚠️ Existe porque `sembrarSociaLista` contesta a **4 de los 27 endpoints** que
// la app de la alumna llama de verdad (medido con un grep de `fetch(` sobre
// `lib/student`, `components/student` y `app/portal`). Los otros 23 caían al
// backend dummy de la suite, cada pantalla pintaba su estado de fallo, y ese
// estado de fallo se lee EXACTAMENTE igual que un bug:
//
//   · «El pase aparece aquí el día de la clase» el mismo día de la clase
//     → no había mock de `/api/public/pase`.
//   · «Todavía no está disponible» en la valoración de un estudio que la tiene
//     activa → no había mock de `/api/public/valoracion`.
//   · Preferencias en blanco, sin error ni esqueleto
//     → no había mock de `/api/notifications/preferences`.
//
// Los tres se investigaron como si fueran defectos del producto. No lo eran.
//
// **El guardia es la parte importante de este fichero.** Un catch-all sobre
// `**/api/**` se registra el PRIMERO —en Playwright gana la última ruta
// registrada, así que las específicas de abajo lo pisan— y apunta cualquier
// llamada que nadie haya cubierto. `sinMockear()` devuelve esa lista: un test
// que la exija vacía no puede volver a confundir «no lo mockeé» con «está roto»,
// y una pantalla nueva que llame a un endpoint nuevo se caza sola.
//
// Ver [[e2e-test-1-siembra-cualquier-slug]] y
// [[playwright-catch-all-api-tambien-alcanza-iframes]].
// ─────────────────────────────────────────────────────────────────────────────

export { SLUG, STUDIO_ID, SOCIO_ID, SESION_ID, AHORA };

/** Un QR de acceso con la forma real (`TNT1-` + 22). Opaco: no es de nadie. */
export const QR_ACCESO_E2E = 'TNT1-e2eQrDeAccesoDePrueba1';

export interface OpcionesSocia {
  /** Sesiones que le quedan en el bono. `null` = sin bono. */
  bono?: number | null;
  /** Tiene reserva confirmada en la clase del fixture. */
  reservada?: boolean;
  /** Aforo ocupado por OTRAS personas (además de la suya, si la tiene). */
  ocupadas?: number;
  /** El estudio vende algo. */
  conTienda?: boolean;
  /** Avisos en la bandeja. */
  avisos?: Array<{ id: string; title: string; body: string; category: string; eventType: string; leido?: boolean }>;
  /** Publicaciones del tablón. */
  posts?: number;
  /** Conversaciones abiertas con el estudio. */
  conversaciones?: number;
  /** El estudio tiene la valoración inicial activa. */
  valoracionActiva?: boolean;
  /** Tarjeta guardada. */
  conTarjeta?: boolean;
  /** Recibos en el historial. */
  recibos?: number;
  /**
   * Tarjetas de «Descubre» (`contenido_portal_banners`) que el estudio ha
   * publicado. `0` = ninguna, y entonces esa sección NO se pinta — que es el
   * caso por defecto y el que hay que poder probar también.
   */
  descubre?: number;
  /**
   * El mensaje destacado tal como lo manda el servidor (`mensajeParaLaApp`: ya limpio).
   * Sin pasarlo, `null`: la app no pinta franja, que es lo de serie.
   */
  mensajeDestacado?: string | null;
  /**
   * Clases fijas que ofrece el estudio (`/api/public/clases-fijas`). `0` = ninguna,
   * que es el caso por defecto: sin ofertas el horario no pinta su puerta.
   */
  clasesFijas?: number;
  /**
   * Consentimiento de salud VIGENTE. Por defecto `NO_CONSTA`, que es el caso en
   * que «Privacidad y datos» no pinta el bloque de salud.
   */
  saludConsentida?: boolean;
  /**
   * No fijar el reloj del navegador.
   *
   * ⚠️ `page.clock.install()` **vacía la Performance API**. Medido en esta app:
   * sin él una pantalla trae 1 entrada de `navigation` y 44 de `resource`; con
   * él, **0 y 0**. O sea que cualquier medida de tiempos o de bytes sale a cero
   * y parece que la página no carga nada — que es exactamente lo que pareció al
   * intentar medir el rendimiento por primera vez, y costó dos rondas
   * entenderlo.
   *
   * El precio de quitarlo es que las fechas del fixture (la clase es del
   * 12-ago-2026) quedan en el pasado: NO vale para nada que dependa de «hoy»,
   * solo para medir.
   */
  sinReloj?: boolean;
  /** No siembra la sesión: para «reabrir la app» y ver qué quedó guardado de la vez anterior. */
  sinSesion?: boolean;
  /**
   * El reloj a `AHORA` en hora de MADRID (`+02:00`), no en la de la máquina que corre el test: con `TZ=UTC` (el CI) las
   * 08:00 sin zona son las 10:00 de Madrid. Quien mire horas en pantalla lo pide, como `sembrarSociaLista`.
   */
  relojMadrid?: boolean;
  /** Tiene una CUOTA (`plan-mes`), sin contador. `limiteSemanal` = su tope por semana. */
  cuota?: boolean | { limiteSemanal?: number | null };
  /** Además de la cuota, un bono acotado a Reformer (el caso de «la mensual gana»). */
  cuotaYBonoAcotado?: boolean;
  /** Su reserva en la clase del fixture es la de su CLASE FIJA (`res-pf-…`, CONFIRMADA). */
  reservaFija?: boolean;
  /** Su bono está acotado a OTRO tipo de clase (Mat): no cubre la del fixture (Reformer). */
  bonoQueNoCubre?: boolean;
  /** Las reglas de créditos del estudio (`reward_rules`). */
  reglasCreditos?: Array<{ trigger: string; creditos: number; activa?: boolean; topeMensual?: number | null }>;
  /**
   * Sus clases pasadas (`POST /api/public/historial`), de donde salen «Tu progreso» y «Mis estadísticas». Por defecto
   * ninguna: con el historial vacío esos bloques se callan, que es lo de serie para una alumna sin nada marcado.
   */
  historial?: Array<{ inicio: string; estado: 'ASISTIDA' | 'CANCELADA' | 'NO_SHOW'; nombre?: string; instructora?: string }>;
  /** Último retoque del payload, ya montado (sesiones con zona, dirección…). */
  ajustar?: (f: Record<string, unknown>) => void;
}

const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });


export interface Andamiaje {
  /** Endpoints que la app pidió y NADIE mockeó. Debe estar vacío. */
  sinMockear: () => string[];
  /** Cuántas veces se llamó a cada endpoint, para exigir que algo se intentó. */
  llamadas: () => Record<string, number>;
}

export async function sembrarSociaCompleta(page: Page, o: OpcionesSocia = {}): Promise<Andamiaje> {
  const {
    bono = 5, reservada = false, ocupadas = 0, conTienda = true, avisos = [],
    posts = 0, conversaciones = 0, valoracionActiva = false, conTarjeta = false, recibos = 0,
    descubre = 0, saludConsentida = false, clasesFijas = 0,
  } = o;

  const sinMockear: string[] = [];
  const llamadas: Record<string, number> = {};
  const contar = (r: Route) => {
    const p = new URL(r.request().url()).pathname;
    llamadas[p] = (llamadas[p] ?? 0) + 1;
  };

  if (!o.sinReloj) await page.clock.install({ time: new Date(o.relojMadrid ? `${AHORA}+02:00` : AHORA) });
  if (!o.sinSesion) await page.addInitScript(() => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: 'auth-e2e', email: 'socia-e2e@test.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      },
    }));
  });

  // ── 1. El guardia. PRIMERO a propósito: gana la última ruta registrada. ──
  await page.route('**/api/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    sinMockear.push(p);
    contar(r);
    return r.fulfill(json({ error: `ENDPOINT SIN MOCKEAR EN socia-completa.ts: ${p}` }, 500));
  });

  // Amigas: Inicio, Perfil, la ficha de clase y el latido la preguntan. Por defecto, apagadas;
  // la spec que las quiera registra su propia ruta después.
  await page.route('**/api/public/social/amigas*', (r) => { contar(r); return r.fulfill(json({ activo: false })); });
  await page.route('**/api/public/social/clase/**', (r) => { contar(r); return r.fulfill(json({ activo: false, companeras: [], otrasSinNombre: 0 })); });

  // Objetivos personales: Inicio los pregunta. Por defecto, ninguno.
  await page.route('**/api/public/ranking*', (r) => { contar(r); return r.fulfill(json({ reto: { mes: '2026-12', semanas: 0, meta: 4, siguiente: 'ahora' }, completaron: null })); });
  await page.route('**/api/public/objetivos*', (r) => { contar(r); return r.fulfill(json({ objetivos: [] })); });

  // Perfil global (marco, color, nivel): Perfil y Mi perfil lo piden. Por defecto, sin nada puesto.
  await page.route('**/api/public/perfil-global*', (r) => { contar(r); return r.fulfill(json({ nivel: 1, xp: 0, xpSiguiente: 100, pct: 0, color: null, marco: null, titulo: null, premio: null, retos: [], visible: true })); });

  // «Ya soy cliente»: solo se pregunta al ir a dar de alta. Por defecto, apagado (el alta de siempre).
  await page.route('**/api/public/acceso-ficha*', (r) => { contar(r); return r.fulfill(json({ activo: false })); });

  // Seguir el estudio: la cabecera del diseño nuevo lo pregunta. Por defecto, no lo sigue.
  await page.route('**/api/app/seguir*', (r) => { contar(r); return r.fulfill(json({ slugs: [], seguidores: null })); });

  // Supabase directo (no es `/api/`): red de seguridad aparte.
  await page.route('**/rest/v1/**', (r) => r.fulfill({
    ...json({ id: STUDIO_ID }), headers: { 'access-control-allow-origin': '*' },
  }));

  // ── 2. El payload del estudio, coherente consigo mismo. ──
  // ⚠️ Hereda `studio.reservaExigirPlan: true` de `fixtureSociaLista` (lo que manda producción). Con `conTienda` hay
  // planes a la venta, así que una alumna SIN nada que cubra la clase la ve exigida: la hoja dice «necesitas un bono»
  // (sin Stripe, «pídelo en recepción»). Una spec que quiera el respaldo sin el dato lo pone a `null` en `ajustar`.
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  const socia = f.socio as Record<string, unknown> ?? (f.socia as Record<string, unknown>);
  const s = f.socia as Record<string, unknown>;
  const socio = s.socio as Record<string, unknown>;
  void socia;

  f.planesTarifa = conTienda
    ? [
        { id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 8 sesiones', tipo: 'BONO', sesiones: 8, precio: 96, activo: true },
        { ...PLAN_MENSUAL, ...(typeof o.cuota === 'object' && o.cuota.limiteSemanal != null ? { limiteSemanal: o.cuota.limiteSemanal } : {}) },
        ...(o.cuotaYBonoAcotado ? [{ id: 'plan-bono-ref', studioId: STUDIO_ID, nombre: 'Bono Reformer', tipo: 'BONO', sesiones: 10, precio: 120, activo: true, tiposClaseIds: ['tc-r'] }] : []),
        ...(o.bonoQueNoCubre ? [{ id: 'plan-bono-mat', studioId: STUDIO_ID, nombre: 'Bono Mat', tipo: 'BONO', sesiones: 10, precio: 90, activo: true, tiposClaseIds: ['tc-mat'] }] : []),
      ]
    : [];

  const sus = (id: string, planId: string, sesionesRestantes: number | null) => ({
    id, socioId: SOCIO_ID, planId, estado: 'ACTIVA', sesionesRestantes, fechaInicio: '2026-08-01', fechaFin: '2026-12-31',
  });
  s.suscripciones = [
    ...(bono === null ? [] : [sus('sus-1', o.bonoQueNoCubre ? 'plan-bono-mat' : 'plan-bono', bono)]),
    ...(o.cuota || o.cuotaYBonoAcotado ? [sus('sus-mes', 'plan-mes', null)] : []),
    ...(o.cuotaYBonoAcotado ? [sus('sus-ref', 'plan-bono-ref', 6)] : []),
  ];

  // Su clase fija reserva con `res-pf-` (contrato del motor): la ficha solo afirma con qué viene en ESA.
  s.reservas = reservada || o.reservaFija
    ? [{ id: o.reservaFija ? `res-pf-${SESION_ID}` : 'res-1', socioId: SOCIO_ID, sesionId: SESION_ID, estado: 'CONFIRMADA', creadoEn: '2026-08-01T09:00:00Z' }]
    : [];
  if (o.reglasCreditos) f.rewardRules = o.reglasCreditos.map((r) => ({ activa: true, unidadEuros: null, topeMensual: null, ...r }));

  f.mensajeDestacado = o.mensajeDestacado ?? null;

  // «Descubre». El servidor ya filtra por `activo` y ubicación y ordena por
  // `orden`, así que el andamiaje manda solo lo que llegaría de verdad. La
  // tercera va SIN enlace válido a propósito: es el camino que decide si la
  // tarjeta se pinta con chevron o sin él, y sin una fila así no lo prueba nada.
  f.bannersPortal = Array.from({ length: descubre }, (_, i) => ({
    id: `ban-${i}`,
    studioId: STUDIO_ID,
    imagenUrl: `https://cdn.example.com/descubre-${i}.jpg`,
    titulo: ['Nuevas clases', 'Bienestar fuera del estudio', 'Tu progreso importa'][i % 3],
    texto: ['Reformer los martes', 'Rutinas para casa', 'Mira tus semanas'][i % 3],
    linkTipo: i % 3 === 1 ? 'externo' : 'interno',
    linkValor: i % 3 === 0 ? '/reservar' : i % 3 === 1 ? 'https://estudio.example/blog' : 'javascript:alert(1)',
    ubicacion: ['home'],
    activo: true,
    orden: i,
    fechaInicio: null,
    fechaFin: null,
  }));

  // ⚠️ El aforo se DERIVA de la reserva, no se escribe aparte. Escribirlos por
  // separado fue lo que hizo que una ficha dijera «10 libres» con la alumna ya
  // reservada — y eso también se investigó como si fuera un bug.
  const filasAforo = [
    ...Array.from({ length: ocupadas }, (_, i) => ({ id: `ar-otra-${i}`, sesion_id: SESION_ID, estado: 'CONFIRMADA' })),
    ...(reservada || o.reservaFija ? [{ id: 'ar-mia', sesion_id: SESION_ID, estado: 'CONFIRMADA' }] : []),
  ];
  f.aforoReservas = filasAforo;

  s.recibos = Array.from({ length: recibos }, (_, i) => ({
    id: `rec-${i + 1}`, socioId: SOCIO_ID, concepto: i === 0 ? 'Bono 8 sesiones' : 'Mensual ilimitado',
    importe: i === 0 ? 96 : 89, estado: i === 0 ? 'COBRADO' : 'PENDIENTE',
    fechaCobro: i === 0 ? '2026-08-01' : null, fechaVencimiento: i === 0 ? null : '2026-09-01',
    metodoCobro: i === 0 ? 'TARJETA' : 'SEPA', suscripcionId: i === 0 ? 'sus-1' : null,
  }));

  if (conTarjeta) {
    socio.tarjetaUltimos4 = '4242';
    socio.tarjetaMarca = 'Visa';
    socio.tarjetaExpMes = 12;
    socio.tarjetaExpAnio = 2029;
  }

  o.ajustar?.(f);

  // ── 3. Los 27 endpoints. ──
  const ruta = (test: (p: string) => boolean, responder: (r: Route) => unknown) =>
    page.route((u) => test(u.pathname), (r) => { contar(r); return responder(r) as void; });

  await page.route('**/api/theme**', (r) => { contar(r); return r.fulfill(json({ primary: '#3E6B4A', secondary: '#3E6B4A', logoUrl: null, radius: 12 })); });
  await page.route('**/api/public/studio-data', (r) => { contar(r); return r.fulfill(json(f)); });
  // Las clases fijas del estudio: el horario pregunta por ellas al pintar su puerta.
  await page.route('**/api/public/clases-fijas', (r) => {
    contar(r);
    return r.fulfill(json({
      ofertas: Array.from({ length: clasesFijas }, (_, i) => ({
        id: `cf-${i}`, nombre: 'Reformer · martes y jueves', descripcion: 'Dos días a la semana para trabajar fuerza y control.',
        estado: 'DISPONIBLE', plazasLibres: 3, programadaHasta: '2027-01-29',
        duraciones: [{ meses: 1, etiqueta: '1 mes', hasta: '2026-09-12' }, { meses: 3, etiqueta: '3 meses', hasta: '2026-11-12' }],
        franjas: [{ diaSemana: 2, hora: '10:00', tipoClaseId: 'tc-r', salaId: 'sala-1', tipo: 'Reformer', sala: 'Sala 1', instructora: 'Marta', logoUrl: null, proximaSesionId: SESION_ID }],
      })),
      pedidas: [],
    }));
  });
  await page.route('**/api/public/aforo**', (r) => { contar(r); return r.fulfill(json({ sesionIds: [SESION_ID], aforoReservas: filasAforo })); });

  await ruta((p) => p === '/api/public/session', (r) => r.fulfill(json({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' })));
  // La app es también la de la instructora (14-sep-2026): el inicio pregunta si
  // esta cuenta lo es. Una alumna recibe «no» (404), igual que en producción; el
  // resultado se recuerda 12 h, así que es una petición por apertura como mucho.
  await ruta((p) => p === '/api/portal/instructora/sesion', (r) => r.fulfill(json({ instructora: null }, 404)));

  // Avisos y preferencias.
  await ruta((p) => p === '/api/notifications', (r) => r.fulfill(json({
    // La forma de `mapRow` en app/api/notifications/route.ts. `eventType` es el
    // `event_type` de la base, en minúsculas y con punto (`reserva.cancelada`):
    // con otro formato el aviso cae en «Del estudio» y con el icono de megáfono.
    items: avisos.map((a) => ({
      id: a.id, title: a.title, body: a.body, deepLink: null,
      category: a.category, priority: 'NORMAL', eventType: a.eventType,
      resourceType: null, resourceId: null,
      createdAt: '2026-08-11T18:00:00Z', readAt: a.leido ? '2026-08-11T19:00:00Z' : null,
      studioId: STUDIO_ID,
    })),
    unread: avisos.filter((a) => !a.leido).length,
  })));
  await ruta((p) => p === '/api/notifications/preferences', (r) => r.fulfill(json({
    prefs: {
      reservas: { inapp: true, push: true, email: false },
      clases: { inapp: true, push: true, email: false },
      pagos: { inapp: true, push: false, email: true },
      marketing: { inapp: true, push: false, email: false },
    },
  })));
  await ruta((p) => p === '/api/notifications/subscribe', (r) => r.fulfill(json({ ok: true })));

  // Derechos RGPD (Perfil → «Privacidad y datos», Preferencias → oposición al
  // perfilado). Sin solicitudes y sin oposición: el estado de cualquier alumna
  // nueva.
  await ruta((p) => p === '/api/public/solicitud-derechos', (r) => {
    const m = r.request().method();
    if (m === 'PATCH') return r.fulfill(json({ excluirDePerfilado: true }));
    if (m === 'POST') return r.fulfill(json({ solicitud: null, yaExistia: false }, 201));
    return r.fulfill(json({ excluirDePerfilado: false, solicitudes: [] }));
  });

  // Consentimiento de salud (Perfil → «Privacidad y datos»): por defecto la
  // alumna del fixture no lo ha dado, que es el caso en el que el bloque no se
  // pinta.
  await ruta((p) => p === '/api/public/consentimiento-salud', (r) => r.fulfill(json(
    saludConsentida
      ? { estado: 'VIGENTE', fecha: '2026-08-01T10:00:00Z', revocadoEn: null }
      : { estado: 'NO_CONSTA', fecha: null, revocadoEn: null },
  )));
  await ruta((p) => p === '/api/public/consentimiento-salud/revocar', (r) => r.fulfill(json({ ok: true })));

  // «Personas bloqueadas» (Perfil → «Privacidad y datos»): la alumna nueva no ha
  // bloqueado a nadie.
  await ruta((p) => p === '/api/public/bloqueos', (r) => r.fulfill(json({ personas: [] })));

  // Su QR de acceso permanente (Perfil → QR de acceso y el detalle de una
  // reserva). Encendido, como el estudio del fixture (`controlAccesoQr: true`).
  await ruta((p) => p === '/api/public/qr-acceso', (r) => r.fulfill(json({
    activo: true, qr: QR_ACCESO_E2E, creadoEn: '2026-08-01T10:00:00.000Z',
  })));

  // Apple Wallet: inerte hasta tener el certificado (docs/APP-IOS.md). El botón
  // no se pinta, que es lo de producción hoy.
  await ruta((p) => p === '/api/public/wallet-pase', (r) => r.fulfill(json({ disponible: false })));

  await ruta((p) => p === '/api/public/valoracion', (r) => r.fulfill(json({
    activa: valoracionActiva, conSalud: false, historial: null,
  })));

  // Bonos: los movimientos y la semana de la cuota (P4). Vacío por defecto; un spec que los mire registra el suyo DESPUÉS.
  await ruta((p) => p === '/api/public/historial', (r) => r.fulfill(json({
    clases: (o.historial ?? []).map((h, i) => ({ reservaId: `res-h-${i}`, sesionId: `ses-h-${i}`, nombre: 'Reformer', instructora: 'Ana', ...h })),
  })));
  await ruta((p) => p === '/api/public/mis-bonos', (r) => r.fulfill(json({ movimientos: { movimientos: [], hayMas: false, cuadra: true, historialCompleto: true, desde: null }, semanas: [] })));
  await ruta((p) => p === '/api/public/socio', (r) => r.fulfill(json({ ok: true })));
  // La cabecera del estudio pregunta si vende tarjetas regalo, para la pestaña.
  await ruta((p) => p === '/api/public/regalo/info', (r) => r.fulfill(json({ aLaVenta: false })));
  await ruta((p) => p === '/api/public/favoritos', (r) => r.fulfill(json({ favoritos: [] })));
  await ruta((p) => p === '/api/public/retos', (r) => r.fulfill(json({ ok: true })));
  await ruta((p) => p === '/api/public/foto-perfil', (r) => r.fulfill(json({ ok: true, url: null })));
  await ruta((p) => p === '/api/public/reserva', (r) => r.fulfill(json({ estado: 'CONFIRMADA', reservaId: 'res-1' })));
  await ruta((p) => p === '/api/public/cobertura-reserva', (r) => r.fulfill(json({ puede: true, estado: 'CONFIRMADA', paga: { origen: 'ninguno' } })));
  await ruta((p) => p === '/api/public/aceptar-oferta-espera', (r) => r.fulfill(json({ ok: true })));
  await ruta((p) => p === '/api/public/canje', (r) => r.fulfill(json({ ok: true })));
  await ruta((p) => p === '/api/public/valorar-clase', (r) => r.fulfill(json({ ok: true })));
  await ruta((p) => p === '/api/public/validar-codigo-descuento', (r) => r.fulfill(json({ valido: false })));
  await ruta((p) => p === '/api/public/checkout-embebido', (r) => r.fulfill(json({ clientSecret: null })));
  await ruta((p) => p === '/api/stripe/checkout', (r) => r.fulfill(json({ url: null })));

  // Sin factura emitida es el caso NORMAL: 35 de 73 recibos de producción no la
  // llevan. El 404 es lo que devuelve el endpoint, y `getFacturaDeRecibo` lo
  // traduce a `null`.
  await ruta((p) => p === '/api/public/factura', (r) => r.fulfill(json({ error: 'Sin factura' }, 404)));

  // ⚠️ Los PREFIJOS van antes que las rutas exactas, por el mismo motivo que el
  // catch-all va el primero: gana la última registrada. Estaban al revés y el
  // prefijo `/api/public/comunidad/` se comía a `/comunidad/posts`, así que las
  // opciones `posts` y `conversaciones` no hacían NADA: se sembraban tres
  // publicaciones y la pantalla salía con «Aún no hay publicaciones». Un
  // andamiaje que se traga en silencio lo que le pides es peor que no tenerlo,
  // porque lo que enseña parece un hallazgo.
  await ruta((p) => p.startsWith('/api/public/comunidad/'), (r) => r.fulfill(json({ comentarios: [], liked: false, likes: 0 })));
  await ruta((p) => p.startsWith('/api/public/mensajeria/'), (r) => r.fulfill(json({ mensajes: [], ok: true })));

  // Tablón.
  await ruta((p) => p === '/api/public/comunidad/posts', (r) => r.fulfill(json({
    posts: Array.from({ length: posts }, (_, i) => ({
      id: `post-${i}`, texto: `Publicación ${i + 1} del estudio.`, imagenUrl: null,
      autorNombre: 'Estudio Alma', autorInicial: 'E', creadoEn: '2026-08-10T10:00:00Z',
      likes: 0, likedByMe: false, comentariosCount: 0, tipo: 'TEXTO',
      eventoFecha: null, eventoAforo: null, eventoLugar: null,
    })),
  })));

  // Mensajería.
  await ruta((p) => p === '/api/public/mensajeria/conversaciones', (r) => r.fulfill(json({
    // La forma de GET app/api/public/mensajeria/conversaciones (la fila +
    // `resumirConversaciones` + `interlocutor`). Antes llevaba un tipo que no
    // existe (`ALUMNA_ESTUDIO`) y campos viejos (`ultimoMensaje`, `sinLeer`):
    // la lista salía, pero con «Sin mensajes todavía» en cada conversación.
    conversaciones: Array.from({ length: conversaciones }, (_, i) => ({
      id: `conv-${i}`, studio_id: STUDIO_ID, tipo: 'ALUMNA_MOSTRADOR', titulo: null,
      ancla_sesion_id: null, ancla_reserva_id: null,
      creado_en: '2026-08-01T10:00:00Z', ultimo_mensaje_en: '2026-08-10T10:00:00Z',
      leido_hasta: '2026-08-10T10:00:00Z', leido_hasta_otros: null,
      ultimo_cuerpo: 'Hola, ¿en qué podemos ayudarte?', ultimo_oculto: false,
      ultimo_remitente_auth_user_id: null, solo_lectura: false, sin_leer: false,
      interlocutor: null,
    })),
  })));

  return { sinMockear: () => [...sinMockear], llamadas: () => ({ ...llamadas }) };
}
