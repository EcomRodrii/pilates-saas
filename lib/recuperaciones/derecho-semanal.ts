// Cuántas recuperaciones le corresponden a una socia por una semana cerrada.
//
// ⚠️ La pregunta NO es «¿cuántas clases canceló?». Cancelar a tiempo YA le
// libera el hueco de esa semana —`reservar_plaza` no cuenta las canceladas— así
// que si volvió a reservar, no ha perdido nada y no le corresponde ninguna.
// Darle una igualmente sería regalarle una clase por cada cancelación.
//
// Lo que se compensa es el hueco que se quedó SIN USAR habiendo cancelado a
// tiempo: eso es exactamente «cancelé el martes y ya no me cupo otra».
//
// Sin imports de la app: la lógica que decide quién gana qué se prueba sola (solo la constante del prefijo de clase fija).
import { esReservaPlazaFija } from '../reservas/plaza-fija-id.ts';

export function derechoDeRecuperaciones(
  limiteSemanal: number,
  usadas: number,
  canceladasATiempo: number,
): number {
  if (limiteSemanal <= 0) return 0;
  const huecosSinUsar = Math.max(0, limiteSemanal - usadas);
  // Nunca más recuperaciones que cancelaciones: si tenía 3 de límite, usó 1 y
  // canceló 1, se quedó con 1 hueco libre por decisión propia y otro por la
  // cancelación. Solo se compensa el segundo.
  return Math.min(huecosSinUsar, Math.max(0, canceladasATiempo));
}

/**
 * Los estados que USAN una clase de la semana, los mismos que cuenta el tope de `reservar_plaza`
 * (`calcular_excede_limite_semanal`): quien reserva y no viene también la ha usado. Dueño único en TS: el barrido de
 * recuperaciones y «Esta semana» de la cuota en la app (lib/student/semana-cuota.ts).
 */
export const ESTADOS_QUE_USAN_LA_SEMANA = ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO'] as const;

/**
 * ¿Esta reserva le gasta una clase de su cuota? Las de los estados de arriba, y la que canceló fuera de plazo con una
 * tarifa que lo cuenta (`reservas.gasta_clase_cuota`). El gemelo en SQL está en la migración 20261216230000.
 */
export function usaLaClase(estado: unknown, gastaClaseCuota: unknown): boolean {
  return (ESTADOS_QUE_USAN_LA_SEMANA as readonly unknown[]).includes(estado)
    || (estado === 'CANCELADA' && gastaClaseCuota === true);
}

/**
 * Las filas que gastan clase, con UNA por sesión cuando hay cancelaciones tardías de por medio: si volvió a apuntarse
 * manda la reserva viva, y dos tardías de la misma clase son una. `sesionId` ausente = no se deduplica.
 */
export function lasQueUsanClase<T>(
  filas: readonly T[],
  de: (f: T) => { estado: unknown; gasta: unknown; sesionId: unknown },
): T[] {
  const vivas = new Set(filas.filter((f) => (ESTADOS_QUE_USAN_LA_SEMANA as readonly unknown[]).includes(de(f).estado)).map((f) => de(f).sesionId));
  const tardias = new Set<unknown>();
  return filas.filter((f) => {
    const { estado, gasta, sesionId } = de(f);
    if (!usaLaClase(estado, gasta)) return false;
    if (estado !== 'CANCELADA' || sesionId == null) return true;
    if (vivas.has(sesionId) || tardias.has(sesionId)) return false;
    tardias.add(sesionId);
    return true;
  });
}

/** El mismo criterio como filtro `or` de PostgREST, para leer esas reservas. */
export const FILTRO_USA_LA_CLASE =
  `estado.in.(${ESTADOS_QUE_USAN_LA_SEMANA.join(',')}),and(estado.eq.CANCELADA,gasta_clase_cuota.is.true)`;

/** Lo que el barrido necesita de cada reserva suya de la semana (las columnas de `reservas`). */
export interface ReservaDeLaSemana {
  id: unknown;
  sesion_id: unknown;
  estado: unknown;
  creado_en?: unknown;
  bono_consumo_rastreado?: unknown;
  bono_decidido_en?: unknown;
  cancelada_motivo?: unknown;
  bono_devuelto_en?: unknown;
  bono_suscripcion_id?: unknown;
}

/**
 * ¿Llegó a ocupar plaza? Solo así una cancelación le quita una clase.
 *
 * Salir de la lista de espera, una oferta que rechazó o que caducó, o una reserva
 * que el estudio no aprobó también acaban en CANCELADA (y el trigger les pone
 * `cancelada_tardia`), pero ahí nunca tuvo plaza: no hay clase perdida.
 *
 * Sin migración, con el rastro que ya deja la base de datos: TODA confirmación de
 * una reserva rastreada (`bono_consumo_rastreado`, las de `reservar_plaza`) decide
 * su cobro y lo marca en `bono_decidido_en` —también cuando no cobra nada porque
 * la paga la cuota—, al reservar con plaza, al subir de la lista, al aceptar una
 * oferta o al aprobarla (`consumir_bono_interno`, `consumir_sesion_bono_reserva`).
 * Una rastreada sin esa marca no llegó a confirmarse.
 * Las que no se pueden saber, se tratan como antes (sí tuvo plaza): las de su
 * clase fija (`res-pf-`, nacen CONFIRMADAS) y las no rastreadas (legadas o de
 * caminos que no cobran).
 */
export function llegoAOcuparPlaza(r: ReservaDeLaSemana): boolean {
  if (esReservaPlazaFija(String(r.id))) return true;
  if (r.bono_consumo_rastreado !== true) return true;
  return r.bono_decidido_en != null;
}

/**
 * De sus cancelaciones a tiempo, las que pueden compensarse:
 * - solo las de una reserva que llegó a ocupar plaza (`llegoAOcuparPlaza`);
 * - NO la de una clase a la que ha vuelto a apuntarse (otra reserva suya activa en
 *   la MISMA sesión): ahí no perdió nada, va a esa clase. Sin esto, «no voy» y luego
 *   reservarla otra vez desde la ficha contaba como una cancelación sin recuperar,
 *   y si su cuota le deja más clases a la semana de las que usa
 *   (`derechoDeRecuperaciones` no puede distinguir un hueco que dejó ella de uno que
 *   le quitó la cancelación), se le daba una recuperación por una clase a la que fue;
 * - UNA por clase (la primera por `creado_en`): cancelar, volver a reservar y
 *   cancelar otra vez la MISMA clase es una sola clase perdida, no dos.
 */
export function canceladasCompensables<T extends ReservaDeLaSemana>(canceladas: T[], suyas: T[]): T[] {
  const vuelveA = new Set(suyas
    .filter((r) => r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA' || r.estado === 'NO_ASISTIO')
    .map((r) => String(r.sesion_id)));
  const vistas = new Set<string>();
  return [...canceladas]
    .sort((a, b) => String(a.creado_en ?? '').localeCompare(String(b.creado_en ?? '')))
    .filter((r) => {
      const sesion = String(r.sesion_id);
      if (!llegoAOcuparPlaza(r) || vuelveA.has(sesion) || vistas.has(sesion)) return false;
      vistas.add(sesion);
      return true;
    });
}

/**
 * Las reservas que la socia perdió porque el CENTRO cerró ese día (festivo, puente, reforma), de las de la semana.
 *
 * ⚠️ SOLO con CAUSA POSITIVA: la reserva lleva `cancelada_motivo = 'cierre_centro'` (la pone solo
 * `cancelar_reservas_de_sesion` al cerrar el centro, migración 20261221220000, en el mismo UPDATE que cancela la plaza
 * CONFIRMADA; ningún trigger la deduce, porque entre «clase marcada» y esa llamada la alumna puede cancelar por su cuenta) y su clase está entre las cerradas. Una reserva CANCELADA sin motivo en una clase cerrada es AMBIGUA: igual
 * puede haberla soltado ella antes (tardía, con o sin cuota gastada) y NO se concede. Antes de aplicar la migración
 * ninguna lleva la marca, así que no se concede nada.
 *
 * Y no se concede lo que el cierre ya entregó: `yaEntregadas` son las reservas con un movimiento del ledger de
 * derechos que lo prueba (`DEVOLUCION_BONO`, o `RESTITUCION_RECUPERACION` cuando la reserva se había pagado con una
 * recuperación y `liberar_derecho` la devolvió). `bono_devuelto_en` lo confirma para el bono.
 *
 * Quien las cuenta es el mismo barrido y la misma `derechoDeRecuperaciones`: el hueco que ese día dejó libre le
 * sirve esa misma semana, y solo se compensa el que se quedó SIN USAR. Nunca se regala una clase por cada festivo.
 */
export function canceladasPorCierre<T extends ReservaDeLaSemana>(
  suyas: readonly T[],
  sesionesCerradas: ReadonlySet<string>,
  cubre: (sesionId: string) => boolean,
  yaEntregadas: ReadonlySet<string> = new Set(),
): T[] {
  return suyas.filter((r) => r.estado === 'CANCELADA'
    && r.cancelada_motivo === 'cierre_centro'
    && sesionesCerradas.has(String(r.sesion_id))
    && cubre(String(r.sesion_id))
    && r.bono_devuelto_en == null
    // La pagó un bono: su compensación es la devolución de la sesión, y si el estudio no devuelve, es su política.
    && r.bono_suscripcion_id == null
    && !yaEntregadas.has(String(r.id)));
}
