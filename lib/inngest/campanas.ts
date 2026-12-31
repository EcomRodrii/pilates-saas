import { inngest, EVENTS } from './client';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { envioDeCampanasEnPausa } from '@/lib/marketing/campanas-pausadas';
import { encolarYDespertar, retirado } from '@/lib/cola/producir';
import { NonRetriableError } from 'inngest';
import { Resend } from 'resend';
import * as Sentry from '@sentry/nextjs';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { idsConEmailRoto, emailsDeIds } from './rebotes-ids';
import { normalizarEmail } from '@/lib/emails/rebotes';
import { anotarOmitidasCampana, recuperarEnviosBloqueados, reiniciarIntentosCampana, registrarResultadoEnvio, reservarEnvioCampana } from '@/lib/marketing/campana-reserva';
import { randomUUID } from 'node:crypto';
import { enviarUnaDestinataria, seleccionarDestinatariasCampana, type ResultadoEnvioDestinataria, type ResultadoProveedor } from '@/lib/marketing/campana-seleccion';
import { mapCampana } from '@/lib/supabase-data';
import { fetchAllStudioDataServidor } from '@/lib/db/supabase-data-admin';
import { resolverDestinatariasCampana } from '@/lib/marketing/segmentos';
import { segmentoPerfila } from '@/lib/privacidad/oposicion';
import { leerSinMarketing } from '@/lib/privacidad/sin-marketing';
import { estadosDeClientas } from '@/lib/clientas/estado';
import { filtrarPorConsentimientoMarketing, tieneConsentimientoMarketingVigente } from '@/lib/marketing/consentimiento';
import { firmarBajaMarketing } from '@/lib/marketing/unsubscribe-token';
import { resendEmailProvider } from '@/lib/marketing/providers/email-resend';
import { whatsappMetaProvider } from '@/lib/marketing/providers/whatsapp-meta';
import { whatsappDelEstudio } from '@/lib/whatsapp-estudio';
import { dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { acumuladorSalud } from '@/lib/integraciones/salud';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { correoAutomatizacion } from '@/lib/emails/estudio/mensajes';
import { marcaCorreoDesde } from '@/lib/emails/estudio/marca-correo';
import { textoConsentimientoMarketing } from '@/lib/legal-textos';
import { appUrl, resolverMarcaEstudio } from '@/lib/emails/plantillas-server';
import type { RowCampanas } from '@/lib/db-types';
import { limpiarTexto } from '@/lib/sentry-scrub';
import type { Manejador } from '@/lib/cola/cola';

export const COLA_CAMPANAS = 'campanas-enviar';
type Ejecutable = {
  fn: (c: { event: { data: unknown }; step: unknown; enCola?: boolean }) => Promise<unknown>;
  opts: { onFailure?: (c: { event: unknown }) => Promise<void> };
};

// Envío server-side de una campaña — reemplaza el mapLimit(8) que orquestaba
// el envío destinataria a destinataria desde el navegador (P0-24). Un evento
// por campaña, disparado por app/api/marketing/campanas/[id]/enviar/route.ts
// al pulsar "Enviar" — NO es fan-out de dispatcher cron, así que no compite
// con la cuota de Inngest de la misma forma que un polling. Ver
// docs/marketing-integrations-arquitectura.md §5.
//
// Mismo patrón que procesarEstudioAutomatizaciones (lib/inngest/automatizaciones.ts):
// un step.run por destinataria, para que un reintento tras una caída a mitad
// no reenvíe lo que ya salió (memoización de Inngest). El EmailProvider ya
// añade además el idempotencyKey de Resend (defensa en profundidad, mismo
// principio que ya aplica el repo a webhooks de Stripe).
export const procesarEnvioCampana = inngest.createFunction(
  {
    id: 'campanas-enviar', triggers: [{ event: EVENTS.CAMPANA_ENVIAR }], retries: 3, concurrency: { limit: 5 },
    // ⚠️ Auditoría 2026-09-22 (AU-5 / E-12): sin esto, agotar los 3 reintentos
    // dejaba la campaña en ENVIANDO PARA SIEMPRE. El compare-and-set de
    // /api/marketing/campanas/[id]/enviar solo acepta BORRADOR|PROGRAMADA, no
    // hay barrido de ENVIANDO atascadas, y la UI de marketing no pinta ni un
    // botón para ese estado (`app/(dashboard)/marketing/page.tsx:954-1002`): la
    // única salida era borrar la campaña, que destruye el registro.
    //
    // Devolverla a BORRADOR la hace reenviable. Esto NO reenvía nada por sí
    // mismo: solo cambia un estado.
    //
    // ⚠️ Solo para campañas de EMAIL, y el matiz importa. En email, reenviar
    // dentro de la ventana de idempotencia de Resend no duplica: la clave
    // `campana-${campanaId}-${socio.id}` es estable entre ejecuciones (distinto
    // del caso de automatizaciones, donde lleva el índice). Fuera de esa
    // ventana —que caduca, como la de Stripe— sí duplicaría, así que quien
    // reenvíe días después está aceptando ese riesgo conscientemente.
    //
    // En WHATSAPP no hay ninguna clave de idempotencia
    // (`lib/marketing/providers/whatsapp-meta.ts`): una campaña que murió tras
    // mandar a 200 de 500, reenviada, le llega DOS VECES a esas 200. Ahí es
    // preferible el atasco visible al mensaje duplicado, hasta que exista la
    // tabla de destinatarias que permita reanudar en vez de reenviar (AU-5,
    // pieza 3). Se deja constancia en el log para que el atasco no sea mudo.
    //
    // La forma exacta de lo que llega aquí NO está verificada contra un run real
    // de Inngest en este entorno — mismo límite honesto que declara
    // `lib/inngest/fallo-terminal.ts`. Según su documentación, `event` es el
    // `inngest/function.failed` y el original cuelga de `event.data.event`; se
    // leen las DOS formas por si acaso, porque si esto no encuentra los ids la
    // campaña se queda atascada exactamente igual que antes y nadie lo notaría.
    onFailure: async ({ event }) => {
      const e = event as { data?: { event?: { data?: unknown }; campanaId?: string; studioId?: string } };
      const datos = (e?.data?.event?.data ?? e?.data) as { campanaId?: string; studioId?: string } | undefined;
      if (!datos?.campanaId || !datos?.studioId) {
        console.error('[campanas-enviar:onFailure] no se han podido leer los ids de la campaña', JSON.stringify(event));
        return;
      }
      const admin = requireSupabaseAdmin();
      const { data: fila } = await admin.from('campanas')
        .select('tipo, estado').eq('id', datos.campanaId).eq('studio_id', datos.studioId).maybeSingle();
      if (fila?.estado !== 'ENVIANDO') return;
      if (fila.tipo !== 'EMAIL') {
        console.error(
          '[campanas-enviar:onFailure] campaña NO-email atascada en ENVIANDO, se deja así a propósito',
          '(reenviarla duplicaría los WhatsApp ya entregados):', datos.campanaId,
        );
        return;
      }
      const { error } = await admin.from('campanas')
        .update({ estado: 'BORRADOR' })
        .eq('id', datos.campanaId).eq('studio_id', datos.studioId).eq('estado', 'ENVIANDO');
      if (error) {
        console.error('[campanas-enviar:onFailure] no se pudo desatascar la campaña', datos.campanaId, error.message);
      }
    },
  },
  async (ctx) => {
    const { event, step } = ctx;
    const { campanaId, studioId } = event.data as { campanaId: string; studioId: string };

    // Lo que seguía en Inngest de un estudio protegido pasa a la cola (la reserva por destinataria impide repetir).
    if (retirado(ctx, studioId)) {
      await step.run('traspasar-a-cola', async () => {
        await encolarYDespertar(getSupabaseAdmin(), COLA_CAMPANAS, [{ clave: campanaId, carga: { campanaId, studioId } }]);
        return null;
      });
      return { campanaId, traspasada: 1 };
    }
    // En pausa (la ruta ya no deja enviar): lo que corría en Inngest para aquí y, si es de correo, vuelve a BORRADOR.
    if (!(ctx as { enCola?: boolean }).enCola && envioDeCampanasEnPausa(studioId)) throw new NonRetriableError('campanas_en_pausa');
    // Determinismo entre reintentos (mismo patrón que automatizacionesDispatcher):
    // usada por resolverDestinatariasCampana (BONO_CADUCA_PRONTO/CUMPLE_ESTE_MES),
    // si se calculara fuera de un step.run un replay tras un fallo a mitad
    // podría recalcular un segmento distinto a mitad de envío.
    const nowISO = await step.run('now', async () => new Date().toISOString());
    const now = new Date(nowISO);

    const campana = await step.run('fetch-campana', async () => {
      const { data, error } = await requireSupabaseAdmin()
        .from('campanas').select('*').eq('id', campanaId).eq('studio_id', studioId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? mapCampana(data as RowCampanas) : null;
    });
    if (!campana) return { skipped: 'campana no encontrada' };

    const studio = await step.run('fetch-studio', async () => {
      const [{ data }, marcaEstudio] = await Promise.all([
        requireSupabaseAdmin().from('studios').select('nombre, color_primario, logo_url').eq('id', studioId).maybeSingle(),
        resolverMarcaEstudio(studioId),
      ]);
      const fila = data as { nombre: string | null; color_primario: string | null; logo_url: string | null } | null;
      // La marca del correo viaja en el MISMO paso, sin añadir ninguno: el
      // color ya no sale de `color_primario` (ver lib/emails/color-marca.ts).
      return fila ? { ...fila, marca: marcaCorreoDesde(marcaEstudio, fila.nombre || 'Tu estudio') } : null;
    });
    const studioNombre = studio?.nombre || 'Tentare';
    // Una campaña que empezó antes de este despliegue trae el paso memoizado
    // sin `marca`: solo para ese caso se cae a las columnas de siempre.
    const marcaCorreo = studio?.marca ?? marcaCorreoDesde(
      { nombre: studio?.nombre, colorPrimario: studio?.color_primario, logoUrl: studio?.logo_url },
      studioNombre,
    );

    const canalCampana: 'EMAIL' | 'WHATSAPP' = campana.tipo === 'EMAIL' ? 'EMAIL' : 'WHATSAPP';
    const textoVigente = textoConsentimientoMarketing({ nombre: studioNombre });

    // Inngest (EE. UU.) guarda lo que devuelve cada step. Toda la selección de destinatarias (datos de las
    // socias, consentimiento, buzones rotos y rastro de omitidas) ocurre DENTRO de este paso, que devuelve
    // solo ids de socia. Cada envío vuelve a leer a su destinataria dentro de su propio paso. Id nuevo a
    // propósito: una campaña que empezó con la forma antigua recalcula la selección; los envíos ya hechos
    // no se repiten (el paso consulta `campana_envios` antes de enviar y el correo lleva clave de idempotencia).
    const seleccion = await step.run('seleccion-destinatarias-ids', async () => {
      const admin = requireSupabaseAdmin();
      // Con el ESTADO de cada clienta (lib/clientas/estado.ts), el mismo que ve la propietaria en Clientas.
      const d = await fetchAllStudioDataServidor(studioId);
      const estados = estadosDeClientas(d, now);
      const base = resolverDestinatariasCampana(
        campana.destinatarios,
        { socios: d.socios, suscripciones: d.suscripciones, recibos: d.recibos, estados },
        now,
      );
      return seleccionarDestinatariasCampana({ campanaId, studioId, tipo: campana.tipo === 'EMAIL' ? 'EMAIL' : 'WHATSAPP' }, {
        base,
        // Guard de consentimiento (art. 7.4 RGPD): select TARGETED con el texto completo, paginado a mano
        // (PostgREST corta en 1.000 filas en silencio; `fetchAllRows` vive en el módulo del navegador).
        leerConsentimientos: async () => {
          const consentimientos = new Map<string, string>();
          const TAM = 1000;
          for (let desde = 0; ; desde += TAM) {
            const { data, error } = await admin.from('socios')
              .select('id, consentimiento_marketing_texto').eq('studio_id', studioId)
              .order('id').range(desde, desde + TAM - 1);
            // El error NO se traga: lanzar deja que Inngest reintente el paso.
            if (error) throw new Error(`consentimientos: ${error.message}`);
            const lote = (data ?? []) as { id: string; consentimiento_marketing_texto: string | null }[];
            for (const row of lote) if (row.consentimiento_marketing_texto) consentimientos.set(row.id, row.consentimiento_marketing_texto);
            if (lote.length < TAM) break;
          }
          return consentimientos;
        },
        yaEnviadas: async () => {
          const ids = new Set<string>();
          const TAM = 1000;
          for (let desde = 0; ; desde += TAM) {
            const { data, error } = await admin.from('campana_envios').select('socio_id')
              .eq('campana_id', campanaId).in('estado', ['ENVIADO', 'RESERVADO', 'INCIERTO']).order('socio_id').range(desde, desde + TAM - 1);
            if (error) throw new Error(`campana_envios: ${error.message}`);
            const lote = (data ?? []) as { socio_id: string }[];
            for (const r of lote) ids.add(r.socio_id);
            if (lote.length < TAM) break;
          }
          return ids;
        },
        // AUT-4: no se escribe a un buzón que `email_rebotes` tiene como roto; se excluye como a las sin consentimiento.
        emailsRotos: async porCanal => { const l = [...porCanal]; return emailsDeIds(l, await idsConEmailRoto(l)); },
        normalizar: normalizarEmail,
        filtrarConsentimiento: (socias, consentimientos) => filtrarPorConsentimientoMarketing([...socias], consentimientos, textoVigente),
        // AUT-B: las que NO se intentan también dejan rastro, con su motivo y sin nombres ni correos.
        anotar: filas => anotarOmitidasCampana(admin, filas),
        avisarFalloAnotar: error => { Sentry.captureMessage('[campanas-enviar] no se pudo anotar el rastro de las omitidas', {
          level: 'warning', tags: { cron: 'campanas-enviar' }, extra: { campanaId, error },
        }); },
      });
    });
    const destinatariasIds = seleccion.destinatariasIds;

    const apiKey = process.env.RESEND_API_KEY;
    const resend = apiKey && !apiKey.startsWith('re_XXXX') ? new Resend(apiKey) : null;
    // ⚠️ Auditoría 2026-09-22 (AU-7): sin este guard, una campaña EMAIL con
    // `RESEND_API_KEY` ausente, rotada o todavía con el placeholder `re_XXXX…`
    // recorría a todas sus destinatarias devolviendo `{ ok: false }` MUDO (sin
    // campo `error`, que nadie acumula), llegaba al paso `marcar-enviada` y la
    // dejaba **ENVIADA con 0 envíos**. El CAS de la ruta impide reenviarla
    // (409 «ya se envió»), así que la campaña se perdía y la pantalla decía que
    // había salido bien. Sin Sentry, sin log, sin salud de integración.
    //
    // Es el mismo guard que ya lleva su gemelo `procesarEstudioAutomatizaciones`
    // (`lib/inngest/automatizaciones.ts`). Lanzar aquí hace fallar la función →
    // 3 reintentos → `inngest/function.failed` → Sentry vía
    // `alertarFalloTerminalInngest` → y el `onFailure` de arriba devuelve la
    // campaña a BORRADOR, entera y reenviable. Un éxito falso pasa a ser un
    // fallo visible.
    if (campana.tipo === 'EMAIL' && !resend) {
      throw new Error('Resend no configurado (RESEND_API_KEY): campaña no enviada');
    }

    // Credenciales de WhatsApp del estudio, FUERA de cualquier `step.run` a
    // propósito: lo que devuelve un step lo persiste Inngest como estado de la
    // ejecución, y ahí no pinta nada el token de Meta de un cliente. Releerlas
    // en cada replay cuesta una consulta y evita eso.
    //
    // `null` no es un caso raro que haya que tratar aquí: /api/marketing/campanas/[id]/enviar
    // ya rechaza una campaña de WhatsApp sin integración antes de encolarla, así
    // que llegar sin credenciales solo pasa si la desconectaron entre medias.
    const whatsapp = campana.tipo === 'WHATSAPP'
      ? whatsappDelEstudio(await dbGetIntegracionConfig(studioId, 'WHATSAPP'))
      : null;
    // Cómo le fue a Meta en ESTA tanda: una escritura al final, no una por
    // destinataria (mismo acumulador y mismo criterio que el cron de
    // recordatorios — un acierto gana a los fallos de números mal escritos).
    const salud = acumuladorSalud();

    // Un envío a UNA destinataria. `token` identifica este intento: solo quien lo tiene puede anotar el resultado.
    const enviarA = (socioId: string): Promise<ResultadoEnvioDestinataria> => {
      const admin = requireSupabaseAdmin();
      const token = randomUUID();
      return enviarUnaDestinataria({ campanaId, studioId, socioId, canal: canalCampana }, {
          // Ya enviada en esta campaña (rastro `campana_envios`): no se repite. Protege a las campañas en curso durante
          // un despliegue, donde la selección se recalcula y el índice del paso puede no coincidir con el memoizado
          // (WhatsApp no tiene clave de idempotencia).
          leerPrevio: async () => {
            const { data, error } = await admin.from('campana_envios').select('estado, canal')
              .eq('campana_id', campanaId).eq('socio_id', socioId).maybeSingle();
            if (error) throw new Error(`campana_envios: ${error.message}`);
            return data as { estado: string; canal: string | null } | null;
          },
          // La destinataria se lee aquí dentro: su nombre, correo y teléfono no salen del paso. Una lectura fallida
          // lanza (Inngest reintenta el paso); no se confunde con «la ficha ya no existe».
          leerFicha: async () => {
            const { data, error } = await admin.from('socios')
              .select('nombre, email, telefono, consentimiento_marketing_texto').eq('id', socioId).eq('studio_id', studioId).is('borrado_en', null).maybeSingle();
            if (error) throw new Error(`socios: ${error.message}`);
            if (!data) return null;
            const f = data as { nombre: string | null; email: string | null; telefono: string | null; consentimiento_marketing_texto: string | null };
            // Se relee en cada envío, y solo si la campaña elige por comportamiento. Si falla, lanza: el envío espera.
            const opuesta = segmentoPerfila(campana.destinatarios) && (await leerSinMarketing(admin, studioId, socioId)).has(socioId);
            return { opuesta, nombre: f.nombre, email: f.email, telefono: f.telefono, consentimientoTexto: f.consentimiento_marketing_texto };
          },
          consentimientoVigente: texto => tieneConsentimientoMarketingVigente(texto ?? undefined, textoVigente),
          // Reserva atómica en Postgres ANTES de llamar al proveedor (migración 20261220192943): solo quien recibe
          // RESERVADO envía. Lanza si falla (sin reserva no hay envío; Inngest reintenta el paso).
          reservar: () => reservarEnvioCampana(admin, { campanaId, studioId, socioId, canal: canalCampana, token }),
          // Resultado con el token de la reserva; nunca lanza (el proveedor ya contestó).
          registrar: r => registrarResultadoEnvio(admin, { campanaId, socioId, token, ...r }),
          anotarOmitida: detalle => anotarOmitidasCampana(admin, [{ campanaId, studioId, socioId, canal: canalCampana, estado: 'OMITIDO', detalle }]),
          avisarFalloAnotar: error => { Sentry.captureMessage('[campanas-enviar] no se pudo anotar el rastro de un envío', {
            level: 'warning', tags: { cron: 'campanas-enviar' }, extra: { campanaId, error },
          }); },
          limpiarTexto,
          enviar: async (socio): Promise<ResultadoProveedor> => {
            if (campana.tipo === 'EMAIL') {
              // `resend` ya no puede ser null aquí (guard de arriba), pero el tipo sigue admitiéndolo.
              if (!resend) return { ok: false, error: 'Resend no configurado', clase: 'DEFINITIVO' };
              if (!socio.email) return { ok: false, error: 'La ficha de la socia no tiene email', clase: 'DEFINITIVO' };
              let html: string;
              try {
                html = correoAutomatizacion({
                  socioNombre: socio.nombre,
                  titulo: campana.asunto,
                  mensaje: campana.contenido,
                  marca: marcaCorreo,
                  // LSSI: toda comunicación comercial lleva enlace de baja.
                  unsubscribeUrl: `${appUrl()}/api/marketing/baja?token=${firmarBajaMarketing(studioId, socio.id)}`,
                });
              } catch {
                // Falló al construir el correo, antes de hablar con Resend: no salió nada y reintentar no lo arregla.
                return { ok: false, error: 'No se pudo construir el correo', clase: 'DEFINITIVO' };
              }
              const r = await resendEmailProvider(resend).enviar({
                to: socio.email,
                subject: campana.asunto,
                html,
                studioNombre,
                // Idempotencia campana+socia: si el step se reintenta tras enviar pero antes de memoizar, Resend no reenvía.
                idempotencyKey: `campana-${campanaId}-${socio.id}`,
              });
              return { ok: r.ok, error: r.error, providerId: r.id, clase: r.ok ? undefined : 'RECUPERABLE' };
            }
            if (!whatsapp) return { ok: false, error: 'WhatsApp Business no está conectado en este estudio', clase: 'DEFINITIVO' };
            // Texto, no plantilla: el cuerpo lo escribe la propietaria y es distinto en cada campaña. Llega a quien
            // escribió al estudio en las últimas 24 h; al resto Meta responde 131047 (salud de la integración).
            const cuerpo = campana.asunto ? `${campana.asunto}\n\n${campana.contenido}` : campana.contenido;
            const env = await whatsappMetaProvider(whatsapp).enviar({ to: socio.telefono, cuerpo });
            return { ok: env.ok, error: env.error, meta: true, clase: env.clase, providerId: env.ok ? env.id : undefined };
          },
        // Esto lo guarda Inngest: solo indicadores, nunca el texto del proveedor (ese se queda en la base).
        }).then(r => { delete r.error; return r; });
    };

    // Un reenvío (tras arreglar Resend o Meta) empieza con los intentos de los rechazos explícitos a cero. Solo devuelve un número.
    await step.run('reiniciar-intentos', () => reiniciarIntentosCampana(requireSupabaseAdmin(), campanaId));

    let enviados = 0;
    let omitidasAlEnviar = 0;
    let inciertas = 0;
    // El step devuelve el resultado entero y no un booleano para que la salud de la integración se pueda acumular AQUÍ
    // FUERA (un acumulador mutado dentro del step se perdería en un replay: Inngest memoiza el resultado).
    const contabilizar = (r: ResultadoEnvioDestinataria) => {
      if (r.ok) enviados++;
      if (r.omitida) omitidasAlEnviar++;
      if (r.incierta) inciertas++;
      // Solo cuenta como noticia de Meta lo que de verdad habló con Meta: un email fallido no dice nada del token de WhatsApp.
      if (r.meta) salud.anota(r.ok ? { ok: true } : { ok: false, error: 'Error al enviar por WhatsApp' });
    };
    let pendientes: string[] = [];
    for (let i = 0; i < destinatariasIds.length; i++) {
      const socioId = destinatariasIds[i];
      const r = await step.run(`envio-${i}-${socioId}`, () => enviarA(socioId));
      if (r.reintentable) pendientes.push(socioId); else contabilizar(r);
    }
    // Fallos recuperables (límite de ritmo de Meta, error 5xx de Resend, reserva de email abandonada): se reintentan en
    // rondas con espera, sin abortar al resto de la campaña. La reserva en Postgres impone el tope de intentos
    // (AGOTADO) y nunca deja reenviar un WhatsApp de resultado incierto.
    for (let ronda = 1; ronda <= 2 && pendientes.length; ronda++) {
      await step.sleep(`espera-reintento-${ronda}`, '2m');
      const siguientes: string[] = [];
      for (const socioId of pendientes) {
        const r = await step.run(`reintento-${ronda}-${socioId}`, () => enviarA(socioId));
        if (r.reintentable && ronda < 2) siguientes.push(socioId); else contabilizar(r);
      }
      pendientes = siguientes;
    }

    // `null` si no se intentó ningún envío por Meta: sin noticia nueva del
    // servicio, sobrescribir la salud borraría la que sí valía.
    const resultadoSalud = salud.resultado();
    if (resultadoSalud) {
      await step.run('salud-whatsapp', async () => {
        const admin = requireSupabaseAdmin();
        if (resultadoSalud.ok) return registrarSaludIntegracion(admin, studioId, 'WHATSAPP', resultadoSalud);
        // El motivo que ve la propietaria se lee aquí dentro, del rastro (ya enmascarado).
        const { data } = await admin.from('campana_envios').select('detalle')
          .eq('campana_id', campanaId).eq('studio_id', studioId).eq('canal', 'WHATSAPP').in('estado', ['FALLIDO', 'INCIERTO'])
          .not('detalle', 'is', null).order('actualizado_en', { ascending: false }).limit(1).maybeSingle();
        const motivo = (data as { detalle: string } | null)?.detalle;
        await registrarSaludIntegracion(admin, studioId, 'WHATSAPP', motivo ? { ok: false, error: motivo } : resultadoSalud);
      });
    }

    // ⚠️ Auditoría 2026-09-23 (AUT-5): AU-7 cerró UN camino (Resend sin
    // configurar → throw), pero quedaban los demás: todas las destinatarias
    // filtradas por consentimiento, todas sin email, todas rechazadas por
    // Resend, WhatsApp desconectado a mitad. En cualquiera de ellos `enviados`
    // valía 0, la campaña pasaba igualmente a ENVIADA, el CAS de la ruta de
    // envío (`.in('estado', ['BORRADOR','PROGRAMADA'])`) impedía reenviarla
    // NUNCA, y no se lanzaba nada a Sentry: la propietaria veía «Enviada» de
    // una campaña que no salió, sin forma de recuperarla.
    //
    // Había destinatarias y no salió ni una: eso es un fallo, no un final
    // feliz. Lanzar lo lleva al `onFailure` de arriba, que devuelve las de
    // EMAIL a BORRADOR (reenviables) y deja las de WhatsApp en ENVIANDO a
    // propósito — y `alertarFalloTerminalInngest` lo sube a Sentry. Los envíos
    // ya hechos están memoizados en sus `step.run`, así que un reintento no
    // puede duplicar nada.
    // Inciertas (pudieron salir) o en curso: se avisa para que alguien las revise; no se reenvían solas.
    if (inciertas > 0) {
      Sentry.captureMessage('[campanas-enviar] envíos con resultado incierto: no se reenvían automáticamente', {
        level: 'warning', tags: { cron: 'campanas-enviar' }, extra: { campanaId, inciertas, enviados },
      });
    }
    // Había destinatarias y no salió ni una confirmada (todas fallidas o inciertas): fallo visible, no «ENVIADA con 0».
    if (enviados === 0 && destinatariasIds.length - omitidasAlEnviar > 0) {
      throw new Error(
        `[campanas-enviar] campaña ${campanaId}: ${destinatariasIds.length} destinatarias y 0 envíos reales`,
      );
    }

    // Reservas abandonadas de esta campaña → INCIERTO (nunca se reenvían). Solo devuelve un número.
    await step.run('recuperar-bloqueados', () => recuperarEnviosBloqueados(requireSupabaseAdmin(), campanaId));

    await step.run('marcar-enviada', async () => {
      const { error } = await requireSupabaseAdmin()
        .from('campanas')
        .update({ estado: 'ENVIADA', enviados, enviada_en: new Date().toISOString() })
        .eq('id', campanaId).eq('studio_id', studioId);
      if (error) throw new Error(error.message);
    });

    return { campanaId, enviados, total: destinatariasIds.length };
  }
);

export const manejadorCampanas: Manejador = {
  concurrencia: 5, intentos: 4, arranqueMaxMs: 30_000,
  // El mismo cuerpo (y la misma salida de fallo) que ejecuta Inngest.
  ejecutar: (carga, paso) => (procesarEnvioCampana as unknown as Ejecutable).fn({ event: { data: carga }, step: paso, enCola: true }),
  alMorir: async carga => (procesarEnvioCampana as unknown as Ejecutable).opts.onFailure?.({ event: { data: carga } }),
};
