// Los correos de Tentare sobre la CUENTA del estudio: su suscripción, qué pasa
// con sus datos si no paga o se da de baja, quién entra a su panel y cómo ha ido la semana.
// Aquí solo se decide qué dice cada uno; cómo se ve lo pone `correoTentare`.

import { correoTentare, TENTARE } from './plantilla.ts';

export function correoBajaProgramada(p: {
  estudioNombre: string;
  /** La suscripción es de una cadena: la baja afecta a todas sus sedes. */
  cadena?: boolean;
  /** Ya formateada. Ausente = Stripe no la ha dado. */
  fecha: string | null;
  urlSuscripcion: string;
}): string {
  const hasta = p.fecha ? `hasta el ${p.fecha}` : 'hasta el final del periodo ya pagado';
  return correoTentare({
    preheader: `Sigues teniendo todo ${hasta}`,
    antetitulo: 'Tu suscripción',
    titular: 'Baja programada',
    parrafos: [
      p.cadena
        ? `Has programado la baja de la suscripción de tu cadena: afecta a todas sus sedes. Sigues teniendo todo ${hasta}.`
        : `Has programado la baja de la suscripción de ${p.estudioNombre}. Sigues teniendo todo ${hasta}.`,
      'No habrá más renovaciones. Si queda algún importe pendiente (una factura sin pagar o un cambio de plan o complemento de este periodo), se cobrará igualmente.',
      'Puedes reactivarla sin coste antes de esa fecha.',
    ],
    boton: { href: p.urlSuscripcion, texto: 'Ver mi suscripción' },
    acento: TENTARE.alerta,
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}

export function correoFalloPagoSaas(p: {
  estudioNombre: string;
  plan: string;
  /** Ya formateado. Ausente = Stripe no ha dado fecha de reintento. */
  proximoIntento?: string | null;
  /** /suscripcion en el despliegue desde el que se manda. */
  urlSuscripcion: string;
  /** Falló el primer pago al contratar: no hay plan que actualizar. */
  alta?: boolean;
  /** Con `alta`: la suscripción sigue viva y el pago se completa; si no, hay que volver a elegir plan. */
  pendiente?: boolean;
}): string {
  if (p.alta) {
    return correoTentare({
      preheader: `El primer pago del plan ${p.plan} no ha salido`,
      antetitulo: 'Tu suscripción',
      titular: 'El primer pago no ha salido',
      parrafos: [
        `No hemos podido cobrar el primer pago del plan ${p.plan} para ${p.estudioNombre}, así que el plan no se ha activado. ${p.pendiente ? 'Puedes completar el pago desde Suscripción.' : 'Puedes volver a elegirlo cuando quieras.'}`,
      ],
      boton: { href: p.urlSuscripcion, texto: p.pendiente ? 'Completar pago' : 'Ver planes' },
      acento: TENTARE.alerta,
      motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
    });
  }
  return correoTentare({
    preheader: `Problema con el cobro de tu plan ${p.plan}`,
    antetitulo: 'Tu suscripción',
    titular: 'No hemos podido cobrar tu suscripción',
    parrafos: [
      `No hemos podido cobrar la suscripción de ${p.estudioNombre} al plan ${p.plan}. Suele pasar por una tarjeta caducada o sin fondos.`,
    ],
    agenda: p.proximoIntento
      ? { titulo: 'Qué pasa ahora', filas: [
          { cuando: p.proximoIntento, que: 'Stripe lo vuelve a intentar solo.' },
          { cuando: 'Antes de esa fecha', que: 'Actualiza la tarjeta para que no se interrumpa tu cuenta.' },
        ] }
      : null,
    boton: { href: p.urlSuscripcion, texto: 'Actualizar la tarjeta' },
    // ⚠️ La ruta de verdad. Antes decía «Ajustes → Facturación», que no existe.
    nota: 'También desde tu panel: Suscripción → «Facturas y tarjeta».',
    acento: TENTARE.alerta,
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}

/** Cómo queda la cuenta después de cobrar una deuda, según Stripe. */
export interface TrasElPago { activa: boolean; deBaja: boolean; quedaDeuda: boolean }
export const estaAlDia = (t: TrasElPago | undefined): boolean => !!t && t.activa && !t.quedaDeuda;
export const ASUNTO_PAGO_RECIBIDO = 'Hemos recibido tu pago';

/**
 * Los avisos de la recuperación de impagos (lib/billing/impagos): el primero, los
 * recordatorios, el aviso de posible restricción y el «ya está al día». Mismo marco
 * que `correoFalloPagoSaas`, que se queda para el camino de respaldo del webhook.
 *
 * ⚠️ No promete fechas ni consecuencias que no estén decididas: la restricción dice
 * «podríamos», nunca «el día X», y nada habla de borrar datos.
 */
export function correoImpagoSaas(p: {
  fase: 'primero' | 'recordatorio' | 'restriccion' | 'recuperado';
  estudioNombre: string;
  plan: string;
  /** Ya formateado («79 €»). */
  importe?: string | null;
  /** Lo que dijo el banco, en cristiano. Ausente = no se sabe. */
  motivo?: string | null;
  /** Ya formateado. Ausente = Stripe no da fecha de reintento. */
  proximoIntento?: string | null;
  /** Enlace que abre directamente el cambio de tarjeta. */
  urlActualizar: string;
  /** Solo en 'recuperado': lo que dice Stripe AHORA. Ausente = no se sabe y no se afirma nada. */
  tras?: TrasElPago;
}): string {
  const importe = p.importe ? ` (${p.importe})` : '';
  if (p.fase === 'recuperado' && !estaAlDia(p.tras)) {
    const frases = [`Hemos recibido el pago pendiente de ${p.estudioNombre}${importe}.`];
    if (p.tras?.deBaja) frases.push('Tu suscripción está cancelada y este pago no la reactiva.');
    if (p.tras?.quedaDeuda) frases.push('Todavía queda algún pago pendiente.');
    return correoTentare({
      preheader: ASUNTO_PAGO_RECIBIDO,
      antetitulo: 'Tu suscripción',
      titular: ASUNTO_PAGO_RECIBIDO,
      parrafos: [frases.join(' ')],
      boton: null,
      acento: TENTARE.realce,
      motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
    });
  }
  if (p.fase === 'recuperado') {
    return correoTentare({
      preheader: 'Tu suscripción está al día',
      antetitulo: 'Tu suscripción',
      titular: 'Tu suscripción está al día',
      parrafos: [`Hemos podido cobrar la suscripción de ${p.estudioNombre} al plan ${p.plan}${importe}. No tienes que hacer nada más.`],
      boton: null,
      acento: TENTARE.realce,
      motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
    });
  }
  const titulares = {
    primero: 'No hemos podido cobrar tu suscripción',
    recordatorio: 'Tu suscripción sigue sin cobrarse',
    restriccion: 'Tu cuenta podría restringirse si el pago no se completa',
  } as const;
  const parrafos = [
    p.fase === 'primero'
      ? `No hemos podido cobrar la suscripción de ${p.estudioNombre} al plan ${p.plan}${importe}.`
      : `Seguimos sin poder cobrar la suscripción de ${p.estudioNombre} al plan ${p.plan}${importe}.`,
    p.motivo ?? 'Suele pasar por una tarjeta caducada o sin fondos.',
  ];
  if (p.fase === 'restriccion') {
    parrafos.push('Si el pago no se completa, podríamos tener que restringir el acceso a tu cuenta. Actualizar la tarjeta lleva un minuto y lo evita.');
  }
  return correoTentare({
    preheader: `Problema con el cobro de tu plan ${p.plan}`,
    antetitulo: 'Tu suscripción',
    titular: titulares[p.fase],
    parrafos,
    agenda: p.proximoIntento
      ? { titulo: 'Qué pasa ahora', filas: [
          { cuando: p.proximoIntento, que: 'Stripe lo vuelve a intentar solo.' },
          { cuando: 'Antes de esa fecha', que: 'Actualiza la tarjeta para que el cobro salga.' },
        ] }
      : null,
    boton: { href: p.urlActualizar, texto: 'Actualizar la tarjeta' },
    nota: 'También desde tu panel: Suscripción → «Facturas y tarjeta».',
    acento: TENTARE.alerta,
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}

export function correoEstudioVencido(p: {
  fase: 'aviso_30' | 'aviso_baja' | 'aviso_final';
  /** Por qué el estudio se ha quedado sin contrato. Sin él, la prueba vencida (lo de siempre). */
  motivo?: 'prueba_vencida' | 'baja';
  estudioNombre: string;
  /** Ya formateada («24 de noviembre de 2026»). */
  fechaPurga: string;
  /**
   * ¿Está ARMADO el borrado automático? El texto lo lee una persona real y es
   * una declaración sobre SUS datos: con el interruptor apagado, «el 24 de
   * noviembre borraremos» es falso. Prometer un borrado que no ocurre es tan
   * malo como borrar sin avisar.
   */
  purgaArmada: boolean;
  urlSuscripcion: string;
  urlExportar: string;
}): string {
  const final = p.fase === 'aviso_final';
  const baja = (p.motivo ?? (p.fase === 'aviso_baja' ? 'baja' : 'prueba_vencida')) === 'baja';
  // Lo que de verdad borra `purgar_estudio_vencido`: los datos de las clientas
  // y del equipo. La cuenta y las facturas se conservan.
  const queSeBorra = 'los datos personales de tus clientes y de tu equipo, con notas, mensajes y copias de seguridad';
  const queDiceLaFecha = !final
    ? baja
      ? p.purgaArmada
        ? `Hasta ese día puedes descargar todos los datos del estudio. Después borraremos ${queSeBorra}.`
        : 'Conservamos sus datos hasta ese día para que puedas descargarlos. Desde hoy ya no hacemos copias de seguridad nuevas del estudio.'
      : 'Conservamos sus datos hasta ese día. Desde hoy ya no hacemos copias de seguridad nuevas del estudio.'
    : p.purgaArmada
      ? `Ese día borraremos ${queSeBorra}.`
      : 'A partir de ese día los datos personales de tus clientes y de tu equipo quedan listos para borrarse.';
  // Lo que lleva la descarga, en una frase. Si cambia lo que exporta
  // /api/exportar/mis-datos, cambia aquí.
  const queLleva = 'un CSV por tabla con clientes, reservas, cobros, ficha de salud, notas y consentimientos';
  const exportar = { href: p.urlExportar, texto: 'Descargar los datos del estudio' };
  return correoTentare({
    preheader: baja
      ? `Datos de ${p.estudioNombre}: puedes descargarlos hasta el ${p.fechaPurga}`
      : `Datos de ${p.estudioNombre}: se conservarán hasta el ${p.fechaPurga}`,
    antetitulo: final ? 'Último aviso' : 'Tu estudio',
    titular: final
      ? 'Último aviso sobre los datos de tu estudio'
      : baja ? 'Descarga los datos de tu estudio' : 'Tus datos se conservarán hasta una fecha',
    parrafos: [baja
      ? `La suscripción de ${p.estudioNombre} a Tentare ha terminado.`
      : `La prueba gratuita de ${p.estudioNombre} terminó y el estudio no tiene un plan activo.`],
    destacado: { titulo: p.fechaPurga, texto: queDiceLaFecha },
    // En una baja lo primero es llevarse los datos; en una prueba, elegir plan.
    boton: baja ? exportar : { href: p.urlSuscripcion, texto: 'Elegir un plan' },
    enlace: baja ? { href: p.urlSuscripcion, texto: 'Reactivar la suscripción' } : exportar,
    nota: baja
      ? `La descarga es ${queLleva}. Si reactivas la suscripción antes de esa fecha, todo queda como estaba. Las facturas y lo que la ley obliga a guardar se conservan durante el plazo legal.`
      : `Si eliges un plan, todo queda como estaba. Si no, descarga tus datos antes de esa fecha: ${queLleva}. Las facturas y lo que la ley obliga a guardar se conservan durante el plazo legal.`,
    acento: final ? TENTARE.alerta : null,
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}

/**
 * Confirmación del borrado de los datos de un estudio sin contrato (contrato de
 * encargo, «se le acredita por correo»). Dice lo que borra de verdad
 * `purgar_estudio_vencido` y lo que se conserva bloqueado por ley.
 */
export function correoDatosBorrados(p: { estudioNombre: string; fecha: string }): string {
  return correoTentare({
    preheader: `Confirmación del borrado de los datos de ${p.estudioNombre}`,
    antetitulo: 'Tu estudio',
    titular: 'Hemos borrado los datos de tu estudio',
    parrafos: [
      `El ${p.fecha} borramos de Tentare los datos personales de los clientes y del equipo de ${p.estudioNombre}: sus fichas quedan anonimizadas, y se han borrado la salud, las notas, los mensajes, las credenciales de las integraciones y las copias de seguridad.`,
    ],
    nota: 'Conservamos bloqueados, solo durante el plazo que marca la ley, las facturas, los recibos, los registros de facturación y los mandatos SEPA. Este correo es la confirmación del borrado: guárdalo si lo necesitas.',
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}

// Con qué acceso entra, dicho como lo dice Equipo (`ETIQUETA_ROL`). La
// instructora trabaja en la app del estudio, no en el panel.
const ACCESO_POR_ROL: Record<string, { como: string; donde: string }> = {
  PROPIETARIO: { como: 'propietaria', donde: 'al panel' },
  MANAGER: { como: 'responsable de sede', donde: 'al panel' },
  RECEPCION: { como: 'recepción', donde: 'al panel' },
  INSTRUCTOR: { como: 'instructora', donde: 'a la app' },
};

export function correoAccesoActivado(p: {
  nombre: string;
  /** El rol de su ficha: lo que puede ver y hacer desde ahora. */
  rol: string;
  /** Con qué correo ha entrado. */
  emailCuenta: string | null;
  estudioNombre: string;
  /** /equipo en el despliegue desde el que se manda. */
  urlEquipo: string;
}): string {
  const acceso = ACCESO_POR_ROL[p.rol] ?? { como: null, donde: 'al panel' };
  return correoTentare({
    preheader: `${p.nombre} ya puede entrar ${acceso.donde} de ${p.estudioNombre}`,
    antetitulo: 'Tu equipo',
    titular: `${p.nombre} ya tiene acceso`,
    parrafos: [
      acceso.como
        ? `${p.nombre} ha creado su cuenta y ya puede entrar ${acceso.donde} de ${p.estudioNombre} como ${acceso.como}.`
        : `${p.nombre} ha creado su cuenta y ya puede entrar ${acceso.donde} de ${p.estudioNombre}.`,
    ],
    // Va destacado para que se vea de un vistazo quién ha entrado. Desde el
    // 13-oct-2026 solo se entra con el correo de la ficha, así que es el mismo.
    destacado: p.emailCuenta ? { titulo: 'Ha entrado con este correo', texto: p.emailCuenta } : null,
    boton: { href: p.urlEquipo, texto: 'Ver mi equipo' },
    nota: 'Si no esperabas este acceso, entra en Equipo y dale de baja: se le retira al momento.',
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}

/**
 * El código del segundo paso al entrar al panel (lib/auth/codigo-correo-reglas.ts).
 * Lo recibe quien entra, sea cual sea su papel en el estudio: por eso el motivo
 * habla de su cuenta y no de «la propietaria». El código no va en el asunto ni
 * en el preheader: se leería en la pantalla bloqueada del móvil.
 */
export function correoCodigoAcceso(p: { codigo: string; minutos: number }): string {
  const legible = `${p.codigo.slice(0, 3)} ${p.codigo.slice(3)}`;
  return correoTentare({
    preheader: `Para terminar de entrar a tu panel. Caduca en ${p.minutos} minutos.`,
    antetitulo: 'Tu acceso',
    titular: 'Tu código para entrar',
    parrafos: [`Escríbelo en la pantalla de Tentare para terminar de entrar al panel. Caduca en ${p.minutos} minutos y solo sirve una vez.`],
    destacado: { titulo: 'Código', texto: legible },
    nota: 'Si no estabas entrando tú, alguien tiene tu contraseña: cámbiala ya con «He olvidado mi contraseña» en la pantalla de entrar. No compartas este código: nadie de Tentare te lo pedirá nunca.',
    motivo: 'Te escribimos porque alguien acaba de entrar con tu contraseña a tu cuenta de Tentare, que tiene la verificación en dos pasos activada.',
  });
}

/**
 * El código para cambiar el email o la contraseña desde la app (lib/cuenta/cambio-acceso.ts).
 *   · 'contrasena': al email de la cuenta.
 *   · 'email_actual' / 'email_nuevo': el cambio de email lleva uno a cada buzón.
 */
export function correoCodigoCambioCuenta(p: { codigo: string; minutos: number; que: 'contrasena' | 'email_actual' | 'email_nuevo' }): string {
  const legible = `${p.codigo.slice(0, 3)} ${p.codigo.slice(3)}`;
  const titular = p.que === 'contrasena' ? 'Tu código para cambiar la contraseña' : 'Tu código para cambiar el email';
  const parrafo = p.que === 'email_nuevo'
    ? 'Escríbelo en la app para confirmar que este será el nuevo email de tu cuenta de Tentare.'
    : p.que === 'email_actual'
      ? 'Escríbelo en la app para confirmar que quieres cambiar el email de tu cuenta de Tentare.'
      : 'Escríbelo en la app para poner una contraseña nueva en tu cuenta de Tentare.';
  return correoTentare({
    preheader: `${titular}. Caduca en ${p.minutos} minutos.`,
    antetitulo: 'Tu cuenta',
    titular,
    parrafos: [`${parrafo} Caduca en ${p.minutos} minutos y solo sirve una vez.`],
    destacado: { titulo: 'Código', texto: legible },
    nota: p.que === 'email_nuevo'
      ? 'Si no has pedido tú este cambio, ignora este correo: sin el código no se cambia nada.'
      : 'Si no lo has pedido tú, ignora este correo y cambia tu contraseña: sin el código no se cambia nada. No compartas este código: nadie de Tentare te lo pedirá nunca.',
    motivo: 'Te escribimos porque alguien ha pedido cambiar el acceso a tu cuenta de Tentare.',
  });
}

/** Aviso, ya hecho el cambio, al email de la cuenta (el antiguo, si lo que cambió fue el email). */
export function correoAvisoCambioCuenta(p: { que: 'contrasena' | 'email'; emailNuevo?: string }): string {
  return correoTentare({
    preheader: p.que === 'contrasena' ? 'Se ha cambiado la contraseña de tu cuenta.' : 'Se ha cambiado el email de tu cuenta.',
    antetitulo: 'Tu cuenta',
    titular: p.que === 'contrasena' ? 'Tu contraseña ha cambiado' : 'Tu email ha cambiado',
    parrafos: [p.que === 'contrasena'
      ? 'Acabas de poner una contraseña nueva en tu cuenta de Tentare. Hemos cerrado la sesión en tus otros dispositivos.'
      : `Desde ahora entras en Tentare con ${p.emailNuevo ?? 'tu email nuevo'}. Este email ya no sirve para entrar.`],
    nota: 'Si no has sido tú, escríbenos cuanto antes a soporte@tentare.app desde este email.',
    motivo: 'Te escribimos porque se ha cambiado el acceso a tu cuenta de Tentare.',
  });
}

export function correoInformeMensual(p: {
  propietariaNombre?: string;
  estudioNombre: string;
  periodoTexto: string;
  clases: number;
  ingresos: string;
  ocupacion: string;
  dias: { cuando: string; que: string }[];
  /** /rendimiento en el despliegue desde el que se manda. */
  urlRendimiento: string;
}): string {
  return correoTentare({
    preheader: `${p.estudioNombre}: clases, ingresos y ocupación de ${p.periodoTexto}`,
    antetitulo: `Informe mensual · ${p.periodoTexto}`,
    titular: 'Así fue el mes en tu estudio',
    parrafos: [
      `${p.propietariaNombre ? `Hola ${p.propietariaNombre},` : 'Hola,'} aquí tienes el resumen de actividad de ${p.estudioNombre} durante ${p.periodoTexto.toLowerCase()}.`,
    ],
    agenda: { titulo: 'Clases y ocupación por día de la semana', filas: p.dias },
    cifras: [
      { valor: String(p.clases), etiqueta: 'Clases impartidas' },
      { valor: p.ingresos, etiqueta: 'Ingresos netos cobrados' },
      { valor: p.ocupacion, etiqueta: 'Ocupación global' },
    ],
    boton: { href: p.urlRendimiento, texto: 'Abrir Rendimiento' },
    nota: 'Los ingresos son cobros recibidos menos devoluciones registradas. La ocupación cuenta plazas confirmadas o con asistencia en clases no canceladas. Este informe se envía una vez al mes.',
    motivo: `Te escribimos porque eres el propietario de ${p.estudioNombre} en Tentare.`,
  });
}
