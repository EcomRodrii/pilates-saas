// El estado de un bono o de una cuota, tal y como lo escribe el software anterior.
//
// Hay TRES respuestas, y no dos:
//   · vacío     → el archivo no dice nada. Entra ACTIVA, o EXPIRADA si su fecha de fin ya pasó
//                 (lo decide `cicloDeMembresiaImportada`).
//   · entendido → uno de los cuatro estados de Tentare.
//   · ilegible  → dice algo que no sabemos leer: la fila NO se importa y se explica por qué.
//
// ⚠️ Es dinero. Antes lo ilegible se leía como vacío, y vacío es «activa»: un bono «Vencida», «Finalizada» o
// «Congelada» sin fecha de fin volvía a entrar vigente y con todas sus sesiones. Por eso esta lista solo reconoce
// el texto COMPLETO de la celda: con trozos, «Inactiva» o «Pendiente de activar» contienen «activa».

import type { EstadoSuscripcion } from '../types.ts';

const PALABRAS: Record<EstadoSuscripcion, string[]> = {
  ACTIVA: [
    'activa', 'activo', 'active', 'activada', 'activado', 'vigente', 'en vigor', 'en curso',
    'valida', 'valido', 'valid', 'alta', 'de alta', 'suscrita', 'suscrito', 'subscribed',
  ],
  PAUSADA: [
    'pausada', 'pausado', 'paused', 'en pausa', 'on hold', 'congelada', 'congelado', 'frozen',
    'suspendida', 'suspendido', 'suspended',
  ],
  CANCELADA: [
    'cancelada', 'cancelado', 'canceled', 'cancelled', 'anulada', 'anulado', 'baja', 'de baja', 'terminated',
  ],
  EXPIRADA: [
    'expirada', 'expirado', 'expired', 'caducada', 'caducado', 'vencida', 'vencido',
    'finalizada', 'finalizado', 'terminada', 'terminado', 'finished', 'ended',
    'completada', 'completado', 'completed', 'agotada', 'agotado', 'consumida', 'consumido',
  ],
};

const POR_PALABRA = new Map(
  (Object.entries(PALABRAS) as [EstadoSuscripcion, string[]][]).flatMap(([estado, ps]) => ps.map((p) => [p, estado] as const)),
);

/** Sin tildes ni mayúsculas, y con «_», «-» y espacios de más como un solo espacio: «EN_PAUSA» = «en pausa». */
const limpia = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s_-]+/g, ' ').replace(/\.+$/, '').trim();

const BONO = 'bono|abono|membresia|membership|suscripcion|subscription|contrato|contract|plan|pack|tarifa';
const PERSONA = 'clienta|cliente|socia|socio|alumna|alumno|usuaria|usuario|miembro|client|customer|member|user|account|cuenta';
const palabra = (p: string) => new RegExp(`(^| )(${p})( |$)`);
const RE_BONO = palabra(BONO);
const RE_PERSONA = palabra(PERSONA);
/** Cosas con su propio estado, donde «Completado» o «Vencido» no dicen nada del bono. */
const RE_OTRA_COSA = palabra('pagos?|pagad[ao]|cobros?|payments?|paid|billing|facturas?|facturacion|invoices?|recibos?|receipts?|pedidos?|orders?|compras?|purchases?|transaccion|transaction|reservas?|bookings?');
/** El estado de algo que ni siquiera es el bono de ahora: el correo, la tarjeta, la renovación, el bono anterior… */
const RE_AJENA = palabra(
  'civil|marital|e ?mail|mail|correo|newsletter|boletin|marketing|sms|whatsapp|tarjeta|card|renovacion|renewal|renew|domiciliacion|autopay|mandato|' +
  'anterior|previo|previa|previous|waiver|cuestionario|consentimiento|salud|health|formulario|form',
);
const RE_UNA_CLASE = palabra('clases?|class|classes');
const RE_ACTIVA = /activ[ao]|(^| )(active|inactive|vigente)( |$)/;
/** Con «activo», una cuenta u otra cosa: «Meses activo», «Bonos activos», «Código de activación». */
const RE_CUENTA = palabra('meses|months?|dias|days?|semanas?|weeks?|bonos|planes|cuotas|sesiones|sessions|activacion');

const RE_SI = /^(si|s|yes|y|true|verdadero|1|x)$/;
const RE_NO = /^(no|n|false|falso|0)$/;
/** «Activa», «¿Activo?», «Bono activo», «isActive», «Activa (sí/no)»… Lista cerrada: en «Descuento activo», «Sí» no habla del bono. */
const RE_SI_ESTA_ACTIVA = new RegExp(
  `^((es|esta|sigue|tiene|con|is|has|currently|actualmente) |is)?((${BONO}|cuota|${PERSONA}) )?((es|esta|sigue|is) )?(activ[ao]|active|vigente)( [ao])?` +
  '( (hoy|ahora|actualmente|este mes|a dia de hoy|al dia de hoy|now|today|currently))?( (si|s|yes|y) (no|n))?$' +
  `|^((tiene|is|has) )?(an? )?active (${BONO}|${PERSONA})$`,
);
const RE_SI_ESTA_INACTIVA = /^((es|esta|is) |is)?inactiv[aeo]$/;
/** «Activo/Baja», «¿Activa o caducada?»: no preguntan sí o no, pero sus valores son el estado. */
const RE_ACTIVA_U_OTRO = /^(in)?activ[aeo]( [ao])? ((in)?activ[aeo]|bajas?|cancelad[ao]|cancell?ed|caducad[ao]|expirad[ao]|expired|vencid[ao]|finalizad[ao]|pausad[ao]|paused)( |$)/;
/** Lo «activo» es otra cosa, o un recuento: ahí un «No» o un «0» no dicen nada del bono. */
const RE_ACTIVO_DE_OTRA_COSA = palabra(
  'pausa|congelacion|descuento|promocion|promo|cupon|acceso|app|last|centro|activ[ao]s|(des|re)?activad[ao]|(de)?activated',
);
const RE_NEGADA = /^(no|non|not|sin|nunca|never) /;

/** El nombre de una columna en palabras sueltas: «isActive» = «is active», «Status (updated)» = «status updated». */
const nombreDeColumna = (c: string) =>
  limpia(c.replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ').trim();

/** «Sí» en «Activa» o «No» en «Inactiva». Lo contrario no es un estado: no dice si terminó, se canceló o está en pausa. */
const respondeQueSigueActiva = (texto: string, columna: string) =>
  (RE_SI.test(texto) && RE_SI_ESTA_ACTIVA.test(columna)) || (RE_NO.test(texto) && RE_SI_ESTA_INACTIVA.test(columna));

/** Lo contrario: «No» o «Inactiva» en «Activa», o «Sí» en «Inactiva». «Bono 10» en «Plan activo» no contesta nada. */
const respondeQueNoSigueActiva = (texto: string, columna: string) =>
  RE_DICE_INACTIVA.test(texto) || (RE_SI_ESTA_INACTIVA.test(columna) ? RE_SI : RE_NO).test(texto);

export interface EstadoLeido {
  /** `null` = el archivo no dice nada, o lo que dice no se entiende (y entonces hay `motivo`). */
  estado: EstadoSuscripcion | null;
  /** Por qué no se puede importar la fila. */
  motivo?: string;
}

const RE_DICE_INACTIVA = /^(inactiv[aeo]|no activ[ao]|not active|desactivad[ao])$/;
const RE_COMPLETADO = /^complet(ad[ao]|ed)$/;

/**
 * @param cabecera Nombre de la columna. «Sí» bajo «Activa» es un estado; bajo cualquier otra («Cancelada», «Inactivo»)
 *   significaría lo contrario, así que ahí no se da por bueno. Bajo «Estado de pago», «Completado» es pagado y «Vencido»
 *   es que debe: no se interpreta. Y bajo una que quizá no sea del estado («Meses activo», «Fecha de activación») solo
 *   cuentan las palabras claras: su «3» o su «12/03/2026» no son un estado ilegible, es que habla de otra cosa.
 */
export function leerEstadoMembresia(celda: string | null | undefined, cabecera?: string): EstadoLeido {
  const original = String(celda ?? '').trim();
  if (!original) return { estado: null };
  const columna = nombreDeColumna(cabecera ?? '');
  const confianza = cabecera ? confianzaComoEstado(cabecera) : null;
  if (confianza !== 6 && RE_OTRA_COSA.test(columna)) {
    return {
      estado: null,
      motivo: `La columna «${cabecera}» no habla de si el bono sigue activo, sino del pago, la compra o la reserva. ` +
        'Elige la columna del estado o, si el archivo no la trae, déjala sin asignar.',
    };
  }
  const texto = limpia(original);
  // «Completado» es un bono gastado, pero también un cuestionario relleno: solo vale donde se sabe que es del bono.
  const claras = soloPalabrasClaras(confianza, columna);
  const dudoso = RE_COMPLETADO.test(texto) && (claras || confianza === 2 || confianza === 4);
  const estado = (dudoso ? null : POR_PALABRA.get(texto)) ?? (respondeQueSigueActiva(texto, columna) ? 'ACTIVA' : null);
  if (estado) return { estado };
  // «Paquete activo: No» o «Activo o no: No» sí dicen que no sigue activo, aunque la pregunta no sea de las conocidas.
  const niega = confianza === 3 && RE_NO.test(texto) && !RE_ACTIVO_DE_OTRA_COSA.test(columna);
  if (claras && !niega && !RE_DICE_INACTIVA.test(texto)) return { estado: null };
  return {
    estado: null,
    motivo: `No sé qué hacer con el estado «${original.slice(0, 40)}»: no dice si está activa, en pausa, cancelada o caducada. ` +
      'Escríbelo con una de esas palabras. Si esa columna habla de otra cosa, elige la del estado o déjala sin asignar.',
  };
}

const RE_SITUACION = new RegExp(`^situacion( actual| (del? |de la )?(${BONO}|${PERSONA}))?$`);
const RE_EMPIEZA_POR_FECHA = /^(fecha|date) (?!y )/;
const RE_ACABA_EN_FECHA = /(^| )(hasta|until|desde|since|fecha|date)$/;
const RE_A_LA_FECHA = /(^| )(a|la|of|to) (fecha|date)$/;
/** «Estado a la fecha» o «Fecha/Estado» traen el estado; «Fecha de estado» o «Activa hasta», un día. */
const esUnaFecha = (cabecera: string, h: string) =>
  !/[/,]| - /.test(cabecera) && (RE_EMPIEZA_POR_FECHA.test(h) || (RE_ACABA_EN_FECHA.test(h) && !RE_A_LA_FECHA.test(h)));

type Confianza = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Cuánto se puede fiar uno de que esa columna lleve el estado del BONO, o `null` si ni lo parece. 0 = lo dice su nombre ·
 * 1 = «Estado» a secas · 2 = otro estado · 3 = pregunta si está activa · 4 = el de la persona · 5 = el del pago, la compra
 * o la reserva · 6 = seguramente es otra cosa («Fecha de activación», «Estado civil», «Meses activo»).
 * De la 4 en adelante solo se eligen si no hay otra: así su «Baja» o su «Impagado» no pasan por un bono activo.
 */
function confianzaComoEstado(cabecera: string): Confianza | null {
  const h = nombreDeColumna(cabecera);
  const esEstado = /estado|status|estatus/.test(h) || RE_SITUACION.test(h);
  if (!esEstado && !RE_ACTIVA.test(h)) return null;
  if (esUnaFecha(cabecera, h) || RE_AJENA.test(h) || (RE_UNA_CLASE.test(h) && !RE_BONO.test(h))) return 6;
  if (!esEstado && (RE_CUENTA.test(h) || RE_OTRA_COSA.test(h))) return 6;
  if (RE_OTRA_COSA.test(h)) return 5;
  if (RE_PERSONA.test(h) && !RE_BONO.test(h)) return 4;
  if (!esEstado) return 3;
  if (RE_BONO.test(h)) return 0;
  return /^(estado|status|estatus|situacion)$/.test(h) ? 1 : 2;
}

/** «Pausa activa», «Activado» o «Activa en el centro» quizá no hablen del bono: solo cuenta lo que se entienda. */
const soloPalabrasClaras = (confianza: Confianza | null, columna: string) =>
  confianza === 6 || (confianza === 3 && ![RE_SI_ESTA_ACTIVA, RE_SI_ESTA_INACTIVA, RE_ACTIVA_U_OTRO, RE_NEGADA].some((re) => re.test(columna)));

/** La columna del estado del bono, o -1. A igual confianza, la primera. */
export function columnaDeEstado(cabeceras: string[], usadas: ReadonlySet<number>): number {
  return cabeceras
    .map((c, i) => ({ i, orden: usadas.has(i) ? null : confianzaComoEstado(c) }))
    .filter((c): c is { i: number; orden: Confianza } => c.orden !== null)
    .sort((a, b) => a.orden - b.orden || a.i - b.i)[0]?.i ?? -1;
}

/**
 * Lee el estado de cada fila en la columna elegida y lo contrasta con las demás que también hablan de él («Status» junto
 * a «Membership Status»). Si alguna dice que no sigue activo y la elegida no, la fila no se importa: no se escoge la que
 * lo dejaría activo.
 *   · La elegida dice «Activo»: cuentan las demás del bono. La persona puede estar de baja o deber algo, y el bono seguir.
 *   · La elegida viene vacía: cuentan todas menos la del pago, porque es lo único que dice el archivo.
 */
export function lectorDeEstado(cabeceras: string[], mapeo: Readonly<Record<string, number>>): (fila: string[]) => EstadoLeido {
  const elegida = mapeo.estado;
  const usadas = new Set(Object.values(mapeo));
  const tope = Math.max(3, confianzaComoEstado(cabeceras[elegida] ?? '') ?? 3);
  const otras = elegida < 0 ? [] : cabeceras
    .map((c, i) => ({ i, orden: usadas.has(i) ? 5 : confianzaComoEstado(c) ?? 5 }))
    .filter((c) => c.orden < 5);
  return (fila) => {
    const leido = leerEstadoMembresia(fila[elegida], cabeceras[elegida]);
    if (leido.motivo || (leido.estado !== null && leido.estado !== 'ACTIVA')) return leido;
    const contraria = otras.find(({ i, orden }) => {
      const otra = leerEstadoMembresia(fila[i], cabeceras[i]);
      if (otra.estado) return otra.estado !== 'ACTIVA' && (leido.estado === null || orden <= tope);
      if (orden === 3) {
        const [texto, columna] = [limpia(fila[i]), nombreDeColumna(cabeceras[i])];
        // Con la del bono en «Activo», el «No» de una pregunta que no se conoce («Taquilla activa») no la contradice.
        const pregunta = leido.estado === null || RE_DICE_INACTIVA.test(texto) || !soloPalabrasClaras(orden, columna);
        return otra.motivo !== undefined && pregunta && respondeQueNoSigueActiva(texto, columna);
      }
      return otra.motivo !== undefined && leido.estado === null;
    });
    if (!contraria) return leido;
    return {
      estado: null,
      motivo: `«${cabeceras[contraria.i]}» dice «${fila[contraria.i].trim().slice(0, 40)}» y «${cabeceras[elegida]}» no dice lo mismo. ` +
        'Deja en el archivo solo la columna del estado del bono.',
    };
  };
}
