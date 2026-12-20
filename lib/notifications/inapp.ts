// ─────────────────────────────────────────────────────────────────────────────
// Notification Engine — creación de la notificación IN-APP (síncrona).
//
// Esto es lo que hace que el sistema NO dependa de nada externo: escribir la
// fila de `notification` es un INSERT, y se hace en el acto, dentro de la misma
// petición que provocó el evento. Pase lo que pase después, la campana SIGUE
// funcionando. (El motor llegó a depender de una cola de Inngest y un fallo
// silencioso nos dejó sin ninguna notificación en producción; de ahí esto.)
//
// Los canales EXTERNOS (push/email/WhatsApp/SMS) sí son lentos: se entregan
// aparte, con un salto HTTP a /api/notifications/deliver (best-effort, con
// timeout) usando los ids que devuelve esta función. Por eso aquí NO se importa `channels.ts` — arrastra `web-push`
// (módulos de Node) y este módulo es alcanzable desde el bundle de cliente.
// ─────────────────────────────────────────────────────────────────────────────
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { REGLAS, plantillaDe, render, type ReglaEvento } from './catalog.ts';
import { resolverDestinatarios } from './recipients.ts';
import { pushEfectivo } from './push-por-tipo.ts';
import { esTextoEditable, textoEfectivo, type TextoAviso } from './textos-estudio.ts';
import type {
  NotificationCategory, NotificationChannel, NotificationEvent, NotificationRow, Recipient,
} from './types.ts';

// `whatsapp`/`sms` siguen aquí porque siguen siendo columnas de
// `notification_preference` — la fila que ya tiene guardada cada usuaria. Desde
// que se retiraron esos dos canales (2026-09-09, ver channels.ts) no los mapea
// ningún canal: son datos inertes, no una preferencia que haga algo. Ninguna
// pantalla los ofrecía, así que nadie los echa de menos; quitarlos de verdad es
// una migración aparte, no un efecto colateral de este cambio.
export interface Preferencia {
  inapp: boolean; push: boolean; email: boolean; whatsapp: boolean; sms: boolean;
  /** Excepciones de push por tipo (`push_eventos`); se aplican con `prefDelEvento`. */
  pushEventos?: unknown;
}
export const PREF_DEFECTO: Preferencia = { inapp: true, push: true, email: false, whatsapp: false, sms: false };

// Auditoría de notificaciones (27-sep-2026). Una socia SIN cuenta reclamada no
// puede recibir IN-APP ni PUSH (los dos exigen `userId`) y tampoco tiene ninguna
// pantalla de Preferencias donde activar el email — así que con `PREF_DEFECTO`
// (email:false) se quedaba sin NINGÚN canal, aunque el propio evento ya
// declarase EMAIL entre sus `regla.canales` (p. ej. `reserva.oferta_lista_espera`,
// `suscripcion.precio_sube`, `documento_socio.nuevo`). No es un canal nuevo: es
// el mismo que la regla ya autorizaba, hecho alcanzable para quien no puede
// gestionar preferencias. Un evento que NO declara EMAIL (p. ej.
// `reserva.confirmada`, decisión de producto explícita de no mandarlo por
// correo) sigue sin mandarlo — esto nunca añade un canal que la regla no listó.
export function preferenciaSinCuenta(regla: ReglaEvento): Preferencia {
  return { ...PREF_DEFECTO, email: regla.canales.includes('EMAIL') };
}

// La preferencia de la CATEGORÍA con el push ya resuelto para ESTE tipo. Todo
// camino que decida si sale un push pasa por aquí: si uno la aplica y otro no,
// la campana y el móvil dejan de estar de acuerdo.
export function prefDelEvento(pref: Preferencia, evento: string): Preferencia {
  return { ...pref, push: pushEfectivo(pref.push, pref.pushEventos, evento) };
}

// Canales EXTRA (además del in-app) para un destinatario.
//
// **`regla.canales` es la AUTORIDAD**: un evento solo sale por los canales que
// declara. La preferencia del usuario solo puede QUITAR (opt-out), nunca añadir
// —antes EMAIL/WhatsApp/SMS se colaban en CUALQUIER evento de la categoría con
// solo activar la preferencia, así que la regla no mandaba en su propio evento—.
// Las CRÍTICAS ignoran la preferencia, pero siguen sin inventarse canales: usan
// los declarados (los no configurados acaban en SKIPPED). Por eso no hace falta
// una lista de exclusiones: "no declarado" ya significa "nunca".
const PREF_DE_CANAL: Record<NotificationChannel, keyof Preferencia | null> = {
  INAPP: 'inapp', PUSH: 'push', EMAIL: 'email',
};

export function canalesExtraDe(regla: ReglaEvento, pref: Preferencia, critica: boolean): NotificationChannel[] {
  return regla.canales.filter(canal => {
    if (canal === 'INAPP') return false;          // el in-app no es un canal "extra"
    if (critica) return true;
    const clave = PREF_DE_CANAL[canal];
    return clave ? pref[clave] : false;
  });
}

/**
 * El estudio apagó este aviso al móvil de sus alumnas (`studios.avisos_push_apagados`): se quita el PUSH, y solo a
 * ellas. El resto de canales no cambia —sigue en su campana— y un aviso CRÍTICO no se apaga nunca, diga lo que diga
 * la lista.
 */
export function sinPushApagadoPorElEstudio(
  canales: NotificationChannel[], apagados: readonly string[] | null | undefined, evento: string,
  rol: Recipient['role'], critica: boolean,
): NotificationChannel[] {
  if (critica || rol !== 'SOCIA' || !apagados?.includes(evento)) return canales;
  return canales.filter(c => c !== 'PUSH');
}

/** La lista de avisos al móvil que el estudio tiene apagados. Si no se puede leer, vacía: mejor un aviso de más que ninguno. */
export async function avisosPushApagados(admin: SupabaseClient, studioId: string): Promise<string[]> {
  const { data, error } = await admin.from('studios').select('avisos_push_apagados').eq('id', studioId).maybeSingle();
  if (error || !data) return [];
  return (data.avisos_push_apagados as string[] | null) ?? [];
}

export async function preferenciaDe(
  admin: SupabaseClient, userId: string, category: NotificationCategory,
): Promise<Preferencia> {
  const { data } = await admin.from('notification_preference')
    .select('inapp, push, email, whatsapp, sms, push_eventos').eq('user_id', userId).eq('category', category).maybeSingle();
  if (!data) return PREF_DEFECTO;
  return {
    inapp: data.inapp as boolean, push: data.push as boolean, email: data.email as boolean,
    whatsapp: data.whatsapp as boolean, sms: data.sms as boolean, pushEventos: data.push_eventos,
  };
}

// El texto que el estudio escribió para este aviso (`notification_template`), o
// `null`. Si la lectura falla sale el de fábrica: un aviso con el texto de
// siempre es mejor que ningún aviso.
export async function textoDelEstudio(
  admin: SupabaseClient, studioId: string, evento: string,
): Promise<TextoAviso | null> {
  if (!esTextoEditable(evento)) return null;
  const { data, error } = await admin.from('notification_template')
    .select('title_tpl, body_tpl')
    .eq('studio_id', studioId).eq('event_type', evento).eq('locale', 'es')
    .maybeSingle();
  if (error || !data) return null;
  return { title: data.title_tpl as string, body: data.body_tpl as string };
}

// ── Clave de dedup: (persona, y solo si hace falta, BANDEJA) ────────────────
//
// `uq_notification_dedup (studio_id, dedup_key)` decide qué avisos EXISTEN: dos
// destinatarios con la misma clave = una sola fila, y la segunda se descarta en
// silencio (`omitidas++`). Antes la clave solo llevaba la identidad, y con
// `mostrador-y-socia` —hoy únicamente `pago.fallido`— quien es staff Y socia del
// mismo estudio con la misma cuenta la generaba dos veces: se perdía una. Daba
// igual mientras el centro era una sola bandeja; desde que se parte en dos
// vistas (`lib/notifications/ambito.ts`) esa persona necesita UNA fila en cada
// una, o el aviso de dinero solo existe en la del panel.

export function identidadDe(dest: Recipient): string {
  return dest.userId ?? dest.socioId ?? dest.instructorId ?? 'anon';
}

/**
 * Identidades que aparecen en las DOS bandejas dentro de un mismo evento — el
 * único caso en el que la clave necesita desempate.
 *
 * ⚠️ Se desempata por BANDEJA, no por `dest.role` crudo: quien sea propietaria y
 * además tenga ficha de RECEPCION/MANAGER en el mismo estudio se resuelve por
 * dos vías con roles distintos (`mostrador` = propietaria + recepcionistas), y
 * meter el rol le duplicaría el aviso dentro de la MISMA campana. Staff es una
 * bandeja sola valga el rol que valga — mismo criterio con el que `ambito.ts`
 * excluye SOCIA por complemento.
 */
export function identidadesEnDosBandejas(dests: Recipient[]): Set<string> {
  const bandejas = new Map<string, Set<string>>();
  for (const d of dests) {
    const id = identidadDe(d);
    const set = bandejas.get(id) ?? new Set<string>();
    set.add(d.role === 'SOCIA' ? 'socia' : 'staff');
    bandejas.set(id, set);
  }
  return new Set([...bandejas].filter(([, b]) => b.size > 1).map(([id]) => id));
}

/**
 * ⚠️ El sufijo se añade SOLO cuando hay colisión real, no siempre. Sonaba más
 * limpio marcar todas las filas de socia y ya, pero eso cambiaría la clave de
 * avisos que dependen de que NO cambie: el cron de recordatorios re-escanea
 * cada 15 min y confía en el dedup para mandar `recordatorio-24h:${reservaId}`
 * una sola vez en toda la ventana — al desplegar, cada reserva dentro de su
 * ventana habría recibido un segundo recordatorio. Y por el otro lado están las
 * claves de vida larga del staff (`decision-mensaje-dia`, una al día: la
 * promesa del Umbral; `inactiva:…:${mes}`, cron SEMANAL con dedup MENSUAL).
 * Desempatar solo lo que colisiona deja TODAS las claves existentes byte a byte
 * como estaban, así que desplegar esto no duplica nada a nadie.
 */
export function claveDedup(
  base: string | null | undefined, dest: Recipient, dobles: Set<string>,
): string | null {
  if (!base) return null;
  const id = identidadDe(dest);
  const sufijo = dobles.has(id) ? (dest.role === 'SOCIA' ? ':socia' : ':staff') : '';
  return `${base}:${id}${sufijo}`;
}

export interface NotificacionCreada {
  id: string;
  destinatario: Recipient;
  canalesExtra: NotificationChannel[];
  // La fila recién creada, para que quien entregue los canales externos no tenga
  // que volver a leerla de la base de datos.
  fila: NotificationRow;
}

export interface ResultadoInApp {
  creadas: NotificacionCreada[];
  /** No se creó nada porque no tocaba: sin plantilla, sin canal habilitado por la destinataria, o ya existía (dedup). */
  omitidas: number;
  /** No se pudo crear por un error real de la base (≠ omitida: esto sí es reintentable). */
  fallos: number;
}

// Crea la notificación in-app de cada destinatario del evento (y su delivery
// INAPP). Idempotente por `dedup_key`: reprocesar el mismo hecho no duplica.
// Devuelve, por notificación creada, qué canales externos habría que intentar.
export async function crearInApp(admin: SupabaseClient, event: NotificationEvent): Promise<ResultadoInApp> {
  const regla = REGLAS[event.type];
  if (!regla) return { creadas: [], omitidas: 0, fallos: 0 };

  const destinatarios = event.recipients ?? await resolverDestinatarios(admin, regla.audiencia, event);
  // Se calcula sobre la lista COMPLETA, antes del bucle: saber si una identidad
  // necesita desempate exige haber visto a todos los destinatarios del evento.
  const dobles = identidadesEnDosBandejas(destinatarios);
  const data = event.data ?? {};
  // Solo habla en nombre del estudio ante sus ALUMNAS: el resto de
  // destinatarios del mismo evento (instructora, mostrador) sigue con el suyo.
  const delEstudio = destinatarios.some(d => d.role === 'SOCIA')
    ? textoEfectivo(event.type, await textoDelEstudio(admin, event.studioId, event.type))
    : null;
  const apagados = destinatarios.some(d => d.role === 'SOCIA') ? await avisosPushApagados(admin, event.studioId) : [];
  const creadas: NotificacionCreada[] = [];
  let omitidas = 0;
  let fallos = 0;

  for (const dest of destinatarios) {
    const pl = plantillaDe(event.type, dest.role);
    if (!pl) { omitidas++; continue; }

    const critica = regla.priority === 'CRITICA';
    const pref = prefDelEvento(
      dest.userId ? await preferenciaDe(admin, dest.userId, regla.category) : preferenciaSinCuenta(regla), event.type,
    );
    const quiereInapp = critica || pref.inapp;
    const canalesExtra = sinPushApagadoPorElEstudio(canalesExtraDe(regla, pref, critica), apagados, event.type, dest.role, critica);
    if (!quiereInapp && canalesExtra.length === 0) { omitidas++; continue; }

    const dedupKey = claveDedup(event.dedupKey, dest, dobles);

    const id = `not-${crypto.randomUUID()}`;
    const texto = dest.role === 'SOCIA' && delEstudio ? delEstudio : pl;
    const title = render(texto.title, data);
    const body = render(texto.body, data);
    const deepLink = pl.deepLink?.(data) ?? null;
    const archivedAt = quiereInapp ? null : new Date().toISOString();
    const { error } = await admin.from('notification').insert({
      id,
      studio_id: event.studioId,
      recipient_role: dest.role,
      recipient_user_id: dest.userId,
      recipient_socio_id: dest.socioId ?? null,
      recipient_instructor_id: dest.instructorId ?? null,
      event_type: event.type,
      category: regla.category,
      priority: regla.priority,
      title,
      body,
      resource_type: event.resource?.type ?? null,
      resource_id: event.resource?.id ?? null,
      deep_link: deepLink,
      data,
      dedup_key: dedupKey,
      // Si no quiere in-app pero sí un canal externo, la fila existe (es el ancla
      // del envío y del historial) pero nace archivada: fuera de la campana.
      archived_at: archivedAt,
    });
    if (error) {
      // 23505 = choque con dedup → ese hecho ya se notificó a esta persona.
      // Cualquier otro error SÍ es un fallo de creación real (auditoría
      // 2026-09-16, AUT-4): antes iba a `console.error`, que nadie mira. Sin
      // esto, un INSERT que falla se confunde con "no quería este canal" —
      // ambos casos solo suman `omitidas`, y nadie puede reconstruir por qué
      // esta socia en concreto no recibió el aviso.
      if ((error as { code?: string }).code !== '23505') {
        Sentry.captureMessage('[notifications] insert de notificación falló', {
          level: 'error', tags: { area: 'notificaciones', tipo: 'crear-in-app-insert' },
          extra: { eventType: event.type, mensajeError: error.message },
        });
        fallos++;
      } else {
        omitidas++;
      }
      continue;
    }

    // Delivery del canal in-app: la propia fila ES la entrega. Sin cuenta
    // reclamada no puede iniciar sesión → SKIPPED.
    if (quiereInapp) {
      await admin.from('notification_delivery').insert({
        id: `del-${crypto.randomUUID()}`,
        notification_id: id,
        studio_id: event.studioId,
        channel: 'INAPP',
        status: dest.userId ? 'SENT' : 'SKIPPED',
        attempts: dest.userId ? 1 : 0,
        error: dest.userId ? null : 'destinatario sin cuenta',
        sent_at: dest.userId ? new Date().toISOString() : null,
      });
    }

    // C-5 (auditoría 19-ago): deja una fila PENDING por cada canal externo
    // AQUÍ, en el mismo INSERT síncrono que ya garantiza la in-app — no cuando
    // se intenta entregar. Antes, si el salto HTTP a /api/notifications/deliver
    // nunca llegaba a ejecutarse (timeout, 500, arranque en frío), no quedaba
    // NINGÚN rastro: ni fila, ni Sentry, ni nada que un cron pudiera barrer. Y
    // el dedup_key de arriba lo hacía permanente — un replay del mismo evento
    // choca con 23505 y no vuelve a intentarlo jamás. `entregarCanales`
    // (process.ts) reclama esta fila antes de enviar; si nadie la reclama a
    // tiempo, `barrerEntregasPendientes` la encuentra y lo intenta.
    if (canalesExtra.length > 0) {
      await admin.from('notification_delivery').insert(
        canalesExtra.map(ch => ({
          id: `del-${crypto.randomUUID()}`,
          notification_id: id,
          studio_id: event.studioId,
          channel: ch,
          status: 'PENDING',
          attempts: 0,
        })),
      );
    }

    creadas.push({
      id, destinatario: dest, canalesExtra,
      fila: {
        id, studioId: event.studioId, recipientRole: dest.role,
        recipientUserId: dest.userId, recipientSocioId: dest.socioId ?? null,
        recipientInstructorId: dest.instructorId ?? null,
        eventType: event.type, category: regla.category, priority: regla.priority,
        title, body,
        resourceType: event.resource?.type ?? null, resourceId: event.resource?.id ?? null,
        deepLink, data, readAt: null, archivedAt, createdAt: new Date().toISOString(),
      },
    });
  }

  return { creadas, omitidas, fallos };
}
