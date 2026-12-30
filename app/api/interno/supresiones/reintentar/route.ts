import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { exigirPermiso } from '@/lib/interno/auth';
import { registrar } from '@/lib/interno/auditoria';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { clientIp } from '@/lib/rate-limit-core';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { REINTENTO_SUPRESION_ACTIVO, reintentarSupresionStripe } from '@/lib/socios/reintento-stripe';
import { depsReintento } from '@/lib/socios/reintento-stripe-deps';

/**
 * Reintenta en Stripe UNA supresión por llamada. Sin `ejecutar: true` es un ensayo que no borra ni escribe.
 * Equipo interno con `admin.full`. Apagada: 404.
 */
export async function POST(req: NextRequest) {
  if (!REINTENTO_SUPRESION_ACTIVO) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  const g = await exigirPermiso(req, 'admin.full');
  if ('error' in g) return g.error;
  const admin = getSupabaseAdmin();
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!admin || !clave) return NextResponse.json({ error: 'Sin configurar' }, { status: 503 });
  const modo = comprobarModoStripe();
  if (!modo.puedeCobrar) return NextResponse.json({ error: modo.motivo ?? 'Modo de Stripe no permitido' }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { supresionId?: unknown; ejecutar?: unknown } | null;
  const id = typeof body?.supresionId === 'string' ? body.supresionId : '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Falta la supresión' }, { status: 400 });
  const ejecutar = body?.ejecutar === true;

  const db = admin as unknown as SupabaseClient;
  const stripe = new Stripe(clave, { apiVersion: '2026-06-24.dahlia' });
  const rastro = { actor: g.admin, objetivoTipo: 'supresion', objetivoId: id };
  // `registrar` se traga los fallos, y aquí no vale: sin la fila guardada no hay borrado.
  const anotarIntento = async (cliente: string, cuenta: string) => {
    const { data, error } = await db.from('plataforma_auditoria').insert({
      actor_auth_user_id: g.admin.userId, actor_nombre: g.admin.nombre, accion: 'supresion.stripe.iniciada',
      objetivo_tipo: 'supresion', objetivo_id: id, resumen: 'Borrado en Stripe pedido', despues: { cliente, cuenta },
      ip: clientIp(req), user_agent: req.headers.get('user-agent'),
    }).select('id').single();
    return !error && !!data;
  };
  let resultado;
  try {
    resultado = await reintentarSupresionStripe({ ...depsReintento(db, stripe, id), anotarIntento }, ejecutar);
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
    despues: resultado,
  });
  return NextResponse.json(resultado);
}
