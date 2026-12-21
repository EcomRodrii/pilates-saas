import { NextRequest, NextResponse } from 'next/server';
import { evidenciaAutenticacionDeLaSesion, verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { evidenciaDePeticion } from '@/lib/db/aceptacion-contrato-admin';
import { confirmacionActiva, proveedorDeConfirmacion } from '@/lib/dpa/confirmacion';
import { confirmarAceptacion } from '@/lib/dpa/confirmacion-servidor';
import { DECLARACION_REPRESENTACION, esVersionVigente, firmanteValido, identidadEstudio } from '@/lib/dpa/reglas';

// Acuerdo de encargo estudio–Tentare. SOLO PROPIETARIO (con el segundo paso si lo tiene exigido: lo resuelve
// `verificarSesionStaff`). Sin versión publicada no hay nada que aceptar. Nada de esto se activa solo: no hay texto
// jurídico en el código; lo publica Tentare (service_role) tras la revisión de la asesoría de privacidad.
export const dynamic = 'force-dynamic';

async function propietaria(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (sesion.rol !== 'PROPIETARIO') return { error: NextResponse.json({ error: 'Solo el propietario puede aceptar el acuerdo' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

const COLS_VERSION = 'hash, version, texto, subencargados, publicada_en';
const COLS_ACEPTACION = 'id, version_hash, firmante_nombre, firmante_cargo, aceptada_en, declaracion_representacion, nivel_autenticacion, email_firmante, email_verificado';

async function versionVigente(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>) {
  return admin.from('dpa_versiones').select(COLS_VERSION).order('publicada_en', { ascending: false }).limit(1).maybeSingle();
}

export async function GET(req: NextRequest) {
  const g = await propietaria(req);
  if ('error' in g) return g.error;
  const v = await versionVigente(g.admin);
  if (v.error) return errorInterno('estudio/dpa:version', v.error, 'No se ha podido leer el acuerdo.');
  const a = await g.admin.from('dpa_aceptaciones').select(COLS_ACEPTACION).eq('studio_id', g.sesion.studioId)
    .order('aceptada_en', { ascending: false }).limit(1).maybeSingle();
  if (a.error) return errorInterno('estudio/dpa:aceptacion', a.error, 'No se ha podido leer la aceptación.');
  const e = await g.admin.from('studios').select('nombre, razon_social, nif, direccion').eq('id', g.sesion.studioId).maybeSingle();
  if (e.error) return errorInterno('estudio/dpa:estudio', e.error, 'No se han podido leer los datos del estudio.');
  const ident = identidadEstudio(e.data);
  const c = a.data ? await g.admin.from('dpa_confirmaciones').select('estado, enviada_en').eq('aceptacion_id', (a.data as { id: string }).id).maybeSingle() : null;
  return NextResponse.json({
    confirmacion: c?.data ?? null,
    // Para que la pantalla ofrezca «Reintentar confirmación» solo si el envío está habilitado.
    envioConfirmacionHabilitado: confirmacionActiva(process.env),
    // Sin versión publicada: `vigente` es null y la pantalla dice que está pendiente. No se enseña ningún texto.
    vigente: v.data ?? null,
    aceptacion: a.data ?? null,
    aceptadaLaVigente: !!v.data && !!a.data && a.data.version_hash === (v.data as { hash: string }).hash,
    datosDelEstudioFaltan: ident.ok ? [] : ident.faltan,
  });
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'estudio-dpa-aceptar', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const g = await propietaria(req);
  if ('error' in g) return g.error;
  const b = await req.json().catch(() => null) as { versionHash?: unknown; firmanteNombre?: unknown; firmanteCargo?: unknown; confirmaLectura?: unknown; declaraRepresentacion?: unknown } | null;
  if (b?.confirmaLectura !== true) return NextResponse.json({ error: 'Confirma que has leído el acuerdo.', codigo: 'FALTA_CONFIRMAR_LECTURA' }, { status: 400 });
  if (b.declaraRepresentacion !== true) return NextResponse.json({ error: 'Marca la declaración de representación.', codigo: 'FALTA_DECLARACION_REPRESENTACION' }, { status: 400 });
  const f = firmanteValido(b.firmanteNombre, b.firmanteCargo);
  if (!f.ok) return NextResponse.json({ error: f.error }, { status: 400 });
  if (typeof b.versionHash !== 'string') return NextResponse.json({ error: 'Falta la versión.' }, { status: 400 });

  const v = await versionVigente(g.admin);
  if (v.error) return errorInterno('estudio/dpa:version', v.error, 'No se ha podido leer el acuerdo.');
  if (!v.data) return NextResponse.json({ error: 'Todavía no hay un acuerdo publicado para aceptar.', codigo: 'SIN_VERSION_PUBLICADA' }, { status: 409 });
  if (!esVersionVigente(b.versionHash, v.data as { hash: string })) {
    return NextResponse.json({ error: 'El acuerdo ha cambiado: vuelve a abrirlo y léelo.', codigo: 'VERSION_NO_VIGENTE' }, { status: 409 });
  }
  const e = await g.admin.from('studios').select('nombre, razon_social, nif, direccion').eq('id', g.sesion.studioId).maybeSingle();
  if (e.error) return errorInterno('estudio/dpa:estudio', e.error, 'No se han podido leer los datos del estudio.');
  const ident = identidadEstudio(e.data);
  if (!ident.ok) {
    return NextResponse.json({ error: `Faltan datos legales del estudio: ${ident.faltan.join(', ')}. Complétalos antes de aceptar.`, codigo: 'FALTAN_DATOS_DEL_ESTUDIO', faltan: ident.faltan }, { status: 422 });
  }

  const ya = await g.admin.from('dpa_aceptaciones').select('id').eq('studio_id', g.sesion.studioId).eq('version_hash', b.versionHash).maybeSingle();
  if (ya.error) return errorInterno('estudio/dpa:ya', ya.error, 'No se ha podido comprobar la aceptación.');
  if (ya.data) return NextResponse.json({ error: 'Esta versión ya está aceptada.', codigo: 'YA_ACEPTADA', id: ya.data.id }, { status: 409 });

  const aut = await evidenciaAutenticacionDeLaSesion(req, g.sesion.userId);
  // Política de Tentare para aceptar el acuerdo: doble factor OBLIGATORIO (aal2), aunque la puerta global
  // no lo exija a esta cuenta. No se toca verificarSesionStaff; solo se comprueba aquí la evidencia ya leída.
  if (aut?.nivel !== 'aal2') {
    return NextResponse.json({ error: 'Para aceptar el acuerdo hace falta verificar tu identidad con doble factor.', codigo: 'SEGUNDO_FACTOR_REQUERIDO' }, { status: 403 });
  }
  const ev = evidenciaDePeticion(req);
  const id = `dpa-${globalThis.crypto.randomUUID()}`;
  const ins = await g.admin.from('dpa_aceptaciones').insert({
    id, studio_id: g.sesion.studioId, version_hash: b.versionHash, firmante_user_id: g.sesion.userId,
    firmante_nombre: f.nombre, firmante_cargo: f.cargo, estudio_identidad: ident.identidad,
    ip_huella: ev.ipHmac ?? null, user_agent: ev.userAgent ?? null,
    declaracion_representacion: DECLARACION_REPRESENTACION, nivel_autenticacion: aut?.nivel ?? null,
    email_firmante: aut?.email ?? null, email_verificado: aut ? aut.emailVerificado : null,
  });
  if (ins.error) return errorInterno('estudio/dpa:insert', ins.error, 'No se ha podido registrar la aceptación.');
  // Se CONFIRMA leyendo lo escrito: no se da por registrada una aceptación que no se ve en la base.
  const lee = await g.admin.from('dpa_aceptaciones').select(COLS_ACEPTACION).eq('id', id).maybeSingle();
  if (lee.error || !lee.data) return errorInterno('estudio/dpa:confirmar', lee.error ?? new Error('no se lee'), 'No hemos podido confirmar la aceptación. No la des por registrada.');
  // La aceptación ya es válida: la confirmación por correo es aparte, idempotente y apagada por defecto
  // (DPA_CONFIRMACION_CORREO=activa). Si falla, no deshace nada; queda PENDIENTE/FALLIDA y consta en `confirmacion`.
  const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
  const conf = await confirmarAceptacion(g.admin, {
    aceptacionId: id, activa: confirmacionActiva(process.env), proveedor: proveedorDeConfirmacion(process.env),
    urlPanel: `${base.replace(/\/$/, '')}/configuracion/proteccion-datos`,
  }).catch(() => null);
  return NextResponse.json({ aceptacion: lee.data, confirmacion: conf?.estado ?? 'PENDIENTE' }, { status: 201 });
}
