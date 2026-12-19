import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { PLANTILLAS_MAX, validarEntradaPlantilla } from '@/lib/plantillas-acuerdos';
import type { SupabaseClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

// Gestión de las plantillas de acuerdos del estudio (fase 2). SOLO la propietaria: son los documentos que
// firman sus clientes. El navegador no escribe `plantillas_acuerdos` (la RLS solo deja leer), así que esta es la
// única puerta. El hash y la versión guardada los fija la base de datos (triggers), no esta ruta. No se borra:
// «archivar» (activa=false) conserva las firmas ya hechas y su prueba.

const COLUMNAS = 'id, nombre, texto, hash, modo, obligatoria, tipos_clase_ids, activa, orden, creada_en, actualizada_en';
const SIN_MIGRACION = 'Los documentos adicionales todavía no están disponibles en tu estudio.';

function faltaLaTabla(err: { code?: string } | null): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

async function propietaria(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { res: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (sesion.rol !== 'PROPIETARIO') {
    return { res: NextResponse.json({ error: 'Solo la propietaria gestiona los documentos que firman tus clientes.' }, { status: 403 }) };
  }
  const admin = getSupabaseAdmin();
  if (!admin) return { res: NextResponse.json({ error: 'Servidor sin service-role configurada' }, { status: 503 }) };
  return { sesion, admin };
}

async function tiposDelEstudio(admin: SupabaseClient, studioId: string): Promise<Set<string>> {
  const { data, error } = await admin.from('tipos_clase').select('id').eq('studio_id', studioId);
  if (error) throw error;
  return new Set((data ?? []).map((t) => t.id as string));
}

export async function GET(req: NextRequest) {
  const p = await propietaria(req);
  if (p.res) return p.res;
  try {
    const { data, error } = await p.admin.from('plantillas_acuerdos').select(COLUMNAS)
      .eq('studio_id', p.sesion.studioId)
      .order('activa', { ascending: false }).order('orden').order('creada_en').order('id');
    if (error) {
      if (faltaLaTabla(error)) return NextResponse.json({ plantillas: [], sinMigracion: true });
      throw error;
    }
    return NextResponse.json({ plantillas: data ?? [], sinMigracion: false });
  } catch (err) {
    return errorInterno('plantillas-acuerdos:GET', err, 'No se han podido cargar los documentos.');
  }
}

export async function POST(req: NextRequest) {
  const p = await propietaria(req);
  if (p.res) return p.res;
  const cuerpo = await req.json().catch(() => null);
  try {
    const v = validarEntradaPlantilla(cuerpo, await tiposDelEstudio(p.admin, p.sesion.studioId));
    if (!v.ok) return errorPeticion(v.error);
    const { count, error: eCuenta } = await p.admin.from('plantillas_acuerdos')
      .select('id', { count: 'exact', head: true }).eq('studio_id', p.sesion.studioId);
    if (eCuenta) {
      if (faltaLaTabla(eCuenta)) return errorPeticion(SIN_MIGRACION, 503);
      throw eCuenta;
    }
    if ((count ?? 0) >= PLANTILLAS_MAX) return errorPeticion(`Has llegado al máximo de ${PLANTILLAS_MAX} documentos, contando los archivados. Edita uno existente o reactiva uno archivado en lugar de crear otro.`, 409);
    const { data, error } = await p.admin.from('plantillas_acuerdos').insert({
      studio_id: p.sesion.studioId,
      nombre: v.valor.nombre, texto: v.valor.texto, modo: v.valor.modo,
      obligatoria: v.valor.obligatoria, tipos_clase_ids: v.valor.tiposClaseIds,
      orden: count ?? 0,
    }).select(COLUMNAS).single();
    if (error) throw error;
    return NextResponse.json({ plantilla: data }, { status: 201 });
  } catch (err) {
    return errorInterno('plantillas-acuerdos:POST', err, 'No se ha podido guardar el documento.');
  }
}

export async function PATCH(req: NextRequest) {
  const p = await propietaria(req);
  if (p.res) return p.res;
  const cuerpo = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof cuerpo?.id === 'string' ? cuerpo.id : '';
  if (!id) return errorPeticion('Falta el documento.');
  try {
    // Archivar / reactivar: solo `activa`. El resto de campos se validan enteros como en la creación.
    const campos: Record<string, unknown> = {};
    if (typeof cuerpo?.activa === 'boolean' && Object.keys(cuerpo).every((k) => k === 'id' || k === 'activa')) {
      campos.activa = cuerpo.activa;
    } else {
      const v = validarEntradaPlantilla(cuerpo, await tiposDelEstudio(p.admin, p.sesion.studioId));
      if (!v.ok) return errorPeticion(v.error);
      Object.assign(campos, {
        nombre: v.valor.nombre, texto: v.valor.texto, modo: v.valor.modo,
        obligatoria: v.valor.obligatoria, tipos_clase_ids: v.valor.tiposClaseIds,
      });
    }
    const { data, error } = await p.admin.from('plantillas_acuerdos').update(campos)
      .eq('id', id).eq('studio_id', p.sesion.studioId).select(COLUMNAS).maybeSingle();
    if (error) {
      if (faltaLaTabla(error)) return errorPeticion(SIN_MIGRACION, 503);
      throw error;
    }
    if (!data) return errorPeticion('Documento no encontrado.', 404);
    return NextResponse.json({ plantilla: data });
  } catch (err) {
    return errorInterno('plantillas-acuerdos:PATCH', err, 'No se ha podido guardar el documento.');
  }
}
