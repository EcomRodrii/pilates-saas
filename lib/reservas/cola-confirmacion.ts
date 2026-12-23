// Cola duradera del correo de una plaza de la web (tabla `correo_confirmacion_reserva`): «Reserva confirmada» y, si
// sube sola desde la lista de espera, «Se ha liberado tu plaza». Una fila por reserva: un solo correo.
//
// La intención se anota ANTES de reservar (el id de la reserva ya se conoce): si la función muere entre confirmar y
// enviar, el barrido la encuentra. Quien no la anota (mostrador, app, API, WhatsApp) no recibe este correo.
//
// La anotación NO autoriza a enviar: justo antes se comprueba en la base de datos que la reserva sigue CONFIRMADA,
// que la clase sigue en pie, a quién hay que escribir y que el estudio tiene el correo encendido.
//
// Sin duplicados: cada envío se reclama (compare-and-set sobre `intentos`), va con una clave por reserva y con el
// MISMO mensaje y la misma clave, guardados antes del primer intento. Resend recuerda la clave 24 h: pasado ese plazo no se reenvía a
// ciegas, la fila queda FALLIDA para revisarla.
import type { SupabaseClient } from '@supabase/supabase-js';

const TABLA = 'correo_confirmacion_reserva';

/** Minutos de espera tras el intento n. Suman 20,6 h: dentro de la ventana de la clave de Resend. */
export const ESPERAS_MIN = [1, 5, 30, 120, 360, 720];
const VENTANA_CLAVE_MS = 23 * 3_600_000;
/** Mientras un intento está en curso nadie más lo coge. */
const ARRIENDO_MS = 3 * 60_000;
/** Lo más que se espera a poder leer los datos de algo que nunca se ha llegado a enviar. */
const TOPE_SIN_LEER_MS = 7 * 86_400_000;
/** Lo que se espera a que aparezca una reserva anotada antes de darla por no creada. */
const GRACIA_SIN_RESERVA_MS = 15 * 60_000;
const TOPE_ENVIO_MS = 20_000;
/** Resend no ha aceptado el envío por volumen: no cuenta como intento y el barrido se para. */
const LIMITE_PROVEEDOR = new Set(['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded']);
/** Códigos de Resend que reintentar no arregla. */
const PERMANENTES = new Set(['validation_error', 'missing_required_field', 'invalid_parameter']);

export type ResultadoEnvio =
  | { ok: true; id?: string }
  | { ok: false; skipped: true }
  | { ok: false; error: string; codigo?: string };

export type TipoAviso = 'reserva' | 'plaza-liberada';
/** El interruptor de Configuración → Emails de cada uno. */
const INTERRUPTOR: Record<TipoAviso, string> = { reserva: 'reserva', 'plaza-liberada': 'promocion' };

export interface DepsConfirmacion<M extends { to: string }> {
  /** El correo de esta reserva, ya escrito. `null` = ya no tiene sentido. LANZA si no se puede leer. */
  componer(p: { studioId: string; socioId: string; sesionId: string; tipo: TipoAviso; bonoConsumido: boolean }): Promise<M | null>;
  entregar(mensaje: M, p: { studioId: string; idempotencyKey: string }): Promise<ResultadoEnvio>;
  avisar(e: Error, extra: Record<string, string>): void;
}

export type Desenlace = 'enviada' | 'descartada' | 'fallida' | 'reintentara' | 'limitada' | 'espera' | 'nada' | 'sin-anotar';

interface Fila {
  reserva_id: string; studio_id: string; estado: string; intentos: number; motivo: TipoAviso; bono_consumido: boolean;
  mensaje: (Record<string, unknown> & { to: string; sesion_id: string; inicio: string; tipo: TipoAviso; clave: string }) | null;
  primer_envio_en: string | null; creada_en: string;
}

/** Lo que dice AHORA la base de datos sobre esta reserva. */
type Vigente =
  | { que: 'enviar'; socioId: string; sesionId: string; inicio: string; email: string; tipo: TipoAviso; apagados: Set<string> }
  | { que: 'sin-reserva' }
  | { que: 'esperar' }
  | { que: 'descartar'; motivo: string };

// Confirmada, sin correo y con la clase empezada: no es un descarte, es un correo que se ha perdido (p. ej. la cuota
// del proveedor agotada toda la tarde). Queda FALLIDA y avisa.
const SIN_ENVIAR_A_TIEMPO = 'la clase empezó sin haberlo enviado';

const iso = (ms: number) => new Date(ms).toISOString();

async function leer<T>(consulta: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T | null> {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return (data ?? null) as T | null;
}

async function vigente(admin: SupabaseClient, studioId: string, reservaId: string, motivo: TipoAviso): Promise<Vigente> {
  const reserva = await leer<{ estado: string; sesion_id: string | null; socio_id: string | null }>(
    admin.from('reservas').select('estado, sesion_id, socio_id').eq('id', reservaId).eq('studio_id', studioId).maybeSingle());
  if (!reserva) return { que: 'sin-reserva' };
  const { estado, sesion_id: sesionId, socio_id: socioId } = reserva;
  // Aún puede confirmarse: sale cuando el estudio la apruebe, ella acepte la plaza que se le ofrezca o suba sola.
  const pendiente = estado === 'PENDIENTE_APROBACION' || estado === 'LISTA_ESPERA';
  if ((!pendiente && estado !== 'CONFIRMADA') || !sesionId || !socioId) return { que: 'descartar', motivo: `reserva ${estado}` };
  if (pendiente) {
    const clase = await leer<{ inicio: string; cancelada: boolean | null }>(admin.from('sesiones').select('inicio, cancelada').eq('id', sesionId).eq('studio_id', studioId).maybeSingle());
    if (!clase || clase.cancelada || Date.parse(clase.inicio) <= Date.now()) return { que: 'descartar', motivo: `reserva ${estado}: la clase ya no admite confirmarla` };
    return { que: 'esperar' };
  }
  const [sesion, socia, ajustes] = await Promise.all([
    leer<{ inicio: string; cancelada: boolean | null }>(admin.from('sesiones').select('inicio, cancelada').eq('id', sesionId).eq('studio_id', studioId).maybeSingle()),
    leer<{ email: string | null }>(admin.from('socios').select('email').eq('id', socioId).eq('studio_id', studioId).maybeSingle()),
    leer<{ tipo: string; enviar: boolean | null }[]>(admin.from('plantillas_email').select('tipo, enviar').eq('studio_id', studioId).in('tipo', Object.values(INTERRUPTOR))),
  ]);
  // Si el estudio apagó «Se ha liberado tu plaza» pero no la confirmación, sale la confirmación.
  const apagados = new Set((ajustes ?? []).filter((a) => a.enviar === false).map((a) => a.tipo));
  const tipo = ([motivo, 'reserva'] as TipoAviso[]).find((t) => !apagados.has(INTERRUPTOR[t]));
  if (!tipo) return { que: 'descartar', motivo: 'apagado por el estudio' };
  if (!sesion || sesion.cancelada) return { que: 'descartar', motivo: 'clase cancelada' };
  if (Date.parse(sesion.inicio) <= Date.now()) return { que: 'descartar', motivo: SIN_ENVIAR_A_TIEMPO };
  if (!socia?.email) return { que: 'descartar', motivo: 'sin correo al que escribir' };
  return { que: 'enviar', socioId, sesionId, inicio: sesion.inicio, email: socia.email, tipo, apagados };
}

/** `false` = no se ha podido anotar. Repetirlo no hace nada. */
export async function anotarConfirmacion(
  admin: SupabaseClient, p: { studioId: string; reservaId: string }, avisar: DepsConfirmacion<{ to: string }>['avisar'],
): Promise<boolean> {
  try {
    const { error } = await admin.from(TABLA)
      .upsert({ reserva_id: p.reservaId, studio_id: p.studioId }, { onConflict: 'reserva_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    // El mismo intento repetido más tarde: si la primera vez no llegó a crear la reserva, vuelve a contar.
    await admin.from(TABLA)
      .update({ estado: 'PENDIENTE', intentos: 0, ultimo_error: null, creada_en: iso(Date.now()), proximo_intento_en: iso(Date.now() + 2 * 60_000) })
      .eq('reserva_id', p.reservaId).eq('studio_id', p.studioId).eq('estado', 'DESCARTADA').eq('ultimo_error', 'sin-reserva');
    return true;
  } catch (e) {
    avisar(new Error(`anotarConfirmacion: ${e instanceof Error ? e.message : String(e)}`), { studioId: p.studioId, reservaId: p.reservaId });
    return false;
  }
}

/**
 * Ha subido sola desde la lista de espera. `true` = el correo lo manda (o ya lo mandó) la cola, así que quien llama
 * no escribe otro. `false` = no hay anotación de la web: avisa como siempre.
 */
export async function anunciarPlazaLiberada(
  admin: SupabaseClient, p: { studioId: string; reservaId: string; bonoConsumido: boolean },
): Promise<boolean> {
  try {
    const marcar = () => admin.from(TABLA).update({ motivo: 'plaza-liberada', bono_consumido: p.bonoConsumido })
      .eq('reserva_id', p.reservaId).eq('studio_id', p.studioId).eq('estado', 'PENDIENTE').select('reserva_id');
    let marcada = await marcar();
    if (marcada.error) marcada = await marcar();
    if (marcada.error) {
      // Se avisará por la vía directa: que el barrido no mande después un segundo correo. Sin la tabla no hace nada.
      await admin.from(TABLA).update({ estado: 'DESCARTADA', ultimo_error: 'avisada sin la cola', mensaje: null })
        .eq('reserva_id', p.reservaId).eq('studio_id', p.studioId).eq('estado', 'PENDIENTE');
      return false;
    }
    if (marcada.data?.length) {
      // Si hay un envío en curso no se toca su arriendo: saldrá ese, y solo ese.
      await admin.from(TABLA).update({ proximo_intento_en: iso(Date.now()) })
        .eq('reserva_id', p.reservaId).eq('estado', 'PENDIENTE').eq('intentos', 0);
      return true;
    }
    const fila = await admin.from(TABLA).select('estado').eq('reserva_id', p.reservaId).eq('studio_id', p.studioId).maybeSingle();
    return fila.data?.estado === 'ENVIADA';
  } catch {
    return false;
  }
}

function conTope<T>(tarea: Promise<T>, ms: number): Promise<T> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    tarea,
    new Promise<never>((_, falla) => { reloj = setTimeout(() => falla(new Error('el proveedor no contesta')), ms); }),
  ]).finally(() => clearTimeout(reloj));
}

export async function procesarConfirmacion<M extends { to: string }>(
  admin: SupabaseClient, reservaId: string, deps: DepsConfirmacion<M>,
  opciones: { inmediato?: boolean; topeMs?: number } = {},
): Promise<Desenlace> {
  const { data, error } = await admin.from(TABLA)
    .select('reserva_id, studio_id, estado, intentos, motivo, bono_consumido, mensaje, primer_envio_en, creada_en')
    .eq('reserva_id', reservaId).maybeSingle();
  if (error || !data) return 'sin-anotar';
  const fila = data as Fila;
  if (fila.estado !== 'PENDIENTE') return 'nada';
  const extra = { studioId: fila.studio_id, reservaId };
  let intentos = fila.intentos;

  const escribir = async (cambios: Record<string, unknown>) => {
    const { error: e } = await admin.from(TABLA).update(cambios).eq('reserva_id', reservaId).eq('estado', 'PENDIENTE');
    if (e) deps.avisar(new Error(`cola de confirmación: ${e.message}`), extra);
  };
  // Al cerrar se borra el mensaje: lleva datos personales y ya no hace falta.
  const cerrar = async (estado: 'ENVIADA' | 'DESCARTADA' | 'FALLIDA', motivo: string | null, envioId?: string): Promise<Desenlace> => {
    await escribir({ estado, ultimo_error: motivo?.slice(0, 300) ?? null, envio_id: envioId ?? null, mensaje: null });
    if (estado === 'FALLIDA') deps.avisar(new Error(`correo de confirmación sin enviar: ${motivo}`), extra);
    return estado === 'ENVIADA' ? 'enviada' : estado === 'DESCARTADA' ? 'descartada' : 'fallida';
  };
  const aplazar = (min: number, motivo: string | null) =>
    escribir({ proximo_intento_en: iso(Date.now() + min * 60_000), ultimo_error: motivo?.slice(0, 300) ?? null });
  const reintentar = async (motivo: string): Promise<Desenlace> => {
    const espera = ESPERAS_MIN[Math.max(intentos, 1) - 1];
    if (intentos > ESPERAS_MIN.length || !espera) return cerrar('FALLIDA', motivo);
    await aplazar(espera, motivo);
    return 'reintentara';
  };
  // Lo que no es «enviar»: mismo trato antes de reclamar y justo antes de enviar.
  const sinEnviar = async (v: Exclude<Vigente, { que: 'enviar' }>): Promise<Desenlace> => {
    if (v.que === 'descartar') return cerrar(v.motivo === SIN_ENVIAR_A_TIEMPO ? 'FALLIDA' : 'DESCARTADA', v.motivo);
    if (v.que === 'sin-reserva' && Date.now() - Date.parse(fila.creada_en) > GRACIA_SIN_RESERVA_MS) return cerrar('DESCARTADA', 'sin-reserva');
    await aplazar(v.que === 'esperar' ? 30 : 5, null);
    return 'espera';
  };

  const primero = fila.primer_envio_en ? Date.parse(fila.primer_envio_en) : null;
  if (primero !== null && Date.now() - primero > VENTANA_CLAVE_MS) return cerrar('FALLIDA', 'fuera de plazo para reintentar sin duplicar');
  if (fila.intentos > ESPERAS_MIN.length) return cerrar('FALLIDA', 'sin más reintentos');

  try {
    const antes = await vigente(admin, fila.studio_id, reservaId, fila.motivo);
    if (antes.que !== 'enviar') return await sinEnviar(antes);

    let reclamo = admin.from(TABLA)
      .update({ intentos: fila.intentos + 1, proximo_intento_en: iso(Date.now() + ARRIENDO_MS) })
      .eq('reserva_id', reservaId).eq('estado', 'PENDIENTE').eq('intentos', fila.intentos);
    if (!opciones.inmediato || fila.intentos > 0) reclamo = reclamo.lte('proximo_intento_en', iso(Date.now()));
    const mia = await reclamo.select('reserva_id');
    if (mia.error) throw new Error(mia.error.message);
    if (!mia.data?.length) return 'nada';
    intentos = fila.intentos + 1;

    let guardado = fila.mensaje;
    if (!guardado) {
      const compuesto = await deps.componer({
        studioId: fila.studio_id, socioId: antes.socioId, sesionId: antes.sesionId, tipo: antes.tipo, bonoConsumido: fila.bono_consumido,
      });
      if (!compuesto) return await cerrar('DESCARTADA', 'no hay correo que escribir');
      const clave = `${antes.tipo === 'reserva' ? 'reserva' : 'plaza'}-${reservaId}`;
      guardado = { ...compuesto, sesion_id: antes.sesionId, inicio: antes.inicio, tipo: antes.tipo, clave };
      // Antes de enviar: sin el mensaje guardado, un reintento podría escribir otra cosa con la misma clave.
      const anotado = await admin.from(TABLA).update({ mensaje: guardado, primer_envio_en: iso(Date.now()) })
        .eq('reserva_id', reservaId).eq('estado', 'PENDIENTE');
      if (anotado.error) throw new Error(anotado.error.message);
    }

    const ahora = await vigente(admin, fila.studio_id, reservaId, fila.motivo);
    if (ahora.que !== 'enviar') return await sinEnviar(ahora);
    if (ahora.apagados.has(INTERRUPTOR[guardado.tipo])) return await cerrar('DESCARTADA', 'apagado por el estudio');
    // Ni el texto viejo a una clase movida o a otra dirección, ni uno nuevo con la misma clave: a revisión.
    if (ahora.email !== guardado.to || ahora.sesionId !== guardado.sesion_id || ahora.inicio !== guardado.inicio) {
      return await cerrar('FALLIDA', 'la reserva cambió entre intentos');
    }

    const { sesion_id: _sesion, inicio: _inicio, tipo: _tipo, clave, ...mensaje } = guardado;
    const envio = await conTope(
      deps.entregar(mensaje as unknown as M, { studioId: fila.studio_id, idempotencyKey: clave }),
      opciones.topeMs ?? TOPE_ENVIO_MS,
    );
    if (envio.ok) return await cerrar('ENVIADA', null, envio.id);
    if ('skipped' in envio) return await reintentar('envío no disponible');
    // Misma clave con otro contenido: Resend ya aceptó un envío anterior de esta reserva.
    if (envio.codigo === 'invalid_idempotent_request') return await cerrar('ENVIADA', 'aceptado en un intento anterior');
    if (envio.codigo && LIMITE_PROVEEDOR.has(envio.codigo)) {
      // No lo ha aceptado. En el primer envío se puede volver a escribir más tarde con los datos de entonces.
      await escribir({
        intentos: fila.intentos, proximo_intento_en: iso(Date.now() + 2 * 60_000), ultimo_error: envio.error.slice(0, 300),
        ...(primero === null ? { mensaje: null, primer_envio_en: null } : {}),
      });
      return 'limitada';
    }
    if (envio.codigo && PERMANENTES.has(envio.codigo)) return await cerrar('FALLIDA', envio.error);
    return await reintentar(envio.error);
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    // No se ha llegado a reclamar (fallo de lectura): se vuelve a mirar, sin enviar.
    if (intentos === fila.intentos) {
      if (Date.now() - Date.parse(fila.creada_en) > TOPE_SIN_LEER_MS) return cerrar('FALLIDA', motivo);
      await aplazar(15, motivo);
      return 'reintentara';
    }
    return reintentar(motivo);
  }
}

/** De 4 en 4 y como mucho una tanda cada 800 ms: 5 por segundo de los 10 de la cuenta, que comparten los códigos de acceso. */
const A_LA_VEZ = 4;
const TANDA_MS = 800;

export async function barrerConfirmaciones<M extends { to: string }>(
  admin: SupabaseClient, deps: DepsConfirmacion<M>, opciones: { limite?: number; presupuestoMs?: number; tandaMs?: number } = {},
): Promise<Partial<Record<Desenlace, number>>> {
  const desde = Date.now();
  const { data, error } = await admin.from(TABLA).select('reserva_id')
    .eq('estado', 'PENDIENTE').lte('proximo_intento_en', iso(desde))
    .order('proximo_intento_en', { ascending: true }).limit(opciones.limite ?? 500);
  if (error) throw new Error(`barrerConfirmaciones: ${error.message}`);
  const ids = ((data ?? []) as { reserva_id: string }[]).map((f) => f.reserva_id);
  const resumen: Partial<Record<Desenlace, number>> = {};
  for (let i = 0; i < ids.length && Date.now() - desde <= (opciones.presupuestoMs ?? 35_000); i += A_LA_VEZ) {
    const inicio = Date.now();
    const hechos = await Promise.all(ids.slice(i, i + A_LA_VEZ).map((id) => procesarConfirmacion(admin, id, deps)));
    for (const d of hechos) resumen[d] = (resumen[d] ?? 0) + 1;
    // Con el proveedor saturado no se insiste: el resto sigue en la cola.
    if (hechos.includes('limitada')) break;
    // Lo que no envía (descartar, esperar) no gasta ritmo.
    if (hechos.some((d) => d === 'enviada' || d === 'reintentara' || d === 'fallida')) {
      await new Promise((r) => setTimeout(r, Math.max(0, (opciones.tandaMs ?? TANDA_MS) - (Date.now() - inicio))));
    }
  }
  // Lo enviado y lo descartado no hace falta más de un mes. Lo FALLIDO se queda: es la incidencia.
  await admin.from(TABLA).delete().in('estado', ['ENVIADA', 'DESCARTADA']).lt('creada_en', iso(desde - 30 * 86_400_000));
  return resumen;
}
