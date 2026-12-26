import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { AMIGAS_APAGADAS, amigasActivas, nombreUsuarioDe, sesionDeAlumna } from '@/lib/social/amigas-servidor';
import { firmarEnlaceAmiga, leerEnlaceAmiga } from '@/lib/social/amigas-enlace';
import { LATIDO_MS, conexionDe } from '@/lib/student/amigas-reglas';
import { ESTADOS_CLASE_COMPARTIDA, esIdSociaValido, nombreOtraParte } from '@/lib/social-companeras-reglas';
import { emitirAmigaAvisa, emitirAmigaResponde, emitirAmigaSolicitud } from '@/lib/notifications/emit';
import { decoracionDe } from '@/lib/social/decoracion-servidor';
import { leerInvitaciones } from '@/lib/social/invitaciones-clase-servidor';
import { uid } from '@/lib/utils';
import { escaparLike } from '@/lib/escapar-like';
import { normalizarBusqueda } from '@/lib/social/nombre-usuario.ts';

// «Amigas» de la app de la alumna: lo que ve en esa pantalla y lo que puede
// hacer en ella. Pedir y aceptar siguen en `social/companeras`.

type Fila = { id: string; solicitante_id: string; destinataria_id: string; estado: string };
type Persona = {
  id: string; nombre: string | null; apellidos: string | null; visible_en_clase: boolean | null;
  amigas_ven_mis_clases: boolean | null; app_vista_en: string | null; app_conexion_oculta: boolean | null;
};

const CLASES_POR_AMIGA = 3;

async function misFilas(admin: SupabaseClient, studioId: string, socioId: string) {
  return admin.from('socio_companeras').select('id, solicitante_id, destinataria_id, estado')
    .eq('studio_id', studioId)
    .or(`solicitante_id.eq.${socioId},destinataria_id.eq.${socioId}`);
}

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-social-amigas-get', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  const studioId = new URL(req.url).searchParams.get('studioId');
  if (!studioId) return errorPeticion('Falta el estudio.');
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, socioId, userId } = sesion;

  if (!(await amigasActivas(admin, studioId, socioId))) return NextResponse.json({ activo: false });

  const fallo = (e: unknown) => errorInterno('public/social/amigas:GET', e, 'No se han podido cargar tus amigas.');
  const { data: filasData, error: eFilas } = await misFilas(admin, studioId, socioId);
  if (eFilas) return fallo(eFilas);
  const filas = ((filasData ?? []) as Fila[]).filter((f) => f.estado !== 'bloqueada');
  const otra = (f: Fila) => (f.solicitante_id === socioId ? f.destinataria_id : f.solicitante_id);
  const ids = filas.map(otra);

  const personas = await admin.from('socios')
    .select('id, nombre, apellidos, visible_en_clase, amigas_ven_mis_clases, app_vista_en, app_conexion_oculta')
    .eq('studio_id', studioId).is('borrado_en', null).is('amigas_suspendidas_en', null).not('auth_user_id', 'is', null).in('id', [...ids, socioId]);
  if (personas.error) return fallo(personas.error);

  const porId = new Map(((personas.data ?? []) as Persona[]).map((p) => [p.id, p]));
  const aceptadas = filas.filter((f) => f.estado === 'aceptada' && porId.has(otra(f)));

  // Próximas clases SOLO de las amigas que lo han encendido.
  const conClases = aceptadas.map(otra).filter((id) => porId.get(id)?.amigas_ven_mis_clases === true);
  const { data: propias, error: ePropias } = await admin.from('reservas')
    .select('sesion_id, sesiones!inner(inicio, cancelada, tipos_clase(nombre))')
    .eq('studio_id', studioId).eq('socio_id', socioId).in('estado', ESTADOS_CLASE_COMPARTIDA)
    .gte('sesiones.inicio', new Date().toISOString()).eq('sesiones.cancelada', false).eq('sesiones.studio_id', studioId)
    .order('sesiones(inicio)', { ascending: true }).limit(10);
  if (ePropias) return fallo(ePropias);
  type Propia = { sesion_id: string; sesiones: { inicio: string; tipos_clase: { nombre: string } | null } };
  const misClases = ((propias ?? []) as unknown as Propia[]).map((r) => ({
    sesionId: r.sesion_id, inicio: r.sesiones.inicio, clase: r.sesiones.tipos_clase?.nombre ?? 'Clase',
  }));
  const misSesiones = new Set(misClases.map((c) => c.sesionId));
  const proximas = new Map<string, { sesionId: string; inicio: string; clase: string; vaisJuntas: boolean }[]>();
  if (conClases.length > 0) {
    const { data, error } = await admin.from('reservas')
      .select('socio_id, sesion_id, sesiones!inner(inicio, cancelada, tipos_clase(nombre))')
      .eq('studio_id', studioId).in('estado', ESTADOS_CLASE_COMPARTIDA).in('socio_id', conClases)
      .gte('sesiones.inicio', new Date().toISOString())
      .eq('sesiones.cancelada', false).eq('sesiones.studio_id', studioId)
      .order('sesiones(inicio)', { ascending: true }).limit(200);
    if (error) return fallo(error);
    type R = { socio_id: string; sesion_id: string; sesiones: { inicio: string; tipos_clase: { nombre: string } | null } };
    for (const r of ((data ?? []) as unknown as R[]).sort((a, b) => a.sesiones.inicio.localeCompare(b.sesiones.inicio))) {
      const lista = proximas.get(r.socio_id) ?? [];
      if (lista.length < CLASES_POR_AMIGA) lista.push({ sesionId: r.sesion_id, inicio: r.sesiones.inicio, clase: r.sesiones.tipos_clase?.nombre ?? 'Clase', vaisJuntas: misSesiones.has(r.sesion_id) });
      proximas.set(r.socio_id, lista);
    }
  }

  const adornos = await decoracionDe(admin, studioId, aceptadas.map(otra));
  const ahora = new Date();
  const nombre = (f: Fila) => {
    const p = porId.get(otra(f));
    return nombreOtraParte({
      estado: f.estado,
      otraEsSolicitante: f.solicitante_id !== socioId,
      otra: p ? { nombre: p.nombre, apellidos: p.apellidos, visibleEnClase: p.visible_en_clase === true } : null,
    });
  };

  return NextResponse.json({
    activo: true,
    yo: {
      verMisClases: porId.get(socioId)?.amigas_ven_mis_clases === true,
      salirEnQuienVa: porId.get(socioId)?.visible_en_clase === true,
      mostrarConexion: porId.get(socioId)?.app_conexion_oculta !== true,
    },
    misClases,
    invitaciones: await leerInvitaciones(admin, studioId, socioId, new Map(aceptadas.map((f) => [otra(f), nombre(f)]))),
    codigo: firmarEnlaceAmiga(studioId, socioId),
    miNombreUsuario: await nombreUsuarioDe(admin, userId),
    solicitudes: filas.filter((f) => f.estado === 'pendiente' && f.destinataria_id === socioId && porId.has(otra(f)))
      .map((f) => ({ id: f.id, nombre: nombre(f) })),
    enviadas: filas.filter((f) => f.estado === 'pendiente' && f.solicitante_id === socioId && porId.has(otra(f)))
      .map((f) => ({ id: f.id, nombre: nombre(f) })),
    amigas: aceptadas.map((f) => {
      const id = otra(f);
      const p = porId.get(id);
      return {
        id: f.id,
        socioId: id,
        nombre: nombre(f),
        adorno: adornos.get(id) ?? null,
        conexion: conexionDe(p ? { vistoEn: p.app_vista_en, oculta: p.app_conexion_oculta === true } : null, ahora),
        clases: porId.get(id)?.amigas_ven_mis_clases === true ? (proximas.get(id) ?? []) : null,
      };
    }),
  });
}

type Cuerpo = {
  studioId?: string; accion?: string; id?: string; codigo?: string; amigaSocioId?: string; sesionId?: string; nombreUsuario?: string;
  verMisClases?: boolean; salirEnQuienVa?: boolean; mostrarConexion?: boolean;
};

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-social-amigas', { max: 40, windowSeconds: 60 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Cuerpo | null;
  if (!body?.studioId || !body.accion) return errorPeticion('Faltan datos.');
  const studioId = body.studioId;
  const sesion = await sesionDeAlumna(req, studioId);
  if (sesion.fallo) return sesion.fallo;
  const { admin, socioId } = sesion;
  const fallo = (e: unknown) => errorInterno('public/social/amigas:POST', e, 'No se ha podido guardar.');

  // Ocultarse y quitar a alguien valen aunque el estudio lo haya apagado.
  if (body.accion === 'ajustes') {
    const socio: Record<string, boolean | null> = {};
    if (typeof body.verMisClases === 'boolean') socio.amigas_ven_mis_clases = body.verMisClases;
    if (typeof body.salirEnQuienVa === 'boolean') socio.visible_en_clase = body.salirEnQuienVa;
    if (typeof body.mostrarConexion === 'boolean') {
      socio.app_conexion_oculta = !body.mostrarConexion;
      // Al ocultarla se borra también lo apuntado.
      if (!body.mostrarConexion) socio.app_vista_en = null;
    }
    if (Object.keys(socio).length === 0) return errorPeticion('Faltan datos.');
    const { error } = await admin.from('socios').update(socio).eq('id', socioId).eq('studio_id', studioId);
    if (error) return fallo(error);
    return NextResponse.json({ ok: true });
  }

  if (body.accion === 'quitar') {
    // Rechazar, retirar una solicitud o quitar a una amiga: es borrar la fila en
    // la que YO soy parte. Un bloqueo nunca se borra por aquí.
    if (!body.id) return errorPeticion('Faltan datos.');
    const { data: borradas, error } = await admin.from('socio_companeras').delete()
      .eq('id', body.id).eq('studio_id', studioId).neq('estado', 'bloqueada')
      .or(`solicitante_id.eq.${socioId},destinataria_id.eq.${socioId}`)
      .select('solicitante_id, destinataria_id');
    if (error) return fallo(error);
    for (const f of (borradas ?? []) as { solicitante_id: string; destinataria_id: string }[]) {
      const { error: eInv } = await admin.from('invitaciones_clase').delete().eq('studio_id', studioId)
        .or(`and(de_socio_id.eq.${f.solicitante_id},para_socio_id.eq.${f.destinataria_id}),and(de_socio_id.eq.${f.destinataria_id},para_socio_id.eq.${f.solicitante_id})`);
      if (eInv) return fallo(eInv);
    }
    return NextResponse.json({ ok: true });
  }

  if (!(await amigasActivas(admin, studioId, socioId))) return errorPeticion(AMIGAS_APAGADAS, 403);

  if (body.accion === 'no_puedo') {
    if (!body.id) return errorPeticion('Faltan datos.');
    // Solo la invitada, y una vez.
    const { data, error } = await admin.from('invitaciones_clase').update({ declinada_en: new Date().toISOString() })
      .eq('id', body.id).eq('studio_id', studioId).eq('para_socio_id', socioId).is('declinada_en', null)
      .select('de_socio_id, sesion_id');
    if (error) return fallo(error);
    const inv = (data as { de_socio_id: string; sesion_id: string }[] | null)?.[0];
    if (inv) {
      const { data: filas } = await misFilas(admin, studioId, socioId);
      const amiga = ((filas ?? []) as Fila[]).some((f) => f.estado === 'aceptada' && (f.solicitante_id === inv.de_socio_id || f.destinataria_id === inv.de_socio_id));
      if (amiga) await emitirAmigaResponde(admin, { studioId, deSocioId: socioId, paraSocioId: inv.de_socio_id, sesionId: inv.sesion_id, seApunta: false });
    }
    return NextResponse.json({ ok: true });
  }

  if (body.accion === 'latido') {
    // Con la conexión oculta no se apunta nada, y como mucho una escritura cada pocos minutos.
    const hace = new Date(Date.now() - LATIDO_MS + 30_000).toISOString();
    const { error } = await admin.from('socios').update({ app_vista_en: new Date().toISOString() })
      .eq('id', socioId).eq('studio_id', studioId).eq('app_conexion_oculta', false)
      .or(`app_vista_en.is.null,app_vista_en.lt.${hace}`);
    if (error) return fallo(error);
    return NextResponse.json({ ok: true });
  }

  // Pedir amistad a otra socia de ESTE estudio (por su enlace o por su nombre de usuario).
  const pedirA = async (otraId: string, noHay: string) => {
    if (otraId === socioId) return errorPeticion('Ese eres tú.');
    const { data: destinataria, error } = await admin.from('socios').select('id').eq('id', otraId).eq('studio_id', studioId)
      .is('borrado_en', null).is('amigas_suspendidas_en', null).not('auth_user_id', 'is', null).maybeSingle();
    if (error) return fallo(error);
    if (!destinataria) return errorPeticion(noHay);
    const { data: filas, error: eFilas } = await misFilas(admin, studioId, socioId);
    if (eFilas) return fallo(eFilas);
    const previa = ((filas ?? []) as Fila[]).find((f) => f.solicitante_id === otraId || f.destinataria_id === otraId);
    // Una sola respuesta para «no existe» y «hay un bloqueo»: no se puede usar para saber quién te bloqueó.
    if (previa?.estado === 'bloqueada') return errorPeticion(noHay, 404);
    if (previa) return NextResponse.json({ ok: true, estado: previa.estado });
    const id = `comp-${uid()}`;
    const { error: eAlta } = await admin.from('socio_companeras')
      .insert({ id, studio_id: studioId, solicitante_id: socioId, destinataria_id: otraId, estado: 'pendiente' });
    if (eAlta) return fallo(eAlta);
    await emitirAmigaSolicitud(admin, { studioId, deSocioId: socioId, paraSocioId: otraId, solicitudId: id });
    return NextResponse.json({ ok: true, estado: 'pendiente' });
  };

  if (body.accion === 'enlace') {
    const otraId = body.codigo ? leerEnlaceAmiga(body.codigo, studioId) : null;
    if (!otraId || !esIdSociaValido(otraId)) return errorPeticion('Este enlace ya no vale. Pide que te lo vuelvan a enviar.');
    return pedirA(otraId, 'Este enlace ya no vale. Pide que te lo vuelvan a enviar.');
  }

  if (body.accion === 'usuario') {
    const noHay = 'No encontramos a nadie con ese nombre de usuario en tu estudio.';
    const nombre = normalizarBusqueda(body.nombreUsuario ?? '');
    if (!nombre) return errorPeticion('Escribe un nombre de usuario completo, por ejemplo LunaVeloz482.');
    const { data: cuenta, error: eC } = await admin.from('nombres_usuario').select('auth_user_id').ilike('nombre', escaparLike(nombre)).maybeSingle();
    if (eC) return fallo(eC);
    if (!cuenta) return errorPeticion(noHay, 404);
    const { data: socia, error: eS } = await admin.from('socios').select('id').eq('studio_id', studioId)
      .eq('auth_user_id', (cuenta as { auth_user_id: string }).auth_user_id).is('borrado_en', null).limit(1).maybeSingle();
    if (eS) return fallo(eS);
    if (!socia) return errorPeticion(noHay, 404);
    return pedirA((socia as { id: string }).id, noHay);
  }

  if (body.accion === 'avisar') {
    const { amigaSocioId, sesionId } = body;
    if (!amigaSocioId || !sesionId || !esIdSociaValido(amigaSocioId)) return errorPeticion('Faltan datos.');
    const { data: filas, error } = await misFilas(admin, studioId, socioId);
    if (error) return fallo(error);
    const amiga = ((filas ?? []) as Fila[]).some((f) => f.estado === 'aceptada' && (f.solicitante_id === amigaSocioId || f.destinataria_id === amigaSocioId));
    if (!amiga) return errorPeticion('Solo puedes avisar a tus amigas.', 403);
    const { data: clase, error: eClase } = await admin.from('sesiones').select('id, inicio, cancelada').eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
    if (eClase) return fallo(eClase);
    const c = clase as { inicio: string; cancelada: boolean | null } | null;
    if (!c || c.cancelada || new Date(c.inicio).getTime() < Date.now()) return errorPeticion('Esa clase ya no está disponible.', 404);
    const { data: reserva, error: eReserva } = await admin.from('reservas').select('id')
      .eq('studio_id', studioId).eq('socio_id', socioId).eq('sesion_id', sesionId).in('estado', ESTADOS_CLASE_COMPARTIDA).limit(1).maybeSingle();
    if (eReserva) return fallo(eReserva);
    if (!reserva) return errorPeticion('Reserva primero esta clase para invitar a una amiga.', 409);
    if (!(await amigasActivas(admin, studioId, amigaSocioId))) return errorPeticion('No se puede enviar esta invitación.', 403);
    // Se apunta antes de avisar, para que al abrir el aviso ya esté. Repetir no duplica.
    const { error: eInv } = await admin.from('invitaciones_clase').upsert(
      { id: `inv-${uid()}`, studio_id: studioId, sesion_id: sesionId, de_socio_id: socioId, para_socio_id: amigaSocioId },
      { onConflict: 'sesion_id,de_socio_id,para_socio_id', ignoreDuplicates: true });
    if (eInv) console.error('[amigas] invitación sin apuntar:', eInv.message);
    const enviado = await emitirAmigaAvisa(admin, { studioId, deSocioId: socioId, paraSocioId: amigaSocioId, sesionId });
    if (!enviado) return errorPeticion('No se ha podido enviar la invitación. Inténtalo de nuevo.', 503);
    return NextResponse.json({ ok: true });
  }

  return errorPeticion('Acción desconocida.');
}
