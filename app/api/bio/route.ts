import { NextRequest, NextResponse } from 'next/server';
import { errorInterno } from '@/lib/errores-servidor';
import { cuerpoBio, puertaBio } from '@/lib/bio/ruta';
import { datosBio, ConflictoBio, guardarBio, leerBio, urlsDeBorrador } from '@/lib/bio/servidor';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const p = await puertaBio(req);
  if ('error' in p) return p.error;
  try {
    const { data, error } = await p.admin.from('studios').select('slug').eq('id', p.sesion.studioId).single();
    if (error) throw error;
    const [bio, datos] = await Promise.all([leerBio(p.admin, p.sesion.studioId), datosBio(p.admin, data.slug as string)]);
    // La dirección tiene que ser la de ESTE estudio: nunca los datos de otro.
    if (!datos || datos.studioId !== p.sesion.studioId) return NextResponse.json({ error: 'Pon primero la dirección de tu página' }, { status: 409 });
    return NextResponse.json({ ...bio, datos, urls: await urlsDeBorrador(p.admin, p.sesion.studioId, bio.borrador) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorInterno('bio:leer', e, 'No se ha podido cargar Tentare Bio. Vuelve a intentarlo.');
  }
}

/** Guardar borrador: la página pública no cambia. */
export async function PUT(req: NextRequest) {
  const p = await puertaBio(req);
  if ('error' in p) return p.error;
  const cuerpo = await cuerpoBio(req);
  if (!cuerpo) return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  try {
    return NextResponse.json(await guardarBio(p.admin, p.sesion.studioId, cuerpo.doc, cuerpo.version, false));
  } catch (e) {
    if (e instanceof ConflictoBio) return NextResponse.json({ error: e.message }, { status: 409 });
    return errorInterno('bio:guardar', e, 'No se ha podido guardar el borrador. Vuelve a intentarlo.');
  }
}
