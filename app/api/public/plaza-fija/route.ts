import { NextRequest, NextResponse } from 'next/server';
import {
  cancelarPeticionPlazaFijaAlumna, dejarPlazaFijaAlumna, socioAutenticado, solicitarPausaPlazaFijaAlumna, solicitarPlazaFijaAlumna,
} from '@/lib/db/supabase-data-admin';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { usuarioSupabaseConPaso } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { bloqueoPorFirmaEnTanda } from '@/lib/db/firma-acuerdos-admin';
import { previsualizarClaseFija } from '@/lib/db/plazas-fijas-previsualizacion';

// La aprobación automática de una clase fija puede reservar el motor de varias
// franjas dentro de esta misma petición (hasta MAX_FRANJAS): el límite por
// defecto de la función se queda corto.
export const maxDuration = 60;

// Plaza fija desde la app de la alumna: PIDE y el estudio decide
// (`solicitudes_plaza_fija`, migr 20260915231920). Antes creaba, pausaba,
// reanudaba y quitaba su plaza ella sola. Decisión del fundador (16-sep-2026):
// hasta que el estudio aprueba no cambia la plaza real, y cada puerta la abre su
// ajuste del estudio (apagado, 403). El estudio puede elegir que lo que pasa sus reglas
// se apruebe solo (`plaza_fija_aprobacion`): sigue siendo una petición que ÉL ha decidido
// aprobar de antemano, y por la misma puerta que cuando la aprueba a mano. Dejar la clase fija (`dejar_plaza`) la hace ella con confirmación; reanudar y cambiarla
// se habla con el estudio.
// SEGURIDAD: igual que /api/public/reserva, la identidad sale del JWT
// verificado, nunca del body — nadie pide nada sobre la plaza fija de otra
// socia conociendo su id.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-plaza-fija', { max: 20, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as {
    accion?: unknown;
    studioId?: string;
    sesionId?: unknown;
    plazaId?: unknown;
    desde?: unknown;
    hasta?: unknown;
    solicitudId?: unknown;
    claseFijaId?: unknown;
    duracionMeses?: unknown;
  } | null;

  if (!body?.studioId) {
    return NextResponse.json({ error: 'Falta el estudio' }, { status: 400 });
  }

  // Cada petición nueva avisa al mostrador, y el dedupe va por petición: anular y
  // volver a pedir manda otro push. Por eso PEDIR lleva un límite más corto que el
  // resto de la ruta — nadie pide una plaza fija cinco veces en diez minutos.
  if (body.accion === 'solicitar_plaza' || body.accion === 'solicitar_pausa' || body.accion === 'solicitar_clase_fija' || body.accion === 'ampliar_clase_fija' || body.accion === 'dejar_plaza') {
    const limitePeticiones = await enforceRateLimit(req, 'public-plaza-fija-pedir', { max: 5, windowSeconds: 600 });
    if (limitePeticiones) return limitePeticiones;
  }

  // Los mismos controles de siempre (sesión válida, segundo paso cumplido, socia de ESTE estudio), todos con 401; lo único
  // nuevo es el `codigo`, para que la app sepa si renovar la sesión sirve (`sin-sesion`) o no (`segundo-paso`, `no-es-socia`:
  // otra cuenta u otro estudio, que renovar no arregla y no se reintenta).
  const sesion = await usuarioSupabaseConPaso(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado', codigo: 'sin-sesion' }, { status: 401 });
  if (sesion.paso === 'doble_factor') return NextResponse.json({ error: 'No autorizado', codigo: 'segundo-paso' }, { status: 401 });
  const user = sesion.usuario;
  const socioId = await socioAutenticado(user.userId, body.studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado', codigo: 'no-es-socia' }, { status: 401 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);

  try {
    if (body.accion === 'previsualizar') {
      // Solo LEE: qué fechas se reservarían, cuáles no y por qué, antes de pedir la clase fija. No reserva ni cobra nada.
      const sesionId = texto(body.sesionId);
      if (!sesionId) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });
      const r = await previsualizarClaseFija(admin, { studioId: body.studioId, socioId, sesionId, quien: 'ALUMNA' });
      return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
    }
    if (body.accion === 'solicitar_plaza') {
      // Una plaza fija son reservas cada semana: con la página oculta, desde fuera no.
      const cerrada = await paginaCerradaParaPeticion(req, body.studioId);
      if (cerrada) return cerrada;
      const sesionId = texto(body.sesionId);
      if (!sesionId) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });
      const sinFirma = await bloqueoPorFirmaEnTanda(body.studioId, socioId, sesionId);
      if (sinFirma) return sinFirma;
      // `duracionMeses` es opcional (sin ella, sin fecha de fin) y el servidor la valida contra las duraciones cerradas:
      // la fecha de fin la pone él, nunca el body.
      const r = await solicitarPlazaFijaAlumna(admin, { studioId: body.studioId, socioId, sesionId, duracionMeses: body.duracionMeses });
      return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json(r);
    }
    if (body.accion === 'solicitar_clase_fija' || body.accion === 'ampliar_clase_fija') {
      // Las clases fijas con nombre ya no se piden ni se amplían (retiradas el 4-oct-2026): cada clase se hace fija por su
      // cuenta, desde su ficha. Lo dice a quien llegue con una app vieja en caché, en vez de fallar sin explicación.
      return NextResponse.json({ error: 'Esto ya no se pide así: abre cada clase en el horario y activa «Clase fija».' }, { status: 410 });
    }
    if (body.accion === 'solicitar_pausa') {
      const plazaId = texto(body.plazaId);
      const desde = texto(body.desde);
      const hasta = texto(body.hasta);
      if (!plazaId || !desde || !hasta) return NextResponse.json({ error: 'Faltan la clase fija o las fechas de la pausa' }, { status: 400 });
      const r = await solicitarPausaPlazaFijaAlumna(admin, { studioId: body.studioId, socioId, plazaId, desde, hasta });
      return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json(r);
    }
    if (body.accion === 'dejar_plaza') {
      // Dejar la clase fija: la propiedad de la plaza la comprueba el servidor (lectura y escritura), no el body.
      const plazaId = texto(body.plazaId);
      if (!plazaId) return NextResponse.json({ error: 'Falta la clase fija' }, { status: 400 });
      const r = await dejarPlazaFijaAlumna(admin, { studioId: body.studioId, socioId, plazaId });
      return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json(r);
    }
    if (body.accion === 'cancelar_peticion') {
      const solicitudId = texto(body.solicitudId);
      if (!solicitudId) return NextResponse.json({ error: 'Falta la petición' }, { status: 400 });
      const r = await cancelarPeticionPlazaFijaAlumna(admin, { studioId: body.studioId, socioId, solicitudId });
      return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json(r);
    }
    return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
  } catch (err) {
    return errorInterno('public/plaza-fija:POST', err, 'No se ha podido enviar la petición de clase fija.');
  }
}
