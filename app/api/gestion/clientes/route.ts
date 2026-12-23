import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { leerPeticionClientes } from '@/lib/gestion/clientes-reglas';
import { carteraParaSesion } from '@/lib/db/supabase-data-admin';
import { coberturaDeClase } from '@/lib/reservar/cobertura';
import { lineaCoberturaMostrador } from '@/lib/calendario/cobertura-mostrador';
import { puedeApuntarEnClase } from '@/lib/reservas/reserva-mostrador';
import { hoyEnEstudio } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// Tentare Manager: buscar clientas y ver la ficha ligera (contacto y próximas clases).
//
//   POST { q? }     → { clientes: [{ id, nombre }] }          (como mucho 50)
//   POST { q?, sesionId } → además `cobertura`, sin quien ya está apuntada (como mucho 8)
//   POST { id }     → { ficha: { id, nombre, email, telefono, proximas } }
//
// Nada de salud, pagos ni notas. La sede sale de la sesión; la instructora no entra.
export async function POST(req: NextRequest) {
  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    const peticion = leerPeticionClientes(await req.json().catch(() => null));
    if (!peticion) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
    const limited = await enforceRateLimit(req, 'gestion-clientes', { max: 90, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
    const studioId = sesion.studioId;
    const completo = (f: { nombre: unknown; apellidos: unknown }) => [f.nombre, f.apellidos].filter(Boolean).join(' ');

    if (peticion.tipo === 'lista') {
      let consulta = admin.from('socios').select('id, nombre, apellidos')
        .eq('studio_id', studioId).is('borrado_en', null).order('nombre').order('apellidos').limit(50);
      for (const palabra of peticion.palabras) {
        consulta = consulta.or(`nombre.ilike.%${palabra}%,apellidos.ilike.%${palabra}%,email.ilike.%${palabra}%`);
      }
      const { data, error } = await consulta;
      if (error) throw error;
      const clientes = (data ?? []).map((f) => ({ id: f.id as string, nombre: completo(f) }));
      const { sesionId } = peticion;
      if (!sesionId) return NextResponse.json({ clientes });

      // Para apuntar: fuera quien ya está, y de cada una con qué viene, con la misma regla que el panel.
      if (!puedeApuntarEnClase(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
      const { data: clase, error: errClase } = await admin.from('sesiones').select('id')
        .eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
      if (errClase) throw errClase;
      if (!clase) return NextResponse.json({ error: 'No encontramos esa clase' }, { status: 404 });
      const { data: ya, error: errYa } = await admin.from('reservas').select('socio_id')
        .eq('studio_id', studioId).eq('sesion_id', sesionId).in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION', 'ASISTIDA', 'NO_ASISTIO']);
      if (errYa) throw errYa;
      const apuntadas = new Set((ya ?? []).map((r) => r.socio_id as string));
      // Como mucho 8: cada una lee su cartera. Para encontrar a otra persona, se escribe su nombre.
      const candidatas = clientes.filter((c) => !apuntadas.has(c.id)).slice(0, 8);
      return NextResponse.json({
        clientes: await Promise.all(candidatas.map(async (c) => {
          const cartera = await carteraParaSesion(admin, { studioId, socioId: c.id, sesionId, estricta: true });
          const cobertura = lineaCoberturaMostrador(coberturaDeClase({
            socioId: c.id, suscripciones: cartera.suscripciones, planesTarifa: cartera.planes,
            hoyISO: hoyEnEstudio(), tipoClaseId: cartera.tipoClaseId, precioClaseSuelta: null, diaClaseISO: cartera.diaClaseISO,
          }));
          return { ...c, cobertura };
        })),
      });
    }

    const { data: socia, error } = await admin.from('socios').select('id, nombre, apellidos, email, telefono')
      .eq('id', peticion.id).eq('studio_id', studioId).is('borrado_en', null).maybeSingle();
    if (error) throw error;
    if (!socia) return NextResponse.json({ error: 'No encontramos a esa persona en este estudio' }, { status: 404 });
    // El filtro de fecha va en la propia consulta: un historial largo no deja fuera las próximas.
    const { data: reservas, error: errR } = await admin.from('reservas')
      .select('sesion_id, estado, sesiones!inner(id, inicio, tipo_clase_id, cancelada)')
      .eq('studio_id', studioId).eq('socio_id', socia.id).in('estado', ['CONFIRMADA', 'LISTA_ESPERA'])
      .eq('sesiones.cancelada', false).gte('sesiones.inicio', new Date().toISOString());
    if (errR) throw errR;
    type Clase = { id: string; inicio: string; tipo_clase_id: string | null };
    const clases = (reservas ?? []).map((r) => r.sesiones as unknown as Clase)
      .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio)).slice(0, 5);
    const tipos = [...new Set(clases.map((c) => c.tipo_clase_id as string).filter(Boolean))];
    const { data: nombres, error: errT } = tipos.length
      ? await admin.from('tipos_clase').select('id, nombre').eq('studio_id', studioId).in('id', tipos)
      : { data: [], error: null };
    if (errT) throw errT;
    return NextResponse.json({
      ficha: {
        id: socia.id, nombre: completo(socia), email: socia.email ?? null, telefono: socia.telefono ?? null,
        proximas: clases.map((c) => ({
          sesionId: c.id,
          inicio: c.inicio,
          clase: (nombres ?? []).find((t) => t.id === c.tipo_clase_id)?.nombre ?? 'Clase',
          enEspera: (reservas ?? []).some((r) => r.sesion_id === c.id && r.estado === 'LISTA_ESPERA'),
        })),
      },
    });
  } catch (err) {
    return errorInterno('gestion/clientes:POST', err, 'No hemos podido cargarlo. Vuelve a intentarlo.');
  }
}
