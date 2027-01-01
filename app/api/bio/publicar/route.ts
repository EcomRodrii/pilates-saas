import { NextRequest, NextResponse } from 'next/server';
import { errorInterno } from '@/lib/errores-servidor';
import { cuerpoBio, puertaBio } from '@/lib/bio/ruta';
import { ConflictoBio, guardarBio } from '@/lib/bio/servidor';

export async function POST(req: NextRequest) {
  const p = await puertaBio(req);
  if ('error' in p) return p.error;
  const cuerpo = await cuerpoBio(req);
  if (!cuerpo) return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  try {
    return NextResponse.json(await guardarBio(p.admin, p.sesion.studioId, cuerpo.doc, cuerpo.version, true));
  } catch (e) {
    if (e instanceof ConflictoBio) return NextResponse.json({ error: e.message }, { status: 409 });
    return errorInterno('bio:publicar', e, 'No se ha podido publicar. Vuelve a intentarlo.');
  }
}
