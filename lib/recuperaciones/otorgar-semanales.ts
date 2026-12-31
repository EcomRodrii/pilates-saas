// ─────────────────────────────────────────────────────────────────────────────
// Barrido semanal: reparte las recuperaciones de la semana que acaba de cerrar.
//
// «Profe, ¿puedo recuperar la del martes?» — la pregunta que se repite cincuenta
// veces al mes. Con esto la socia no tiene que pedirla: si canceló a tiempo y la
// semana se le fue sin poder recuperar el hueco, le aparece sola y ya puede
// gastarla ella (`reservar_plaza` consume una recuperación al toparse con el
// límite semanal — esa mitad ya existía).
//
// ⚠️ AL CERRAR LA SEMANA Y NO AL CANCELAR, y no es un capricho de arquitectura:
// cancelar YA libera el hueco de esa semana (`reservar_plaza` no cuenta las
// canceladas), así que dar la recuperación en el momento de cancelar le daría
// las dos cosas —el hueco liberado y una clase extra— por cada cancelación.
//
// ⚠️ SOLO PLANES CON LÍMITE SEMANAL. Una recuperación no sirve para otra cosa
// que saltarse ese límite: quien va con bono ya recupera sola (se le devuelve la
// sesión) y quien no tiene límite puede volver a reservar sin tope. Dárselas
// sería ocuparles el tope de vivas del estudio (4 de serie) con algo que no pueden gastar.
// ─────────────────────────────────────────────────────────────────────────────
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { mapPlanTarifa, mapSuscripcion, hidratarTiposDePlanes } from '@/lib/supabase-data';
import { planCubreTipoClase, planLimitaSemanaDeClase } from '@/lib/bono-logic.ts';
import { inicioDelDiaEstudio, finDelDiaEstudio, uid } from '@/lib/utils';
import { lasQueUsanClase, canceladasCompensables, canceladasPorCierre, derechoDeRecuperaciones, type ReservaDeLaSemana } from './derecho-semanal.ts';
import { leerCompleto, leerCompletoPorTandas, type PaginaLeida } from './lectura-completa.ts';

type FilaReserva = ReservaDeLaSemana & { socio_id: unknown; cancelada_tardia?: unknown; gasta_clase_cuota?: unknown };
import { semanaCerrada } from './otorgar-semanales-fechas.ts';

export { semanaCerrada };

export interface ResumenSemana {
  estudios: number;
  otorgadas: number;
  /** Detectadas pero no otorgadas: tope de vivas del estudio (4 de serie), o ya existía una por esa reserva. */
  saltadas: number;
  semana: { desde: string; hasta: string };
  /** Estudios que NO se procesaron porque una lectura falló o llegó truncada: sin la semana entera no se concede nada. */
  incompletos: number;
  /** Llamadas a `crear_recuperacion` que fallaron (error de la RPC, no «ya existía» ni tope). */
  fallidas: number;
}


type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

/** Para probar el barrido real con un Supabase de mentira, sin avisos. */
export interface DepsBarrido {
  admin?: Admin | null;
  avisar?: (admin: Admin, studioId: string, porSocia: Map<string, string[]>, semanaDesde: string) => Promise<void>;
}

const pagina = <T>(q: unknown) => q as unknown as PromiseLike<PaginaLeida<T>>;

export async function otorgarRecuperacionesSemanales(
  ahora: Date = new Date(),
  deps: DepsBarrido = {},
): Promise<ResumenSemana | { error: string }> {
  const admin = deps.admin === undefined ? getSupabaseAdmin() : deps.admin;
  if (!admin) return { error: 'Service role no configurada' };

  const semana = semanaCerrada(ahora);
  const desdeISO = inicioDelDiaEstudio(semana.desde);
  const hastaISO = finDelDiaEstudio(semana.hasta);
  const vacio: ResumenSemana = { estudios: 0, otorgadas: 0, saltadas: 0, incompletos: 0, fallidas: 0, semana };
  let estudiosMirados = 0;
  let incompletos = 0;
  let fallidas = 0;

  const { data: estudios, error: errEstudios } = await admin
    .from('studios').select('id').eq('recuperacion_auto_semanal', true)
    // «La semana es la ventana»: ese estudio no concede nada por cancelar, ni siquiera al cerrar la semana.
    .eq('recuperacion_solo_en_la_semana', false);
  if (errEstudios) return { error: `No se pudieron leer los estudios: ${errEstudios.message}` };
  if (!estudios?.length) return vacio;

  let otorgadas = 0;
  let saltadas = 0;

  for (const est of estudios) {
    const studioId = est.id as string;
    estudiosMirados++;

    // ⚠️ Sin la semana ENTERA no se concede nada: el hueco sin usar se calcula restando lo que se ve, y con una
    // lectura truncada o fallida se vería menos uso del real. Una lectura incompleta salta el estudio, nunca concede
    // «lo que se pueda». OJO: el barrido solo mira la semana ANTERIOR, así que esa semana no se recupera sola; hay que
    // relanzarlo a mano antes del lunes siguiente (es idempotente). Por eso se avisa a Sentry.
    const incompleto = (que: string, motivo: string) => {
      incompletos++;
      console.error(`[recuperaciones] ${studioId}: lectura incompleta de ${que} (${motivo}); no se concede nada este lunes`);
    };

    // Las sesiones de la semana, con su tipo de clase. Las canceladas por el
    // estudio se excluyen de las que CUENTAN: ahí la compensación del bono es
    // otra (devolución al cancelar la clase) y sumar una recuperación sería
    // pagarlo dos veces. La excepción son las canceladas por el CIERRE del
    // centro (festivo, puente), más abajo: un plan con límite semanal no tiene
    // bono que devolver, y lo único que recibía era el hueco de esa semana.
    const lecActivas = await leerCompleto<{ id: string; tipo_clase_id: string | null }>((d, h) => pagina(admin
      .from('sesiones').select('id, tipo_clase_id', { count: 'exact' })
      .eq('studio_id', studioId).eq('cancelada', false)
      .gte('inicio', desdeISO).lt('inicio', hastaISO)
      .order('id').range(d, h)));
    if (!lecActivas.ok) { incompleto('sesiones', lecActivas.motivo); continue; }
    const lecCierre = await leerCompleto<{ id: string; tipo_clase_id: string | null }>((d, h) => pagina(admin
      .from('sesiones').select('id, tipo_clase_id', { count: 'exact' })
      .eq('studio_id', studioId).eq('cancelada', true).eq('cancelada_motivo', 'cierre_centro')
      .gte('inicio', desdeISO).lt('inicio', hastaISO)
      .order('id').range(d, h)));
    if (!lecCierre.ok) { incompleto('sesiones cerradas', lecCierre.motivo); continue; }
    const sesiones = lecActivas.filas;
    const sesionesCierre = lecCierre.filas;
    const cerradas = new Set(sesionesCierre.map(s => s.id));
    if (!sesiones.length && !cerradas.size) continue;

    const tipoDeSesion = new Map([...sesiones, ...sesionesCierre].map(s => [s.id, s.tipo_clase_id ?? null]));

    // Por tandas de sesiones y con el recuento exacto: ver `leerCompleto`.
    const idsSesion = [...sesiones, ...sesionesCierre].map(s => s.id);
    const lecReservas = await leerCompletoPorTandas<FilaReserva>(idsSesion, 25, (tanda, d, h) => pagina(admin
      .from('reservas').select('id, socio_id, sesion_id, estado, cancelada_tardia, cancelada_motivo, creado_en, gasta_clase_cuota, bono_consumo_rastreado, bono_decidido_en, bono_devuelto_en, bono_suscripcion_id', { count: 'exact' })
      .eq('studio_id', studioId).in('sesion_id', tanda).order('id').range(d, h)));
    if (!lecReservas.ok) { incompleto('reservas', lecReservas.motivo); continue; }
    const reservas = lecReservas.filas;
    if (!reservas.length) continue;

    const socios = [...new Set(reservas.map(r => r.socio_id as string).filter(Boolean))];
    if (!socios.length) continue;

    const lecSus = await leerCompletoPorTandas<Record<string, unknown>>(socios, 100, (tanda, d, h) => pagina(admin
      .from('suscripciones').select('*', { count: 'exact' })
      .eq('studio_id', studioId).in('socio_id', tanda).eq('estado', 'ACTIVA').order('id').range(d, h)));
    if (!lecSus.ok) { incompleto('suscripciones', lecSus.motivo); continue; }
    const lecPlanes = await leerCompleto<Record<string, unknown>>((d, h) => pagina(admin
      .from('planes_tarifa').select('*', { count: 'exact' }).eq('studio_id', studioId).order('id').range(d, h)));
    if (!lecPlanes.ok) { incompleto('planes', lecPlanes.motivo); continue; }

    let planes: Awaited<ReturnType<typeof hidratarTiposDePlanes>>;
    try {
      planes = await hidratarTiposDePlanes(admin as never, studioId, lecPlanes.filas.map(f => mapPlanTarifa(f as never)), { estricto: true });
    } catch (e) {
      incompleto('tipos de clase de los planes', e instanceof Error ? e.message : String(e));
      continue;
    }
    const susRows = lecSus.filas;
    const planPorId = new Map(planes.map(p => [p.id, p]));

    // Lo que el cierre YA entregó por reserva (bono devuelto, o recuperación restituida): el ledger lo prueba.
    // Solo se mira para las reservas marcadas por cierre; si no se puede leer, no se concede nada.
    const marcadas = reservas.filter(r => r.estado === 'CANCELADA' && r.cancelada_motivo === 'cierre_centro').map(r => String(r.id));
    const yaEntregadas = new Set<string>();
    if (marcadas.length) {
      const lecLedger = await leerCompletoPorTandas<{ reserva_id: string | null }>(marcadas, 100, (tanda, d, h) => pagina(admin
        .from('movimientos_derecho').select('reserva_id', { count: 'exact' })
        .eq('studio_id', studioId).in('reserva_id', tanda).in('tipo', ['DEVOLUCION_BONO', 'RESTITUCION_RECUPERACION'])
        .order('id').range(d, h)));
      if (!lecLedger.ok) { incompleto('movimientos de derecho', lecLedger.motivo); continue; }
      for (const m of lecLedger.filas) if (m.reserva_id) yaEntregadas.add(m.reserva_id);
    }

    // Lo concedido en ESTE estudio, por socia. Se avisa UNA vez por persona y
    // no una por recuperación: tres avisos seguidos un lunes de madrugada es
    // exactamente lo que hace que alguien apague las notificaciones.
    const concedidoPorSocia = new Map<string, string[]>();

    for (const socioId of socios) {
      const suyasConCierre = reservas.filter(r => r.socio_id === socioId);
      // Las de clases que se dieron (o se van a dar): lo que cuenta como USO de su semana.
      const suyas = suyasConCierre.filter(r => !cerradas.has(r.sesion_id as string));
      const susActivas = susRows.map(f => mapSuscripcion(f as never)).filter(s => s.socioId === socioId);

      for (const sus of susActivas) {
        const plan = sus.planId ? planPorId.get(sus.planId) : null;
        if (!plan || !planLimitaSemanaDeClase(plan)) continue;
        const limite = plan.limiteSemanal ?? 0;

        const cubre = (sesionId: string) => planCubreTipoClase(plan, tipoDeSesion.get(sesionId) ?? null);

        // El no-show cuenta como USO, igual que en el tope de `reservar_plaza`
        // (`calcular_excede_limite_semanal`): quien reserva y no viene ha usado esa clase
        // de su semana. Sin esto, faltar sin avisar le devolvía una recuperación por un hueco
        // que dejó vacío ella.
        const usadas = lasQueUsanClase(suyas, r => ({ estado: r.estado, gasta: r.gasta_clase_cuota, sesionId: r.sesion_id }))
          .filter(r => cubre(r.sesion_id as string)).length;
        // `cancelada_tardia === false` a propósito, no `!== true`: NULL es «no
        // se sabe» (cancelada antes de existir la columna) y eso no se compensa.
        // `cancelada_motivo` NULL: una clase soltada al pausar o quitar la plaza
        // fija ('plaza_fija_retirada') no la canceló ella clase a clase.
        // Y solo las que le quitaron una clase: con plaza, una por clase, y no la de una
        // clase a la que volvió a apuntarse (`canceladasCompensables`).
        const aTiempo = suyas
          .filter(r => r.estado === 'CANCELADA' && r.cancelada_tardia === false && r.cancelada_motivo == null
            && cubre(r.sesion_id as string));
        // Y las que le quitó el cierre del centro: `canceladasPorCierre` explica por qué no llevan el filtro anterior.
        // Con las reabiertas: lo que el cierre quitó sigue contando aunque la clase se haya vuelto a abrir.
        const cerradasOReabiertas = new Set([...cerradas, ...suyasConCierre.filter(r => r.cancelada_motivo === 'cierre_centro').map(r => String(r.sesion_id))]);
        const porCierre = canceladasPorCierre(suyasConCierre, cerradasOReabiertas, cubre, yaEntregadas);
        const canceladas = canceladasCompensables(
          [...aTiempo, ...porCierre].sort((a, b) => String(a.creado_en).localeCompare(String(b.creado_en))), suyas);

        const derecho = derechoDeRecuperaciones(limite, usadas, canceladas.length);
        for (const r of canceladas.slice(0, derecho)) {
          // `origen_reserva_id` es la reserva cancelada: la RPC dedupe por él,
          // así que repetir el barrido no otorga dos veces. También aplica el
          // tope de vivas del estudio (4 de serie) y la política de caducidad del estudio.
          const idNuevo = `recup-${uid()}`;
          const { data: res, error: errRpc } = await admin.rpc('crear_recuperacion', {
            p_id: idNuevo,
            p_studio_id: studioId,
            p_socio_id: socioId,
            p_origen_reserva_id: r.id as string,
            p_motivo: cerradas.has(r.sesion_id as string) || r.cancelada_motivo === 'cierre_centro'
              ? 'El estudio cerró ese día y no te dio tiempo a recuperar la clase esa semana'
              : 'Cancelaste a tiempo y no te dio tiempo a recuperarla esa semana',
          });
          if (errRpc) {
            fallidas++;
            console.error('[recuperaciones] crear_recuperacion falló', studioId, errRpc.message);
          } else if (res === 'CREADA') {
            otorgadas++;
            const ya = concedidoPorSocia.get(socioId);
            if (ya) ya.push(idNuevo); else concedidoPorSocia.set(socioId, [idNuevo]);
          } else saltadas++;
        }
      }
    }

    // Fuera del bucle de socias: un aviso por persona, con lo que de verdad se
    // le concedió. Un fallo aquí NO puede tumbar el barrido — la recuperación
    // ya está dada y perderla por no poder avisar sería el peor de los dos
    // males.
    if (concedidoPorSocia.size) {
      try {
        // Import perezoso: el motor de avisos arrastra Sentry y la base de datos, y el barrido se prueba sin él.
        const avisar = deps.avisar ?? (await import('./avisar-concedidas.ts')).avisarConcedidas;
        await avisar(admin, studioId, concedidoPorSocia, semana.desde);
      } catch (e) {
        console.error('[recuperaciones] concedidas pero sin avisar', studioId, e);
      }
    }
  }

  return { ...vacio, estudios: estudiosMirados, otorgadas, saltadas, incompletos, fallidas };
}
