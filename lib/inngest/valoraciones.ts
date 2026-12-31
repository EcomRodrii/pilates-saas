// Valoraciones — barrido que, tras cada clase, pide a las alumnas que ASISTIERON
// que la valoren. Mismo patrón durable que dunning (dispatcher cron → fan-out por
// estudio → un step.run por clase). Idempotente: `sesiones.valoracion_pedida_en`
// se fija con compare-and-set ANTES de enviar, así una clase solo dispara una vez
// aunque el barrido se solape o reintente.
import { hoyEnEstudio } from '@/lib/utils';
import { encolarTardios, retirado } from '@/lib/cola/producir';
import * as Sentry from '@sentry/nextjs';
import { inngest, EVENTS, enviarFanOutEnLotes } from '@/lib/inngest/client';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { destinatariasValoracion } from '@/lib/valoraciones/destinatarias';
import { marcarYPreparar, retomable } from '@/lib/valoraciones/flujo';
import { ajustesConfirmados, sinValoraciones } from '@/lib/valoraciones/elegibilidad';
import { hayEsquemaSolicitudes, liberarEnvioCorreo, reclamarEnvioCorreo, reclamarPeticion, situacionEnvioCorreo, solicitudDeCombinacion } from '@/lib/valoraciones/solicitud';
import { enviarEmailPedirValoracion } from '@/lib/valoraciones/email';
import { CONCILIAR, ENVIADO, enviarCorreoValoracionAlumna } from '@/lib/valoraciones/enviar-correo-alumna';
import { marcarClasePedida } from '@/lib/valoraciones/marca-clase';
import { sociasOpuestas } from '@/lib/valoraciones/oposicion';
import { abrirEnvio, anotarEnvio, cerrarNoEnviada, leerEnvio, purgarEnviosDeSocias } from '@/lib/valoraciones/marcador-envio';
import { resolverMarcaEstudio } from '@/lib/emails/plantillas-server';
import { marcaCorreoDesde } from '@/lib/emails/estudio/marca-correo';
import { emitirValorarClase } from '@/lib/notifications/emit';
import { limitesDeBarrido } from '@/lib/valoraciones/momento';
import { sociasQueYaRecibenElAviso } from '@/lib/valoraciones/sin-correo';
import { BUNDLE_MANAGER } from '@/lib/app-manager/reglas';
import { EVENTOS } from '@/lib/notifications/eventos';
import { reintentarPurgasConstancia } from '@/lib/socios/purga-constancia-supresion';
import { estudiosConValoracionesPendientes } from '@/lib/valoraciones/estudios-pendientes';
import { estaProtegido, estaRetenido, hayProtegidos, modoColaValoraciones, type Manejador, type Paso, ticks } from '@/lib/cola/cola';
import { almacenSupabase } from '@/lib/cola/supabase';

export const COLA_VALORACIONES_ESTUDIO = 'valoraciones-estudio';
const CONCURRENCIA = 3;
const REINTENTOS = 3;
// Forma de lo que devuelve `pedir-…`. Sin ella, la clase la preparó el código anterior (sin clave de idempotencia).
const VERSION_PEDIDA = 2;

// Cola interna: encola un trabajo por estudio y devuelve cuántos «despierta» mandar
// (tantos como puedan ir a la vez). Uno vivo por estudio: el repetido no se apila.
export async function encolarValoraciones(admin: unknown, estudios: { id: string }[], nowISO: string): Promise<number> {
  const almacen = almacenSupabase(admin);
  for (const s of estudios) {
    await almacen.encolar(COLA_VALORACIONES_ESTUDIO, s.id, { studioId: s.id, nowISO });
  }
  return Math.min(estudios.length, CONCURRENCIA);
}

export { ticks };

// Mientras queden trabajos encolados tras apagar (`drenar`), se sigue despertando la cola.
// No lanza: el camino de Inngest no puede caerse porque la cola no conteste.
export async function ticksPendientes(admin: unknown): Promise<number> {
  try {
    return (await almacenSupabase(admin).proximoEnS()) === null ? 0 : CONCURRENCIA;
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'cola' } });
    return 0;
  }
}

// Purgas de constancia que quedaron sin confirmar en una supresión. Aparte: no frena las
// valoraciones. Corre por los dos transportes.
function reintentarPurgas(step: { run(id: string, fn: () => Promise<unknown>): Promise<unknown> }) {
  return step.run('reintentar-purgas-supresion', async () => {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service role no configurada');
    return reintentarPurgasConstancia(admin);
  });
}

// Dispatcher: cada 12 h, ahora solo RED DE SEGURIDAD. La petición normal sale unos
// 20-30 min tras la clase por `/api/cron/valoraciones` (pg_cron cada 10 min, migración
// 20261122004106). Si ese cron falla o se retrasa, este barrido recoge las clases de
// las últimas 48 h; lo que ya se pidió está marcado (`valoracion_pedida_en`) y no se
// repite. (00:15 y 12:15 UTC para no chocar con dunning 08:30 / decision 06:30·14:30 /
// automatizaciones 07:00.)
export const valoracionesDispatcher = inngest.createFunction(
  { id: 'valoraciones-dispatcher', triggers: [{ cron: '15 */12 * * *' }] },
  async ({ step }) => {
    const modo = modoColaValoraciones();
    if (modo === 'on') {
      // La lista de estudios no sale del paso: solo el número.
      const r = await step.run('encolar-estudios', async () => {
        const nowISO = new Date().toISOString();
        const admin = getSupabaseAdmin();
        if (!admin) throw new Error('Service role no configurada');
        try {
          const studios = await estudiosConValoracionesPendientes(admin, nowISO);
          await encolarValoraciones(admin, studios, nowISO);
          return { nowISO, estudios: studios.length };
        } catch (err) {
          Sentry.captureException(err, { tags: { area: 'cola' } });
          throw new Error('cola_no_disponible');
        }
      });
      // Siempre: es la red de seguridad de reintentos cuya cadena se hubiera perdido.
      await step.sendEvent('despertar-cola', ticks(CONCURRENCIA));
      const purgas = await reintentarPurgas(step);
      return { estudios: r.estudios, ejecutadoEn: r.nowISO, purgas };
    }
    if (modo === 'drenar' || hayProtegidos()) {
      // Los protegidos, a la cola aunque el modo esté apagado; los retenidos no acumulan días atrasados.
      await step.run('encolar-protegidos', async () => {
        try {
          const nowISO = new Date().toISOString();
          const admin = getSupabaseAdmin();
          if (!admin) throw new Error('Service role no configurada');
          const dia = hoyEnEstudio(new Date(nowISO));
          const suyos = (await estudiosConValoracionesPendientes(admin, nowISO))
            .filter(s => estaProtegido(s.id, dia) && !estaRetenido(s.id));
          await encolarValoraciones(admin, suyos, nowISO);
          return suyos.length;
        } catch (err) {
          // Que no deje sin reparto a los demás: lo recoge la pasada siguiente.
          Sentry.captureException(err, { tags: { area: 'cola' } });
          return 0;
        }
      });
      const n = await step.run('cola-pendiente', async () => ticksPendientes(getSupabaseAdmin()));
      if (n > 0) await step.sendEvent('despertar-cola', ticks(n));
    }
    // La hora va dentro del step de la lista (un step menos por tic). Id nuevo a
    // propósito: devuelve otra forma, y con el id viejo una ejecución a medias
    // durante un despliegue recuperaría el array guardado y el fan-out fallaría.
    const { nowISO, studios } = await step.run('list-studios-con-hora', async () => {
      const nowISO = new Date().toISOString();
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error('Service role no configurada');
      const dia = hoyEnEstudio(new Date(nowISO));
      return { nowISO, studios: (await estudiosConValoracionesPendientes(admin, nowISO)).filter(s => !estaProtegido(s.id, dia)) };
    });

    const hoy = hoyEnEstudio(new Date());
    await enviarFanOutEnLotes(step, 'fan-out-valoraciones', EVENTS.VALORACIONES_ESTUDIO, studios, (s: { id: string }) => ({ studioId: s.id, nowISO }), s => !estaProtegido(s.id, hoy));
    const tardios = studios.filter(s => estaProtegido(s.id, hoy) && !estaRetenido(s.id));
    if (tardios.length) await encolarTardios(step, () => encolarValoraciones(getSupabaseAdmin(), tardios, new Date().toISOString()));
    const purgas = await reintentarPurgas(step);
    return { estudios: studios.length, ejecutadoEn: nowISO, purgas };
  },
);

// Worker: un run por estudio. Clases terminadas en las últimas 48 h sin petición
// enviada → una petición por alumna apuntada. Cada clase es idempotente.
export const procesarValoracionesEstudio = inngest.createFunction(
  {
    id: 'valoraciones-estudio',
    triggers: [{ event: EVENTS.VALORACIONES_ESTUDIO }],
    concurrency: { limit: CONCURRENCIA },
    retries: REINTENTOS,
  },
  async (ctx) => {
    const { event, step } = ctx;
    const { studioId, nowISO } = event.data as { studioId: string; nowISO: string };
    if (retirado(ctx, studioId)) return { retirado: 1 };
    return valorarClasesDeEstudio(step as unknown as Paso, studioId, nowISO);
  },
);

export const manejadorValoraciones: Manejador = {
  concurrencia: CONCURRENCIA,
  intentos: REINTENTOS + 1,
  // Parada más de un día (retenida): pediría valoraciones atrasadas; el barrido actual crea la suya.
  ejecutar: async (carga, paso) => {
    const { studioId, nowISO } = carga as { studioId: string; nowISO: string };
    if (Date.now() - Date.parse(nowISO) > 24 * 3_600_000) return { caducada: 1 };
    return valorarClasesDeEstudio(paso, studioId, nowISO);
  },
};

// El flujo, igual para los dos transportes: solo cambia quién guarda cada paso.
async function valorarClasesDeEstudio(step: Paso, studioId: string, nowISO: string) {
    // Las clases que ya toca pedir: terminadas hace más de 20 min y menos de 48 h.
    const { desdeISO, hastaISO } = limitesDeBarrido(Date.parse(nowISO));

    const clases = await step.run('clases-terminadas', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error('Service role no configurada');
      const { data, error } = await admin
        .from('sesiones')
        .select('id, inicio, tipo_clase_id, instructor_id')
        .eq('studio_id', studioId)
        .eq('cancelada', false)
        .not('instructor_id', 'is', null)
        .is('valoracion_pedida_en', null)
        .lt('fin', hastaISO)
        .gt('fin', desdeISO)
        .limit(200);
      if (error) throw new Error(error.message);
      const sesiones = data ?? [];
      if (sesiones.length === 0) return [];

      // Solo las clases con alguna alumna ASISTIDA. Una clase sin nadie marcado
      // (sin reservas, o sin lista pasada todavía) gastaba su step `pedir-…` en
      // cada barrido de las 48 h para volver con la lista vacía. El step sigue
      // comprobándolo, así que una clase que pase lista más tarde se recoge en el
      // siguiente barrido igual que antes. En trozos de 100: `.in()` con 200 ids
      // no cabe en la URL de PostgREST.
      const conAsistencia = new Set<string>();
      for (let i = 0; i < sesiones.length; i += 100) {
        const ids = sesiones.slice(i, i + 100).map(s => s.id as string);
        const { data: filas, error: errRes } = await fetchAllRows<{ sesion_id: string }>(
          studioId, 'reservas',
          (from, to) => admin.from('reservas').select('sesion_id')
            .eq('studio_id', studioId).eq('estado', 'ASISTIDA').in('sesion_id', ids)
            .order('id').range(from, to),
        );
        if (errRes) throw new Error(errRes.message);
        for (const f of filas) conAsistencia.add(f.sesion_id);
      }
      return sesiones.filter(s => conAsistencia.has(s.id as string));
    });

    let clasesPedidas = 0, emailsEnviados = 0, porConciliar = 0;
  // De una ejecución empezada con la versión anterior solo PUDO intentarse el primer envío que no está guardado (van en
  // serie): ese se concilia y los siguientes salen con normalidad. El `2` guardado lo recuerda al reanudar.
  let dudaResuelta = false;

    for (const c of clases as { id: string; inicio: string; tipo_clase_id: string | null; instructor_id: string }[]) {
      // I-2 (auditoría 2026-07-29): antes, marcar la clase como "pedida" y
      // mandar el email a CADA alumna vivían en el mismo step.run.
      // enviarEmailPedirValoracion nunca lanza (siempre resuelve {ok:false} en
      // vez de rechazar), así que un fallo de envío no hacía fallar el step:
      // Inngest lo memoizaba como éxito para siempre y esa alumna nunca
      // recibía la petición ni había reintento posible. Ahora el marcado +
      // recopilar destinatarias sigue en un único step (compare-and-set), pero
      // cada envío es SU PROPIO step con clave por alumna: si una falla de
      // verdad, Inngest reintenta SOLO esa, sin volver a mandar a las que ya
      // salieron bien.
      const pedida = await step.run(`pedir-${c.id}`, async () => {
        const admin = getSupabaseAdmin();
        if (!admin) throw new Error('Service role no configurada');

        // A quién: SOLO a quien ASISTIÓ (regla de producto, la misma que aplica
        // la app en /api/public/valorar-clase). Antes se usaba
        // `alumnas_apuntadas`, que devuelve CONFIRMADAS: en cuanto el estudio
        // pasaba lista, las que fueron salían de la invitación y las que no
        // aparecieron seguían dentro. Se mira ANTES del compare-and-set: si aún
        // nadie está marcada como asistida (el estudio pasa lista más tarde),
        // la clase NO se marca como pedida y el siguiente barrido la vuelve a
        // mirar, mientras siga dentro de la ventana de 48 h.
        const { data: reservasRaw } = await admin
          .from('reservas').select('id, socio_id, estado')
          .eq('studio_id', studioId).eq('sesion_id', c.id).eq('estado', 'ASISTIDA');
        // Las reservas de ClassPass/USC no tienen socia: no se les pide valoración
        // (no es clienta del estudio) y un `null` dentro de `.in()` rompe la consulta.
        const idsSocias = Array.from(new Set((reservasRaw ?? []).map((r) => r.socio_id).filter((id): id is string => !!id)));
        const { data: sociosRaw } = idsSocias.length
          ? await admin.from('socios').select('id, nombre, apellidos, email, borrado_en, auth_user_id').in('id', idsSocias)
          : { data: [] as { id: string; nombre: string; apellidos: string | null; email: string | null; borrado_en: string | null; auth_user_id: string | null }[] };
        const asistentes = destinatariasValoracion(reservasRaw ?? [], sociosRaw ?? []);
        if (asistentes.length === 0) return { pedida: false, lista: [], datos: null };

        // Los dos canales del estudio, leídos igual que los lee la app. Sin ninguno encendido no se pide NADA ni se
        // reclama ninguna combinación (si no, se gastaría sin haberla pedido): la clase queda sin marcar.
        const { data: ajustesFila, error: errAjustes } = await admin.from('studios')
          .select('pedir_valoracion_por_email, app_pide_valoracion').eq('id', studioId).maybeSingle();
        // Lectura fallida ≠ encendido: sin ajustes confirmados no se pide, ni se marca la clase (el siguiente barrido reintenta).
        const ajustes = ajustesConfirmados(ajustesFila, errAjustes);
        if (!ajustes || sinValoraciones(ajustes)) return { pedida: false, lista: [], datos: null };

        // Compare-and-set: marca pedida ANTES de enviar. Si otra ejecución llegó antes (0 filas), no reenvía.
        // Lo que hay que leer se lee ANTES de marcar, y si algo falla después se libera la marca (`marcarYPreparar`):
        // así un fallo transitorio no deja la clase «pedida» sin que nadie haya recibido nada.
        const resultado = await marcarYPreparar({
          leer: () => hayEsquemaSolicitudes(admin),
          marcar: () => marcarClasePedida(admin, { studioId, sesionId: c.id, tanda: nowISO }),
          liberar: async () => {
            await admin.from('sesiones').update({ valoracion_pedida_en: null })
              .eq('id', c.id).eq('studio_id', studioId).eq('valoracion_pedida_en', nowISO);
          },
          preparar: async (conEsquema) => {
            // Con la clase ya marcada: si todas se oponen, no se vuelve a mirar cada 10 minutos.
            const opuestas = await sociasOpuestas(admin, studioId, asistentes.map(a => a.socio_id));
            const aQuienes = asistentes.filter(a => !opuestas.has(a.socio_id));
            // Una sola vez cada combinación (tipo de clase + profesional) por cliente. GANADOR de la distribución: quien
            // CREA la petición. Aquí solo reciben aviso y correo quienes la crea ESTE barrido (canal CORREO). Si la app ya
            // la creó (canal APP, la clienta abrió la app tras la clase) la distribuye la app y no se le escribe; si ya
            // está valorada o descartada, tampoco.
            // Migración sin aplicar: como antes (a todas las asistentes, sin reclamar combinación).
            const lista: (typeof asistentes[number] & { solicitudId: string })[] = conEsquema ? [] : aQuienes.map((a) => ({ ...a, solicitudId: '' }));
            for (const a of conEsquema ? aQuienes : []) {
              const combinacion = { studioId, socioId: a.socio_id, tipoClaseId: c.tipo_clase_id, instructorId: c.instructor_id };
              const r = await reclamarPeticion(admin, { ...combinacion, sesionId: c.id, estadoReserva: 'ASISTIDA', canal: 'CORREO' });
              if (r.ganada) { lista.push({ ...a, solicitudId: r.solicitud.id }); continue; }
              // Reintento tras un fallo a medias: se retoma lo que este barrido creó para esta clase (se envía una sola vez).
              if (r.motivo !== 'ya-pedida') continue;
              const previa = await solicitudDeCombinacion(admin, combinacion);
              if (previa && retomable(previa, c.id)) lista.push({ ...a, solicitudId: previa.id });
            }
            if (lista.length === 0) return { pedida: true, lista: [], datos: null, ajustes };

            const [{ data: tipo }, estudio] = await Promise.all([
              admin.from('tipos_clase').select('nombre').eq('id', c.tipo_clase_id ?? '').maybeSingle(),
              // Antes esto era un `select('nombre, color_primario, logo_url')` a
              // mano. La marca del correo la resuelve un solo sitio
              // (`resolverMarcaEstudio`) para que el pie, el lema y los canales del
              // estudio salgan igual aquí que en la confirmación de reserva.
              resolverMarcaEstudio(studioId),
            ]);

            // Inngest (EE. UU.) guarda lo que devuelve el paso: solo ids y booleanos. Nombre, email y cuenta de la
            // alumna y el nombre de la instructora se releen dentro de los pasos que los usan.
            return {
              v: VERSION_PEDIDA,
              pedida: true,
              lista: lista.map(a => ({ socio_id: a.socio_id, reserva_id: a.reserva_id, conCuenta: a.conCuenta, tieneEmail: !!a.email, solicitudId: a.solicitudId })),
              ajustes,
              datos: {
                claseNombre: tipo?.nombre ?? 'tu clase',
                marca: marcaCorreoDesde(estudio, 'Tu estudio'),
                replyTo: estudio.replyTo,
              },
            };
          },
        });
        return resultado ?? { pedida: false, lista: [], datos: null };
      });

      let enviados = 0;
      if (pedida.pedida && pedida.datos) {
        const datos = pedida.datos;
        const ajustesFila = (pedida as { ajustes?: { pedirPorEmail: boolean; pedirEnApp: boolean } }).ajustes;
        // Aviso in-app/push (motor de notificaciones) para TODA la clase en UN
        // step, antes de los emails: `emitirValorarClase` es best-effort (nunca
        // lanza) y `publish` deduplica por `valorar:<sesión>:<socia>`, así que
        // re-ejecutar el step es seguro y N steps por alumna solo sumarían
        // coste en Inngest sin dar reintentos. Solo a quien tiene cuenta
        // reclamada: sin `auth_user_id` no hay bandeja ni push que ver.
        const inapp = await step.run(`valorar-inapp-${c.id}`, async () => {
          const adminOp = getSupabaseAdmin();
          if (!adminOp) throw new Error('Service role no configurada');
          // `pedida.lista` puede venir guardada de hace rato: la oposición se vuelve a mirar antes de avisar.
          const opuestas = await sociasOpuestas(adminOp, studioId, pedida.lista.map(a => a.socio_id));
          const lista = pedida.lista.filter(a => !opuestas.has(a.socio_id));
          if (lista.length === 0) return { creadas: 0, conAviso: [] as string[] };
          const admin = getSupabaseAdmin();
          if (!admin) return { creadas: 0, conAviso: [] as string[] };
          // El estudio no pide valoraciones dentro de la app: ni bandeja ni push (y entonces el correo sale a todas).
          if (ajustesFila && !ajustesFila.pedirEnApp) return { creadas: 0, conAviso: [] as string[] };
          let creadas = 0;
          // Nombre de la instructora y cuenta de cada alumna: se leen aquí dentro, no viajan en el resultado del paso anterior.
          const { data: instr } = await admin.from('instructores').select('nombre').eq('id', c.instructor_id).maybeSingle();
          const instructorNombre = (instr?.nombre as string | null) ?? '';
          const idsConCuenta = lista.filter(a => a.conCuenta).map(a => a.socio_id);
          const { data: cuentas } = idsConCuenta.length
            ? await admin.from('socios').select('id, auth_user_id').eq('studio_id', studioId).in('id', idsConCuenta)
            : { data: [] as { id: string; auth_user_id: string | null }[] };
          const authDe = new Map((cuentas ?? []).map(f => [f.id as string, (f.auth_user_id as string | null) ?? null]));
          for (const a of lista) {
            if (!a.conCuenta) continue;
            // Revalida: si ya la valoró o la descartó desde que se creó la petición, no se le avisa.
            const vigente = !a.solicitudId ? null : await solicitudDeCombinacion(admin, { studioId, socioId: a.socio_id, tipoClaseId: c.tipo_clase_id, instructorId: c.instructor_id });
            if (a.solicitudId && vigente?.estado !== 'PENDIENTE') continue;
            creadas += await emitirValorarClase(admin, { studioId, sesionId: c.id, socioId: a.socio_id, reservaId: a.reserva_id, instructora: instructorNombre });
          }
          // A quien le va a llegar al móvil no se le manda además el correo (cuota de correo).
          // Si algo no se puede leer, la lista queda vacía y el correo sale como siempre.
          const userIds = lista.map(a => authDe.get(a.socio_id) ?? null).filter((id): id is string => !!id);
          if (userIds.length === 0) return { creadas, conAviso: [] as string[] };
          const [subs, prefs, estudio] = await Promise.all([
            // Tentare Manager no cuenta: por ella no sale lo que alguien recibe como clienta (`suscripcionesDelAviso`).
            admin.from('push_subscription').select('user_id').eq('studio_id', studioId).in('user_id', userIds).not('endpoint', 'like', `apns://${BUNDLE_MANAGER}/%`),
            admin.from('notification_preference').select('user_id, push, push_eventos').eq('category', 'reservas').in('user_id', userIds),
            admin.from('studios').select('avisos_push_apagados').eq('id', studioId).maybeSingle(),
          ]);
          if (subs.error || prefs.error || estudio.error) return { creadas, conAviso: [] as string[] };
          return {
            creadas,
            conAviso: sociasQueYaRecibenElAviso({
              destinatarias: lista.map(a => ({ socio_id: a.socio_id, authUserId: authDe.get(a.socio_id) ?? null })),
              conDispositivo: (subs.data ?? []).map(f => f.user_id as string),
              preferencias: (prefs.data ?? []) as { user_id: string; push: boolean; push_eventos: unknown }[],
              apagadosPorElEstudio: (estudio.data?.avisos_push_apagados as string[] | null) ?? [],
              evento: EVENTOS.VALORAR_CLASE,
            }),
          };
        });
        // `?.`: una ejecución a medias puede traer el resultado antiguo del paso (un número).
        const conAviso = new Set((inapp as { conAviso?: string[] })?.conAviso ?? []);
        // Se consulta en un step distinto para que ejecuciones durables iniciadas
        // antes del ajuste también respeten el valor actual al reanudarse.
        const pedirEmail = await step.run(`valoracion-email-activo-${c.id}`, async () => {
          const admin = getSupabaseAdmin();
          if (!admin) return true;
          const { data, error } = await admin.from('studios')
            .select('pedir_valoracion_por_email').eq('id', studioId).maybeSingle();
          // Lectura fallida: no se envía hasta confirmar el ajuste.
          return ajustesConfirmados(data, error)?.pedirPorEmail === true;
        });
        for (const a of pedida.lista) {
          // `?? !!email`: una ejecución a medias puede traer el resultado antiguo del paso (con `email` y sin `tieneEmail`).
          const conEmail = a.tieneEmail ?? !!(a as { email?: string | null }).email;
          if (!pedirEmail || !conEmail || conAviso.has(a.socio_id)) continue;
          const dudoso = (pedida as { v?: number }).v !== VERSION_PEDIDA && !dudaResuelta;
          const enviado = await step.run(`valorar-${c.id}-${a.socio_id}`, async () => {
            const admin = getSupabaseAdmin();
            if (!admin) throw new Error('Service role no configurada');
            const r = await enviarCorreoValoracionAlumna(admin, { studioId, clase: c, alumna: a, datos, tanda: nowISO, dudoso }, {
              solicitudDeCombinacion, reclamarEnvioCorreo, situacionEnvioCorreo, liberarEnvioCorreo, sociasOpuestas,
              leerEnvio, anotarEnvio, abrirEnvio, cerrarNoEnviada, purgarEnvios: purgarEnviosDeSocias,
              enviar: enviarEmailPedirValoracion,
            });
            // Aviso de cortesía: la constancia ya está en la base y no depende de que esto llegue.
            if (r === CONCILIAR) {
              try {
                Sentry.captureMessage('Valoración: correo por conciliar', { level: 'error', tags: { area: 'valoraciones', tipo: 'correo-por-conciliar' }, extra: { studioId, sesionId: c.id } });
              } catch { /* la lista está en webhook_events */ }
            }
            return r;
          });
          // `true` = resultado guardado por la versión anterior.
          if (enviado === ENVIADO || (enviado as unknown) === true) enviados++;
          if (enviado === CONCILIAR) { porConciliar++; dudaResuelta = true; }
        }
      }
      const res = { pedida: pedida.pedida, enviados };
      if (res.pedida) clasesPedidas++;
      emailsEnviados += res.enviados;
    }

    return { studioId, clases: clases.length, clasesPedidas, emailsEnviados, porConciliar };
}
