import { NextRequest, NextResponse } from 'next/server';
import { resolverSesionStaffConPaso } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { capacidadesDe } from '@/lib/gestion/actor-reglas';
import { altaSegun, type Alta } from '@/lib/gestion/alta-en-panel';

// Tentare Manager (Fase 2): quién ha entrado, en qué sede y qué puede hacer. Es lo primero que
// lee la app; con ello elige la barra (propietaria/gerencia, recepción o instructora) y a qué
// endpoints llama. No trae datos del estudio: cada pantalla pide lo suyo.
//
// La sede es la de la sesión (`sesion_activa`, como el panel). El `slug` lo usa la instructora para
// sus rutas de siempre (`/api/portal/instructora/*`), que vuelven a comprobar que es suya.
//
// `qrAcceso`: si el estudio usa el control de acceso con QR, para enseñar o no «Escanear». Es solo eso:
// quien escanea pasa por `escanearQr`, que vuelve a mirarlo.
// `creaClases`: si puede poner una clase en la agenda. El equipo, siempre; el instructor, si el estudio le deja
// (`crearClasePropia` lo vuelve a mirar).
// `alta`: lo que a un estudio recién creado le falta por hacer en el panel (`lib/gestion/alta-en-panel.ts`).
//
// Sin el segundo paso que exige su cuenta o su estudio: 403 `doble_factor_requerido` (como
// `/api/app/mis-estudios`), para que la app lo diga en vez de dejarla en una pantalla vacía.
export async function GET(req: NextRequest) {
  try {
    const r = await resolverSesionStaffConPaso(req, { lanzaSiNoSeLeyo: true });
    if (!r) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (r.paso !== 'ok') return NextResponse.json({ error: 'doble_factor_requerido' }, { status: 403 });
    const { sesion } = r;
    const limited = await enforceRateLimit(req, 'gestion-sesion', { max: 60, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;

    const admin = getSupabaseAdmin();
    if (!admin) return errorInterno('gestion/sesion', new Error('sin service-role'), 'No hemos podido abrir tu estudio.');
    const { data: estudio, error } = await admin.from('studios').select('slug, nombre, control_acceso_qr, instructoras_crean_clases, bienvenida_vista_en, creado_en').eq('id', sesion.studioId).maybeSingle();
    if (error) throw error;
    if (!estudio) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const segun = altaSegun({ rol: sesion.rol, bienvenidaVistaEn: estudio.bienvenida_vista_en, creadoEn: estudio.creado_en, ahora: new Date() });
    let alta: Alta = segun === 'bienvenida' ? segun : null;
    if (segun === 'sin-saber') {
      // Si no se puede leer, Manager se abre igual.
      const { data } = await admin.from('reservas').select('id').eq('studio_id', sesion.studioId).limit(1);
      if (data?.length === 0) alta = 'pasos';
    }

    return NextResponse.json({
      rol: sesion.rol,
      studioId: sesion.studioId,
      slug: estudio.slug as string,
      estudio: (estudio.nombre as string | null) ?? '',
      nombre: sesion.nombre,
      capacidades: capacidadesDe(sesion.rol),
      qrAcceso: estudio.control_acceso_qr !== false,
      creaClases: sesion.rol !== 'INSTRUCTOR' || estudio.instructoras_crean_clases === true,
      alta,
    });
  } catch (err) {
    return errorInterno('gestion/sesion', err, 'No hemos podido abrir tu estudio.');
  }
}
