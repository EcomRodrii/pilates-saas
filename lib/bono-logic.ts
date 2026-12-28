// ─────────────────────────────────────────────────────────────────────────────
// Lógica pura del consumo de bono (sesiones de un plan BONO/PUNTUAL).
//
// Sin React ni Supabase: deterministas y testeables (ver bono-logic.test.ts).
// El god-context las usa como única fuente de verdad para descontar/devolver
// sesiones al reservar/cancelar y para detectar el bono agotado.
// ─────────────────────────────────────────────────────────────────────────────

import type { Suscripcion, PlanTarifa, TipoPlan } from '@/lib/types';
import { bolsaDe, esRechazoDeBonoCombinado, porQueNoPaga } from './bolsas.ts';
import { hoyEnEstudio } from './utils.ts';

// ── ¿Este plan cubre ESTA clase? ─────────────────────────────────────────────
//
// Un plan sin tipos de clase asignados cubre TODO — es como se han comportado
// siempre y es lo que sigue pasando por defecto. Con tipos asignados, solo esos:
// permite el "Bono 10 Reformer" que no sirve para Mat.
//
// Sin `tipoClaseId` (p. ej. al preguntar "¿tiene bono?" sin una clase concreta
// delante) se responde por el plan, no por la clase: no se puede descartar una
// cobertura que aún no sabemos si aplica.
//
// Misma semántica que `plazas_fijas.tipo_clase_id` (0083), donde null = cualquiera.
// Su gemela en SQL es `plan_cubre_tipo_clase` (migr 20260905143242), que la
// usa `reservar_plaza` para el límite semanal por actividad. Si cambia una,
// cambia la otra: la regla es la misma en los dos lados.
export function planCubreTipoClase(plan: Pick<PlanTarifa, 'tiposClaseIds'>, tipoClaseId?: string | null): boolean {
  const tipos = plan.tiposClaseIds;
  if (!tipos || tipos.length === 0) return true;
  if (!tipoClaseId) return true;
  return tipos.includes(tipoClaseId);
}

// ¿Le sirve de algo a la socia una recuperación de esta clase con este plan?
// Solo si el plan le limita las clases por semana y cubre esa clase:
// `reservar_plaza` únicamente gasta una recuperación al toparse con el límite.
// Sin límite puede volver a reservar sin tope, y una recuperación le ocuparía el
// tope de vivas del estudio (4 de serie) con algo que nunca va a poder usar.
//
// Mismo criterio en los dos sitios que reparten recuperaciones sin que nadie las
// pida: el barrido de fin de semana (lib/recuperaciones/otorgar-semanales.ts) y
// la cancelación de una clase de plaza fija (supabase-data-admin).
// ⚠️ Mira el techo TOTAL (`limiteSemanal`), no `limitePorTipo`: es lo que ya
// hacía el barrido. Una cuota con solo sublímites por actividad no reparte
// recuperaciones automáticas por ningún camino.
export function planLimitaSemanaDeClase(plan: PlanTarifa, tipoClaseId?: string | null): boolean {
  return (plan.limiteSemanal ?? 0) > 0 && planCubreTipoClase(plan, tipoClaseId);
}

// ¿Puede ESTE bono pagar esa clase? Sin bolsas, la regla de siempre: la cobertura de la tarifa y que no haya caducado HOY.
// Con bolsas (bono combinado), que le quede de esa actividad y que siga vivo el día de LA CLASE. Espejo de
// `bono_paga_clase` (migr 20261228120000), que es quien manda.
function bonoPagaClase(
  s: Suscripcion, plan: PlanTarifa, hoyISO: string, tipoClaseId: string | null | undefined, diaClaseISO: string | null | undefined,
): boolean {
  if (s.bolsas) return porQueNoPaga({ bolsas: s.bolsas, fechaFin: s.fechaFin }, { tipoClaseId, hoyISO, diaClaseISO }) === null;
  return planCubreTipoClase(plan, tipoClaseId) && (!s.fechaFin || s.fechaFin >= hoyISO);
}

/** Acotado a unas actividades: se gasta antes que el que vale para todo. Un bono combinado siempre lo está. */
export const esBonoAcotado = (s: Pick<Suscripcion, 'bolsas'>, plan: Pick<PlanTarifa, 'tiposClaseIds'> | undefined): boolean =>
  !!s.bolsas || (plan?.tiposClaseIds?.length ?? 0) > 0;

// Encuentra la suscripción activa de bono/puntual de la socia sobre la que se
// descuenta o devuelve una sesión. Devuelve null si no aplica (sin suscripción
// activa, plan no de sesiones, o saldo no gestionado por sesiones).
export function bonoConsumible(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  hoyISO: string = hoyEnEstudio(),
  // Tipo de clase que se está reservando. Sin él se mantiene el comportamiento
  // de siempre; con él, un bono que no cubra esa clase no es candidato — si no,
  // con un "Bono Reformer" y un "Bono Mat" a la vez se descontaría del que
  // caduque antes, aunque no fuera el que cubre la clase.
  tipoClaseId?: string | null,
  // El día de la clase. Solo lo mira un bono combinado: la clase tiene que caer dentro de su caducidad.
  diaClaseISO?: string | null,
): { suscripcion: Suscripcion; plan: PlanTarifa; sesionesRestantes: number } | null {
  return elegirBono(socioId, suscripciones, planesTarifa, hoyISO, tipoClaseId,
    // Para CONSUMIR hace falta que quede algo que descontar.
    (restantes) => restantes > 0, diaClaseISO);
}

// I-5: el espejo de `bonoConsumible` para DEVOLVER. Parece el mismo problema y
// no lo es: para consumir hace falta saldo > 0, pero para devolver hace falta
// HUECO — y el bono al que hay que devolverle la sesión es justo el que se quedó
// a 0 al gastarla.
//
// Usar `bonoConsumible` para las dos cosas tenía una consecuencia fea: cancelar
// la clase que gastó la ÚLTIMA sesión no devolvía nada (el bono a 0 ya no era
// "consumible"), y el llamador marcaba `bonoDevuelto = true` igualmente, así que
// el email le decía a la socia que le habíamos devuelto la sesión. Y es el peor
// momento posible: al llegar a 0 se le crea además el recibo de renovación, o
// sea que se quedaba con 0 sesiones, nada devuelto y una factura pendiente.
export function bonoDevolvible(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  hoyISO: string = hoyEnEstudio(),
  tipoClaseId?: string | null,
): { suscripcion: Suscripcion; plan: PlanTarifa; sesionesRestantes: number } | null {
  return elegirBono(socioId, suscripciones, planesTarifa, hoyISO, tipoClaseId,
    // Para DEVOLVER hace falta sitio por debajo del total del plan. Un plan sin
    // `sesiones` (saldo no acotado) siempre admite la devolución.
    // Un bono combinado no entra: sin saber de qué bolsa salió, devolverle una sesión sería inventársela.
    (restantes, plan, s) => !s.bolsas && restantes < (plan.sesiones ?? Number.POSITIVE_INFINITY));
}

// El cuerpo común. Lo único que cambia entre consumir y devolver es qué hace
// apto a un bono; el resto —vigencia, cobertura por tipo de clase y el orden
// determinista— tiene que ser IDÉNTICO, o se devolvería a un bono distinto del
// que se descontó.
function elegirBono(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  hoyISO: string,
  tipoClaseId: string | null | undefined,
  esApto: (sesionesRestantes: number, plan: PlanTarifa, s: Suscripcion) => boolean,
  diaClaseISO?: string | null,
): { suscripcion: Suscripcion; plan: PlanTarifa; sesionesRestantes: number } | null {
  // ⚠️ LA MENSUAL GANA. `lib/reservar/cobertura.ts:112` lo dice desde que existe
  // («si la cubre, no se le descuenta ninguna sesión de bono, y decirle "te
  // quedan 3" cuando no se le va a restar nada sería mentira») y lo cumplía
  // ELLA sola: aquí no estaba. La pantalla anunciaba «Incluida en tu cuota» y
  // el servidor descontaba una sesión del bono igualmente, sin error, sin
  // recibo y sin nada que se lo contara a nadie.
  //
  // Es la misma familia que #1690 («elegir el mismo bono que va a gastar el
  // servidor»), cerrada para bono-vs-bono y no para mensual-vs-bono. Y deja de
  // ser el caso raro con la cuota combinada (migr 20260907030553): tener una
  // MENSUAL con techo por actividad y un bono suelto para el resto es
  // exactamente lo que esa funcionalidad viene a vender.
  //
  // El segundo daño era peor y no se veía: `reservar_plaza` consume una
  // RECUPERACIÓN al topar el límite semanal de la mensual, y
  // `crearReservaPublica` llama a `consumirBonoServidor` justo después sin
  // mirar nada (supabase-data-admin.ts). La misma clase se pagaba dos veces,
  // con recuperación Y con sesión de bono.
  //
  // Va en el cuerpo COMÚN a propósito, no en `bonoConsumible`: si la mensual
  // cubre y no se descuenta al reservar, tampoco puede devolverse nada al
  // cancelar, o la cancelación REGALA una sesión que nunca se gastó.
  const cubiertaPorMensual = suscripciones.some(s => {
    if (s.socioId !== socioId || s.estado !== 'ACTIVA') return false;
    const plan = planesTarifa.find(p => p.id === s.planId);
    if (!plan || plan.tipo !== 'MENSUAL') return false;
    // Una cuota que aún no ha empezado no paga nada: sin esto el bono no se descontaba y la clase salía gratis.
    if (s.derechosDesde && s.derechosDesde > hoyISO) return false;
    // Misma vigencia y misma cobertura que usa `coberturaDeClase` para decidir
    // que la clase entra en la cuota. Si divergen, vuelve la mentira.
    if (s.fechaFin && s.fechaFin < hoyISO) return false;
    // ⚠️ Sin saber DE QUÉ CLASE hablamos no se afirma que la cuota la cubra.
    // `planCubreTipoClase` responde `true` ante un `tipoClaseId` nulo, y eso
    // es lo correcto para una pregunta de DERECHO («¿puede reservar algo?»:
    // permisivo ante la duda) y exactamente lo contrario para una decisión de
    // CONSUMO, donde significaría regalar la clase. Y el nulo llega de verdad:
    // `devolverSesionBono` acepta `sesionId` opcional, y tanto el panel como
    // el servidor resuelven el tipo con un `.find()`/`?.tipo_clase_id ?? null`
    // que devuelve null si la sesión no está en la ventana cargada.
    if (tipoClaseId == null) return false;
    return planCubreTipoClase(plan, tipoClaseId);
  });
  if (cubiertaPorMensual) return null;

  const candidatas = suscripciones.filter(s => {
    if (s.socioId !== socioId || s.estado !== 'ACTIVA' || s.sesionesRestantes === null) return false;
    const plan = planesTarifa.find(p => p.id === s.planId);
    if (!plan || (plan.tipo !== 'BONO' && plan.tipo !== 'PUNTUAL')) return false;
    // ⚠️ Para CONSUMIR, un bono AGOTADO no es candidato. Parece obvio y no lo
    // era: el filtro solo miraba `!== null`, así que un bono a 0 seguía
    // compitiendo — y con el desempate por id podía GANAR siempre. Visto en
    // producción: una socia con cuatro bonos (uno a 0 y tres a 4) reservaba y no
    // se descontaba de ningún sitio, porque el elegido ya no tenía nada que
    // descontar. Doce sesiones pagadas que no se iban a gastar nunca, sin un
    // solo error por ningún lado.
    // Para DEVOLVER la aptitud es la CONTRARIA (hace falta hueco, no saldo), y
    // usar la de consumir para las dos cosas era el bug I-5.
    if (!esApto(s.sesionesRestantes, plan, s)) return false;
    // Cubre la clase y está vigente: mismo criterio que tieneEntitlementActivo. Un bono ACTIVA pero
    // CADUCADO (fechaFin < hoy) NO se consume ni se devuelve — antes se descontaba
    // igual cuando la política del estudio no exigía plan (se saltaba esa puerta).
    return bonoPagaClase(s, plan, hoyISO, tipoClaseId, diaClaseISO);
  });
  if (candidatas.length === 0) return null;
  // Con varias activas, elección DETERMINISTA (antes cogía la primera que devolvía
  // la BD). Primero la ESPECÍFICA —el bono acotado a tipos de clase se gasta antes
  // que el de «todas las clases», que es el comodín—, después la que caduca antes
  // (consumir la más urgente; las sin caducidad al final), y por último el id para
  // estabilidad. Mismo orden que `elegir_bono_consumible` en SQL (migr 20261002134242):
  // si cambia uno, cambia el otro, o el panel anunciaría un bono y el servidor
  // descontaría otro.
  const planDe = (s: Suscripcion) => planesTarifa.find(p => p.id === s.planId);
  const especificidad = (s: Suscripcion) => (esBonoAcotado(s, planDe(s)) ? 0 : 1);
  candidatas.sort((a, b) => {
    const ea = especificidad(a);
    const eb = especificidad(b);
    if (ea !== eb) return ea - eb;
    const fa = a.fechaFin ?? '9999-12-31';
    const fb = b.fechaFin ?? '9999-12-31';
    return fa !== fb ? (fa < fb ? -1 : 1) : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  const sus = candidatas[0];
  const plan = planesTarifa.find(p => p.id === sus.planId)!;
  // Con bolsas, lo que le queda PARA ESTA CLASE: el total incluye sesiones de otras actividades.
  return { suscripcion: sus, plan, sesionesRestantes: sus.bolsas ? bolsaDe(sus.bolsas, tipoClaseId)!.restantes : sus.sesionesRestantes! };
}

// Nuevo saldo tras consumir una sesión (nunca baja de 0) y si el bono queda
// agotado (lo que dispara el recibo de renovación en el contexto).
export function calcularConsumoBono(sesionesRestantes: number): { nuevasRestantes: number; agotado: boolean } {
  const nuevasRestantes = Math.max(0, sesionesRestantes - 1);
  return { nuevasRestantes, agotado: nuevasRestantes === 0 };
}

// `calcularDevolucionBono` vivía aquí y se ha BORRADO (I-10): calculaba
// `min(tope, restantes + 1)` en JS a partir de un saldo leído antes, que es
// justo el read-modify-write que perdía devoluciones cuando dos cancelaciones
// coincidían. El tope lo aplica ahora la RPC `devolver_sesion_bono` dentro de su
// propio WHERE. Dejar viva la versión no atómica era invitar a volver al bug.

// C-4: ¿la socia tiene derecho a reservar? Cierto si tiene una suscripción
// ACTIVA que sea o bien un plan MENSUAL vigente (sin fecha fin, o fin >= hoy),
// o bien un BONO/PUNTUAL con al menos una sesión restante Y no caducado (F2 B2.1:
// respeta fecha_fin también en bonos; fecha_fin null = sin caducidad). Una
// suscripción PAUSADA (congelada) nunca da derecho. hoyISO = 'YYYY-MM-DD'.
export function tieneEntitlementActivo(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  hoyISO: string,
  // Con una clase concreta delante, un plan que no la cubra no vale (un bono de
  // Reformer no da derecho a reservar Mat). Sin ella se responde por el plan.
  tipoClaseId?: string | null,
  // El día de la clase: solo lo mira un bono combinado (ver `bonoConsumible`).
  diaClaseISO?: string | null,
): boolean {
  return suscripciones.some(sus => {
    if (sus.socioId !== socioId || sus.estado !== 'ACTIVA') return false;
    if (sus.derechosDesde && sus.derechosDesde > hoyISO) return false;
    const plan = planesTarifa.find(p => p.id === sus.planId);
    if (!plan) return false;
    const vigente = !sus.fechaFin || sus.fechaFin >= hoyISO;
    // Sin una clase delante se responde por el bono entero: le queda algo y no ha caducado.
    if (sus.bolsas) {
      return tipoClaseId || diaClaseISO ? bonoPagaClase(sus, plan, hoyISO, tipoClaseId, diaClaseISO) : vigente && (sus.sesionesRestantes ?? 0) > 0;
    }
    if (!planCubreTipoClase(plan, tipoClaseId)) return false;
    if (plan.tipo === 'MENSUAL') return vigente;
    return (plan.tipo === 'BONO' || plan.tipo === 'PUNTUAL') && (sus.sesionesRestantes ?? 0) > 0 && vigente;
  });
}

// ── Cuánto le queda EN TOTAL, no cuánto le queda al bono de turno ────────────
//
// Una socia puede tener varios bonos vivos a la vez, y no es un caso raro: es
// el diseño (ver el comentario de `asignarPlan` en studio-context — los bonos
// con saldo TIENEN que convivir, si no, acotar un bono a ciertos tipos de clase
// no serviría de nada). Comprar otro bono NO recarga el anterior: crea una fila
// nueva.
//
// El problema es que casi toda la UI preguntaba por UNA suscripción
// (`suscripciones.find(s => s.estado === 'ACTIVA')`) y enseñaba su saldo como
// si fuera el de la socia. Como la consulta no lleva `order by`, "la primera"
// la decide Postgres, así que el número ni siquiera era estable — y sobre todo
// NO SE MOVÍA al comprar: la fila nueva se añadía detrás y la pantalla seguía
// enseñando la vieja. Visto en producción el 2026-08-18: una socia con 6 bonos
// activos y 17 sesiones pagadas compró 4 más y el panel siguió diciendo lo
// mismo que antes. Nada se había perdido; simplemente no se sumaba en pantalla.
//
// `total` es el denominador honesto ("le quedan 17 de las 24 que ha pagado"),
// mismo criterio que ya usa `bonos-portal.ts` para el portal: un bono agotado
// pero vigente cuenta en los DOS lados de la fracción — pagó esas sesiones y ya
// las gastó, que es justo lo que la fracción cuenta. Sacarlo del denominador
// haría que el total comprado bajase solo al terminar un bono.
//
// Devuelve `null` cuando no tiene ningún bono que contar sesiones (solo
// mensual, o nada): ahí no hay saldo, y un 0 se leería como "se le acabó".
export function saldoSesionesBono(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  hoyISO: string = hoyEnEstudio(),
  // Con una clase concreta delante solo cuentan los bonos que la cubren: sumar
  // un bono de Reformer y otro de Mat en "te quedarán N" para una clase de Mat
  // sería el mismo tipo de mentira, en la otra dirección.
  tipoClaseId?: string | null,
): { restantes: number; total: number; bonos: number } | null {
  let restantes = 0;
  let total = 0;
  let bonos = 0;
  for (const s of suscripciones) {
    if (s.socioId !== socioId || s.estado !== 'ACTIVA' || s.sesionesRestantes === null) continue;
    const plan = planesTarifa.find(p => p.id === s.planId);
    if (!plan || (plan.tipo !== 'BONO' && plan.tipo !== 'PUNTUAL')) continue;
    const bolsa = s.bolsas && tipoClaseId ? bolsaDe(s.bolsas, tipoClaseId) : null;
    if (s.bolsas ? !!tipoClaseId && !bolsa : !planCubreTipoClase(plan, tipoClaseId)) continue;
    // Mismo criterio de vigencia que `bonoConsumible`/`tieneEntitlementActivo`:
    // un bono caducado no se puede gastar, así que no es saldo.
    if (s.fechaFin && s.fechaFin < hoyISO) continue;
    restantes += bolsa ? bolsa.restantes : s.sesionesRestantes;
    // Sin `sesiones` en el plan no hay total conocido; se usa lo que le queda
    // para no inventar un denominador menor que el numerador. Un bono combinado
    // cuenta lo que COMPRÓ: la tarifa puede haber cambiado después.
    total += bolsa ? bolsa.sesiones : s.bolsas ? s.bolsas.reduce((n, b) => n + b.sesiones, 0) : plan.sesiones ?? s.sesionesRestantes;
    bonos += 1;
  }
  return bonos > 0 ? { restantes, total, bonos } : null;
}

// ── F2 · Bonos con validez / límite / congelación (puras, testeables) ─────────

// Fecha de caducidad de un bono al comprarlo: fecha_inicio + validez_dias, en
// 'YYYY-MM-DD'. null si el plan no caduca (validezDias null). Acepta fechaInicio
// como fecha o timestamp ISO — usa el DÍA del estudio (Madrid), no el de UTC.
//
// P-9 (auditoría 21ª pasada): antes tomaba `.slice(0, 10)` del ISO tal cual
// (la parte de fecha en UTC). Sus 3 llamadores pasan `new Date().toISOString()`
// — un alta cobrada a la 01:30 de Madrid (23:30 UTC del día anterior) hacía
// arrancar la validez del bono un día antes de cuando la clienta lo compró.
// Mismo bug que ya documenta `hoyEnEstudio`.
export function calcularFechaFinBono(fechaInicioISO: string, validezDias: number | null): string | null {
  if (validezDias === null || validezDias <= 0) return null;
  const base = new Date(`${hoyEnEstudio(new Date(fechaInicioISO))}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + validezDias);
  return base.toISOString().slice(0, 10);
}

/**
 * ¿Lo que se compraría ahora caduca antes del día de esa clase? Entonces no se ofrece pagarlo para ella. La caducidad es
 * la misma que la de la entrega (`calcularFechaFinBono`) y el último día todavía vale. La cuota se renueva: no caduca.
 */
export function caducaAntesDeLaClase(
  plan: { tipo: string; validezDias?: number | null }, inicioClaseISO: string, ahora: Date = new Date(),
): boolean {
  if (plan.tipo === 'MENSUAL') return false;
  const fin = calcularFechaFinBono(ahora.toISOString(), plan.validezDias ?? null);
  return fin !== null && fin < hoyEnEstudio(new Date(inicioClaseISO));
}

// Hallazgo B (auditoría dunning 2026-08-10) — REACTIVAR una suscripción
// CANCELADA/EXPIRADA (botón "Reactivar" en la ficha de clienta), a diferencia
// de PAUSAR/DESCONGELAR (que solo cierra una ventana de congelación) o de
// aplicarRenovacionServidor (que TOPA UN CICLO YA VIGENTE: en BONO/PUNTUAL
// deja fecha_fin intacta a propósito). Aquí el ciclo anterior ya terminó del
// todo — reactivar con la fecha_fin vieja la dejaría caducada al instante —
// así que se recalcula igual que un alta nueva (mismo criterio que
// `assignPlan` en studio-context.tsx): BONO/PUNTUAL arranca hoy con las
// sesiones del plan a tope; MENSUAL con el próximo ciclo a un ciclo vista
// (un mes, o lo que diga `periodicidadMeses`).
export function calcularReactivacion(
  plan: Pick<PlanTarifa, 'tipo' | 'sesiones' | 'validezDias'> & Partial<Pick<PlanTarifa, 'periodicidadMeses'>>,
  ahoraISO: string,
): { fechaFin: string | null; sesionesRestantes: number | null } {
  // Reactivar es empezar un ciclo desde cero, así que es literalmente lo mismo
  // que un alta. Ver `cicloInicialDe`.
  return cicloInicialDe(plan, ahoraISO);
}

/**
 * El primer ciclo de un plan recién contratado: hasta cuándo vale y con
 * cuántas sesiones nace.
 *
 * ⚠️ EXISTE PORQUE LOS TRES CAMINOS DE ALTA LO HACÍAN MAL. Los tres llamaban a
 * `calcularFechaFinBono(ahora, plan.validezDias)` **sin mirar el tipo**, y
 * `formularioAPlan` fuerza `validezDias: null` en todo MENSUAL (un mensual se
 * renueva, no caduca por días). Resultado: `fecha_fin` a NULL, que aguas abajo
 * significa «no caduca nunca»:
 *
 *   · `tieneEntitlementActivo` lo da por vigente para siempre;
 *   · el cron de renovaciones filtra `fecha_fin is not null`, así que NUNCA
 *     genera el recibo del mes 2;
 *   · el efecto de planes caducados del panel corta en `!sus.fechaFin`.
 *
 * O sea: se cobraba UN mes y la socia seguía reservando gratis, sin error, sin
 * recibo pendiente y sin nada raro que mirar. Encontrado en producción el
 * 2026-09-05 con 4 de 14 suscripciones mensuales activas así — 172 €/mes que
 * no se iban a volver a cobrar nunca.
 *
 * La lógica correcta ya vivía aquí, en `calcularReactivacion`, cuyo comentario
 * decía «mismo criterio que `assignPlan`» — y no lo era. Ahora sí: los cinco
 * caminos (alta de socia, asignar plan, compra web, reactivar y la venta del
 * TPV) pasan por esta función.
 *
 * ⚠️ «Y no pueden volver a separarse» decía aquí, y el TPV se había quedado
 * fuera: hasta el 14-sep una cuota vendida en el mostrador nacía sin fecha de
 * fin (lib/pos/suscripcion-de-linea.ts). Ahora lo vigila una guardia que falla
 * si alguien fuera de este fichero llama a `calcularFechaFinBono`.
 */
export function cicloInicialDe(
  plan: Pick<PlanTarifa, 'tipo' | 'sesiones' | 'validezDias'> & Partial<Pick<PlanTarifa, 'periodicidadMeses'>>,
  ahoraISO: string,
): { fechaFin: string | null; sesionesRestantes: number | null } {
  if (plan.tipo === 'MENSUAL') {
    // P-9 (auditoría 21ª pasada): mismo bug que ya arregla
    // `calcularFechaFinBono` — el día del estudio, no el de UTC.
    const nuevaFin = new Date(`${hoyEnEstudio(new Date(ahoraISO))}T00:00:00Z`);
    nuevaFin.setUTCMonth(nuevaFin.getUTCMonth() + mesesDeCiclo(plan));
    return { fechaFin: nuevaFin.toISOString().slice(0, 10), sesionesRestantes: null };
  }
  return { fechaFin: calcularFechaFinBono(ahoraISO, plan.validezDias ?? null), sesionesRestantes: plan.sesiones };
}

/**
 * Cada cuántos meses dura un ciclo de esta cuota.
 *
 * Una cuota podía ser solo mensual: los tres sitios que extienden una
 * suscripción sumaban `+ 1` a pelo. Un estudio que cobra por trimestres —muy
 * común de septiembre a junio— no podía reproducir su lista de precios.
 *
 * `?? 1` no es un detalle: es lo que hace que las 24 tarifas que ya existen se
 * comporten exactamente igual que antes, y que un plan leído de un backup
 * anterior a la columna no extienda una suscripción cero meses.
 *
 * Se acota a lo que el CHECK de la BD permite. Un valor imposible (una fila
 * tocada a mano, un import antiguo) cae a 1 en vez de dar una fecha absurda:
 * cobrar de más por un dato corrupto es peor que cobrar de menos.
 */
export function mesesDeCiclo(plan: Partial<Pick<PlanTarifa, 'periodicidadMeses'>>): number {
  const m = plan.periodicidadMeses;
  return m === 3 || m === 6 || m === 12 ? m : 1;
}

/**
 * Lo que una cuota ingresa al MES: `precio` es lo que se cobra por ciclo, y el
 * ciclo dura `mesesDeCiclo`. Una trimestral de 240 € son 80 € al mes, no 240.
 *
 * Quien valore una cuota por mes o por clase (el margen de Informes, el valor
 * mensual de una socia y el precio medio de la sesión de Rendimiento)
 * parte de aquí, nunca de `precio` a pelo: con `precio` a pelo una trimestral
 * contaba ×3 y una anual ×12. Solo para `tipo: 'MENSUAL'`: en BONO y PUNTUAL la
 * periodicidad no significa nada.
 */
export function precioMensualDeCuota(plan: Pick<PlanTarifa, 'precio'> & Partial<Pick<PlanTarifa, 'periodicidadMeses'>>): number {
  return plan.precio / mesesDeCiclo(plan);
}

/**
 * Cómo se llama ese periodo: «mes», «trimestre», «semestre», «año».
 *
 * UNA función y no tres («/mes», «al mes», «cada mes»): las tres formas que
 * hacen falta en pantalla se construyen anteponiendo la preposición
 * (`/${nombrePeriodo(p)}`, `al ${…}`, `cada ${…}`), y las cuatro palabras
 * funcionan con las tres. Tres tablas paralelas es como divergen las cosas.
 */
// ⚠️ Bug real encontrado en auditoría (confirmado en producción, previo a
// PAY-11 — nace con el fichero, commit `ba858aea7`/#271): la extensión de
// una renovación MENSUAL ancla a `sus.fecha_fin` cuando existe, NUNCA a
// "ahora". Anclar a "ahora" (lo que hacía esta función mal usada) significa
// que cada retraso del dunning (+1/+3/+7 días, ver lib/billing/dunning.ts)
// regala esos días Y DESPLAZA EL CICLO SIGUIENTE PARA SIEMPRE — el aniversario
// de la socia deriva sin volver nunca atrás. Confirmado en real: los 4
// recibos MENSUAL cobrados hoy en producción se cobraron tarde (media 13,25
// días), y uno se extendió 41 días por un ciclo que debía valer ~30.
//
// `proximoFinDesdeVencimiento` es el cálculo correcto para una renovación:
// vencimiento + N meses, con el mismo desbordamiento ya aceptado y probado
// que usa `cicloInicialDe` (la socia gana un día o dos en fin de mes corto,
// nunca pierde — nunca se cambia ESE comportamiento, solo el ANCLA).
export function proximoFinDesdeVencimiento(
  fechaFinActualISO: string,
  plan: Partial<Pick<PlanTarifa, 'periodicidadMeses'>>,
): string {
  const fin = new Date(`${fechaFinActualISO.slice(0, 10)}T00:00:00Z`);
  fin.setUTCMonth(fin.getUTCMonth() + mesesDeCiclo(plan));
  return fin.toISOString().slice(0, 10);
}

// Fallback SOLO para cuando de verdad no hay `fecha_fin` previo que anclar
// (no debería pasar en un MENSUAL activo, ver el guard de `cicloInicialDe`
// más arriba: "sin ella no se cobra nunca más"). Compartida entre
// `renovacion-server.ts` (cobro automático) y `studio-context.tsx` (marcar
// cobrado a mano) — antes cada uno tenía su propia copia, y este fichero ya
// avisa varias veces de qué pasa cuando dos «espejos» divergen en silencio.
export function proximoFinNatural(plan: Partial<Pick<PlanTarifa, 'periodicidadMeses'>>): string {
  // UTC explícito, no local: los métodos locales (`setMonth`) asumen que el
  // proceso corre en UTC, una asunción sin guardia en un fichero que en todo
  // lo demás es cuidadoso con esto (hallazgo de auditoría, 2026-09-29).
  const nuevaFin = new Date();
  nuevaFin.setUTCMonth(nuevaFin.getUTCMonth() + mesesDeCiclo(plan));
  return nuevaFin.toISOString().slice(0, 10);
}

export function nombrePeriodo(plan: Partial<Pick<PlanTarifa, 'periodicidadMeses'>>): string {
  switch (mesesDeCiclo(plan)) {
    case 3: return 'trimestre';
    case 6: return 'semestre';
    case 12: return 'año';
    default: return 'mes';
  }
}

// ── Alineación del cobro mensual al día 1 (`studios.cobro_dia_1_activo`) ────
//
// Petición real de un estudio (2026-09-29): mueve plazas de plaza fija cada
// mes y quiere que el cobro caiga siempre el día 1, no en el aniversario de
// cada socia. Diseño elegido: NO tocar el alta (`cicloInicialDe` sigue
// anclada al día en que se apuntó) — se realinea SOLO en cada renovación,
// redondeando SIEMPRE hacia arriba (nunca antes de lo que ya pagó) al próximo
// día 1. Converge en como mucho un ciclo, sin prorratear nada y sin migrar
// ninguna suscripción existente: el mismo cron diario que ya recorre todas
// las suscripciones vencidas la realinea sola en su próxima renovación.
//
// Se guarda como el ÚLTIMO día del mes ANTERIOR al cobro, nunca el propio
// día 1: el cron de renovaciones dispara con `fecha_fin < hoy`
// (lib/inngest/renovaciones.ts), así que guardar literalmente "día 1"
// cobraría el día 2, no el 1.
//
// ⚠️ Una vez alineada, `fechaFinActualISO` es SIEMPRE "el día antes de un
// día 1" (28, 29, 30 o 31 según el mes). Sumarle meses con `setUTCMonth`
// directamente sobre ese día desborda en JS (31 ene + 1 mes = 3 mar, no
// 28/29 feb, ver el test de `cicloInicialDe` de arriba) y se saltaría un mes
// de cobro entero. Por eso SIEMPRE se avanza en aritmética de día 1 (nunca
// desborda): se neutraliza el día del mes ANTES de sumar meses, tanto si ya
// estaba alineada como si es la primera vez.
//
// ⚠️ Bug real encontrado en revisión (auditoría antes de mergear, no en
// producción): una primera alineación desde un aniversario de día 29/30 (p.
// ej. 30 de enero) desbordaba igual que `cicloInicialDe` sabe que puede pasar
// — pero como aquí el resultado se redondeaba DESPUÉS a día 1, ese
// desbordamiento de "unos días de propina" (el criterio ya aceptado en el
// resto del fichero) se amplificaba a un MES ENTERO gratis: `setUTCMonth`
// sobre el 30 de enero cae en el 2 de marzo (febrero no tiene día 30), y
// redondear ESE resultado a día 1 daba el 1 de abril en vez del 1 de marzo.
// La corrección: el número de meses a avanzar (incluido el `+1` de redondeo)
// se decide ANTES de tocar la fecha, y se aplica sobre el día 1 del mes de
// `fechaFinActualISO` — nunca sobre su día real.
export function proximoFinAlineadoDia1(
  fechaFinActualISO: string,
  plan: Partial<Pick<PlanTarifa, 'periodicidadMeses'>>,
): string {
  const finActual = new Date(`${fechaFinActualISO.slice(0, 10)}T00:00:00Z`);
  const diaSiguiente = new Date(finActual);
  diaSiguiente.setUTCDate(diaSiguiente.getUTCDate() + 1);

  // Ya alineada (`fechaFinActualISO` es el día antes de un día 1): el ciclo
  // avanza tantos meses como dure, sin redondear más — el punto de partida
  // (`diaSiguiente`) ya es un día 1. Sin alinear todavía: además de los
  // meses del ciclo, hace falta UN mes más para no adelantar el cobro —
  // salvo que el aniversario ya cayera en día 1 (ahí el ciclo natural
  // también cae en día 1 sin desbordar nunca, y no hace falta ese extra).
  const yaAlineada = diaSiguiente.getUTCDate() === 1;
  const mesesAAvanzar = mesesDeCiclo(plan) + (yaAlineada || finActual.getUTCDate() === 1 ? 0 : 1);

  const objetivo = yaAlineada ? new Date(diaSiguiente) : new Date(finActual);
  objetivo.setUTCDate(1);
  objetivo.setUTCMonth(objetivo.getUTCMonth() + mesesAAvanzar);

  const fin = new Date(objetivo);
  fin.setUTCDate(fin.getUTCDate() - 1);
  return fin.toISOString().slice(0, 10);
}


// Nueva fecha_fin tras una congelación: se empuja por los días congelados
// [desde, hasta] para que no consuman la validez. null si no había caducidad.
export function nuevaFechaFinTrasCongelar(fechaFin: string | null, desdeISO: string, hastaISO: string): string | null {
  if (!fechaFin) return null;
  const dias = Math.max(0, Math.round(
    (Date.parse(`${hastaISO.slice(0, 10)}T00:00:00Z`) - Date.parse(`${desdeISO.slice(0, 10)}T00:00:00Z`)) / 86_400_000,
  ));
  const fin = new Date(`${fechaFin.slice(0, 10)}T00:00:00Z`);
  fin.setUTCDate(fin.getUTCDate() + dias);
  return fin.toISOString().slice(0, 10);
}

/**
 * ¿Tiene sentido exigir plan para reservar? Solo si el estudio vende alguno.
 *
 * Desde la 0114 el ajuste «exigir plan o bono activo» viene ACTIVADO de fábrica,
 * que es lo correcto para un estudio en marcha. Pero un estudio recién creado lo
 * tiene activado y todavía no ha creado ni un plan: su primera clienta vería
 * «necesitas un plan o bono activo» y, al ir a contratarlo, nada que comprar.
 * Un callejón sin salida en el primer minuto de vida del negocio.
 *
 * Exigir algo que no se puede conseguir no protege nada: solo bloquea. Cuando la
 * dueña crea su primer plan, el gate empieza a aplicar solo.
 */
export function hayAlgoQueContratar(planes: { activo: boolean; esPrueba?: boolean; ventaCerrada?: boolean }[]): boolean {
  // La «clase de prueba» no cuenta: quien ya la usó no puede volver a
  // contratarla, así que un estudio cuya única tarifa activa es la prueba no
  // tiene nada que ofrecerle — exigirle plan la dejaría sin salida.
  // Un bono combinado con la venta cerrada sí cuenta: el catálogo público lo da sin `activo`, y el servidor, que lo lee de la
  // base, sigue exigiendo plan. Sin esto la app diría «reserva sin plan» y la reserva se rechazaría.
  return planes.some(p => (p.activo || p.ventaCerrada === true) && p.esPrueba !== true);
}

/**
 * ¿Se exige plan a ESTA reserva? La decisión entera, en un sitio: el ajuste
 * resuelto (estudio o tipo de clase) Y que haya algo que contratar.
 *
 * ⚠️ La mitad de esta regla se perdió por el camino. `crearReservaPublica` la
 * aplicaba en TypeScript, pero a la RPC `reservar_plaza` le pasaba el ajuste a
 * secas (`p_exigir_entitlement`), y desde RES-4 la RPC comprueba el derecho ella
 * misma dentro del candado. Resultado: un estudio recién creado —ajuste
 * activado de fábrica, las tarifas del asistente en borrador— rechazaba a su
 * primera alumna con «Necesitas un plan o bono activo» mientras el panel le
 * decía a la propietaria que cualquiera podía reservar. Quien decide ahora es
 * esta función, y el mismo valor va al chequeo en TS y a la RPC.
 */
export function exigePlanAlReservar(exigirPlan: boolean, planes: { activo: boolean; ventaCerrada?: boolean }[]): boolean {
  return exigirPlan && hayAlgoQueContratar(planes);
}

// Los dos motivos por los que el servidor rechaza una reserva y la salida es
// COMPRAR algo. Viven aquí, y no sueltos en el módulo de servidor, para que la
// pantalla que los recibe pueda reconocerlos sin copiar la frase a mano.
export const ERROR_SIN_PLAN = 'Necesitas un plan o bono activo para reservar';
export const ERROR_BONO_NO_CUBRE = 'Tu bono no incluye este tipo de clase';

const CUOTA_SIN_EMPEZAR = 'podrás reservar con ella a partir de ese día';

/** Quien ya compró una cuota que cubre la clase y aún no ha empezado: desde cuándo. `null` = no es su caso. */
export function avisoCuotaSinEmpezar(
  socioId: string, suscripciones: Suscripcion[], planesTarifa: PlanTarifa[], hoyISO: string, tipoClaseId?: string | null,
): string | null {
  const desde = suscripciones
    .filter((s) => {
      if (s.socioId !== socioId || s.estado !== 'ACTIVA' || !s.derechosDesde || s.derechosDesde <= hoyISO) return false;
      const plan = planesTarifa.find((p) => p.id === s.planId);
      return !!plan && planCubreTipoClase(plan, tipoClaseId);
    })
    .map((s) => s.derechosDesde as string)
    .sort()[0];
  return desde ? `Tu cuota empieza el ${desde.slice(8, 10)}/${desde.slice(5, 7)}/${desde.slice(0, 4)}: ${CUOTA_SIN_EMPEZAR}` : null;
}

/** El «no» de quien no tiene nada vigente que cubra la clase. Con otra cuota o bono que la cubra, no se llega aquí. */
export function mensajeSinPlan(...args: Parameters<typeof avisoCuotaSinEmpezar>): string {
  return avisoCuotaSinEmpezar(...args) ?? ERROR_SIN_PLAN;
}

/**
 * ¿Este fallo al reservar se arregla comprando algo?
 *
 * El portal ya tiene la tienda (`/compras`) y la pantalla de Bonos ya invita a
 * ir a ella cuando no hay bono. Lo que faltaba era el eslabón del medio: al
 * intentar reservar sin plan, la hoja mostraba «Necesitas un plan o bono activo
 * para reservar» como texto plano y ahí se acababa. La socia tenía que deducir
 * sola que existe una pestaña «Bonos» y que dentro hay un botón para comprar.
 *
 * El momento en que alguien quiere reservar y no puede es exactamente el
 * momento de ofrecerle la compra, no dos pantallas después.
 *
 * `includes` y no igualdad: la página pública añade una coletilla al mismo
 * mensaje, y si algún día se envuelve, el botón desaparece en vez de aparecer
 * donde no toca.
 */
export function seArreglaComprando(mensajeError: string): boolean {
  return mensajeError.includes(ERROR_SIN_PLAN) || mensajeError.includes(CUOTA_SIN_EMPEZAR) || mensajeError.includes(ERROR_BONO_NO_CUBRE) || esRechazoDeBonoCombinado(mensajeError);
}

/**
 * ¿Agotar este plan debe AVISAR de que se ha quedado a cero?
 *
 * Ojo con lo que esta función ya NO decide: hasta el 2026-09-05 se llamaba
 * `generaRenovacionAlAgotarse` y gobernaba dos cosas a la vez — el aviso y un
 * recibo de RENOVACIÓN en estado PENDIENTE. Ese recibo nacía con
 * `proximo_reintento`, así que entraba en el ciclo de dunning y la tarjeta
 * guardada de la socia se cobraba SOLA: un bono de 4 clases se comportaba como
 * una suscripción que nadie había contratado.
 *
 * Visto en producción el 2026-09-04: un «Bono 4 clases» se autocobró el 02-09
 * (`pi_3UB9Ya…`) al gastarse la cuarta sesión, y al agotarse otra vez generó
 * el siguiente recibo con su reintento ya programado. Es el MISMO defecto que
 * ya se había corregido para `PUNTUAL` el 2026-08-20 —«la clienta acababa
 * debiendo algo que nunca pidió»— pero `BONO` se dejó dentro entonces dando
 * por hecho que el recibo era solo un aviso. No lo era: era una deuda con
 * cobro automático.
 *
 * Un bono es una compra ÚNICA de N sesiones. Se acaba y se acabó; si la socia
 * quiere otro, lo compra (portal: «Renovar en un toque»,
 * `app/api/public/renovar-plan`, que sí es un acto explícito suyo) o se lo
 * cobra el estudio a mano desde /cobros. Nada lo renueva por su cuenta.
 *
 * Lo que SÍ se conserva es el aviso, que es información útil y no mueve dinero.
 * Por eso esta función sobrevive en vez de desaparecer: sin ella, quitar el
 * recibo se llevaría por delante la notificación, y quitar el guard entero
 * haría que una CLASE SUELTA anunciara «bono agotado» al usarse, que es
 * justo lo contrario de lo que se arregló en agosto.
 *
 * Vive aquí, en la lógica pura, porque hay DOS caminos gemelos que la aplican
 * —`consumirBonoServidor` (servidor) y `consumirSesionBono` (cliente)— y
 * repetir la condición en los dos es exactamente cómo se vuelven a separar.
 */
export function avisaBonoAgotado(plan: { tipo: TipoPlan }): boolean {
  return plan.tipo === 'BONO';
}

/**
 * Todas las cuotas que cubren la clase tienen la baja antes de ese día: su último día y el bono que la pagaría, si hay.
 * `null` = no es ese caso. Espejo de `cuota_de_baja_ese_dia`: la que manda es la base de datos.
 */
export function cuotaDeBajaParaEsaClase(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  hoyISO: string,
  diaClaseISO: string,
  tipoClaseId?: string | null,
): { ultimoDia: string; bono: ReturnType<typeof bonoConsumible> } | null {
  if (!tipoClaseId) return null;
  const esCuota = (s: Suscripcion) => planesTarifa.some(p => p.id === s.planId && p.tipo === 'MENSUAL');
  const cuotas = suscripciones.filter(s => s.socioId === socioId && s.estado === 'ACTIVA' && esCuota(s)
    && (!s.fechaFin || s.fechaFin >= hoyISO)
    && planesTarifa.some(p => p.id === s.planId && planCubreTipoClase(p, tipoClaseId)));
  if (cuotas.length === 0 || !cuotas.every(s => s.bajaAlVencer && s.fechaFin && s.fechaFin < diaClaseISO)) return null;
  return {
    ultimoDia: cuotas.map(s => s.fechaFin as string).sort().reverse()[0],
    bono: bonoConsumible(socioId, suscripciones.filter(s => !esCuota(s)), planesTarifa, hoyISO, tipoClaseId, diaClaseISO),
  };
}

/**
 * Su último día, cuando esa clase NO se puede dar sin cobro: la cuota acaba antes, la clase exige plan y no hay bono ni
 * recuperación. Es el caso que la base rechaza (`evaluar_reserva`): ahí no se ofrece «Cortesía» ni se deja apuntar.
 */
export function ultimoDiaSinCoberturaPorBaja(
  socioId: string,
  suscripciones: Suscripcion[],
  planesTarifa: PlanTarifa[],
  recuperaciones: { socioId: string; estado: string; caducaEl: string }[],
  hoyISO: string,
  diaClaseISO: string,
  tipoClaseId: string | null | undefined,
  exigePlan: boolean,
): string | null {
  const baja = cuotaDeBajaParaEsaClase(socioId, suscripciones, planesTarifa, hoyISO, diaClaseISO, tipoClaseId);
  if (!baja || baja.bono || !exigePlan) return null;
  if (recuperaciones.some(r => r.socioId === socioId && r.estado === 'DISPONIBLE' && r.caducaEl >= hoyISO)) return null;
  return baja.ultimoDia;
}
