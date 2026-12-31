// Reservar por WhatsApp (huecos → confirmar; por actividad si hay muchos), sobre el motor que ya existe.
//
// Este módulo SOLO decide qué se le dice y qué se le pide a continuación. No reserva, no cobra, no mira saldos: todo eso lo
// hacen los `Puertos`, que en producción son `crearReservaPublica`, `comprobarPlazaAntesDeCobrar`, el checkout de Stripe y
// `solicitarPlazaFijaAlumna` (las mismas funciones que la app de la alumna). Sin estado: cada botón lleva en su `id` lo que
// hace y sobre qué clase; un botón viejo se vuelve a comprobar entero (el id nunca autoriza nada).
//
// Regla de oro de los textos: «Reserva confirmada» SOLO se dice cuando el motor devolvió la reserva CONFIRMADA; una petición
// es «Solicitud enviada»; un pago pendiente es «pago pendiente», nunca «reservada».
//
// PURO: sin base de datos ni red (se prueba con `node --test`).
import type { MensajeEntrante } from './dialogo.ts';
import { cuandoCorto, textos as textosCancelar } from './dialogo.ts';
import { euros, horaCorta } from './enlaces.ts';

// ── Intención ────────────────────────────────────────────────────────────────────────────────────
/** `r` = reservar, `f` = pedir plaza fija. */
export type Modo = 'r' | 'f';

export type Paso =
  | { t: 'menu' }
  | { t: 'inicio'; modo: Modo }
  /** Huecos de golpe, opcionalmente de un día (YYYY-MM-DD de Madrid) y cerca de una hora (minutos desde las 00:00). */
  | { t: 'huecos'; dia?: string; minutos?: number }
  | { t: 'por-actividad' }
  | { t: 'actividad'; modo: Modo; tipoId: string }
  | { t: 'dia'; modo: Modo; tipoId: string; dia: string }
  | { t: 'sesion'; modo: Modo; sesionId: string }
  | { t: 'confirmar'; modo: Modo; sesionId: string }
  | { t: 'espera'; sesionId: string }
  | { t: 'reservas' }
  | { t: 'anular'; reservaId: string }
  | { t: 'anular-ok'; reservaId: string }
  | { t: 'bono' }
  | { t: 'info' }
  | { t: 'humano' };

export const W = {
  menu: 'w:menu',
  inicio: (m: Modo) => `w:ini:${m}`,
  porActividad: 'w:act',
  actividad: (m: Modo, tipoId: string) => `w:act:${m}:${tipoId}`,
  dia: (m: Modo, tipoId: string, dia: string) => `w:dia:${m}:${tipoId}:${dia}`,
  sesion: (m: Modo, sesionId: string) => `w:ses:${m}:${sesionId}`,
  confirmar: (m: Modo, sesionId: string) => `w:ok:${m}:${sesionId}`,
  espera: (sesionId: string) => `w:esp:${sesionId}`,
  reservas: 'w:res',
  anular: (reservaId: string) => `w:an:${reservaId}`,
  anularOk: (reservaId: string) => `w:anok:${reservaId}`,
  bono: 'w:bono',
  info: 'w:info',
  humano: 'w:hum',
} as const;

const ID = '[A-Za-z0-9_-]{1,80}';
const DIA = '\\d{4}-\\d{2}-\\d{2}';
const RX = {
  ini: new RegExp(`^w:ini:([rf])$`),
  act: new RegExp(`^w:act:([rf]):(${ID})$`),
  dia: new RegExp(`^w:dia:([rf]):(${ID}):(${DIA})$`),
  ses: new RegExp(`^w:ses:([rf]):(${ID})$`),
  ok: new RegExp(`^w:ok:([rf]):(${ID})$`),
  esp: new RegExp(`^w:esp:(${ID})$`),
  an: new RegExp(`^w:an:(${ID})$`),
  anok: new RegExp(`^w:anok:(${ID})$`),
};

/** El `id` de lo que pulsó (botón o fila de lista), o el JSON de la respuesta de un WhatsApp Flow. */
export function pasoDeMensaje(m: MensajeEntrante & { interactive?: { nfm_reply?: { response_json?: string } } }): Paso | null {
  if (m.type === 'interactive') {
    const nfm = m.interactive?.nfm_reply?.response_json;
    if (nfm) return pasoDeFlow(nfm);
    const id = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id;
    return id ? pasoDeId(id) : null;
  }
  return null;
}

export function pasoDeId(id: string): Paso | null {
  if (id === W.menu) return { t: 'menu' };
  if (id === W.porActividad) return { t: 'por-actividad' };
  if (id === W.reservas) return { t: 'reservas' };
  if (id === W.bono) return { t: 'bono' };
  if (id === W.info) return { t: 'info' };
  if (id === W.humano) return { t: 'humano' };
  let r: RegExpExecArray | null;
  if ((r = RX.ini.exec(id))) return { t: 'inicio', modo: r[1] as Modo };
  if ((r = RX.act.exec(id))) return { t: 'actividad', modo: r[1] as Modo, tipoId: r[2] };
  if ((r = RX.dia.exec(id))) return { t: 'dia', modo: r[1] as Modo, tipoId: r[2], dia: r[3] };
  if ((r = RX.ses.exec(id))) return { t: 'sesion', modo: r[1] as Modo, sesionId: r[2] };
  if ((r = RX.ok.exec(id))) return { t: 'confirmar', modo: r[1] as Modo, sesionId: r[2] };
  if ((r = RX.esp.exec(id))) return { t: 'espera', sesionId: r[1] };
  if ((r = RX.an.exec(id))) return { t: 'anular', reservaId: r[1] };
  if ((r = RX.anok.exec(id))) return { t: 'anular-ok', reservaId: r[1] };
  return null;
}

/**
 * La respuesta de un WhatsApp Flow trae lo que la alumna eligió: SOLO se usa la clase (`sesion_id`); el resto (actividad, día,
 * hora) es presentación. Un Flow no autoriza nada: lo que llegue pasa por la misma confirmación que un botón.
 */
export function pasoDeFlow(responseJson: string): Paso | null {
  let o: unknown;
  try { o = JSON.parse(responseJson); } catch { return null; }
  const d = o as { sesion_id?: unknown; modo?: unknown } | null;
  const sesionId = typeof d?.sesion_id === 'string' && new RegExp(`^${ID}$`).test(d.sesion_id) ? d.sesion_id : null;
  if (!sesionId) return null;
  return { t: 'sesion', modo: d?.modo === 'f' ? 'f' : 'r', sesionId };
}

/** Un texto libre solo abre cosas que NO escriben; lo demás enseña el menú. */
export function pasoDeTexto(texto: string, ahora = new Date()): Paso {
  const t = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/\b(hablar|persona|humano|recepcion|llamar)/.test(t)) return { t: 'humano' };
  if (/\b(precio|tarifa|horario|cuanto cuesta)/.test(t)) return { t: 'info' };
  // Antes que «reservar»: «cancelar mi reserva» lleva las dos palabras, y cancelar solo abre la lista.
  if (/\b(cancel|anul|no voy|no puedo|no podre|no llego|mis reservas|mis clases)/.test(t)) return { t: 'reservas' };
  if (/\b(bono|saldo|sesiones|cuantas me quedan)/.test(t)) return { t: 'bono' };
  if (/\b(plaza fija|clase fija)/.test(t)) return { t: 'inicio', modo: 'f' };
  const dia = diaDicho(t, ahora);
  const minutos = horaDicha(t);
  if (dia !== undefined || minutos !== undefined) return { t: 'huecos', ...(dia !== undefined ? { dia } : {}), ...(minutos !== undefined ? { minutos } : {}) };
  if (/\b(reserv|apunt|quiero ir|hueco|clase)/.test(t)) return { t: 'inicio', modo: 'r' };
  return { t: 'menu' };
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
/** Suma días a una fecha YYYY-MM-DD (mediodía UTC: no le afecta el cambio de hora). */
const sumarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** «hoy», «mañana», «pasado mañana» o un día de la semana. `t` ya viene en minúsculas y sin acentos (mañana → manana). */
function diaDicho(t: string, ahora: Date): string | undefined {
  const hoy = diaDe(ahora.toISOString());
  if (/\bpasado manana\b/.test(t)) return sumarDias(hoy, 2);
  // «por la mañana» es un momento del día, no el día siguiente.
  if (/\bmanana\b/.test(t.replace(/\b(por la|de la|esta) manana\b/g, ''))) return sumarDias(hoy, 1);
  if (/\bhoy\b|\besta (tarde|noche|manana)\b/.test(t)) return hoy;
  const pedido = DIAS_SEMANA.findIndex((d) => new RegExp(`\\b${d}\\b`).test(t));
  if (pedido < 0) return undefined;
  const deHoy = new Date(`${hoy}T12:00:00Z`).getUTCDay();
  return sumarDias(hoy, (pedido - deHoy + 7) % 7);
}

/** «18:00», «18h», «a las 6» (de tarde) o «a las 6 de la mañana». Un número suelto no es una hora. */
function horaDicha(t: string): number | undefined {
  const m = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/.exec(t) ?? /\ba las? ([01]?\d|2[0-3])\b()/.exec(t) ?? /\b([01]?\d|2[0-3]) ?h\b()/.exec(t);
  if (!m) return undefined;
  let h = Number(m[1]);
  // En un estudio «a las 6» es por la tarde, salvo que diga que es por la mañana.
  if (h >= 1 && h <= 7 && !/\b(de|por) la manana\b/.test(t)) h += 12;
  return h * 60 + Number(m[2] || 0);
}

// ── Lo que sale ──────────────────────────────────────────────────────────────────────────────────
export type Accion =
  | { t: 'texto'; texto: string }
  | { t: 'botones'; texto: string; botones: { id: string; titulo: string }[] }
  | { t: 'lista'; texto: string; boton: string; seccion: string; filas: { id: string; titulo: string; descripcion?: string }[] }
  | { t: 'enlace'; texto: string; boton: string; url: string };

export interface Clase { sesionId: string; tipoId: string; tipo: string; inicioISO: string; ubicacion: string | null }

export type ResultadoReserva =
  | { ok: true; estado: string; gastado?: { nombre: string; quedan: number | null } }
  | { ok: false; codigo: string; error: string };

export type OfertaPago =
  | { tipo: 'enlace'; url: string; importeCentimos: number; expira: Date }
  | { tipo: 'no-disponible'; motivo: string };

export type PuertaCerrada = 'cerrado' | 'firma' | 'preguntas';
export type ResultadoFija = { ok: true; resuelta: boolean; mensaje?: string } | { ok: false; error: string };

export interface ReservaMia { reservaId: string; clase: Clase; enEspera: boolean; porAprobar?: boolean }
export interface BonoMio { nombre: string; quedan: number | null; caducaEl: string | null; repartido: boolean }
export type ResultadoAnular = { ok: true; tardia: boolean; bonoDevuelto: boolean } | { ok: false; error: string };
/** Lo que queda de una actividad en una cuota repartida, hasta el fin del periodo (la cuenta que usa el motor). */
export interface SaldoActividad { actividad: string; quedan: number; hasta: string }
/** Con qué se pagaría, según el motor, ANTES de confirmar. */
export type Cobertura =
  | { puede: true; origen: string; nombre?: string; quedan?: number | null }
  | { puede: false; codigo: string; error: string };
export interface DetalleReserva { cobertura: Cobertura; plazoHoras: number; reparto: SaldoActividad[] }
/** Ver `controlesWhatsapp` (interruptor.ts). */
export interface Controles { pago: boolean; plazaFija: boolean }

export interface Puertos {
  controles: Controles;
  estudio: { nombre: string; urlApp: string | null };
  socia: { nombre: string | null } | null;
  /** Clases de los próximos días CON plaza real para esta alumna (mismas reglas que reservar). */
  clasesConPlaza(): Promise<Clase[]>;
  /** Clases de los próximos días para pedir plaza fija (con o sin plaza libre). */
  clasesParaFija(): Promise<Clase[]>;
  clase(sesionId: string): Promise<Clase | null>;
  /** Lo que impide EMPEZAR a reservar o a pedir por aquí (suspensión, página oculta, firma, preguntas del alta). */
  puerta(modo: Modo, sesionId: string): Promise<PuertaCerrada | null>;
  /** El motor común, SIN lista de espera salvo `permitirEspera` (apuntarla es decisión de ella). */
  reservar(sesionId: string, o: { permitirEspera: boolean }): Promise<ResultadoReserva>;
  ofrecerPago(sesionId: string): Promise<OfertaPago>;
  permiteEspera(sesionId: string): Promise<boolean>;
  solicitarFija(sesionId: string): Promise<ResultadoFija>;
  /** Las próximas de ELLA en este estudio. Cancelar solo vale sobre una de estas. */
  misReservas(): Promise<ReservaMia[]>;
  anular(reservaId: string): Promise<ResultadoAnular>;
  /** Solo lectura. */
  detalle(sesionId: string): Promise<DetalleReserva>;
  saldoReparto(): Promise<SaldoActividad[]>;
  bonos(): Promise<BonoMio[]>;
  info(): Promise<{ proximas: Clase[]; tarifas: { nombre: string; precio: string; detalle: string | null }[]; enlace: string | null }>;
  pausarParaHumano(): Promise<{ avisado: boolean }>;
}

const MAX_FILAS = 10;
const recorta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const diaDe = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(iso)); // YYYY-MM-DD
const diaLargo = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
const horaDe = (iso: string) => horaCorta(new Date(iso));
const lineaClase = (c: Clase) => `*${c.tipo}*\n${cuandoCorto(c.inicioISO)}${c.ubicacion ? `\n📍 ${c.ubicacion}` : ''}`;

export const T = {
  saludo: (nombre: string | null, estudio: string) =>
    `¡Hola${nombre ? `, ${nombre}` : ''}! Soy el asistente de ${estudio}. ¿Qué quieres hacer?`,
  menu: [
    { id: W.inicio('r'), titulo: 'Reservar clase', descripcion: 'Ver los próximos huecos' },
    { id: W.reservas, titulo: 'Ver mis reservas', descripcion: 'Tus próximas clases y cancelar' },
    { id: W.bono, titulo: 'Consultar mi bono', descripcion: 'Lo que te queda' },
    { id: W.humano, titulo: 'Hablar con el estudio', descripcion: 'Te escribe una persona' },
  ],
  filaPlazaFija: { id: W.inicio('f'), titulo: 'Pedir plaza fija', descripcion: 'Tu hueco fijo cada semana' },
  sinReservas: 'No tienes ninguna clase próxima reservada.',
  elegirReserva: 'Estas son tus próximas clases. Toca una si quieres cancelarla.',
  noEsta: 'Esa reserva ya no está entre tus próximas clases.',
  sinBono: 'No veo ningún bono ni cuota activos a tu nombre.',
  bonos: (bs: BonoMio[]) => bs.map((b) => {
    // Una cuota repartida por actividad no tiene UN contador: dar uno sería decir un saldo falso.
    if (b.repartido) return `*${b.nombre}*\nSesiones repartidas por actividad: el detalle está en tu app.${b.caducaEl ? ` Caduca el ${diaDeCaducidad(b.caducaEl)}.` : ''}`;
    if (b.quedan == null) return `*${b.nombre}*\nActiva.`;
    const caduca = b.caducaEl ? ` · caduca el ${diaDeCaducidad(b.caducaEl)}` : '';
    return `*${b.nombre}*\n${b.quedan === 1 ? 'Te queda 1 sesión' : `Te quedan ${b.quedan} sesiones`}${caduca}`;
  }).join('\n\n'),
  avisoPlazo: 'Si ya ha pasado el plazo de cancelación del estudio, la sesión puede no devolverse o haber penalización.',
  plazaFijaAqui: 'La plaza fija todavía no se pide por aquí.',
  sinPagoAqui: (urlApp: string | null) =>
    `No tienes bono ni cuota que cubra esta clase, y por aquí no se cobra.${urlApp ? ` Puedes verlo en tu app: ${urlApp}` : ' Habla con el estudio.'}`,
  sinClases: 'No hay clases con plaza en los próximos días. Si quieres, el estudio puede avisarte cuando se libere alguna: pulsa «Hablar con el estudio».',
  sinClasesFija: 'No encuentro clases para pedir plaza fija en los próximos días. Habla con el estudio.',
  huecos: 'Estos son los próximos huecos. Toca el que quieras.',
  huecosDelDia: (dia: string) => `Huecos del ${dia}. Toca el que quieras.`,
  sinHuecosEseDia: (dia: string) => `El ${dia} no quedan huecos. Estos son los siguientes:`,
  elegirActividad: (modo: Modo) => (modo === 'r' ? '¿Qué clase quieres reservar?' : '¿De qué clase quieres tu plaza fija?'),
  elegirDia: (tipo: string) => `*${tipo}*: ¿qué día?`,
  elegirHora: (tipo: string, dia: string) => `*${tipo}* · ${dia}. ¿A qué hora?`,
  resumen: (modo: Modo, c: Clase) =>
    `${modo === 'r' ? 'Vas a reservar' : 'Vas a pedir plaza fija en'}:\n\n${lineaClase(c)}\n\n¿Lo confirmo?`,
  // Enlace y no QR: el chat se puede reenviar, y la app pide entrar con su cuenta antes de enseñar nada.
  confirmada: (c: Clase, saldo: string | null = null, urlApp: string | null = null) =>
    `✅ Reserva confirmada\n\n${lineaClase(c)}${saldo ? `\n\n${saldo}` : ''}${urlApp ? `\n\nVerla en tu app (con tu QR de entrada): ${urlApp}/mis-reservas` : ''}`,
  pendienteAprobacion: (c: Clase) =>
    `Solicitud enviada. El estudio tiene que aprobar esta reserva y te avisará. Todavía NO está confirmada.\n\n${lineaClase(c)}`,
  enEspera: (c: Clase) => `Estás en la lista de espera de:\n\n${lineaClase(c)}\n\nSi se libera una plaza te avisamos. Todavía NO tienes plaza.`,
  llena: (c: Clase) => `Esta clase se acaba de llenar:\n\n${lineaClase(c)}`,
  otrasHoras: 'Estas otras horas tienen plaza. ¿Te viene bien alguna?',
  pagoPendiente: (c: Clase, importeCentimos: number, expira: Date) =>
    `Para reservar necesitas pagar esta clase (no tienes bono ni cuota que la cubra):\n\n${lineaClase(c)}\n\n` +
    `Importe: *${euros(importeCentimos)}*. El enlace caduca a las ${horaCorta(expira)}.\n\n` +
    'La plaza NO está reservada hasta que se confirme el pago; te lo diré por aquí en cuanto llegue.',
  sinPagoOnline: (motivo: string) => `${motivo}\n\nPuedes pagarla en el estudio o hablar con ellos desde el menú.`,
  puertaCerrada: (urlApp: string | null) =>
    `Esto no lo puedo hacer por aquí.${urlApp ? ` Hazlo desde tu app: ${urlApp}` : ' Habla con el estudio.'}`,
  falta: (que: 'firma' | 'preguntas') =>
    que === 'firma'
      ? 'Antes tienes que firmar los acuerdos del estudio. Fírmalos en tu app y, al terminar, pulsa «Ya lo he hecho»: seguimos justo donde lo dejamos.'
      : 'Antes tienes que completar unas preguntas del estudio en tu app. Al terminar, pulsa «Ya lo he hecho»: seguimos justo donde lo dejamos.',
  fijaPedida: 'Solicitud enviada. El estudio revisará tu petición de plaza fija y te avisará. Todavía NO la tienes.',
  fijaConcedida: (mensaje?: string) => `✅ Plaza fija concedida${mensaje ? `\n\n${mensaje}` : ''}`,
  humano:
    'Listo: he avisado al estudio y dejo de contestar automáticamente en esta conversación. Te escribirá una persona en cuanto pueda.',
  info: (p: { estudio: string; proximas: Clase[]; tarifas: { nombre: string; precio: string; detalle: string | null }[]; enlace: string | null }) =>
    [
      `*${p.estudio}*`,
      p.proximas.length ? `*Próximas clases*\n${p.proximas.map((c) => `· ${c.tipo}: ${cuandoCorto(c.inicioISO)}`).join('\n')}` : '',
      p.tarifas.length ? `*Tarifas*\n${p.tarifas.map((t) => `· ${t.nombre}${t.detalle ? ` (${t.detalle})` : ''}: ${t.precio}`).join('\n')}` : '',
      p.enlace ? `Todo el horario y las tarifas: ${p.enlace}` : '',
    ].filter(Boolean).join('\n\n'),
  noEncontrada: 'No encuentro esa clase: puede que ya no esté disponible. Elige otra.',
  fallo: 'Ahora mismo no he podido hacerlo. Inténtalo en unos minutos o escribe al estudio.',
} as const;

const volver = [{ id: W.menu, titulo: 'Volver al menú' }];
/** «3 de febrero», de una fecha sin hora (YYYY-MM-DD). */
function diaDeCaducidad(fecha: string): string {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${fecha.slice(0, 10)}T12:00:00Z`));
}
const sesiones = (n: number) => (n === 1 ? '1 sesión' : `${n} sesiones`);

/** «Te quedan 0 sesiones de Reformer y 2 de suelo». Sin filas, null: un saldo que no consta no se dice. */
export function textoSaldoReparto(filas: SaldoActividad[]): string | null {
  if (!filas.length) return null;
  const partes = filas.map((f, i) => `${i === 0 ? sesiones(f.quedan) : f.quedan} de ${f.actividad}`);
  const lista = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
  return `Te ${filas[0].quedan === 1 ? 'queda' : 'quedan'} ${lista} (hasta el ${diaDeCaducidad(filas[0].hasta)}).`;
}

/** El saldo es el del periodo de HOY: de una clase de un periodo posterior no dice nada. */
const delPeriodo = (filas: SaldoActividad[], c: Clase) => filas.filter((f) => c.inicioISO.slice(0, 10) <= f.hasta);

export function textoCondiciones(c: Clase, d: DetalleReserva, ahora = new Date()): string {
  const lineas: string[] = [];
  const x = d.cobertura;
  if (x.puede && x.origen === 'recuperacion') lineas.push('Coste: una recuperación que tienes pendiente.');
  else if (x.puede && x.nombre && x.quedan != null) lineas.push(`Coste: 1 sesión de ${x.nombre} (ahora te ${x.quedan === 1 ? 'queda 1' : `quedan ${x.quedan}`}).`);
  else if (x.puede && x.nombre) lineas.push(`Incluida en ${x.nombre}.`);
  const reparto = textoSaldoReparto(delPeriodo(d.reparto, c));
  if (reparto) lineas.push(reparto);
  const limite = new Date(new Date(c.inicioISO).getTime() - d.plazoHoras * 3_600_000);
  lineas.push(d.plazoHoras <= 0
    ? 'Puedes cancelar hasta que empiece.'
    : limite > ahora
      ? `Puedes cancelar sin perderla hasta el ${cuandoCorto(limite.toISOString())} (${d.plazoHoras} h antes).`
      : `Ya estás dentro del plazo de ${d.plazoHoras} h: si cancelas, puede que no se te devuelva o que haya penalización.`);
  return lineas.join('\n');
}
const resumenCancelar = (c: Clase) => ({ sesionId: c.sesionId, nombre: c.tipo, inicioISO: c.inicioISO });

/** Los códigos del motor que SOLO significan «necesitas pagar» (no hay bono ni cuota que cubra la clase). */
export const CODIGOS_NECESITA_PAGAR: readonly string[] = ['sin-plan', 'bono-no-cubre', 'bolsa-agotada', 'bono-caduca-antes', 'bono-caducado'];

export function menuAccion(nombre: string | null, estudio: string, controles: Controles): Accion {
  const filas: Extract<Accion, { t: 'lista' }>['filas'] = [...T.menu];
  if (controles.plazaFija) filas.splice(1, 0, T.filaPlazaFija);
  return { t: 'lista', texto: T.saludo(nombre, estudio), boton: 'Ver opciones', seccion: 'Opciones', filas };
}

/** Agrupa por día de Madrid conservando el orden. */
function agruparPorDia(cs: Clase[]): Map<string, Clase[]> {
  const m = new Map<string, Clase[]>();
  for (const c of cs) { const d = diaDe(c.inicioISO); m.set(d, [...(m.get(d) ?? []), c]); }
  return m;
}

const minutosDe = (iso: string) => { const [h, m] = horaDe(iso).split(':').map(Number); return h * 60 + m; };

/**
 * Los huecos de golpe: cada fila es ya una clase concreta, así que de «hay hueco» a reservar hay dos toques. Si no caben
 * todos, la última fila deja elegir por actividad y día.
 */
async function huecos(pedido: { dia?: string; minutos?: number }, p: Puertos): Promise<Accion[]> {
  const todas = [...await p.clasesConPlaza()].sort((a, b) => a.inicioISO.localeCompare(b.inicioISO));
  if (todas.length === 0) return [{ t: 'botones', texto: T.sinClases, botones: [{ id: W.humano, titulo: 'Hablar con el estudio' }, ...volver] }];

  const delDia = pedido.dia ? todas.filter((c) => diaDe(c.inicioISO) === pedido.dia) : [];
  let candidatas = delDia.length ? delDia : pedido.dia ? todas.filter((c) => diaDe(c.inicioISO) > pedido.dia!) : todas;
  if (candidatas.length === 0) candidatas = todas;
  const caben = candidatas.length === todas.length && todas.length <= MAX_FILAS ? MAX_FILAS : MAX_FILAS - 1;
  const { minutos } = pedido;
  // Con hora pedida entran las más cercanas a esa hora; se enseñan en orden.
  const elegidas = (minutos === undefined
    ? candidatas
    : [...candidatas].sort((a, b) => Math.abs(minutosDe(a.inicioISO) - minutos) - Math.abs(minutosDe(b.inicioISO) - minutos))
  ).slice(0, caben).sort((a, b) => a.inicioISO.localeCompare(b.inicioISO));

  const nombreDia = pedido.dia ? diaLargo(`${pedido.dia}T12:00:00Z`) : null;
  const texto = !nombreDia ? T.huecos : delDia.length ? T.huecosDelDia(nombreDia) : T.sinHuecosEseDia(nombreDia);
  const filas: Extract<Accion, { t: 'lista' }>['filas'] = elegidas.map((c) => ({
    id: W.sesion('r', c.sesionId), titulo: recorta(cuandoCorto(c.inicioISO), 24), descripcion: recorta(c.tipo, 72),
  }));
  if (elegidas.length < todas.length) filas.push({ id: W.porActividad, titulo: 'Ver más clases', descripcion: 'Elegir actividad y día' });
  return [{ t: 'lista', texto, boton: 'Ver huecos', seccion: 'Huecos', filas }];
}

export async function responder(paso: Paso, p: Puertos): Promise<Accion[]> {
  // Con la plaza fija apagada no vale ni un botón antiguo ni la respuesta de un Flow.
  if ('modo' in paso && paso.modo === 'f' && !p.controles.plazaFija) return [{ t: 'botones', texto: T.plazaFijaAqui, botones: volver }];
  switch (paso.t) {
    case 'menu': return [menuAccion(p.socia?.nombre ?? null, p.estudio.nombre, p.controles)];
    case 'reservas': {
      const mias = await p.misReservas();
      if (mias.length === 0) return [{ t: 'botones', texto: T.sinReservas, botones: [{ id: W.inicio('r'), titulo: 'Reservar clase' }, ...volver] }];
      return [{
        t: 'lista', texto: T.elegirReserva, boton: 'Ver mis clases', seccion: 'Mis clases',
        filas: mias.slice(0, MAX_FILAS).map((r) => ({
          id: W.anular(r.reservaId), titulo: recorta(r.clase.tipo, 24),
          descripcion: recorta(`${cuandoCorto(r.clase.inicioISO)}${r.enEspera ? ' · en lista de espera' : ''}${r.porAprobar ? ' · por aprobar' : ''}`, 72),
        })),
      }];
    }
    case 'anular': {
      const r = (await p.misReservas()).find((x) => x.reservaId === paso.reservaId);
      if (!r) return [{ t: 'botones', texto: T.noEsta, botones: volver }];
      return [{
        t: 'botones', texto: `${textosCancelar.confirmarCancelacion(resumenCancelar(r.clase))}\n\n${T.avisoPlazo}`,
        botones: [{ id: W.anularOk(r.reservaId), titulo: 'Sí, cancelar' }, { id: W.menu, titulo: 'No, mantenerla' }],
      }];
    }
    case 'anular-ok': {
      // Se vuelve a buscar entre las suyas: un doble toque o un botón viejo no cancela dos veces.
      const r = (await p.misReservas()).find((x) => x.reservaId === paso.reservaId);
      if (!r) return [{ t: 'botones', texto: T.noEsta, botones: volver }];
      const res = await p.anular(r.reservaId);
      if (!res.ok) return [{ t: 'botones', texto: res.error, botones: volver }];
      return [{ t: 'botones', texto: textosCancelar.cancelada(resumenCancelar(r.clase), res), botones: volver }];
    }
    case 'bono': {
      const bs = await p.bonos();
      return [{ t: 'botones', texto: bs.length ? T.bonos(bs) : T.sinBono, botones: [{ id: W.inicio('r'), titulo: 'Reservar clase' }, ...volver] }];
    }
    case 'info': {
      const i = await p.info();
      return [{ t: 'botones', texto: T.info({ estudio: p.estudio.nombre, ...i }), botones: [{ id: W.inicio('r'), titulo: 'Reservar clase' }, ...volver] }];
    }
    case 'humano': {
      await p.pausarParaHumano();
      return [{ t: 'texto', texto: T.humano }];
    }
    case 'huecos': return huecos(paso, p);
    case 'por-actividad':
    case 'inicio': {
      if (paso.t === 'inicio' && paso.modo === 'r') return huecos({}, p);
      const modo: Modo = paso.t === 'inicio' ? paso.modo : 'r';
      const clases = modo === 'r' ? await p.clasesConPlaza() : await p.clasesParaFija();
      if (clases.length === 0) {
        return [{ t: 'botones', texto: modo === 'r' ? T.sinClases : T.sinClasesFija, botones: [{ id: W.humano, titulo: 'Hablar con el estudio' }, ...volver] }];
      }
      const tipos = [...new Map(clases.map((c) => [c.tipoId, c.tipo])).entries()];
      if (tipos.length === 1) return responder({ t: 'actividad', modo: modo, tipoId: tipos[0][0] }, p);
      return [{
        t: 'lista', texto: T.elegirActividad(modo), boton: 'Ver clases', seccion: 'Clases',
        filas: tipos.slice(0, MAX_FILAS).map(([id, nombre]) => ({ id: W.actividad(modo, id), titulo: recorta(nombre, 24) })),
      }];
    }
    case 'actividad': {
      const todas = paso.modo === 'r' ? await p.clasesConPlaza() : await p.clasesParaFija();
      const delTipo = todas.filter((c) => c.tipoId === paso.tipoId);
      if (delTipo.length === 0) return [{ t: 'botones', texto: T.noEncontrada, botones: [{ id: W.inicio(paso.modo), titulo: 'Ver otras clases' }, ...volver] }];
      const dias = agruparPorDia(delTipo);
      const tipo = delTipo[0].tipo;
      if (dias.size === 1) return responder({ t: 'dia', modo: paso.modo, tipoId: paso.tipoId, dia: [...dias.keys()][0] }, p);
      return [{
        t: 'lista', texto: T.elegirDia(tipo), boton: 'Ver días', seccion: 'Días',
        filas: [...dias.entries()].slice(0, MAX_FILAS).map(([dia, cs]) => ({
          id: W.dia(paso.modo, paso.tipoId, dia), titulo: recorta(diaLargo(cs[0].inicioISO), 24),
          descripcion: `${cs.length} ${cs.length === 1 ? 'horario' : 'horarios'}`,
        })),
      }];
    }
    case 'dia': {
      const todas = paso.modo === 'r' ? await p.clasesConPlaza() : await p.clasesParaFija();
      const delDia = todas.filter((c) => c.tipoId === paso.tipoId && diaDe(c.inicioISO) === paso.dia);
      if (delDia.length === 0) return [{ t: 'botones', texto: T.noEncontrada, botones: [{ id: W.inicio(paso.modo), titulo: 'Ver otras clases' }, ...volver] }];
      return [{
        t: 'lista', texto: T.elegirHora(delDia[0].tipo, diaLargo(delDia[0].inicioISO)), boton: 'Ver horas', seccion: 'Horas',
        filas: delDia.slice(0, MAX_FILAS).map((c) => ({
          id: W.sesion(paso.modo, c.sesionId), titulo: horaDe(c.inicioISO), ...(c.ubicacion ? { descripcion: recorta(c.ubicacion, 72) } : {}),
        })),
      }];
    }
    case 'sesion': {
      const c = await p.clase(paso.sesionId);
      if (!c) return [{ t: 'botones', texto: T.noEncontrada, botones: [{ id: W.inicio(paso.modo), titulo: 'Ver otras clases' }, ...volver] }];
      let texto = T.resumen(paso.modo, c);
      if (paso.modo === 'r') {
        const d = await p.detalle(c.sesionId);
        // Sin plan que la cubra sigue el camino de siempre (pago o «habla con el estudio»); el resto de rechazos se dicen ya.
        if (!d.cobertura.puede && !CODIGOS_NECESITA_PAGAR.includes(d.cobertura.codigo) && d.cobertura.codigo !== 'aforo-lleno') {
          return [{ t: 'botones', texto: d.cobertura.error, botones: [{ id: W.inicio('r'), titulo: 'Ver otras clases' }, ...volver] }];
        }
        texto = texto.replace('\n\n¿Lo confirmo?', () => `\n\n${textoCondiciones(c, d)}\n\n¿Lo confirmo?`);
      }
      return [{ t: 'botones', texto, botones: [{ id: W.confirmar(paso.modo, c.sesionId), titulo: 'Sí, confirmar' }, { id: W.inicio(paso.modo), titulo: 'Elegir otra' }] }];
    }
    case 'confirmar':
      return paso.modo === 'r' ? confirmarReserva(paso.sesionId, p, false) : confirmarFija(paso.sesionId, p);
    case 'espera':
      return confirmarReserva(paso.sesionId, p, true);
  }
}

async function conPuerta(modo: Modo, sesionId: string, p: Puertos): Promise<Accion[] | null> {
  const puerta = await p.puerta(modo, sesionId);
  if (!puerta) return null;
  if (puerta === 'cerrado' || !p.estudio.urlApp) return [{ t: 'texto', texto: T.puertaCerrada(p.estudio.urlApp) }];
  // El contexto se conserva en el propio botón: «Ya lo he hecho» vuelve a confirmar ESTA clase.
  return [
    { t: 'enlace', texto: T.falta(puerta), boton: 'Abrir mi app', url: p.estudio.urlApp },
    { t: 'botones', texto: '¿Ya lo has hecho?', botones: [{ id: W.confirmar(modo, sesionId), titulo: 'Ya lo he hecho' }, ...volver] },
  ];
}

async function confirmarReserva(sesionId: string, p: Puertos, permitirEspera: boolean): Promise<Accion[]> {
  const c = await p.clase(sesionId);
  if (!c) return [{ t: 'botones', texto: T.noEncontrada, botones: [{ id: W.inicio('r'), titulo: 'Ver otras clases' }, ...volver] }];
  const cerrada = await conPuerta('r', sesionId, p);
  if (cerrada) return cerrada;

  const r = await p.reservar(sesionId, { permitirEspera });
  if (r.ok) {
    // Solo se confirma lo que el motor devolvió confirmado.
    if (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA') {
      // El saldo que devuelve el motor después de descontar. Si no se puede leer, la confirmación sale igual, sin saldo.
      // Si se gastó de un bono con saldo, se dice ESE saldo; si no, el reparto de la cuota.
      const g = r.gastado;
      const saldo = g && g.quedan != null
        ? `Te ${g.quedan === 1 ? 'queda 1 sesión' : `quedan ${g.quedan} sesiones`} en ${g.nombre}.`
        : textoSaldoReparto(delPeriodo(await p.saldoReparto().catch(() => []), c));
      return [{ t: 'botones', texto: T.confirmada(c, saldo, p.estudio.urlApp), botones: [{ id: W.reservas, titulo: 'Ver mis reservas' }, ...volver] }];
    }
    if (r.estado === 'PENDIENTE_APROBACION') return [{ t: 'botones', texto: T.pendienteAprobacion(c), botones: volver }];
    if (r.estado === 'LISTA_ESPERA') return [{ t: 'botones', texto: T.enEspera(c), botones: volver }];
    return [{ t: 'texto', texto: T.fallo }];
  }
  if (r.codigo === 'aforo-lleno') return alternativasTrasLlena(c, sesionId, p);
  if (CODIGOS_NECESITA_PAGAR.includes(r.codigo)) {
    if (!p.controles.pago) return [{ t: 'botones', texto: T.sinPagoAqui(p.estudio.urlApp), botones: [{ id: W.humano, titulo: 'Hablar con el estudio' }, ...volver] }];
    const o = await p.ofrecerPago(sesionId);
    if (o.tipo === 'no-disponible') return [{ t: 'botones', texto: T.sinPagoOnline(o.motivo), botones: [{ id: W.humano, titulo: 'Hablar con el estudio' }, ...volver] }];
    return [
      { t: 'enlace', texto: T.pagoPendiente(c, o.importeCentimos, o.expira), boton: 'Pagar clase', url: o.url },
      { t: 'botones', texto: 'Cuando pagues te confirmo por aquí.', botones: volver },
    ];
  }
  // El resto de rechazos del motor ya vienen redactados para la alumna («Has alcanzado el máximo…», «Tienes un pago pendiente…»).
  return [{ t: 'botones', texto: r.error, botones: [{ id: W.inicio('r'), titulo: 'Ver otras clases' }, ...volver] }];
}

/** Sin plaza: otra hora de la MISMA clase, o lista de espera si la hay. Nunca se la apunta sin preguntar. */
async function alternativasTrasLlena(c: Clase, sesionId: string, p: Puertos): Promise<Accion[]> {
  const [otras, espera] = await Promise.all([p.clasesConPlaza(), p.permiteEspera(sesionId)]);
  const mismas = otras.filter((o) => o.tipoId === c.tipoId && o.sesionId !== sesionId).slice(0, 8);
  const out: Accion[] = [];
  if (mismas.length) {
    out.push({
      t: 'lista', texto: `${T.llena(c)}\n\n${T.otrasHoras}`, boton: 'Ver horas', seccion: 'Con plaza',
      filas: mismas.map((o) => ({ id: W.sesion('r', o.sesionId), titulo: recorta(cuandoCorto(o.inicioISO), 24) })),
    });
  } else {
    out.push({ t: 'texto', texto: T.llena(c) });
  }
  if (espera) out.push({ t: 'botones', texto: '¿Quieres apuntarte a la lista de espera de esta clase?', botones: [{ id: W.espera(sesionId), titulo: 'Lista de espera' }, ...volver] });
  else out.push({ t: 'botones', texto: 'Esta clase no tiene lista de espera.', botones: volver });
  return out;
}

async function confirmarFija(sesionId: string, p: Puertos): Promise<Accion[]> {
  const cerrada = await conPuerta('f', sesionId, p);
  if (cerrada) return cerrada;
  const r = await p.solicitarFija(sesionId);
  if (!r.ok) return [{ t: 'botones', texto: r.error, botones: volver }];
  // Con aprobación manual NUNCA se dice «concedida»: solo si el motor la resolvió en el acto.
  return [{ t: 'botones', texto: r.resuelta ? T.fijaConcedida(r.mensaje) : T.fijaPedida, botones: volver }];
}
