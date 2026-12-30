// «Redactar con IA» apagado (o la política del estudio sin IA): las rutas que
// mandan texto a Anthropic contestan antes de construirlo. El lector falla
// CERRADO (`dbRedaccionIaActiva`).
import { NextResponse } from 'next/server';
import { dbRedaccionIaActiva } from '@/lib/decision/db';

export async function bloqueoIaDelEstudio(studioId: string): Promise<NextResponse | null> {
  if (await dbRedaccionIaActiva(studioId)) return null;
  return NextResponse.json({ error: 'Tienes «Redactar con IA» apagado en Configuración. Puedes hacerlo a mano.', codigo: 'IA_APAGADA' }, { status: 403 });
}
