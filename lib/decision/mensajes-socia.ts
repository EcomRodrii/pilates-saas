// Mensajes ORIENTADOS A LA SOCIA para las recomendaciones de contacto manual.
// El `motivo`/`textoSugerido` de una recomendación está redactado para el
// PROPIETARIO ("lleva 18 días sin aparecer, yo le escribiría") — enviárselo tal
// cual a la socia sería absurdo. Aquí se genera el mensaje cálido y correcto que
// de verdad se le manda (por email al aprobar, o por WhatsApp con un clic).
// Módulo PURO (sin red ni imports de servidor): lo usan el ejecutor (Inngest) y
// la tarjeta del Centro de Control (navegador).

export interface MensajeSocia {
  asunto: string; // para el email
  cuerpo: string; // texto del mensaje (email y WhatsApp comparten cuerpo)
}

/**
 * El texto y su clase. COMERCIAL = la invita a comprar o a volver: solo sale si
 * ha aceptado recibir ofertas (`tieneConsentimientoMarketingVigente`) y siempre
 * con el enlace de baja. AVISO DE SERVICIO = le habla de algo que ya tiene (una
 * deuda, lo que ya pagó, su cuota): ni consentimiento ni enlace de baja, que
 * insinuaría que dejar de recibirlo es opcional. Es el mismo criterio que los
 * correos de Automatizaciones (`comercial` en automation-engine.ts) y el que
 * separa el propio texto del consentimiento. Decisión del fundador (13-oct-2026,
 * docs/decision-os-mensajes-comerciales.md).
 *
 * Va aquí y no por `tipo` porque un mismo tipo puede ser las dos cosas: F1 y F3
 * comparten `PROPONER_RENOVACION_BONO`, y solo esta función sabe cuál escribe.
 */
export interface MensajeParaSocia extends MensajeSocia {
  comercial: boolean;
}

type Datos = Record<string, string | number | boolean>;

/**
 * Por qué hay un COBRAR_PENDIENTE: el tipo lo comparten tres reglas que no son
 * lo mismo, y se distinguen por los datos que guarda cada una:
 * - DEUDA (Ingresos I3): recibos vencidos sin tarjeta → `total`, `nRecibos`.
 * - TARJETA_CADUCA (Finanzas F4): la tarjeta no llega al próximo cobro → `caducidad`.
 * - RIESGO_COBRO (Finanzas F5): una ESTIMACIÓN de que el próximo cobro falle →
 *   `probabilidadFalloPct`. No hay deuda ni nada que pedirle a la clienta.
 * Por los datos y no por un campo nuevo, para que valga también con las
 * recomendaciones que ya están guardadas. `null` si no encaja en ninguno.
 */
export type MotivoCobro = 'DEUDA' | 'TARJETA_CADUCA' | 'RIESGO_COBRO';
export function motivoDeCobro(datos: Datos): MotivoCobro | null {
  if (typeof datos.probabilidadFalloPct === 'number') return 'RIESGO_COBRO';
  if (typeof datos.caducidad === 'string') return 'TARJETA_CADUCA';
  if (typeof datos.total === 'number' || typeof datos.nRecibos === 'number') return 'DEUDA';
  return null;
}

/** Un recibo, con lo justo para saber si sigue debiéndose. */
export interface ReciboParaCobro { id: string; estado: string; importe: number; fechaVencimiento: string }

/**
 * Lo que debe DE VERDAD en el momento de enviar (no lo que debía cuando se
 * generó la recomendación): recibos PENDIENTE ya vencidos, sin las
 * penalizaciones que esperan el visto bueno del estudio, como en
 * `impagosManualesPorSocio`. 0 = ya no debe nada y no se le escribe.
 */
export function deudaAlEnviar(recibos: ReciboParaCobro[], ahora: Date, prefijoPenalizacion: string): number {
  const total = recibos
    .filter(r => r.estado === 'PENDIENTE' && !r.id.startsWith(prefijoPenalizacion) && new Date(r.fechaVencimiento).getTime() <= ahora.getTime())
    .reduce((acc, r) => acc + r.importe, 0);
  return Math.round(total * 100) / 100;
}

/** Un recordatorio de DEUDA: su importe hay que comprobarlo antes de escribirle. */
export function esDeudaPorComprobar(tipo: string, datos: Datos): boolean {
  return tipo === 'COBRAR_PENDIENTE' && motivoDeCobro(datos) === 'DEUDA';
}

/**
 * Los datos con los que redactar el mensaje que la PROPIETARIA abre a mano (el
 * WhatsApp del Centro de Control), con la deuda comprobada por el servidor al
 * pulsar (`deudaVigente`, de GET /api/decisiones/[id]/deuda):
 * - una deuda vigente → el importe de ahora, no el de cuando se generó;
 * - ya pagada (0) o sin poder comprobarla (null/ausente) → `null`: no se le
 *   prepara ningún texto que hable de una deuda ni de un importe antiguo;
 * - cualquier otro caso → los datos tal cual.
 */
export function datosConDeudaComprobada(tipo: string, datos: Datos, deudaVigente: number | null | undefined): Datos | null {
  if (!esDeudaPorComprobar(tipo, datos)) return datos;
  if (typeof deudaVigente !== 'number' || !(deudaVigente > 0)) return null;
  return { ...datos, total: deudaVigente };
}

/**
 * El enlace de WhatsApp de un recordatorio de deuda, construido AL PULSAR: lee
 * lo que debe en ese momento (`leerDeudaVigente`, la ruta de arriba) y solo
 * entonces redacta. Lo que vino al cargar el panel puede estar viejo: si pagó
 * después, o si la lectura falla o lanza, el chat se abre sin texto.
 */
export async function enlaceWhatsAppDeDeudaAlPulsar(p: {
  tipo: string; datos: Datos; telefono: string | null | undefined; estudio: string;
  leerDeudaVigente: () => Promise<number | null>;
}): Promise<string | null> {
  let deuda: number | null = null;
  try { deuda = await p.leerDeudaVigente(); } catch { deuda = null; }
  const datos = datosConDeudaComprobada(p.tipo, p.datos, deuda);
  const texto = datos ? mensajeParaSocia(p.tipo, datos, p.estudio)?.cuerpo ?? '' : '';
  return enlaceWhatsApp(p.telefono, texto);
}

/**
 * Devuelve el mensaje para la socia según el tipo de recomendación, o null si el
 * tipo no es de contacto directo a una socia (p.ej. avisos de horario).
 */
export function mensajeParaSocia(tipo: string, datos: Datos, estudioNombre: string): MensajeParaSocia | null {
  const nombre = typeof datos.nombre === 'string' && datos.nombre.trim() ? datos.nombre.trim() : null;
  if (!nombre) return null;
  const estudio = estudioNombre.trim() || 'el estudio';

  switch (tipo) {
    // «Te echamos de menos»: comercial también con la cuota activa, como el de
    // Automatizaciones (decisión del fundador, 13-oct-2026).
    case 'RECUPERAR_SOCIA':
      return {
        comercial: true,
        asunto: `Te echamos de menos en ${estudio}`,
        cuerpo: `¡Hola ${nombre}! Te hemos echado de menos estas semanas en ${estudio}. ¿Va todo bien? Nos encantaría volver a verte pronto — dime y te guardo sitio en la próxima clase.`,
      };
    // Una interesada no es clienta: sin su consentimiento no hay excepción que valga.
    case 'CONTACTAR_LEAD':
      return {
        comercial: true,
        asunto: `¿Te animas a probar ${estudio}?`,
        cuerpo: `¡Hola ${nombre}! Vimos que te interesó ${estudio}. ¿Te apetece que te reserve una clase esta semana para que nos conozcas? Sin compromiso, solo para que lo pruebes.`,
      };
    case 'CONVERTIR_PRUEBA':
      return {
        comercial: true,
        asunto: `¿Seguimos, ${nombre}?`,
        cuerpo: `¡Hola ${nombre}! ¿Qué tal te está resultando la prueba en ${estudio}? Si te apetece seguir, te preparo un plan a tu medida para que no pierdas el ritmo. Cuéntame y lo vemos.`,
      };
    // Este tipo lo emiten DOS reglas distintas con historias opuestas, y comparten
    // `tipo` a propósito (misma dedupeKey: a la socia no se le escribe dos veces
    // por su bono). Pero lo que hay que decirle NO es lo mismo:
    //
    //   · F1 — se le acaban las SESIONES → proponerle renovar.
    //   · F3 — se le acaba el TIEMPO, con sesiones pagadas sin usar → decirle que
    //     venga a gastarlas. Pedirle que renueve un bono con 4 clases enteras
    //     dentro es a la vez falso y ofensivo: le pides dinero en vez de decirle
    //     lo único que le sirve.
    //
    // `diasParaCaducar` solo lo pone F3 (ver especialistas/finanzas.ts), así que
    // es la señal que distingue una de otra sin necesidad de un `tipo` nuevo.
    case 'PROPONER_RENOVACION_BONO': {
      const dias = typeof datos.diasParaCaducar === 'number' ? datos.diasParaCaducar : null;
      const restantes = typeof datos.sesionesRestantes === 'number' ? datos.sesionesRestantes : null;
      if (dias !== null && restantes !== null && restantes >= 2) {
        const cuando = dias <= 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`;
        // Le habla de lo que ya pagó, no le vende nada: aviso de servicio.
        return {
          comercial: false,
          asunto: `Te quedan ${restantes} clases por usar, ${nombre}`,
          cuerpo: `¡Hola ${nombre}! Te quedan ${restantes} clases de tu bono en ${estudio} y caduca ${cuando}. No quiero que las pierdas habiéndolas pagado — dime qué días te vienen bien y te guardo sitio.`,
        };
      }
      return {
        comercial: true,
        asunto: `¿Renovamos tu bono, ${nombre}?`,
        cuerpo: `¡Hola ${nombre}! Se te está acabando el bono en ${estudio}. ¿Te preparo uno nuevo para que no pierdas el ritmo? Dime y lo dejamos listo.`,
      };
    }
    // ENVIAR_REACTIVACION es el tipo con MÁS autonomía declarada (2) y acción
    // ENVIAR_EMAIL: es el primero que el piloto automático manda solo. Sin este
    // caso, mensajeParaSocia devolvía null y el ejecutor acababa enviándole a la
    // socia el texto del propietario ("¿Le ofrecemos una vuelta con descuento a
    // Marta?"). El descuento sale de datosUsados — nunca se inventa aquí.
    case 'ENVIAR_REACTIVACION': {
      const pct = typeof datos.descuentoPct === 'number' && datos.descuentoPct > 0 ? datos.descuentoPct : null;
      // El código lo crea el ejecutor (codigos_descuento real y canjeable) y lo
      // inyecta aquí. Sin código se ofrece el descuento igual, pero sin prometer
      // algo que no se pueda canjear en el mostrador.
      const codigo = typeof datos.codigoDescuento === 'string' && datos.codigoDescuento ? datos.codigoDescuento : null;
      const oferta = pct
        ? codigo
          ? ` Te guardamos un ${pct}% de descuento: usa el código ${codigo} cuando vengas.`
          : ` Te guardamos un ${pct}% de descuento para ponértelo fácil.`
        : '';
      return {
        comercial: true,
        asunto: `Te echamos de menos, ${nombre}`,
        cuerpo: `¡Hola ${nombre}! Hace unas semanas que no te vemos por ${estudio} y nos encantaría que volvieras.${oferta} ¿Te reservo sitio esta semana?`,
      };
    }
    // Gestiona su cuota y le ahorra dinero, no le vende nada: aviso de servicio
    // (decisión del fundador, 13-oct-2026).
    case 'CONGELAR_MEMBRESIA':
      return {
        comercial: false,
        asunto: `¿Te viene bien una pausa, ${nombre}?`,
        cuerpo: `¡Hola ${nombre}! Hemos notado que llevas un tiempo sin poder venir a ${estudio}. Si ahora te va mal, podemos congelarte la cuota una temporada — así no pagas de más y retomas cuando quieras, sin perder tu sitio. ¿Te lo preparo?`,
      };
    // Tres casos distintos comparten el tipo, y solo uno es una deuda (ver
    // `motivoDeCobro`). Decirle «te quedó un pago pendiente» a quien no debe nada
    // es acusarla de algo que no ha pasado.
    case 'COBRAR_PENDIENTE': {
      const motivo = motivoDeCobro(datos);
      if (motivo === 'DEUDA') {
        const total = typeof datos.total === 'number' && datos.total > 0 ? datos.total : null;
        return {
          comercial: false,
          asunto: `Un recordatorio de ${estudio}`,
          cuerpo: `¡Hola ${nombre}! Un recordatorio suave: te quedó un pago pendiente${total ? ` de ${total}€` : ''} en ${estudio}. ¿Lo dejamos resuelto? Si necesitas cualquier cosa, aquí estoy.`,
        };
      }
      if (motivo === 'TARJETA_CADUCA') {
        const tarjeta = typeof datos.tarjeta === 'string' && datos.tarjeta !== 'sin identificar' ? `tu ${datos.tarjeta}` : 'tu tarjeta';
        const caducidad = typeof datos.caducidad === 'string' ? datos.caducidad : null;
        const cuando = datos.yaCaducada === true
          ? `${tarjeta} ha caducado${caducidad ? ` (${caducidad})` : ''}`
          : `${tarjeta} caduca${caducidad ? ` en ${caducidad}` : ' pronto'}, antes de tu próximo cobro`;
        return {
          comercial: false,
          asunto: `Actualiza tu tarjeta en ${estudio}`,
          cuerpo: `¡Hola ${nombre}! Te escribimos de ${estudio}: ${cuando}. Para que tu cuota siga sin cortes, ¿puedes actualizarla desde tu perfil, en «Pago»? Si prefieres pagar de otra forma, dínoslo y lo vemos.`,
        };
      }
      // RIESGO_COBRO es una estimación: se queda en el Centro de Control para la
      // propietaria y no se le escribe nada a la clienta. Sin motivo reconocible,
      // tampoco: mejor no escribir que afirmar una deuda que no consta.
      return null;
    }
    // La invitación a una clase que va floja (Llenar clases). `clase` y `cuando`
    // los pone el servidor al enviar, con la clase de ese momento. Sin ellos no hay
    // mensaje: no se invita a una clase sin decir cuál. No dice cuántas plazas
    // quedan: cuando lo lea puede ser otra cifra.
    case 'INVITAR_A_CLASE': {
      const clase = typeof datos.clase === 'string' ? datos.clase.trim() : '';
      const cuando = typeof datos.cuando === 'string' ? datos.cuando.trim() : '';
      if (!clase || !cuando) return null;
      return {
        comercial: true,
        asunto: `¿Te apuntas a ${clase}, ${nombre}?`,
        cuerpo: `¡Hola ${nombre}! Hay sitio en ${clase} el ${cuando} en ${estudio} y hemos pensado en ti. ¿Te apetece venir? Puedes reservar tu plaza online.`,
      };
    }
    default:
      return null;
  }
}

/**
 * Normaliza un teléfono a formato E.164 (`+34612345678`). `telefono` puede venir
 * con +, espacios, guiones, etc. Devuelve null si no hay dígitos. Es PURO — lo
 * usan tanto el enlace wa.me (navegador) como el envío por Twilio (servidor).
 */
export function telefonoE164(telefono: string | null | undefined): string | null {
  if (!telefono) return null;
  const teniaPrefijoIntl = telefono.trim().startsWith('+') || telefono.trim().startsWith('00');
  let digitos = telefono.replace(/\D/g, '');
  if (!digitos) return null;
  if (digitos.startsWith('00')) digitos = digitos.slice(2); // 00 internacional → sin él
  // Móvil español sin prefijo internacional (9 dígitos, empieza por 6/7) → +34.
  if (!teniaPrefijoIntl && digitos.length === 9 && /^[67]/.test(digitos)) digitos = `34${digitos}`;
  return `+${digitos}`;
}

/**
 * Enlace wa.me con el mensaje prerrellenado. `telefono` puede venir con +,
 * espacios, etc. Con `cuerpo` vacío abre el chat SIN texto: lo que se usa con
 * una oferta a quien no ha aceptado recibirlas (Tentare no le redacta la oferta).
 */
export function enlaceWhatsApp(telefono: string | null | undefined, cuerpo: string): string | null {
  const e164 = telefonoE164(telefono);
  if (!e164) return null;
  return cuerpo ? `https://wa.me/${e164.slice(1)}?text=${encodeURIComponent(cuerpo)}` : `https://wa.me/${e164.slice(1)}`;
}
