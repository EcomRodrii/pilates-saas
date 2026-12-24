import type { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { limitesDeBarrido } from '@/lib/valoraciones/momento';
import type { SocioMin } from '@/lib/valoraciones/destinatarias';
import { estudiosConAQuienPedir, estudiosQuePiden, type EstudioAjustes } from '@/lib/valoraciones/estudios-con-a-quien-pedir';

// Qué estudios tienen una clase que ya toca pedir valorar. La comparten la ruta
// que dispara pg_cron cada 10 min (`/api/cron/valoraciones`) y el barrido de
// Inngest cada 12 h, que queda de red de seguridad: lo que uno pida, el otro lo
// encuentra ya marcado (`sesiones.valoracion_pedida_en`, compare-and-set).
//
// ⚠️ Cada estudio que sale de aquí cuesta un run y sus steps de Inngest, cada 10 min
// mientras siga saliendo. Por eso solo entran los que tienen a quién pedir: algún canal
// encendido y una clase de entre 20 min y 48 h, sin pedir, con alguien que asistió.
// El predicado del cron de la base de datos (migración 20261122004106) es más amplio a
// propósito: como mucho llama a la ruta y esta no avisa a nadie.

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

export async function estudiosConValoracionesPendientes(admin: Admin, ahoraISO: string): Promise<{ id: string }[]> {
  const { desdeISO, hastaISO } = limitesDeBarrido(Date.parse(ahoraISO));
  // `suspendido_en`: un estudio suspendido no debe seguir pidiendo valoraciones a
  // sus socias en su nombre.
  const { data: estudios, error: errEstudios } = await fetchAllRows<EstudioAjustes>(
    '(global)', 'studios',
    (from, to) => admin.from('studios').select('id, pedir_valoracion_por_email, app_pide_valoracion')
      .is('suspendido_en', null).order('id').range(from, to),
  );
  if (errEstudios) throw new Error(errEstudios.message);
  const piden = estudiosQuePiden(estudios);
  if (piden.length === 0) return [];
  const idsPiden = new Set(piden.map(e => e.id));

  const { data: clases, error } = await fetchAllRows<{ id: string; studio_id: string }>(
    '(global)', 'sesiones',
    (from, to) => admin.from('sesiones').select('id, studio_id')
      .eq('cancelada', false)
      .not('instructor_id', 'is', null)
      .is('valoracion_pedida_en', null)
      .lt('fin', hastaISO)
      .gt('fin', desdeISO)
      // Orden estable: paginar sin ORDER BY puede saltarse filas pasadas las 1.000.
      .order('id')
      .range(from, to),
  );
  if (error) throw new Error(error.message);
  const candidatas = clases.filter(c => idsPiden.has(c.studio_id));

  // En trozos de 100: `.in()` con cientos de ids no cabe en la URL de PostgREST.
  type Asistencia = { id: string; sesion_id: string; socio_id: string; estado: string };
  const asistencias: Asistencia[] = [];
  for (let i = 0; i < candidatas.length; i += 100) {
    const ids = candidatas.slice(i, i + 100).map(c => c.id);
    const { data, error: errRes } = await fetchAllRows<Asistencia>(
      '(global)', 'reservas',
      (from, to) => admin.from('reservas').select('id, sesion_id, socio_id, estado')
        .eq('estado', 'ASISTIDA').not('socio_id', 'is', null).in('sesion_id', ids)
        .order('id').range(from, to),
    );
    if (errRes) throw new Error(errRes.message);
    asistencias.push(...data);
  }

  const idsSocios = Array.from(new Set(asistencias.map(a => a.socio_id)));
  const socios: SocioMin[] = [];
  for (let i = 0; i < idsSocios.length; i += 100) {
    // Solo lo que decide si se le puede pedir: ni nombre ni correo.
    const { data, error: errSocios } = await admin.from('socios').select('id, borrado_en')
      .in('id', idsSocios.slice(i, i + 100));
    if (errSocios) throw new Error(errSocios.message);
    for (const f of data ?? []) {
      socios.push({ id: f.id as string, borrado_en: f.borrado_en as string | null, nombre: '', apellidos: null, email: null });
    }
  }

  return estudiosConAQuienPedir(piden, candidatas, asistencias, socios);
}
