import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { sellarFacturaDeRecibo } from '@/lib/billing/sellar-factura-server';
import { puedeMoverDinero } from '@/lib/permisos-reglas';

// ─────────────────────────────────────────────────────────────────────────────
// Sella una factura con su huella Veri*Factu y la persiste. El núcleo vive en
// lib/billing/sellar-factura-server (reutilizado por el webhook de Stripe para
// facturar por ciclo tras un cobro SEPA). Aquí solo va la capa HTTP + seguridad.
//
// SEGURIDAD: solo staff autenticado, y solo puede facturar en SU estudio. Todo
// el contenido fiscal (importes, número, receptor) se recalcula en servidor
// desde el recibo; los campos del body se IGNORAN salvo id/studioId/reciboId.
//
// ⚠️ La huella y el QR se generan según el orden oficial de la AEAT, pero deben
// validarse contra el entorno de PRUEBAS de la AEAT y con un asesor antes de
// producción (VERIFACTU_ENTORNO=produccion para el endpoint real).
// ─────────────────────────────────────────────────────────────────────────────

interface FacturaEntrante {
  id: string;
  studioId: string;
  reciboId: string;
}

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  // S-2: la ruta usa service-role (se salta la RLS), así que el rol se
  // comprueba aquí. Vía `puedeMoverDinero` y NO con una lista negra escrita a
  // mano: `rol === 'INSTRUCTOR'` dejaba al MANAGER emitir y sellar facturas
  // Veri*Factu, que van encadenadas y numeradas — no se pueden deshacer.
  if (!puedeMoverDinero(sesion.rol)) {
    return NextResponse.json({ error: 'Tu rol no puede emitir facturas' }, { status: 403 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ error: 'Servidor sin service-role configurada' }, { status: 503 });
  }

  const f = (await req.json()) as FacturaEntrante;
  if (!f?.id || !f?.reciboId) {
    return NextResponse.json({ error: 'Factura incompleta' }, { status: 400 });
  }
  if (f.studioId !== sesion.studioId) {
    return NextResponse.json({ error: 'No autorizado para este estudio' }, { status: 403 });
  }

  const r = await sellarFacturaDeRecibo(admin, { studioId: f.studioId, reciboId: f.reciboId, facturaId: f.id });
  if (!r.ok) {
    // Queda a la vista como pendiente en la ficha, venga de donde venga la petición.
    if (r.faltaDomicilio) {
      const { error } = await admin.from('recibos').update({ factura_pendiente_sellar: true })
        .eq('id', f.reciboId).eq('studio_id', sesion.studioId).eq('estado', 'COBRADO');
      if (error) console.error('[facturas/sellar] no se pudo marcar la factura pendiente', f.reciboId, error.message);
    }
    // 409: el estudio no emite facturas desde Tentare, o le falta el NIF. No es
    // un fallo del servidor y no se reintenta.
    const status = r.desactivada || r.faltaNif || r.faltaDomicilio ? 409 : r.error === 'Recibo no encontrado' ? 404 : 500;
    return NextResponse.json({ error: r.error }, { status });
  }
  return NextResponse.json(r);
}
