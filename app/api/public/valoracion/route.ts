import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import {
  leerHistorialValoracion, guardarValoracionInicial,
  tieneConsentimientoSalud, registrarConsentimientoSaludSocia,
  leerFechaNacimiento, guardarFechaNacimiento,
} from '@/lib/db/valoracion-inicial-admin';
import { consentimientoSaludPorEdad, normalizarFechaNacimiento } from '@/lib/datos-salud/edad';
import { bloqueoConsentimientoPortal } from '@/lib/datos-salud/consentimiento';
import { MENSAJE_SALUD_DESACTIVADA } from '@/lib/politica-datos';
import { leerPoliticaEstudio } from '@/lib/politica-datos-servidor';
import { VALORACION_VACIA, type Valoracion } from '@/lib/valoracion-inicial';
import { textoConsentimientoSalud } from '@/lib/student/valoracion-copy';

// La valoración inicial de la alumna, desde su propia app.
//
// SEGURIDAD, en el mismo orden en que se aplica:
//  1. Sesión real (JWT de Supabase Auth) — `verificarUsuarioSupabase`.
//  2. El `socioId` sale de ese token cruzado con el estudio
//     (`socioAutenticado`), NUNCA del cuerpo. Aceptarlo del body sería dejar
//     elegir de quién es la valoración que se lee o se escribe.
//  3. El estudio tiene que tenerlo activado (`valoracion_inicial_activa`).
//  4. La mitad de salud solo se toca con consentimiento vigente, comprobado
//     CONTRA LA BASE en cada petición — nunca con un flag del cliente.
//
// ⚠️ Este es el primer canal de escritura de dato de salud (RGPD art. 9) fuera
// de una sesión de personal en todo el repo. Por eso el consentimiento se
// comprueba aquí y no se hereda de la pantalla, y por eso sin él la valoración
// se guarda IGUAL, solo que sin su mitad clínica.

export const dynamic = 'force-dynamic';

async function socia(req: NextRequest, studioId: string) {
  const user = await verificarUsuarioSupabase(req);
  if (!user) return null;
  return socioAutenticado(user.userId, studioId);
}

/** ¿El estudio la tiene activada? */
async function estaActiva(studioId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { data } = await admin.from('studios')
    .select('valoracion_inicial_activa').eq('id', studioId).maybeSingle();
  return Boolean(data?.valoracion_inicial_activa);
}

/** Para el texto del consentimiento, que se redacta con el nombre del estudio. */
async function nombreEstudio(studioId: string): Promise<string> {
  const admin = getSupabaseAdmin();
  if (!admin) return 'tu estudio';
  const { data } = await admin.from('studios').select('nombre').eq('id', studioId).maybeSingle();
  return (data?.nombre as string | undefined) ?? 'tu estudio';
}

export async function GET(req: NextRequest) {
  // También el GET: dispara tres consultas, dos de ellas sobre la mitad
  // clínica. Más holgado que el POST porque la pantalla lo llama al montar y
  // la tarjeta de Inicio otra vez.
  const limited = await enforceRateLimit(req, 'public-valoracion-leer', { max: 60, windowSeconds: 60 });
  if (limited) return limited;

  const studioId = req.nextUrl.searchParams.get('studioId') ?? '';
  if (!studioId) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  const socioId = await socia(req, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  try {
    const [activa, conSalud, nacimiento] = await Promise.all([
      estaActiva(studioId), tieneConsentimientoSalud(socioId), leerFechaNacimiento(studioId, socioId),
    ]);
    // Se responde con `activa: false` en vez de un 404: la pantalla necesita
    // saber que existe pero está apagada, para no ofrecer una entrada muerta.
    if (!activa) return NextResponse.json({ activa: false, conSalud: false, historial: null });

    // La socia SIEMPRE puede leer su propia mitad de salud: es suya. El gate de
    // rol de la RLS es para el personal, no para ella.
    const historial = await leerHistorialValoracion(studioId, socioId, true);
    // Qué puede hacer en la puerta de salud según su edad, para que la app
    // enseñe la pantalla correcta ANTES de que pulse: consentir, pedirle la
    // fecha, o explicarle que lo gestiona el estudio con su tutor legal.
    const consentimientoSalud = conSalud ? 'PUEDE' : consentimientoSaludPorEdad(nacimiento, new Date());
    return NextResponse.json({ activa: true, conSalud, consentimientoSalud, historial });
  } catch (e) {
    return errorInterno('valoracion:leer', e, 'No hemos podido cargar tu valoración.');
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-valoracion', { max: 40, windowSeconds: 60 });
  if (limited) return limited;

  const body = (await req.json().catch(() => null)) as {
    studioId?: string;
    accion?: 'guardar' | 'completar' | 'consentir-salud';
    valoracion?: Partial<Valoracion>;
    /** Solo con `consentir-salud`, si todavía no consta. */
    fechaNacimiento?: unknown;
  } | null;

  const studioId = body?.studioId ?? '';
  if (!studioId || !body?.accion) return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });

  const socioId = await socia(req, studioId);
  if (!socioId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!(await estaActiva(studioId))) {
    return NextResponse.json({ error: 'Este estudio no tiene la valoración activada' }, { status: 403 });
  }
  // Opt-in del estudio (lib/politica-datos.ts): sin guardar ni consentir datos de salud. La lectura del historial sigue abierta (GET).
  if ((await leerPoliticaEstudio(studioId)).saludDesactivada) return NextResponse.json({ error: MENSAJE_SALUD_DESACTIVADA, codigo: 'SALUD_DESACTIVADA' }, { status: 403 });

  try {
    if (body.accion === 'consentir-salud') {
      // ⚠️ MENORES (decisión B de la auditoría RGPD). Con menos de 14 años la
      // alumna NO registra su propio consentimiento de salud: lo recoge el
      // estudio en mostrador con la firma de su padre, madre o tutor legal.
      //
      // Sin fecha de nacimiento no se da por adulta: criterio conservador, se le
      // pide la fecha en la misma pantalla y se decide con ella. La RPC repite
      // la comprobación (migr 20260914015114).
      const hoy = new Date();
      let porEdad = consentimientoSaludPorEdad(await leerFechaNacimiento(studioId, socioId), hoy);
      if (porEdad === 'FALTA_FECHA' && typeof body.fechaNacimiento === 'string' && body.fechaNacimiento.trim()) {
        const fecha = normalizarFechaNacimiento(body.fechaNacimiento, hoy);
        if (!fecha) {
          return NextResponse.json({ error: 'Esa fecha de nacimiento no parece correcta.', codigo: 'FECHA_NO_VALIDA' }, { status: 400 });
        }
        const g = await guardarFechaNacimiento(studioId, socioId, fecha);
        if ('error' in g) return NextResponse.json({ error: g.error }, { status: 500 });
        porEdad = consentimientoSaludPorEdad(fecha, hoy);
      }
      const bloqueo = bloqueoConsentimientoPortal(porEdad);
      if (bloqueo) return NextResponse.json({ error: bloqueo.error, codigo: bloqueo.codigo }, { status: bloqueo.status });

      // ⚠️ El texto lo DERIVA el servidor, y antes llegaba en el cuerpo.
      //
      // Es la prueba legal de qué aceptó exactamente, y este repo decide la
      // vigencia de un consentimiento comparando el texto guardado con el
      // vigente (mismo mecanismo que `AceptacionContrato.versionTexto`). Con el
      // texto bajo control del navegador, esa comparación no probaba nada: la
      // traza legal del único canal de art. 9 abierto al público se
      // autocertificaba. Mismo criterio que `textoLegalCompleto(studioConfig)`
      // en las penalizaciones — se deriva en servidor y el campo del cliente,
      // si viene, se ignora.
      const nombre = await nombreEstudio(studioId);
      // Quién lo dio, para la prueba (`consentimientos_salud_eventos`): la
      // cuenta de Auth de la propia alumna, del token, no del cuerpo.
      const usuario = await verificarUsuarioSupabase(req);
      const r = await registrarConsentimientoSaludSocia(
        studioId, socioId, textoConsentimientoSalud(nombre), usuario?.userId ?? null,
      );
      if ('error' in r) return NextResponse.json({ error: r.error, codigo: r.codigo }, { status: r.status });
      return NextResponse.json({ ok: true, conSalud: true });
    }

    // ⚠️ El consentimiento se relee de la base AQUÍ, en cada escritura. No se
    // hereda de la petición anterior ni se acepta del cuerpo: entre que la
    // pantalla lo pidió y esto se ejecuta, pudo revocarse desde el panel.
    const conSalud = await tieneConsentimientoSalud(socioId);

    const r = await guardarValoracionInicial({
      studioId, socioId,
      // Lo que llegue se mezcla sobre la forma vacía y luego `normalizar` tira
      // lo que no está en el catálogo. Un cuerpo con campos de más no rompe;
      // un cuerpo con valores inventados no se guarda.
      valoracion: { ...VALORACION_VACIA, ...(body.valoracion ?? {}) } as Valoracion,
      completar: body.accion === 'completar',
      conSalud,
    });
    if ('error' in r) {
      return NextResponse.json({ error: r.error, falta: r.falta }, { status: r.falta ? 400 : 500 });
    }
    return NextResponse.json(r);
  } catch (e) {
    return errorInterno('valoracion:guardar', e, 'No hemos podido guardar tu valoración.');
  }
}
