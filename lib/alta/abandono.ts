// ─────────────────────────────────────────────────────────────────────────────
// Altas de estudio sin terminar — lógica pura (sin red ni Supabase), para que
// `abandono.test.ts` pruebe exactamente lo que corre en el cron y en /interno.
//
// De dónde salen los datos: `public.altas_estudio` (una fila por cuenta que
// empezó un alta de estudio; ver la migración 20261001195938) cruzada por
// `altas_estudio_detalle()` con `auth.users` (¿confirmó el email?) y `studios`
// (¿llegó a tener estudio?). El PASO no se guarda: se deriva aquí, de una sola
// forma, para que el correo y la lista del fundador no puedan contar dos
// historias distintas sobre la misma persona.
//
// Quién recibe el correo no se adivina por exclusión («cuenta sin estudio»):
// una cuenta sin estudio puede ser una socia del portal o una instructora
// invitada. Solo existe fila para quien empezó el alta EN /crear-estudio, y
// aun así el correo exige además intención (llegó a crear la cuenta, o con
// sesión pasó del primer paso).
// ─────────────────────────────────────────────────────────────────────────────

import { TRIAL_DIAS } from '../billing/trial.ts';
import { VERSIONES_ALTA, type VersionAlta } from './embudo.ts';

export type OrigenAlta = 'registro' | 'con_sesion';

/** ¿Nació con el alta de una sola pantalla? 'v1' (o desconocida) = la que hubo hasta el 21-oct-2026. */
export function esAltaNueva(version: string | null | undefined): boolean {
  return version === 'v2' || version === 'v2_prueba';
}

/** `altas_estudio.version` leída de una fila, con 'v1' para lo que no se reconozca. */
export function versionDeFila(v: unknown): VersionAlta {
  return (VERSIONES_ALTA as readonly unknown[]).includes(v) ? (v as VersionAlta) : 'v1';
}

/** Dónde está cada alta, en el orden en que se recorre el alta. */
export const PASOS_ABANDONO = [
  'formulario_estudio', // con sesión (Google, Apple): aún no ha escrito el nombre de su estudio
  'formulario_plan', // con sesión, pulsó con el nombre puesto y no llegó a crearse
  'email_sin_confirmar', // cuenta creada, el código de 6 cifras sin escribir
  'estudio_sin_crear', // email confirmado, el estudio no llegó a montarse
  'error_estudio', // pulsó para montarlo y falló
  'terminada', // tiene estudio
] as const;
export type PasoAbandono = (typeof PASOS_ABANDONO)[number];

export const ETIQUETA_PASO: Record<PasoAbandono, string> = {
  formulario_estudio: 'Entró con su cuenta, sin decir su estudio',
  formulario_plan: 'Escribió su estudio, sin crearse',
  email_sin_confirmar: 'Código del email sin escribir',
  estudio_sin_crear: 'Email confirmado, sin crear el estudio',
  error_estudio: 'Falló al crear el estudio',
  terminada: 'Terminada',
};

/** Una fila de `altas_estudio_detalle()`, ya en camelCase. */
export interface AltaEstudio {
  authUserId: string;
  email: string | null;
  origen: OrigenAlta;
  estudioNombre: string | null;
  iniciadaEn: string;
  emailConfirmadoEn: string | null;
  planEn: string | null;
  errorEstudioEn: string | null;
  errorEstudioIntentos: number;
  estudioCreadoEn: string | null;
  esEquipo: boolean;
  avisadoAntes: boolean;
  recordatorioReclamadoEn: string | null;
  recordatorioEnviadoEn: string | null;
  recordatorioPaso: string | null;
  recordatorioIntentos: number;
  recordatorioDescartado: string | null;
  /** Con qué alta empezó (`altas_estudio.version`). */
  version: VersionAlta;
}

/** El último paso alcanzado y desde cuándo está ahí. */
export function pasoDeAlta(a: AltaEstudio): { paso: PasoAbandono; desde: string } {
  if (a.estudioCreadoEn) return { paso: 'terminada', desde: a.estudioCreadoEn };
  if (a.errorEstudioEn) return { paso: 'error_estudio', desde: a.errorEstudioEn };
  if (a.origen === 'registro') {
    return a.emailConfirmadoEn
      ? { paso: 'estudio_sin_crear', desde: a.emailConfirmadoEn }
      : { paso: 'email_sin_confirmar', desde: a.iniciadaEn };
  }
  return a.planEn
    ? { paso: 'formulario_plan', desde: a.planEn }
    : { paso: 'formulario_estudio', desde: a.iniciadaEn };
}

const HORA_MS = 3_600_000;
/** «Cuando pase 1 día sin haber creado el estudio.» */
export const HORAS_HASTA_RECORDATORIO = 24;
/**
 * Pasada una semana ya no se escribe: un «te falta un paso» de hace un mes se
 * lee como spam, y el plazo cubre de sobra un cron caído un día entero.
 */
export const DIAS_MAXIMO_RECORDATORIO = 7;
/** Envíos fallidos antes de dejarlo estar (cada intento es una pasada horaria). */
export const MAX_INTENTOS_RECORDATORIO = 3;

export type MotivoSinRecordatorio =
  | 'ya_enviado'
  | 'aviso_antiguo'
  | 'terminada'
  | 'es_equipo'
  | 'sin_email'
  | 'fuera_de_plazo'
  | 'envio_fallido'
  // No definitivos: puede cambiar en la siguiente pasada.
  | 'aun_no'
  | 'sin_intencion';

export type DecisionRecordatorio =
  | { enviar: true; paso: Exclude<PasoAbandono, 'terminada' | 'formulario_estudio'> }
  | { enviar: false; motivo: MotivoSinRecordatorio; definitivo: boolean };

/**
 * ¿Se le manda el correo ahora? Un solo correo por persona: cualquier rastro de
 * envío (hecho o en curso) lo descarta. `definitivo` = el cron lo apunta y no
 * vuelve a mirar esta fila nunca más.
 */
export function decidirRecordatorio(a: AltaEstudio, ahoraMs: number): DecisionRecordatorio {
  const no = (motivo: MotivoSinRecordatorio, definitivo = true): DecisionRecordatorio =>
    ({ enviar: false, motivo, definitivo });

  if (a.recordatorioEnviadoEn || a.recordatorioReclamadoEn) return no('ya_enviado');
  if (a.recordatorioDescartado) return no(a.recordatorioDescartado as MotivoSinRecordatorio);
  if (a.avisadoAntes) return no('aviso_antiguo');
  if (a.recordatorioIntentos >= MAX_INTENTOS_RECORDATORIO) return no('envio_fallido');

  const { paso } = pasoDeAlta(a);
  if (paso === 'terminada') return no('terminada');
  // Ya trabaja en un estudio (la invitaron mientras tanto): no es un alta.
  if (a.esEquipo) return no('es_equipo');
  // Un dominio de ejemplo (example.com…) lo descarta quien envía, igual que
  // el resto de correos del repo (`esDominioReservado`).
  if (!a.email) return no('sin_email');

  const horas = (ahoraMs - Date.parse(a.iniciadaEn)) / HORA_MS;
  if (!Number.isFinite(horas)) return no('fuera_de_plazo');
  if (horas > DIAS_MAXIMO_RECORDATORIO * 24) return no('fuera_de_plazo');
  if (horas < HORAS_HASTA_RECORDATORIO) return no('aun_no', false);
  // Con sesión y sin haber escrito ni el nombre: /login la mandó aquí al entrar
  // con Google, pero no ha dicho que quiera montar un estudio. Ni una palabra.
  if (paso === 'formulario_estudio') return no('sin_intencion', false);

  return { enviar: true, paso };
}

/** Clave de idempotencia de Resend: la misma persona, el mismo correo, siempre. */
export function claveIdempotenciaRecordatorio(authUserId: string): string {
  return `alta-sin-terminar/${authUserId}`;
}

// ── El texto, según dónde se quedó ──────────────────────────────────────────

export interface ContenidoRecordatorio {
  asunto: string;
  preheader: string;
  titular: string;
  parrafos: string[];
  boton: { href: string; texto: string };
  nota: string;
}

/**
 * Todos los botones van a /login, y es a propósito: es la única puerta que
 * retoma el alta en CUALQUIER dispositivo. Con el email sin confirmar enseña
 * la pantalla del código con «Reenviar código» (el de ayer caducó a los
 * minutos); confirmado y sin estudio, lleva a «Tu estudio» con la sesión
 * abierta. /crear-estudio a pelo obligaría a rellenar todo otra vez en otro
 * móvil, y una contraseña nueva ahí NO cambia la de una cuenta sin confirmar.
 *
 * El nombre del estudio se pregunta DESPUÉS del código (27-dic-2026): ningún
 * texto dice que «se monta solo con lo que ya nos contaste», porque a quien se
 * quedó en el código todavía no se le ha preguntado nada.
 */
export function contenidoRecordatorio(
  paso: Exclude<PasoAbandono, 'terminada' | 'formulario_estudio'>,
  alta: Pick<AltaEstudio, 'estudioNombre'>,
  baseUrl: string,
  /** Founding Studio gratis para las altas nuevas (lib/alta/founding-gratis-alta.ts):
   *  no hay prueba, se empieza gratis. */
  { foundingGratis = false }: { foundingGratis?: boolean } = {},
): ContenidoRecordatorio {
  const estudio = alta.estudioNombre?.trim() || 'tu estudio';
  const href = `${baseUrl.replace(/\/+$/, '')}/login`;
  const nota = 'Es el único correo que te mandamos sobre esto. Si no fuiste tú, ignóralo.';
  const seguir = 'Entra con tu cuenta y sigues donde lo dejaste: el nombre de tu estudio y poco más. Es menos de un minuto.';

  switch (paso) {
    case 'email_sin_confirmar':
      return {
        asunto: `Te falta un código para abrir ${estudio}`,
        preheader: 'Pide un código nuevo y sigue donde lo dejaste: es menos de un minuto.',
        titular: 'Te falta confirmar tu email',
        parrafos: [
          `Empezaste a dar de alta ${estudio} en Tentare y te mandamos un código de 6 cifras para confirmar tu email. Ese código caduca a los pocos minutos, así que lo más fácil es pedir uno nuevo.`,
          'Entra con tu email y la contraseña que elegiste, pulsa «Reenviar código» y escríbelo. Después solo queda el nombre de tu estudio y poco más.',
        ],
        boton: { href, texto: 'Pedir un código nuevo' },
        nota: 'Es el único correo que te mandamos sobre esto. Si no fuiste tú, ignóralo: sin el código, la cuenta no se activa.',
      };
    case 'estudio_sin_crear':
      return {
        asunto: `${estudio} está a un paso de estar listo`,
        preheader: 'Tu email ya está confirmado: queda menos de un minuto.',
        titular: 'Tu estudio está a un paso',
        parrafos: [`Confirmaste tu email, pero ${estudio} no llegó a crearse.`, seguir],
        boton: { href, texto: 'Entrar y terminarlo' },
        nota,
      };
    case 'error_estudio':
      return {
        asunto: `No pudimos crear ${estudio}: ya puedes terminarlo`,
        preheader: 'Fue un fallo nuestro, no tuyo. Entra y lo terminamos.',
        titular: 'Algo falló al crear tu estudio',
        parrafos: [`Pulsaste para crear ${estudio} y algo falló de nuestro lado. Fue un fallo nuestro, no tuyo.`, seguir],
        boton: { href, texto: 'Entrar y terminarlo' },
        nota,
      };
    case 'formulario_plan':
      // Con la sesión ya abierta pulsó para crearlo y no llegó a terminar.
      return {
        asunto: `Te falta un paso para crear ${estudio}`,
        preheader: foundingGratis ? 'Empiezas gratis, sin tarjeta.' : `Son ${TRIAL_DIAS} días gratis, sin tarjeta.`,
        titular: 'Te falta un paso',
        parrafos: [
          `Empezaste a crear ${estudio} en Tentare, pero no llegaste a terminar el alta.`,
          `${foundingGratis ? 'Empiezas gratis, con todo menos varias sedes, sin tarjeta y sin permanencia.' : `Son ${TRIAL_DIAS} días gratis, sin tarjeta y sin permanencia.`} ${seguir}`,
        ],
        boton: { href, texto: 'Terminar el alta' },
        nota,
      };
  }
}

// ── Lo que manda la pantalla de alta a /api/alta/progreso ──────────────────

export type EventoProgreso = 'inicio' | 'plan' | 'error_estudio';

/** La forma de `altas_estudio.condiciones_version` (el mismo patrón que el CHECK de 20261021102626). */
export const FORMATO_CONDICIONES = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

export interface EventoProgresoLeido {
  evento: EventoProgreso;
  estudio: string | null;
  /**
   * Con la sesión ya abierta (sin signUp, así que sin trigger de auth.users):
   * con qué alta empezó, solo si es la nueva. La de siempre no lo manda y la
   * fila se queda con su 'v1' de serie.
   */
  version: 'v2' | 'v2_prueba' | null;
  /** La versión de los textos legales que aceptó al pulsar «Crear mi estudio» (alta nueva). */
  condiciones: string | null;
}

/**
 * Valida el cuerpo de `/api/alta/progreso`. Nada de PII: un evento y, si acaso,
 * el nombre del estudio, la versión del alta y la de los textos legales. Lo que
 * no tiene su forma se tira (null), nunca rompe el evento.
 */
export function leerEventoProgreso(cuerpo: unknown): EventoProgresoLeido | null {
  if (!cuerpo || typeof cuerpo !== 'object') return null;
  const { evento, estudio, version, condiciones } = cuerpo as Record<string, unknown>;
  if (evento !== 'inicio' && evento !== 'plan' && evento !== 'error_estudio') return null;
  const nombre = typeof estudio === 'string' ? estudio.trim().slice(0, 120) : '';
  return {
    evento,
    estudio: nombre || null,
    version: version === 'v2' || version === 'v2_prueba' ? version : null,
    condiciones: typeof condiciones === 'string' && FORMATO_CONDICIONES.test(condiciones) ? condiciones : null,
  };
}

// ── Para /interno ───────────────────────────────────────────────────────────

export interface FilaAltaInterno {
  authUserId: string;
  email: string | null;
  estudio: string | null;
  origen: OrigenAlta;
  iniciadaEn: string;
  paso: PasoAbandono;
  pasoDesde: string;
  correoEnviadoEn: string | null;
  correoPaso: string | null;
  correoNoSeEnvia: string | null;
  terminoTrasCorreo: boolean;
}

export function filaParaInterno(a: AltaEstudio): FilaAltaInterno {
  const { paso, desde } = pasoDeAlta(a);
  return {
    authUserId: a.authUserId,
    email: a.email,
    estudio: a.estudioNombre,
    origen: a.origen,
    iniciadaEn: a.iniciadaEn,
    paso,
    pasoDesde: desde,
    correoEnviadoEn: a.recordatorioEnviadoEn,
    correoPaso: a.recordatorioPaso,
    correoNoSeEnvia: a.recordatorioEnviadoEn ? null : a.recordatorioDescartado,
    terminoTrasCorreo: !!(a.estudioCreadoEn && a.recordatorioEnviadoEn
      && Date.parse(a.estudioCreadoEn) > Date.parse(a.recordatorioEnviadoEn)),
  };
}

/** Cuántas hay en cada paso, y cuántas terminaron después del correo. */
export function resumirAltas(filas: readonly FilaAltaInterno[]) {
  const porPaso = Object.fromEntries(PASOS_ABANDONO.map((p) => [p, 0])) as Record<PasoAbandono, number>;
  let correos = 0;
  let terminaronTrasCorreo = 0;
  for (const f of filas) {
    porPaso[f.paso] += 1;
    if (f.correoEnviadoEn) correos += 1;
    if (f.terminoTrasCorreo) terminaronTrasCorreo += 1;
  }
  return { total: filas.length, porPaso, correos, terminaronTrasCorreo };
}

/** De la fila cruda de la RPC (snake_case) al tipo de aquí. */
export function altaDesdeFila(f: Record<string, unknown>): AltaEstudio {
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    authUserId: String(f.auth_user_id),
    email: s(f.email),
    origen: f.origen === 'con_sesion' ? 'con_sesion' : 'registro',
    estudioNombre: s(f.estudio_nombre),
    iniciadaEn: String(f.iniciada_en),
    emailConfirmadoEn: s(f.email_confirmado_en),
    planEn: s(f.plan_en),
    errorEstudioEn: s(f.error_estudio_en),
    errorEstudioIntentos: Number(f.error_estudio_intentos ?? 0),
    estudioCreadoEn: s(f.estudio_creado_en),
    esEquipo: f.es_equipo === true,
    avisadoAntes: f.avisado_antes === true,
    recordatorioReclamadoEn: s(f.recordatorio_reclamado_en),
    recordatorioEnviadoEn: s(f.recordatorio_enviado_en),
    recordatorioPaso: s(f.recordatorio_paso),
    recordatorioIntentos: Number(f.recordatorio_intentos ?? 0),
    recordatorioDescartado: s(f.recordatorio_descartado),
    // `altas_estudio_detalle()` no la devuelve todavía: la pone quien la lee de
    // la propia fila (el cron, al reclamarla). Sin ella, el alta de siempre.
    version: versionDeFila(f.version),
  };
}
