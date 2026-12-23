import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verificarSesionStaff } from '@/lib/auth-server';
import { aparcadasDelInicio, aparcarTarjetaInicio } from '@/lib/layout-data';
import { DIAS_POSPONER, ID_APARCABLE, sumarDias } from '@/lib/inicio/motor';
import { hoyEnEstudio } from '@/lib/utils';
import { aprobadasDe, edicionesPublicadas, VARIABLE_APROBADAS } from '@/lib/editions/publicacion';

// Lo que el Inicio adaptativo no puede saber en el navegador: qué tarjetas están
// pospuestas o descartadas (del estudio, para que valga en cualquier dispositivo)
// y cuál es la edición ya publicada (la aprobación es del servidor: nunca se
// anuncia una sin publicar). No devuelve ningún dato de clientes.
//
// ⚠️ Cliente service-role por debajo: el estudio sale SIEMPRE de la sesión.

export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const [ultima] = edicionesPublicadas(Date.now(), aprobadasDe(process.env[VARIABLE_APROBADAS]));
  try {
    return NextResponse.json({
      // Solo hasta cuándo: quién la aparcó queda en la base, el navegador no lo necesita.
      aparcadas: Object.fromEntries(Object.entries(await aparcadasDelInicio(sesion.studioId)).map(([id, a]) => [id, { hasta: a.hasta, por: '', en: '' }])),
      // Los textos salen de aquí y no del navegador: así el panel no lleva dentro una edición sin publicar.
      edicion: ultima ? {
        slug: ultima.slug, nombre: `${ultima.marca} ${ultima.periodo}`, href: ultima.ruta,
        marca: ultima.marca, periodo: ultima.periodo, lema: ultima.lema,
      } : null,
    });
  } catch (e) {
    console.error('[inicio:GET]', e);
    return NextResponse.json({ error: 'No se ha podido cargar' }, { status: 500 });
  }
}

const cuerpo = z.object({
  tarjeta: z.string().max(60).regex(ID_APARCABLE),
  accion: z.enum(['posponer', 'descartar', 'recuperar']),
});

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // Aparcar un aviso lo quita para todo el equipo: solo quien dirige el estudio.
  if (sesion.rol !== 'PROPIETARIO' && sesion.rol !== 'MANAGER') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }
  const datos = cuerpo.safeParse(await req.json().catch(() => null));
  if (!datos.success) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  const { tarjeta, accion } = datos.data;
  try {
    await aparcarTarjetaInicio(sesion.studioId, tarjeta, accion === 'recuperar' ? null : {
      hasta: accion === 'descartar' ? null : sumarDias(hoyEnEstudio(), DIAS_POSPONER - 1),
      por: sesion.userId,
      en: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[inicio:POST]', e);
    return NextResponse.json({ error: 'No se ha podido guardar' }, { status: 500 });
  }
}
