import 'server-only';
import { createHash } from 'node:crypto';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import {
  CODIGO_PAGO_SIN_DEMOSTRAR, decidirIntencion, esSuCobro, estadoDeCobroPagado, estadoDeTarjetaSinPagar, loEmpezo, MENSAJE_PAGO_SIN_DEMOSTRAR, SIN_DEMOSTRAR,
  turnoOcupado, type CobroDeClase, type EstadoDelCobro, type Titularidad,
} from '@/lib/billing/intencion-pago-clase';
import {
  CODIGO_PAGO_A_MEDIAS, MENSAJE_PAGO_ANTERIOR_SIN_CERRAR, MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR, MENSAJE_PAGO_DE_CLASE_A_MEDIAS, MENSAJE_PAGO_DE_CLASE_EN_CURSO,
  MENSAJE_PAGO_PREPARANDOSE, MENSAJE_PAGO_SIN_PREPARAR,
} from '@/lib/billing/pago-de-clase';
import { quienPaga } from '@/lib/billing/clave-checkout-embebido';
import { billeteDeCorreoValido } from '@/lib/billing/codigo-pago-clase';
import { MARCA_LISTA_DE_ESPERA } from '@/lib/billing/compra-plan-abierta';
import { abandonarPagoDeClase, cerrarPagoDeClaseAbierto, cerrarPagoDeClaseVivo } from '@/lib/billing/pago-de-clase-servidor';
import { cerrarPaginaDeStripeAnterior } from '@/lib/billing/pago-en-pantalla-servidor';
import { CODIGO_PAGO_EN_CURSO } from '@/lib/billing/pago-en-curso';
import { devolucionDelCobro, devolucionDelPago, MENSAJE_DEVOLUCION_SIN_CONFIRMAR } from '@/lib/billing/devolucion-del-pago';
import { sesionNoExisteEnStripe } from '@/lib/billing/pago-online-al-cobrar-a-mano';
import { idsDe } from '@/lib/billing/ids-compra';
import { esTablaQueFalta } from '@/lib/db/tabla-que-falta';
import { escaparLike } from '@/lib/escapar-like';
import { secretoRateLimit } from '@/lib/rate-limit-core';

// ─────────────────────────────────────────────────────────────────────────────
// La intención de pagar una clase (`intenciones_pago_clase`, migr 20261229150000): la regla está en
// `intencion-pago-clase.ts`; aquí la base de datos y Stripe.
//
//   1. `abrirIntencion`, ANTES de retener nada: toma el turno de esa clase y esa persona y mira el cobro que tuviera. Con
//      el turno en la mano, nadie más abre otro.
//   2. `cerrarAnterior`, ANTES de crear el nuevo: cierra el que tuviera, si es suyo y con certeza. Va aparte para que una
//      petición que se rechaza por otra cosa (el total ha cambiado…) la deje con el suyo intacto.
//   3. Con el nuevo ya creado y sin entregar: `conservaElTurno`, antes de tocar ningún otro cobro (si lo perdió, el que
//      manda es el de la otra petición), y `confirmarAnterior`: el que tuviera ha quedado cerrado de verdad. Entre dos
//      páginas de Stripe que empezó ella se cierra aquí y no antes: con los mismos datos Stripe devuelve la MISMA.
//   4. `anclarIntencion`: lo apunta solo si el turno sigue siendo suyo. Si no, quien llama lo cancela.
//   5. `soltarIntencion` si la petición acaba sin cobro. Si muere, el turno caduca solo.
//
// El bono que se compra para la lista de espera de una clase ocupa la misma intención que pagarla: o se apunta con él, o la
// paga. Entregado deja de contar.
//
// ⚠️ Sin la tabla (código desplegado antes que la migración) no hay turno, pero la titularidad se exige igual y los cobros
// que ya estén abiertos se miran en `pagos_clase` y en Stripe.
// ─────────────────────────────────────────────────────────────────────────────

const COLUMNAS = 'id, referencia_stripe, turno, turno_en, actualizado_en';

interface FilaIntencion {
  id: string;
  referencia_stripe: string | null;
  turno: string | null;
  turno_en: string | null;
  actualizado_en: string | null;
}

/** Las filas que ocupa con un mismo turno: una, o dos si su ficha y su sesión tienen correos distintos. Se tienen todas o ninguna. */
export interface Intencion { ids: string[]; turno: string }

export type RechazoDeIntencion = { tipo: 'rechazo'; status: 409 | 503; codigo: string; error: string; pi?: string };
export type AperturaDeIntencion =
  /** `intencion` null: la tabla todavía no existe. */
  | {
    tipo: 'abierta'; intencion: Intencion | null; titular: Titularidad;
    /** Antes de cerrar o de reutilizar nada: una petición que se ha quedado atrás no toca el cobro de la que tomó su turno. */
    sigueSiendoSuTurno: () => Promise<RechazoDeIntencion | null>;
    cerrarAnterior: () => Promise<RechazoDeIntencion | null>;
    /** Con el nuevo creado y sin entregar: el que tuviera, si es otro, ya no se puede pagar ni se ha pagado. */
    confirmarAnterior: (nuevo: string) => Promise<RechazoDeIntencion | null>;
  }
  | RechazoDeIntencion;

const rechazo = (status: 409 | 503, codigo: string, error: string, pi?: string): RechazoDeIntencion =>
  ({ tipo: 'rechazo', status, codigo, error, ...(pi ? { pi } : {}) });
const SIN_PREPARAR = rechazo(503, 'error', MENSAJE_PAGO_SIN_PREPARAR);
const PREPARANDOSE = rechazo(409, 'pago-preparandose', MENSAJE_PAGO_PREPARANDOSE);

/**
 * El hash del valor de este navegador para ESTA clase. Va en el cobro de Stripe que empieza (`metadata.intento`): así se
 * reconoce aunque la respuesta se perdiera. Dos clases del mismo navegador no se pueden relacionar entre sí.
 */
export function hashDelIntento(intento: unknown, studioId: string, sesionId: string): string | null {
  if (typeof intento !== 'string' || intento.length < 16 || intento.length > 100) return null;
  return createHash('sha256').update(`${intento}:${studioId}:${sesionId}`).digest('hex');
}

/** Los campos de la petición que demuestran un cobro, sin validar todavía. */
export interface PruebasDePago {
  intentoDePago?: unknown; pagoAnterior?: unknown; paginaDeStripeAnterior?: unknown; abandonaPagoAnterior?: unknown;
  /** El que da el código por correo (`codigo-pago-clase.ts`): demuestra el correo con el que paga, solo para esta clase. */
  billeteDeCorreo?: unknown;
}

const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);

export async function abrirIntencion(admin: SupabaseClient, stripe: Stripe, cuenta: string, p: {
  studioId: string; sesionId: string;
  /** La ficha demostrada (sesión o enlace firmado); nunca la del cuerpo. */
  socioId: string | null;
  /** El correo con el que se paga. */
  correo: string | null;
  /** El de su sesión, si la hay. Cualquier otro solo lo demuestra `pruebas.billeteDeCorreo`. */
  correoDeSesion: string | null;
  /** La petición no trae ficha, pero su sesión tiene una en este estudio: es la misma persona que con ella. */
  fichaDeSesion?: string | null;
  /**
   * `tarjeta`: el que ya tuviera con tarjeta lo reutiliza o lo cierra después `prepararPagoDeClase`. `bono`: el que compra con su
   * sesión para apuntarse a la lista de espera de esta clase; no reutiliza ninguno de la clase.
   */
  canal: 'tarjeta' | 'pagina' | 'bono';
  pruebas: PruebasDePago;
}): Promise<AperturaDeIntencion> {
  // Quién es: siempre por su correo —el de la ficha si la hay—, así que entrando y sin entrar cae en la misma fila.
  let correo = p.correo;
  const suFicha = p.socioId ?? p.fichaDeSesion ?? null;
  let ficha = suFicha;
  if (suFicha) {
    const { data, error } = await admin.from('socios').select('email').eq('id', suFicha).eq('studio_id', p.studioId).maybeSingle();
    if (error) return SIN_PREPARAR;
    correo = (data as { email?: string | null } | null)?.email?.trim() || null;
  } else if (correo) {
    // `*` es comodín de PostgREST y `escaparLike` no lo cubre.
    if (correo.includes('*')) return SIN_PREPARAR;
    const { data, error } = await admin.from('socios').select('id')
      .eq('studio_id', p.studioId).ilike('email', escaparLike(correo.trim())).is('borrado_en', null).limit(1);
    if (error) return SIN_PREPARAR;
    ficha = (data?.[0] as { id?: string } | undefined)?.id ?? null;
  }
  // Con ficha y sesión de correos distintos son los dos suyos, y sin entrar puede pagar con cualquiera: ocupa las dos filas.
  // Ordenadas, para que dos peticiones suyas a la vez empiecen por la misma.
  const identidades = [...new Set([correo ? quienPaga(null, correo) : suFicha, suFicha && p.correoDeSesion ? quienPaga(null, p.correoDeSesion) : null])]
    .filter((x): x is string => !!x).sort();
  if (!identidades.length) return SIN_PREPARAR;

  const toma = await tomarTurno(admin, { studioId: p.studioId, sesionId: p.sesionId, identidades });
  if (toma.tipo === 'ocupado') return PREPARANDOSE;
  if (toma.tipo === 'error') return SIN_PREPARAR;
  const { filas, intencion } = toma.tipo === 'tomado' ? toma : { filas: [], intencion: null };

  const pagina = texto(p.pruebas.paginaDeStripeAnterior);
  const titular: Titularidad = {
    socioId: suFicha,
    correo: p.correoDeSesion,
    correoConCodigo: billeteDeCorreoValido(p.pruebas.billeteDeCorreo, p, secretoRateLimit(process.env)) ? p.correo : null,
    intento: hashDelIntento(p.pruebas.intentoDePago, p.studioId, p.sesionId),
    pagina: pagina?.startsWith('cs_') ? pagina : null,
    secreto: texto(p.pruebas.pagoAnterior),
  };
  const abandona = p.pruebas.abandonaPagoAnterior === true;
  const actual = quienPaga(p.socioId, p.correo);
  const anteriores: { ref: string; cerrar: (() => Promise<RechazoDeIntencion | null>) | null; esperar: boolean }[] = [];
  for (const fila of filas) {
    const ref = fila.referencia_stripe;
    if (!ref || anteriores.some(a => a.ref === ref)) continue;
    const r = await resolverReferencia(admin, stripe, cuenta, p, { ref, entregadoEn: fila.actualizado_en, titular, abandona, actual });
    if (r && 'tipo' in r) {
      await soltarIntencion(admin, intencion);
      return r;
    }
    anteriores.push({ ref, cerrar: r?.cerrar ?? null, esperar: !!r?.loEmpezo && p.canal === 'pagina' && ref.startsWith('cs_') });
  }
  const sigueSiendoSuTurno = async () => {
    const turno = await renovarTurno(admin, intencion);
    return turno === 'si' ? null : turno === 'no' ? PREPARANDOSE : SIN_PREPARAR;
  };
  return {
    tipo: 'abierta', intencion, titular, sigueSiendoSuTurno,
    async cerrarAnterior() {
      const sinTurno = await sigueSiendoSuTurno();
      if (sinTurno) return sinTurno;
      for (const a of anteriores) {
        const corte = a.esperar ? null : await a.cerrar?.();
        if (corte) return corte;
      }
      // Los de tarjeta que esta fila no conoce (de antes de la tabla), los empezara con su ficha o sin entrar. En el canal
      // de la tarjeta, los de quien paga ahora los resuelve `prepararPagoDeClase`, que además sabe reutilizarlos.
      const pagadores = new Set([...identidades, ...(ficha ? [ficha] : [])]);
      if (p.canal === 'tarjeta') pagadores.delete(actual);
      for (const pagador of pagadores) {
        const vivo = await cerrarPagoDeClaseVivo(admin, stripe, cuenta, {
          studioId: p.studioId, sesionId: p.sesionId, socioId: p.socioId, email: correo, pagador, titular, abandona,
        });
        if (vivo) return vivo;
      }
      return null;
    },
    async confirmarAnterior(nuevo) {
      for (const { ref, cerrar, esperar } of anteriores) {
        if (ref === nuevo) continue;
        // Pudo pagarse en la otra pantalla entre la primera mirada y el cierre: se vuelve a mirar cómo ha quedado.
        const corte = (esperar ? await cerrar?.() : null)
          ?? sinCerrar(ref, (await mirarCobro(admin, stripe, cuenta, p.studioId, ref, null, p.sesionId)).estado);
        if (corte) return corte;
      }
      return null;
    },
  };
}

type SinTurno = { tipo: 'ocupado' | 'error' | 'sin-tabla' };

/** Todas o ninguna: si una está ocupada, se sueltan las que ya tuviera. */
async function tomarTurno(admin: SupabaseClient, p: { studioId: string; sesionId: string; identidades: string[] }): Promise<{ tipo: 'tomado'; filas: FilaIntencion[]; intencion: Intencion } | SinTurno> {
  const turno = globalThis.crypto.randomUUID();
  const filas: FilaIntencion[] = [];
  const intencion = () => ({ ids: filas.map(f => f.id), turno });
  for (const identidad of p.identidades) {
    const r = await tomarFila(admin, { ...p, identidad, turno });
    if (r.tipo !== 'tomado') {
      if (filas.length) await soltarIntencion(admin, intencion());
      return r;
    }
    filas.push(r.fila);
  }
  return { tipo: 'tomado', filas, intencion: intencion() };
}

async function tomarFila(admin: SupabaseClient, p: { studioId: string; sesionId: string; identidad: string; turno: string }): Promise<{ tipo: 'tomado'; fila: FilaIntencion } | SinTurno> {
  const { turno } = p;
  const tomado = (fila: FilaIntencion) => ({ tipo: 'tomado' as const, fila });
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const { data, error } = await admin.from('intenciones_pago_clase').select(COLUMNAS)
      .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).eq('identidad', p.identidad).maybeSingle();
    if (error) return { tipo: esTablaQueFalta(error) ? 'sin-tabla' : 'error' };
    const fila = data as FilaIntencion | null;
    const ahora = new Date();
    if (!fila) {
      const { data: nueva, error: errCrear } = await admin.from('intenciones_pago_clase').insert({
        id: `ipc-${globalThis.crypto.randomUUID()}`, studio_id: p.studioId, sesion_id: p.sesionId, identidad: p.identidad,
        turno, turno_en: ahora.toISOString(),
      }).select(COLUMNAS).single();
      if (!errCrear && nueva) return tomado(nueva as FilaIntencion);
      // Otra petición la ha creado a la vez: su turno es el que vale.
      if (errCrear?.code === '23505') continue;
      return { tipo: esTablaQueFalta(errCrear) ? 'sin-tabla' : 'error' };
    }
    if (turnoOcupado(fila, ahora.getTime())) return { tipo: 'ocupado' };
    // Compare-and-set sobre el turno leído. Lo que manda es la fila que DEVUELVE: entre leerla y tomarla, otra petición
    // pudo tomar el turno, apuntar su cobro y soltarlo.
    const toma = admin.from('intenciones_pago_clase').update({ turno, turno_en: ahora.toISOString() }).eq('id', fila.id);
    const { data: mia, error: errTomar } = await (fila.turno ? toma.eq('turno', fila.turno) : toma.is('turno', null)).select(COLUMNAS);
    if (errTomar) return { tipo: 'error' };
    const suya = (mia as FilaIntencion[] | null)?.[0];
    if (suya) return tomado(suya);
  }
  return { tipo: 'ocupado' };
}

/** El cobro que tiene la intención: `null` si ya no cuenta, cómo cerrarlo si es suyo, o por qué no se abre otro. */
async function resolverReferencia(
  admin: SupabaseClient, stripe: Stripe, cuenta: string,
  p: { studioId: string; sesionId: string; canal: 'tarjeta' | 'pagina' | 'bono' },
  c: { ref: string; entregadoEn: string | null; titular: Titularidad; abandona: boolean; actual: string },
): Promise<RechazoDeIntencion | { loEmpezo: boolean; cerrar: () => Promise<RechazoDeIntencion | null> } | null> {
  const { estado, cobro } = await mirarCobro(admin, stripe, cuenta, p.studioId, c.ref, c.entregadoEn, p.sesionId);
  // El bono de su lista de espera, y viene con su sesión: lo cierra, lo reutiliza o dice cómo está `cerrarBonoDeSuEspera` (o la
  // compra del bono), que además sabe devolver lo que retenía. A quien no demuestra su ficha le vale lo mismo que cualquier otro.
  if (cobro.metadata?.[MARCA_LISTA_DE_ESPERA] && c.titular.socioId && cobro.metadata.socioId === c.titular.socioId) return null;
  const suyo = esSuCobro(c.titular, cobro);
  const loHaEmpezado = loEmpezo(c.titular, cobro);
  const abandona = c.abandona || !loHaEmpezado;
  const conTarjeta = c.ref.startsWith('pi_');
  const enCurso = () => rechazo(409, CODIGO_PAGO_EN_CURSO, MENSAJE_PAGO_DE_CLASE_EN_CURSO, conTarjeta ? c.ref : undefined);
  switch (decidirIntencion(estado, { suyo, abandona })) {
    case 'seguir': return null;
    case 'ajena': return rechazo(409, CODIGO_PAGO_SIN_DEMOSTRAR, MENSAJE_PAGO_SIN_DEMOSTRAR);
    case 'en-curso': return conTarjeta ? enCurso() : rechazo(409, 'ya-pagado', MENSAJE_PAGO_DE_CLASE_EN_CURSO);
    case 'devolucion-sin-confirmar': return rechazo(503, 'error', MENSAJE_DEVOLUCION_SIN_CONFIRMAR);
    case 'a-medias':
    case 'cerrar-y-seguir': {
      if (!conTarjeta) {
        return {
          loEmpezo: loHaEmpezado,
          async cerrar() {
            const corte = await cerrarPaginaDeStripeAnterior(admin, stripe, { studioId: p.studioId, sesionId: p.sesionId, paginaDeStripeAnterior: c.ref });
            return corte ? rechazo(corte.status, corte.cuerpo.codigo, corte.cuerpo.error) : null;
          },
        };
      }
      if (p.canal === 'tarjeta') {
        const { data, error } = await admin.from('pagos_clase').select('pagador').eq('payment_intent_id', c.ref).eq('studio_id', p.studioId).eq('estado', 'ABIERTO').maybeSingle();
        if (error) return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR);
        // Es el de quien paga ahora y por el mismo canal: `prepararPagoDeClase` lo reutiliza, lo cierra o dice cómo está.
        if ((data as { pagador?: string } | null)?.pagador === c.actual) return null;
      }
      if (estado === 'a-medias' && !abandona) return rechazo(409, CODIGO_PAGO_A_MEDIAS, MENSAJE_PAGO_DE_CLASE_A_MEDIAS);
      return {
        loEmpezo: loHaEmpezado,
        async cerrar() {
          const r = await abandonarPagoDeClase(admin, stripe, cuenta, p.studioId, c.ref);
          if (r === 'cerrado') return null;
          return r === 'pagado' ? enCurso() : rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_CERRAR);
        },
      };
    }
    default: return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_COMPROBAR);
  }
}

/** El que se acaba de cerrar solo deja seguir si nadie puede pagarlo ya ni lo ha pagado. */
function sinCerrar(ref: string, estado: EstadoDelCobro): RechazoDeIntencion | null {
  if (estado === 'libre') return null;
  if (estado !== 'en-curso') return rechazo(503, 'error', MENSAJE_PAGO_ANTERIOR_SIN_CERRAR);
  return ref.startsWith('pi_') ? rechazo(409, CODIGO_PAGO_EN_CURSO, MENSAJE_PAGO_DE_CLASE_EN_CURSO, ref) : rechazo(409, 'ya-pagado', MENSAJE_PAGO_DE_CLASE_EN_CURSO);
}

/**
 * Cómo está en Stripe y, si está pagado, qué pasó con su plaza. No cierra ni escribe nada. `sesionId`: la clase por la que se
 * pregunta; solo hace falta si el cobro puede ser el bono de una lista de espera.
 */
export async function mirarCobro(
  admin: SupabaseClient, stripe: Stripe, cuenta: string, studioId: string, ref: string, entregadoEn: string | null, sesionId?: string,
): Promise<{ estado: EstadoDelCobro; cobro: CobroDeClase }> {
  let pi: Stripe.PaymentIntent | null = null;
  let pagina: Stripe.Checkout.Session | null = null;
  try {
    if (ref.startsWith('pi_')) pi = await stripe.paymentIntents.retrieve(ref, { expand: ['latest_charge'] }, { stripeAccount: cuenta });
    else pagina = await stripe.checkout.sessions.retrieve(ref, { expand: ['payment_intent.latest_charge'] }, { stripeAccount: cuenta });
  } catch (e) {
    // De una cuenta que ya no es la conectada: desde aquí nadie puede pagarlo.
    return { estado: sesionNoExisteEnStripe(e) ? 'libre' : 'no-se-sabe', cobro: { id: ref } };
  }
  const cobro: CobroDeClase = { id: ref, client_secret: pi?.client_secret, metadata: (pi ?? pagina)?.metadata, customer_email: pagina?.customer_email };
  const con = (estado: EstadoDelCobro) => ({ estado, cobro });
  // El bono de una lista de espera: si ahora es para la de otra clase, aquí ya no cuenta.
  const esperaDe = cobro.metadata?.[MARCA_LISTA_DE_ESPERA];
  if (esperaDe && esperaDe !== sesionId) return con('libre');
  if (pi && pi.status !== 'succeeded') return con(estadoDeTarjetaSinPagar(pi.status, entregadoEn, Date.now()));
  if (pagina) {
    if (pagina.status === 'expired') return con('libre');
    if (pagina.status === 'open') return con('pagable');
    if (pagina.status !== 'complete') return con('no-se-sabe');
    if (pagina.payment_status === 'unpaid') return con('en-curso');
  }
  const devolucion = pi ? await devolucionDelCobro(stripe, cuenta, pi) : await devolucionDelPago(stripe, cuenta, pagina!);
  if (devolucion === 'devuelto') return con('libre');
  if (devolucion === 'no-se-sabe') return con('devolucion-sin-confirmar');

  const ids = idsDe(ref);
  const [reserva, recibo] = await Promise.all([
    admin.from('reservas').select('estado').eq('id', ids.reservaId).eq('studio_id', studioId).maybeSingle(),
    admin.from('recibos').select('id').eq('id', ids.reciboId).eq('studio_id', studioId).maybeSingle(),
  ]);
  if (reserva.error || recibo.error) return con('no-se-sabe');
  // Un bono entregado ya es suyo, y no da plaza por sí solo: pagar la clase aparte es otra compra.
  if (esperaDe && recibo.data) return con('libre');
  const pagado = pi ?? (typeof pagina?.payment_intent === 'object' ? pagina.payment_intent : null);
  const cargo = typeof pagado?.latest_charge === 'object' ? pagado.latest_charge : null;
  return con(estadoDeCobroPagado({
    plaza: (reserva.data as { estado?: string } | null)?.estado ?? null,
    entregado: !!recibo.data,
    pagadoEnS: cargo?.created ?? null,
  }, Date.now()));
}

/** ¿Sigue siendo suyo el turno? Si lo es, vuelve a empezar a contar. Sin la tabla no hay turno que perder. */
async function renovarTurno(admin: SupabaseClient, intencion: Intencion | null): Promise<'si' | 'no' | 'no-se-sabe'> {
  if (!intencion) return 'si';
  const { data, error } = await admin.from('intenciones_pago_clase').update({ turno_en: new Date().toISOString() })
    .in('id', intencion.ids).eq('turno', intencion.turno).select('id');
  return error ? 'no-se-sabe' : data?.length === intencion.ids.length ? 'si' : 'no';
}

/**
 * Antes de tocar el cobro de nadie con el suyo ya creado: ¿sigue siendo su turno? Lo renueva. `perdido`: otra petición lo
 * tomó, y el cobro que valga es el suyo. `es-el-suyo`: además es este mismo (Stripe da el mismo a las dos), así que
 * tampoco se cancela; sin poder saberlo, igual: no se entrega, y sin entregar nadie lo paga.
 */
export async function conservaElTurno(admin: SupabaseClient, intencion: Intencion | null, nuevo: string): Promise<'si' | 'perdido' | 'es-el-suyo'> {
  const turno = await renovarTurno(admin, intencion);
  if (turno === 'si' || !intencion) return 'si';
  if (turno === 'no-se-sabe') return 'es-el-suyo';
  const { data: filas, error } = await admin.from('intenciones_pago_clase').select('referencia_stripe').in('id', intencion.ids);
  return error || (filas as { referencia_stripe: string | null }[] | null)?.some(f => f.referencia_stripe === nuevo) ? 'es-el-suyo' : 'perdido';
}

/**
 * El cobro que se va a entregar pasa a ser EL de esta clase, y se suelta el turno. `false`: el turno ya no es suyo (tardó
 * tanto que otra petición lo tomó) o no se ha podido guardar. Entonces ese cobro no se entrega y quien llama lo cancela.
 */
export async function anclarIntencion(admin: SupabaseClient, intencion: Intencion | null, ref: string): Promise<boolean> {
  if (!intencion) return true;
  const { data, error } = await admin.from('intenciones_pago_clase')
    .update({ referencia_stripe: ref, turno: null, turno_en: null, actualizado_en: new Date().toISOString() })
    .in('id', intencion.ids).eq('turno', intencion.turno).select('id');
  if (error) {
    Sentry.captureException(new Error(`anclar la intención de pago: ${error.message}`), { tags: { modulo: 'intencion-pago-clase', paso: 'anclar' }, extra: { intenciones: intencion.ids } });
    return false;
  }
  return data?.length === intencion.ids.length;
}

/** La petición ha acabado sin entregar cobro: el turno vuelve ya. Si falla, caduca solo. */
export async function soltarIntencion(admin: SupabaseClient, intencion: Intencion | null): Promise<void> {
  if (!intencion) return;
  try {
    await admin.from('intenciones_pago_clase').update({ turno: null, turno_en: null }).in('id', intencion.ids).eq('turno', intencion.turno);
  } catch { /* caduca solo */ }
}

/**
 * La clase de prueba abandonada en OTRA clase: se cierra si es de quien la pide. Sin demostrarlo cuenta como en marcha
 * (`pagado`): ni se toca ni se abre otra.
 */
export async function cerrarPruebaDeOtraClase(admin: SupabaseClient, stripe: Stripe, cuenta: string, p: {
  studioId: string; pagoClaseId: string; socioId: string | null; correoDeSesion: string | null; intentoDePago: unknown;
}): Promise<'cerrado' | 'pagado' | 'no-se-sabe'> {
  const { data, error } = await admin.from('pagos_clase').select('sesion_id, payment_intent_id')
    .eq('id', p.pagoClaseId).eq('studio_id', p.studioId).maybeSingle();
  if (error) return 'no-se-sabe';
  const fila = data as { sesion_id: string; payment_intent_id: string | null } | null;
  // Sin cobro todavía no hay nada de nadie que cerrar: decide `cerrarPagoDeClaseAbierto` por el tiempo que lleva.
  if (fila?.payment_intent_id) {
    let cobro: CobroDeClase;
    try {
      cobro = await stripe.paymentIntents.retrieve(fila.payment_intent_id, undefined, { stripeAccount: cuenta });
    } catch (e) {
      if (!sesionNoExisteEnStripe(e)) return 'no-se-sabe';
      cobro = { id: fila.payment_intent_id };
    }
    const suya = esSuCobro({
      ...SIN_DEMOSTRAR, socioId: p.socioId, correo: p.correoDeSesion, intento: hashDelIntento(p.intentoDePago, p.studioId, fila.sesion_id),
    }, cobro);
    if (!suya) return 'pagado';
  }
  return cerrarPagoDeClaseAbierto(admin, stripe, cuenta, p.studioId, p.pagoClaseId);
}
