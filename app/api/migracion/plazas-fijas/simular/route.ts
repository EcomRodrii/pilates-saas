import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { leerEstadoTentareParaMigracion } from '@/lib/db/migracion-plazas-fijas-lectura';
import { simularMigracionGrupos, type GrupoMomence, type MiembroMomence } from '@/lib/migracion/plazas-fijas-simulacion';

export const dynamic = 'force-dynamic';

// Migración desde Momence · SIMULACIÓN de grupos / series. SOLO LEE: no crea plazas ni reservas ni cobra (el informe lo declara con
// `escrituras: 0` y `cobros: 0`, y esta ruta no llama a nada que escriba). Repetirla con los mismos datos da el mismo informe.
// Solo la propietaria, como el resto de la migración. El estudio sale de la sesión, nunca del body.
const MAX_GRUPOS = 200;
const MAX_MIEMBROS = 300;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function leerGrupos(body: unknown): GrupoMomence[] | null {
  const lista = (body as { grupos?: unknown } | null)?.grupos;
  if (!Array.isArray(lista) || lista.length === 0 || lista.length > MAX_GRUPOS) return null;
  const grupos: GrupoMomence[] = [];
  for (const g of lista as Array<Record<string, unknown>>) {
    const id = texto(g.id, 80);
    const dia = typeof g.diaSemana === 'number' && Number.isInteger(g.diaSemana) && g.diaSemana >= 0 && g.diaSemana <= 6 ? g.diaSemana : null;
    const hora = typeof g.hora === 'string' && /^\d{2}:\d{2}/.test(g.hora) ? g.hora.slice(0, 5) : null;
    if (!id || dia === null || !hora || !Array.isArray(g.miembros) || g.miembros.length > MAX_MIEMBROS) return null;
    const miembros: MiembroMomence[] = [];
    for (const m of g.miembros as Array<Record<string, unknown>>) {
      const clienteId = texto(m.clienteId, 80);
      if (!clienteId) return null;
      miembros.push({
        clienteId, email: texto(m.email), tarifa: texto(m.tarifa),
        saldoSesiones: typeof m.saldoSesiones === 'number' && Number.isFinite(m.saldoSesiones) ? m.saldoSesiones : null,
        renovacion: typeof m.renovacion === 'string' && RE_FECHA.test(m.renovacion) ? m.renovacion : null,
        fechasReservadas: Array.isArray(m.fechasReservadas) ? m.fechasReservadas.filter((f): f is string => typeof f === 'string' && RE_FECHA.test(f)).slice(0, 400) : [],
      });
    }
    grupos.push({ id, nombre: texto(g.nombre) ?? id, diaSemana: dia, hora, sala: texto(g.sala), miembros });
  }
  return grupos;
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'migracion-plazas-fijas-simular', { max: 10, windowSeconds: 60 });
  if (limited) return limited;

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo la propietaria puede simular una migración' }, { status: 403 });
  }

  const grupos = leerGrupos(await req.json().catch(() => null));
  if (!grupos) return NextResponse.json({ error: 'Faltan los grupos o tienen un formato no válido' }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const estado = await leerEstadoTentareParaMigracion(admin, sesion.studioId);
    return NextResponse.json(simularMigracionGrupos(grupos, estado));
  } catch (err) {
    return errorInterno('migracion/plazas-fijas/simular:POST', err, 'No se ha podido simular la migración.');
  }
}
