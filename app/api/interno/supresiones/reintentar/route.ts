import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { exigirPermiso } from '@/lib/interno/auth';
import { registrar } from '@/lib/interno/auditoria';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { clientIp } from '@/lib/rate-limit-core';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { puertaReintento, reintentarSupresionStripe } from '@/lib/socios/reintento-stripe';
import { depsReintento } from '@/lib/socios/reintento-stripe-deps';
import { auditoriaReintento } from '@/lib/socios/reintento-stripe-auditoria';

/**
 * Reintenta en Stripe UNA supresión por llamada. Sin `ejecutar: true` es un ensayo: no borra en Stripe ni cambia la
 * supresión, solo deja su línea en la auditoría.
 * Equipo interno con `admin.full`. Apagada del todo: 404. Con el borrado apagado, `ejecutar: true` da 403.
 */
export async function POST(req: NextRequest) {
  if (puertaReintento(false) === 'apagada') return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { supresionId?: unknown; ejecutar?: unknown } | null;
  const ejecutar = body?.ejecutar === true;
  // Lo primero: con el borrado apagado, pedir que borre no llega ni a la sesión, ni a la base, ni a Stripe.
  if (puertaReintento(ejecutar) === 'borrado_apagado') return NextResponse.json({ error: 'El borrado está apagado' }, { status: 403 });
  const g = await exigirPermiso(req, 'admin.full');
  if ('error' in g) return g.error;
  const admin = getSupabaseAdmin();
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!admin || !clave) return NextResponse.json({ error: 'Sin configurar' }, { status: 503 });
  const modo = comprobarModoStripe();
  if (!modo.puedeCobrar) return NextResponse.json({ error: modo.motivo ?? 'Modo de Stripe no permitido' }, { status: 503 });

  const id = typeof body?.supresionId === 'string' ? body.supresionId : '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Falta la supresión' }, { status: 400 });

  const db = admin as unknown as SupabaseClient;
  const stripe = new Stripe(clave, { apiVersion: '2026-06-24.dahlia' });
  const rastro = { actor: g.admin, objetivoTipo: 'supresion', objetivoId: id };
  const autor = { userId: g.admin.userId, nombre: g.admin.nombre, ip: clientIp(req), userAgent: req.headers.get('user-agent') };
  let resultado;
  try {
    resultado = await reintentarSupresionStripe({ ...depsReintento(db, stripe, id), ...auditoriaReintento(db, autor, id) }, ejecutar);
  } catch {
    const error = ejecutar
      ? 'Resultado incierto: el cliente puede haberse borrado. Repite el ensayo y compruébalo en Stripe antes de cerrar.'
      : 'No se pudo comprobar. El ensayo no borra ni escribe.';
    await registrar(db, req, { ...rastro, accion: ejecutar ? 'supresion.stripe.incierta' : 'supresion.stripe.ensayo_fallido', resumen: error });
    return NextResponse.json({ error, incierto: ejecutar }, { status: 500 });
  }
  await registrar(db, req, {
    ...rastro, accion: !ejecutar ? 'supresion.stripe.ensayada'
      : resultado.valida && resultado.lineas.some((l) => l.resultado === 'incierto') ? 'supresion.stripe.incierta' : 'supresion.stripe.reintentada',
    resumen: resultado.valida ? resultado.lineas.map((l) => l.resultado).join(', ') : resultado.motivo,
    // Sin `ref` ni `cuenta`: la auditoría no se puede borrar.
    despues: resultado.valida
      ? { guardado: resultado.guardado, intentos: resultado.lineas.map((l) => ({ intento: l.intento, resultado: l.resultado })) }
      : { motivo: resultado.motivo },
  });
  return NextResponse.json(resultado);
}
