import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarClientas, puedeMoverDinero } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { errorDePausa, leerDatosPausa, type DatosPausa } from '@/lib/pausas/reglas';
import { COLUMNAS_PAUSA, cancelarReservasDeLaPausa, mapPausa, reservasRespectoDeLaPausa } from '@/lib/pausas/servidor';
import { simularPausa } from '@/lib/membresias/simular-servidor';
import { leerSimular, mismasReservas } from '@/lib/membresias/simulacion';
import { uid } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// Pausa de la membresía de una clienta: ver (GET), empezar (POST), cambiar (PATCH) y terminar (DELETE).
//
// Es mover dinero (para o arranca cobros): mismo permiso que congelar una cuota. El estudio y quien lo hace salen de la
// sesión, nunca del cuerpo. Las reglas las hace cumplir la base de datos; aquí además se cancelan las reservas que caen
// dentro de la pausa, que necesita avisos y devolver sesiones de bono.
//
// POST y PATCH con `simular: true`: la simulación del contrato (§4), con el mismo permiso y la misma lectura de reservas
// que la ejecución; no escribe nada. Al confirmar, `reservasEsperadas` (las simuladas): si ahora caen otras dentro de la
// pausa, 409 `SIMULACION_CAMBIADA` y no se pausa.

type Ctx = { params: Promise<{ id: string }> };

// `simular` pide el mismo permiso que escribir (enseña cobros), pero lleva su propio límite, por persona:
// el formulario simula a cada cambio de fecha y no debe agotar el cupo con el que el estudio confirma.
async function preparar(req: NextRequest, ctx: Ctx, modo: 'leer' | 'escribir' | 'simular') {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { fuera: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  // Verlo, quien gestiona clientes; pararle o arrancarle cobros (o simularlo), solo quien mueve dinero.
  if (!(modo === 'leer' ? puedeGestionarClientas(sesion.rol) : puedeMoverDinero(sesion.rol))) {
    return { fuera: NextResponse.json({ error: 'No tienes permiso para pausar membresías.' }, { status: 403 }) };
  }
  if (modo === 'escribir') {
    const limited = await enforceRateLimit(req, 'socios-pausa', { max: 30, windowSeconds: 60 }, sesion.studioId);
    if (limited) return { fuera: limited };
  } else if (modo === 'simular') {
    const limited = await enforceRateLimit(req, 'socios-pausa-simular', { max: 60, windowSeconds: 60 }, `${sesion.studioId}:${sesion.userId}`);
    if (limited) return { fuera: limited };
  }
  const admin = getSupabaseAdmin();
  if (!admin) return { fuera: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  const { id: socioId } = await ctx.params;
  const { data: socia, error } = await admin.from('socios')
    .select('id, stripe_payment_method_id, sepa_payment_method_id')
    .eq('id', socioId).eq('studio_id', sesion.studioId).is('borrado_en', null).maybeSingle();
  if (error) return { fuera: errorInterno('socios:pausa:leer', error, 'No se ha podido leer la ficha. Vuelve a intentarlo.') };
  if (!socia) return { fuera: NextResponse.json({ error: 'No se encuentra este cliente.' }, { status: 404 }) };
  const conMetodo = !!(socia.stripe_payment_method_id || socia.sepa_payment_method_id);
  return { sesion, admin, socioId, conMetodo };
}

type Preparado = Exclude<Awaited<ReturnType<typeof preparar>>, { fuera: unknown }>;

const fallo = (etiqueta: string, error: { message: string }, generico: string) => {
  const conocido = errorDePausa(error.message);
  return conocido
    ? NextResponse.json({ error: conocido.error }, { status: conocido.status })
    : errorInterno(etiqueta, error, generico);
};

const pausaAbierta = (p: Preparado) => p.admin.from('pausas_membresia')
  .select(COLUMNAS_PAUSA).eq('studio_id', p.sesion.studioId).eq('socio_id', p.socioId).neq('estado', 'FINALIZADA').maybeSingle();

/** La pausa ya está hecha: si cancelar reservas falla, se dice; no se da por fallida la pausa. */
async function soltarReservas(p: Preparado, datos: Pick<DatosPausa, 'desde' | 'vuelveEl'>) {
  try {
    return await cancelarReservasDeLaPausa(p.admin, { studioId: p.sesion.studioId, socioId: p.socioId, desde: datos.desde, vuelveEl: datos.vuelveEl });
  } catch (e) {
    capturarExcepcion(e instanceof Error ? e : new Error(String(e)), { tags: { area: 'pausas' } });
    return { canceladas: 0, sinCancelar: -1 };
  }
}

/** ¿Siguen siendo esas las reservas que se cancelarían? `null` = no se mandó nada que comprobar. */
async function reservasCambiadas(p: Preparado, body: Record<string, unknown> | null, datos: Pick<DatosPausa, 'desde' | 'vuelveEl'>) {
  const esperadas = body?.reservasEsperadas;
  if (!Array.isArray(esperadas)) return null;
  const { dentro } = await reservasRespectoDeLaPausa(p.admin, { studioId: p.sesion.studioId, socioId: p.socioId, desde: datos.desde, vuelveEl: datos.vuelveEl });
  const ids = esperadas.every((x): x is string => typeof x === 'string') ? esperadas : null;
  if (ids && mismasReservas(ids, dentro.map(r => r.id))) return null;
  return NextResponse.json({
    error: 'Sus reservas en esas fechas han cambiado desde que lo viste. Revísalo y vuelve a confirmar.',
    codigo: 'SIMULACION_CAMBIADA', reservas: dentro.map(r => r.id),
  }, { status: 409 });
}

async function responderSimulacion(p: Preparado, modo: 'crear' | 'modificar', d: DatosPausa) {
  const r = await simularPausa(p.admin, p.sesion.studioId, { socioId: p.socioId, modo, desde: d.desde, vuelveEl: d.vuelveEl, conCuota: d.cuotaMensual !== null });
  return r.ok ? NextResponse.json(r.simulacion) : NextResponse.json({ error: r.error }, { status: r.status });
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const p = await preparar(req, ctx, 'leer');
  if ('fuera' in p) return p.fuera;
  const [pausas, estudio] = await Promise.all([
    p.admin.from('pausas_membresia').select(COLUMNAS_PAUSA)
      .eq('studio_id', p.sesion.studioId).eq('socio_id', p.socioId).order('creada_en', { ascending: false }).limit(20),
    p.admin.from('studios').select('pausa_cuota_mensual').eq('id', p.sesion.studioId).maybeSingle(),
  ]);
  if (pausas.error) return errorInterno('socios:pausa:historial', pausas.error, 'No se han podido leer sus pausas.');
  const porDefecto = estudio.data?.pausa_cuota_mensual;
  return NextResponse.json({
    pausas: (pausas.data ?? []).map(mapPausa),
    cuotaPorDefecto: porDefecto == null ? null : Number(porDefecto),
    conMetodo: p.conMetodo,
  });
}

const SIMULAR_NO_VALIDO = () => NextResponse.json({ error: 'Petición no válida: «simular» debe ser true o false.' }, { status: 400 });

export async function POST(req: NextRequest, ctx: Ctx) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const simular = leerSimular(body);
  const p = await preparar(req, ctx, simular ? 'simular' : 'escribir');
  if ('fuera' in p) return p.fuera;
  if (simular === null) return SIMULAR_NO_VALIDO();
  const { admin, sesion } = p;
  const leido = leerDatosPausa(body);
  if (!leido.ok) return NextResponse.json({ error: leido.error }, { status: 400 });
  const d = leido.datos;
  if (simular) return responderSimulacion(p, 'crear', d);
  try {
    const cambiadas = await reservasCambiadas(p, body, d);
    if (cambiadas) return cambiadas;
  } catch (e) {
    return errorInterno('socios:pausa:comprobar', e, 'No se ha podido comprobar sus reservas. No se ha cambiado nada.');
  }
  // El id lo pone la ventana: un doble clic o un reintento es la MISMA pausa.
  const id = typeof body?.id === 'string' && /^pau-[a-z0-9-]{6,60}$/i.test(body.id) ? body.id : `pau-${uid()}`;

  const { error } = await p.admin.rpc('crear_pausa_membresia', {
    p_id: id, p_studio_id: p.sesion.studioId, p_socio_id: p.socioId, p_desde: d.desde, p_vuelve_el: d.vuelveEl,
    p_cuota: d.cuotaMensual, p_cobro_automatico: d.cobroAutomatico, p_actor: p.sesion.userId,
  });
  if (error) return fallo('socios:pausa:crear', error, 'No se ha podido pausar la membresía. No se ha cambiado nada.');

  await registrarAuditoriaServidor(admin, {
    sesion, tabla: 'pausas_membresia', filaId: id, operacion: 'INSERT', socioId: p.socioId,
    despues: { desde: d.desde, vuelve_el: d.vuelveEl, cuota_mensual: d.cuotaMensual, cobro_automatico: d.cobroAutomatico },
    contexto: { accion: 'PAUSA_INICIADA' },
  });
  const reservas = await soltarReservas(p, d);
  return NextResponse.json({ ok: true, id, reservas });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const simular = leerSimular(body);
  const p = await preparar(req, ctx, simular ? 'simular' : 'escribir');
  if ('fuera' in p) return p.fuera;
  if (simular === null) return SIMULAR_NO_VALIDO();
  const { admin, sesion } = p;
  const abierta = await pausaAbierta(p);
  if (abierta.error) return errorInterno('socios:pausa:abierta', abierta.error, 'No se ha podido leer la pausa.');
  if (!abierta.data) return NextResponse.json({ error: 'No tiene ninguna pausa abierta.' }, { status: 404 });
  const antes = mapPausa(abierta.data);

  const leido = leerDatosPausa({ ...body, desde: antes.desde });
  if (!leido.ok) return NextResponse.json({ error: leido.error }, { status: 400 });
  const d = leido.datos;
  if (simular) return responderSimulacion(p, 'modificar', d);
  try {
    const cambiadas = await reservasCambiadas(p, body, { desde: antes.desde, vuelveEl: d.vuelveEl });
    if (cambiadas) return cambiadas;
  } catch (e) {
    return errorInterno('socios:pausa:comprobar', e, 'No se ha podido comprobar sus reservas. No se ha cambiado nada.');
  }

  const { error } = await p.admin.rpc('modificar_pausa_membresia', {
    p_id: antes.id, p_studio_id: p.sesion.studioId, p_vuelve_el: d.vuelveEl, p_cuota: d.cuotaMensual,
    p_cobro_automatico: d.cobroAutomatico, p_actor: p.sesion.userId,
  });
  if (error) return fallo('socios:pausa:modificar', error, 'No se ha podido cambiar la pausa.');

  await registrarAuditoriaServidor(admin, {
    sesion, tabla: 'pausas_membresia', filaId: antes.id, operacion: 'UPDATE', socioId: p.socioId,
    antes: { vuelve_el: antes.vuelveEl, cuota_mensual: antes.cuotaMensual, cobro_automatico: antes.cobroAutomatico },
    despues: { vuelve_el: d.vuelveEl, cuota_mensual: d.cuotaMensual, cobro_automatico: d.cobroAutomatico },
    contexto: { accion: 'PAUSA_MODIFICADA' },
  });
  // Si se ha alargado, puede haber reservas que ahora caen dentro.
  const reservas = await soltarReservas(p, { desde: antes.desde, vuelveEl: d.vuelveEl });
  return NextResponse.json({ ok: true, id: antes.id, reservas });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const p = await preparar(req, ctx, 'escribir');
  if ('fuera' in p) return p.fuera;
  const { admin, sesion } = p;
  const abierta = await pausaAbierta(p);
  if (abierta.error) return errorInterno('socios:pausa:abierta', abierta.error, 'No se ha podido leer la pausa.');
  // Ya no hay nada abierto: terminarla dos veces no es un error.
  if (!abierta.data) return NextResponse.json({ ok: true });
  const antes = mapPausa(abierta.data);

  const { error } = await p.admin.rpc('finalizar_pausa_membresia', { p_id: antes.id, p_studio_id: p.sesion.studioId, p_actor: p.sesion.userId });
  if (error) return fallo('socios:pausa:finalizar', error, 'No se ha podido terminar la pausa.');

  await registrarAuditoriaServidor(admin, {
    sesion, tabla: 'pausas_membresia', filaId: antes.id, operacion: 'UPDATE', socioId: p.socioId,
    antes: { estado: antes.estado }, despues: { estado: 'FINALIZADA' },
    contexto: { accion: 'PAUSA_FINALIZADA' },
  });
  return NextResponse.json({ ok: true, id: antes.id });
}
