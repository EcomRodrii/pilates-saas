import { NextRequest, NextResponse } from 'next/server';
import { conservacionPermite } from '@/lib/socios/conservacion-acceso';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { validarIBAN } from '@/lib/sepa-19-14';
import { cifrarIban, clavesIbanDelEntorno, descifrarIban, ibanLimpio, ultimos4 } from '@/lib/billing/iban-cifrado';
import { registrarAccesoBancarioSinBloquear } from '@/lib/billing/acceso-bancario';
import { uid } from '@/lib/utils';

// Mandatos SEPA (cuaderno 19.14): el IBAN entra por aquí y se guarda CIFRADO
// (lib/billing/iban-cifrado.ts). Desde el 2-oct-2026 el navegador ya no escribe
// en `mandatos_sepa` (migr 20261003102724): sin clave en el servidor no hay
// forma de guardar un IBAN en claro.
//
// Mismo permiso que la RLS que había: `puedeMoverDinero` (propietaria y recepción).

const COLUMNAS = 'id, studio_id, socio_id, iban_ultimos4, ref_mandato, fecha_firma, estado, creada_en, evidencia_tipo, evidencia_referencia, registrado_en, datos_version, evidencia_datos_version';

async function guardia(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'mandatos-sepa', { max: 30, windowSeconds: 60 });
  if (limited) return { error: limited };
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (!puedeMoverDinero(sesion.rol)) {
    return { error: NextResponse.json({ error: 'No tienes permiso para gestionar domiciliaciones' }, { status: 403 }) };
  }
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

/** Pone (o cambia) el mandato vigente de una clienta. Uno vigente por clienta. */
export async function POST(req: NextRequest) {
  const g = await guardia(req);
  if ('error' in g) return g.error;
  const { sesion, admin } = g;
  const body = await req.json().catch(() => null) as { socioId?: unknown; iban?: unknown; refMandato?: unknown; fechaFirma?: unknown; evidenciaTipo?: unknown; evidenciaReferencia?: unknown } | null;
  const socioId = typeof body?.socioId === 'string' ? body.socioId : '';
  const iban = typeof body?.iban === 'string' ? body.iban : '';
  const refMandato = typeof body?.refMandato === 'string' ? body.refMandato.trim() : '';
  const fechaFirma = typeof body?.fechaFirma === 'string' ? body.fechaFirma.slice(0, 10) : '';
  if (!socioId) return NextResponse.json({ error: 'Falta el cliente' }, { status: 400 });
  // Constancia del documento firmado (lo conserva el estudio; Tentare no guarda el archivo).
  const evidenciaTipo = body?.evidenciaTipo === 'PAPEL_FIRMADO_ARCHIVADO' || body?.evidenciaTipo === 'ELECTRONICO_CONSERVADO' ? body.evidenciaTipo : null;
  const evidenciaReferencia = typeof body?.evidenciaReferencia === 'string' ? body.evidenciaReferencia.trim() : '';
  // Opcional (no rompe el flujo actual): si se aporta, tiene que estar completa. Hacerla obligatoria es decisión pendiente.
  if ((evidenciaTipo || evidenciaReferencia) && (!evidenciaTipo || evidenciaReferencia.length < 3 || evidenciaReferencia.length > 300)) {
    return NextResponse.json({ error: 'Indica cómo conservas el mandato firmado y dónde (mínimo 3 caracteres).' }, { status: 400 });
  }
  // Sin IBAN solo se puede EDITAR un mandato que ya existe: se conserva el cifrado.
  const conservaIban = iban.trim() === '';
  if (!conservaIban && !validarIBAN(iban)) return NextResponse.json({ error: 'IBAN no válido.' }, { status: 400 });
  // El cuaderno 19.14 admite 35 caracteres de referencia.
  if (!refMandato || refMandato.length > 35) return NextResponse.json({ error: 'La referencia del mandato tiene que tener entre 1 y 35 caracteres.' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaFirma)) return NextResponse.json({ error: 'Falta la fecha de firma.' }, { status: 400 });

  // Solo si se aporta: omitirla NUNCA borra la que ya consta (ni al editar con el IBAN sin cambiar ni al cambiarlo).
  const evidenciaAGuardar = evidenciaTipo && evidenciaReferencia
    ? { evidencia_tipo: evidenciaTipo, evidencia_referencia: evidenciaReferencia, registrado_por: sesion.userId, registrado_en: new Date().toISOString() }
    : {};

  try {
    const [{ data: socia, error: eSocia }, { data: vigente, error: eVigente }] = await Promise.all([
      admin.from('socios').select('id').eq('id', socioId).eq('studio_id', sesion.studioId).is('borrado_en', null).maybeSingle(),
      admin.from('mandatos_sepa').select('id, iban').eq('studio_id', sesion.studioId).eq('socio_id', socioId).eq('estado', 'VIGENTE').maybeSingle(),
    ]);
    if (eSocia || eVigente) throw eSocia ?? eVigente;
    if (!socia) return NextResponse.json({ error: 'No encontramos a este cliente en tu estudio.' }, { status: 404 });

    // ¿El IBAN que llega es el mismo que ya hay? Entonces NO se reescribe (el cifrado cambia en cada escritura y
    // contaría como cambio de datos): editar sin cambiar los datos, o solo añadir evidencia, no invalida nada.
    const claves = clavesIbanDelEntorno();
    const mismoIban = !conservaIban && !!vigente
      && descifrarIban(vigente.iban as string, sesion.studioId, vigente.id as string, claves) === ibanLimpio(iban);

    // Qué datos cambian lo decide la BD (trigger mandatos_sepa_ligar_evidencia): si cambia IBAN, referencia o
    // fecha, la evidencia anterior queda obsoleta salvo que venga evidencia nueva en esta misma petición.
    if (conservaIban || mismoIban) {
      if (!vigente) return NextResponse.json({ error: 'IBAN no válido.' }, { status: 400 });
      const { data, error } = await admin.from('mandatos_sepa').update({ ref_mandato: refMandato, fecha_firma: fechaFirma, ...evidenciaAGuardar })
        .eq('id', vigente.id as string).eq('studio_id', sesion.studioId).select(COLUMNAS).single();
      if (error || !data) throw error ?? new Error('sin fila');
      await registrarAccesoBancarioSinBloquear(admin, { studioId: sesion.studioId, userId: sesion.userId, rol: sesion.rol, operacion: 'ESCRITURA', objeto: 'MANDATO_SEPA', objetoId: (data as { id: string }).id, cantidad: 1, finalidad: 'editar la referencia, la fecha o la evidencia de un mandato SEPA', origen: 'api/cobros/mandatos-sepa' });
      return NextResponse.json({ mandato: data });
    }

    // IBAN nuevo: se reutiliza el id del vigente (el índice de «uno vigente por clienta» no salta). Es una
    // MODIFICACIÓN del mandato: la evidencia anterior no se hereda; se acredita ahora o queda pendiente.
    const id = (vigente?.id as string | undefined) ?? `mnd-${uid()}`;
    const cifrado = cifrarIban(iban, sesion.studioId, id, claves);
    if (!cifrado) {
      return NextResponse.json({ error: 'Las domiciliaciones aún no están disponibles: falta configurar el cifrado de los IBAN.' }, { status: 503 });
    }
    const datos = { iban: cifrado, iban_ultimos4: ultimos4(iban), ref_mandato: refMandato, fecha_firma: fechaFirma, estado: 'VIGENTE', ...evidenciaAGuardar };
    const { data, error } = vigente
      ? await admin.from('mandatos_sepa').update(datos).eq('id', id).eq('studio_id', sesion.studioId).select(COLUMNAS).single()
      : await admin.from('mandatos_sepa').insert({ id, studio_id: sesion.studioId, socio_id: socioId, ...datos }).select(COLUMNAS).single();
    if (error || !data) throw error ?? new Error('sin fila');
    await registrarAccesoBancarioSinBloquear(admin, { studioId: sesion.studioId, userId: sesion.userId, rol: sesion.rol, operacion: 'ESCRITURA', objeto: 'MANDATO_SEPA', objetoId: (data as { id: string }).id, cantidad: 1, finalidad: 'guardar el IBAN y los datos de un mandato SEPA', origen: 'api/cobros/mandatos-sepa' });
    return NextResponse.json({ mandato: data });
  } catch (e) {
    return errorInterno('cobros/mandatos-sepa:POST', e, 'No se ha podido guardar el mandato.');
  }
}

/** Cancela un mandato. */
export async function PATCH(req: NextRequest) {
  const g = await guardia(req);
  if ('error' in g) return g.error;
  const body = await req.json().catch(() => null) as { id?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Falta el mandato' }, { status: 400 });
  // Un mandato bloqueado no se toca desde la gestión ordinaria.
  if (!await conservacionPermite(g.admin, g.sesion.studioId, 'mandatos_sepa', id, g.sesion.rol)) {
    return NextResponse.json({ error: 'No encontramos ese mandato en tu estudio.' }, { status: 404 });
  }
  const { data, error } = await g.admin.from('mandatos_sepa').update({ estado: 'CANCELADO' })
    .eq('id', id).eq('studio_id', g.sesion.studioId).select('id');
  if (error) return errorInterno('cobros/mandatos-sepa:PATCH', error, 'No se ha podido cancelar el mandato.');
  if (!data?.length) return NextResponse.json({ error: 'No encontramos ese mandato en tu estudio.' }, { status: 404 });
  await registrarAccesoBancarioSinBloquear(g.admin, { studioId: g.sesion.studioId, userId: g.sesion.userId, rol: g.sesion.rol, operacion: 'ESCRITURA', objeto: 'MANDATO_SEPA', objetoId: id, cantidad: 1, finalidad: 'cancelar un mandato SEPA', origen: 'api/cobros/mandatos-sepa' });
  return NextResponse.json({ ok: true });
}
