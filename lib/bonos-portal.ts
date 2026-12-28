// Lo que la pantalla de Bonos dice con datos, fuera del JSX.
//
// El diseño enseña UN bono: «Bono 10 · Reformer», «8 de 10 sesiones
// disponibles», una barra al 80 %, cuándo caduca y lo que costó. Nada de eso
// está guardado tal cual: la suscripción trae `sesionesRestantes` y el plan trae
// `sesiones`, y el resto se deduce. Por eso vive aquí y con tests: una barra de
// progreso que miente sobre el saldo de un bono pagado es de las peores cosas
// que puede hacer esta pantalla.

import { clasesDeCuota, resumenReparto, type ClasesIncluidas, saldoDeBolsas, type SaldoDeBolsa } from './planes/reparto-texto.ts';
import { textoTopes } from './student/saldo-bono.ts';
import type { PlanTarifa, PlazaFija, Sala, Suscripcion, TipoClase } from './types.ts';
import { calcularEstadoSuscripcion, textoCaducidad } from './suscripcion-estado.ts';

export interface BonoActivo {
  suscripcionId: string;
  /** «Bono 10 · Reformer» — el tipo solo se añade si el bono está acotado a uno. */
  nombre: string;
  restantes: number | null;
  total: number | null;
  /** 0..1 para la barra. null cuando el plan no cuenta sesiones (mensual). */
  progreso: number | null;
  caducaEn: string | null;
  precio: number | null;
  esMensual: boolean;
  /**
   * «Caduca en 18 días» (bono) / «Próxima renovación en 6 días» (mensual) —
   * mismo cálculo (`lib/suscripcion-estado.ts`) que la ficha de la clienta en
   * el panel, para que socia y estudio nunca vean una cuenta de días distinta.
   * `null` cuando la suscripción no tiene `fecha_fin` (sin caducidad/mensual
   * aún no renovado por Stripe/mostrador).
   */
  textoCaducidad: string | null;
  /** ≤3 días o ≤2 sesiones — mismo umbral que ya resalta el badge del panel. */
  urgente: boolean;
  /** Solo aplica a bonos: `fecha_fin` ya pasada. Un mensual nunca "caduca", renueva. */
  caducado: boolean;
  /**
   * Las DEMÁS suscripciones ACTIVA del mismo socio, en cola detrás de la
   * elegida (no se cambia qué bono se consume primero — esto es solo para
   * avisar de que existen, algo que antes quedaba invisible: un bono nuevo
   * comprado mientras el anterior seguía sin agotar no se veía en ningún
   * sitio). Vacío en el caso normal de un único bono/plan activo.
   */
  otrosActivos: { nombre: string; restantes: number | null }[];
  /**
   * Sesiones que le quedan SUMANDO todos sus bonos activos, no solo el que
   * manda en el titular. `null` cuando ninguno cuenta sesiones (mensual).
   *
   * Existe porque el titular por sí solo no responde a la pregunta que hace la
   * socia. Con tres bonos de 4 leía «4 de 4 sesiones disponibles» y tenía que
   * sumar a mano lo de la cola para saber que en realidad le quedaban 12.
   */
  totalRestantes: number | null;
  /**
   * Sesiones que COMPRÓ en total, sumando los mismos bonos que `totalRestantes`.
   * Es el denominador honesto de la fracción que ve en Perfil y en Bonos:
   * «12/24» = le quedan 12 de las 24 que ha pagado y siguen vigentes.
   *
   * ⚠️ Antes la fracción era la del bono ELEGIDO (`restantes`/`total`), así que
   * una socia con 24 sesiones repartidas en 6 bonos leía «2/4» en su perfil.
   * Ese número no era falso —el bono en curso sí iba por 2 de 4— pero no
   * respondía a lo que había ido a mirar, y hacía parecer que había perdido
   * sesiones pagadas.
   */
  totalSesiones: number | null;
  /** 0..1 sobre el saldo TOTAL, para la barra del titular. */
  progresoTotal: number | null;
  /**
   * Todos sus bonos vigentes, ya ordenados por orden de consumo (el primero es
   * el del titular). Sustituye al párrafo de «tienes N más en cola», que
   * obligaba a leer una frase larga para saber algo que es una lista.
   */
  bonos: {
    nombre: string;
    restantes: number | null;
    total: number | null;
    caducaEn: string | null;
    textoCaducidad: string | null;
    /** Cuota: qué incluye, en una línea. */
    incluye?: string | null;
    /** Cuota acotada a ciertas clases: cuáles, con su nombre completo. Es el detalle que se despliega. */
    clasesIncluidas?: ClasesIncluidas[];
    /** Cuota con sesiones por actividad: la suscripción cuyo saldo por actividad hay que pedir al servidor. */
    repartoDe?: string;
    /** Bono combinado: lo que queda en la bolsa de cada actividad. Va en la propia compra, no hay que pedirlo. */
    porActividad?: SaldoDeBolsa[];
    /** Ya sin sesiones: se enseña apagado, no se esconde (lo pagó). */
    agotado: boolean;
  }[];
}

// Exportado: portal-bonos-view.tsx también lo usa para el estado PAUSADA de
// la plaza fija (Feature #2), que plazaFijaTexto de abajo excluye a propósito.
export const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** «30 de septiembre» — sin año si es el corriente, que es el 99 % de los casos. */
export function fechaLarga(iso: string, hoy = new Date()): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return '';
  const texto = `${d} de ${MESES[m - 1]}`;
  return a === hoy.getFullYear() ? texto : `${texto} de ${a}`;
}

/** ¿El nombre de la cuota ya dice la actividad? «Pilates Fuerza 4» y «Pilates Fuerza · Multinivel»: sí. */
function yaNombraLaActividad(plan: string, tipo: string): boolean {
  const palabras = (t: string) => ` ${t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  return palabras(plan).includes(palabras(tipo.split(' · ')[0]));
}

/**
 * El bono que la socia está usando. Si tiene varios activos —pasa: un mensual y
 * un bono de reformer— gana el que **caduca antes**, que es el que le urge
 * gastar. Con empate, el de menos sesiones restantes.
 *
 * ⚠️ Pero un bono AGOTADO nunca es el titular, aunque el desempate lo pusiera
 * primero. Pasó en producción: cuatro bonos, uno a 0 y tres a 4, y la pantalla
 * anunciaba «0 de 4 sesiones disponibles» a alguien con doce pagadas. El
 * desempate «menos sesiones primero» buscaba el que se acaba antes, y un bono
 * ya gastado es justo el que NO se puede usar. Mismo criterio que
 * `bonoConsumible`: lo que se enseña y lo que se descuenta tienen que ser el
 * mismo bono, o la pantalla miente.
 */
export function bonoActivo(
  suscripciones: Suscripcion[], planes: PlanTarifa[], tiposClase: TipoClase[], socioId: string | null,
): BonoActivo | null {
  if (!socioId) return null;

  const candidatas = suscripciones
    .filter(s => s.socioId === socioId && s.estado === 'ACTIVA')
    .map(s => ({ s, plan: planes.find(p => p.id === s.planId) ?? null }))
    .filter(x => x.plan !== null);
  if (candidatas.length === 0) return null;

  const agotado = (x: { s: Suscripcion }) => (x.s.sesionesRestantes ?? Infinity) <= 0;

  candidatas.sort((a, b) => {
    // Los agotados al final, pase lo que pase con la fecha: no son "el bono que
    // está usando", son los que ya gastó.
    if (agotado(a) !== agotado(b)) return agotado(a) ? 1 : -1;
    const fa = a.s.fechaFin ?? '9999-12-31';
    const fb = b.s.fechaFin ?? '9999-12-31';
    if (fa !== fb) return fa < fb ? -1 : 1;
    return (a.s.sesionesRestantes ?? Infinity) - (b.s.sesionesRestantes ?? Infinity);
  });

  const { s, plan } = candidatas[0];
  const total = plan!.sesiones ?? null;
  const restantes = s.sesionesRestantes ?? null;
  // Los tipos acotados (0111) son lo que convierte «Bono 10» en «Bono 10 ·
  // Reformer». Con más de uno no se enumeran: el título se iría de ancho.
  const tipos = plan!.tiposClaseIds ?? [];
  const nombreTipo = tipos.length === 1
    ? tiposClase.find(tc => tc.id === tipos[0])?.nombre ?? null
    : null;

  // Los agregados cuentan SOLO las suscripciones que llevan sesiones: un
  // mensual ilimitado no aporta ni al numerador ni al denominador, y meterlo
  // como 0 haría creer que se ha gastado algo que no existe.
  //
  // Un bono AGOTADO sí cuenta, en los dos lados de la fracción: pagó esas
  // sesiones y ya las usó, que es justo lo que la fracción cuenta. Sacarlo del
  // denominador haría que «12/24» se convirtiera en «12/20» al gastar un bono
  // entero, o sea que el total comprado bajaría solo, que no tiene sentido.
  const conSesiones = candidatas.filter(c => c.s.sesionesRestantes != null);
  const hayConSesiones = conSesiones.length > 0;
  const sumaRestantes = conSesiones.reduce((n, c) => n + (c.s.sesionesRestantes ?? 0), 0);
  const sumaTotales = conSesiones.reduce((n, c) => n + (c.plan!.sesiones ?? 0), 0);
  const progresoTotal = hayConSesiones && sumaTotales > 0
    ? Math.max(0, Math.min(1, sumaRestantes / sumaTotales))
    : null;

  const estado = calcularEstadoSuscripcion(s, plan);
  const urgente = estado.kind === 'bono' ? estado.urgente : estado.kind === 'recurrente' ? estado.urgente : false;
  const caducado = estado.kind === 'bono' && estado.caducado;

  // El resto de la cola: mismas `candidatas` ya filtradas arriba, sin la
  // elegida. No se reconsulta nada ni se cambia el orden de consumo.
  const otrosActivos = candidatas.slice(1).map(({ s: otra, plan: otroPlan }) => {
    const tiposOtro = otroPlan!.tiposClaseIds ?? [];
    const nombreTipoOtro = tiposOtro.length === 1
      ? tiposClase.find(tc => tc.id === tiposOtro[0])?.nombre ?? null
      : null;
    return {
      nombre: nombreTipoOtro ? `${otroPlan!.nombre} · ${nombreTipoOtro}` : otroPlan!.nombre,
      restantes: otra.sesionesRestantes ?? null,
    };
  });

  return {
    suscripcionId: s.id,
    nombre: nombreTipo ? `${plan!.nombre} · ${nombreTipo}` : plan!.nombre,
    restantes,
    total,
    // Sin total no hay barra: un mensual ilimitado no tiene fracción que pintar,
    // y dibujarla al 100 % sugeriría que se ha gastado todo.
    progreso: total && total > 0 && restantes != null
      ? Math.max(0, Math.min(1, restantes / total))
      : null,
    caducaEn: s.fechaFin,
    precio: plan!.precio ?? null,
    esMensual: plan!.tipo === 'MENSUAL',
    textoCaducidad: textoCaducidad(estado),
    urgente,
    caducado,
    otrosActivos,
    // Suma de TODOS los que cuentan sesiones. `null` si ninguno lo hace (solo
    // mensuales): ahí no hay saldo que sumar, y un 0 mentiría.
    totalRestantes: hayConSesiones
      ? conSesiones.reduce((n, c) => n + (c.s.sesionesRestantes ?? 0), 0)
      : null,
    totalSesiones: hayConSesiones
      ? conSesiones.reduce((n, c) => n + (c.plan!.sesiones ?? 0), 0)
      : null,
    progresoTotal,
    bonos: candidatas.map(({ s: b, plan: p }) => {
      const tiposB = p!.tiposClaseIds ?? [];
      const nombreTipoB = tiposB.length === 1
        ? tiposClase.find(tc => tc.id === tiposB[0])?.nombre ?? null
        : null;
      const estadoB = calcularEstadoSuscripcion(b, p);
      const nombresTipo = Object.fromEntries(tiposClase.map(tc => [tc.id, tc.nombre]));
      // Con sesiones por actividad, o sin saldo que contar pero con topes: se dicen, para no llamarlo «sin límite».
      const incluye = p!.tipo === 'MENSUAL' && p!.repartoSesiones?.length
        ? resumenReparto(p!.repartoSesiones, p!.descripcion)
        : b.sesionesRestantes === null
          ? textoTopes({
              limiteSemanal: p!.limiteSemanal, limiteMensual: p!.limiteMensual,
              limitePorTipo: p!.limitePorTipo as Record<string, number> | undefined,
            }, nombresTipo)
          : null;
      // Solo en una cuota, que despliega sus clases: un bono no tiene dónde decir el nivel si se le quita del nombre.
      const esCuota = p!.tipo === 'MENSUAL';
      const tipoEnElNombre = nombreTipoB && !(esCuota && yaNombraLaActividad(p!.nombre, nombreTipoB)) ? nombreTipoB : null;
      const clasesIncluidas = esCuota && !tipoEnElNombre ? clasesDeCuota(p!, nombresTipo) : [];
      return {
        ...(incluye ? { incluye } : {}),
        ...(p!.tipo === 'MENSUAL' && p!.repartoSesiones?.length ? { repartoDe: b.id } : {}),
        ...(b.bolsas ? { porActividad: saldoDeBolsas(b.bolsas, new Map(tiposClase.map(tc => [tc.id, tc.nombre]))) } : {}),
        ...(clasesIncluidas.length > 0 ? { clasesIncluidas } : {}),
        nombre: tipoEnElNombre ? `${p!.nombre} · ${tipoEnElNombre}` : p!.nombre,
        restantes: b.sesionesRestantes ?? null,
        total: b.bolsas?.reduce((n, x) => n + x.sesiones, 0) ?? p!.sesiones ?? null,
        caducaEn: b.fechaFin,
        textoCaducidad: textoCaducidad(estadoB),
        agotado: (b.sesionesRestantes ?? Infinity) <= 0,
      };
    }),
  };
}

/** La plaza fija vigente, ya en el lenguaje de la pantalla. */
export function plazaFijaTexto(
  plazas: PlazaFija[], socioId: string | null, salas: Sala[], tiposClase: TipoClase[],
): { cuando: string; donde: string } | null {
  if (!socioId) return null;
  const p = plazas.find(x => x.socioId === socioId && x.estado === 'ACTIVA');
  if (!p) return null;

  const hora = p.horaInicio.slice(0, 5);
  const sala = salas.find(s => s.id === p.salaId)?.nombre ?? null;
  const tipo = p.tipoClaseId ? tiposClase.find(t => t.id === p.tipoClaseId)?.nombre ?? null : null;
  // El número de plaza es lo que la hace SUYA («mi reformer»), así que si está,
  // va. `spotId` es opcional: una sala de mat no numera.
  const partes = [tipo, sala].filter(Boolean) as string[];

  return {
    cuando: `${DIAS[p.diaSemana] ?? ''} · ${hora}`.trim(),
    donde: partes.join(' · '),
  };
}
