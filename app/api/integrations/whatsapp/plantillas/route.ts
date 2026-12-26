import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { sincronizarPlantillas } from '@/lib/whatsapp-plantillas-servidor';

// Crea las plantillas que falten y trae su estado desde Meta. La llama la pantalla de WhatsApp al abrirse y al guardar textos.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede gestionar WhatsApp' }, { status: 403 });
  }
  const r = await sincronizarPlantillas(sesion.studioId);
  return NextResponse.json(r, { status: r.ok ? 200 : 502 });
}
