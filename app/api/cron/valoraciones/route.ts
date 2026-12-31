import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { secretoValido } from '@/lib/salud/secreto';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { inngest, EVENTS } from '@/lib/inngest/client';
import { estudiosConValoracionesPendientes } from '@/lib/valoraciones/estudios-pendientes';
import { errorInterno } from '@/lib/errores-servidor';
import { estaProtegido, estaRetenido, hayProtegidos, modoColaValoraciones } from '@/lib/cola/cola';
import { hoyEnEstudio } from '@/lib/utils';
import { encolarValoraciones, ticks, ticksPendientes } from '@/lib/inngest/valoraciones';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Pedir valorar una clase JUSTO tras ella (21-nov-2026): antes la pedía un barrido de
// Inngest cada 12 h y el aviso llegaba entre 0 y 12 horas tarde. Lo dispara Postgres
// (pg_cron + pg_net, migración 20261122004106) cada 10 min y SOLO si hay una clase
// terminada hace más de 20 min con alguien que asistió y sin pedir: sin trabajo no se
// llama a nadie. Esta ruta no envía nada: avisa al worker de Inngest, que es quien lo
// hace (idempotente por clase: `valoracion_pedida_en` con compare-and-set).
// Autenticado con SUPABASE_CRON_SECRET (Vault), como el resto de crons de pg_cron.
const TAMANO_LOTE = 50;

export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  if (!secretoValido(req.headers.get('authorization'), secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const nowISO = new Date().toISOString();
    const estudios = await estudiosConValoracionesPendientes(admin, nowISO);
    const modo = modoColaValoraciones();
    if (modo === 'on') {
      const nuevos = await encolarValoraciones(admin, estudios, nowISO);
      // Aunque no haya clases nuevas: un tick perdido o un reintento pendiente se despiertan aquí.
      const n = Math.max(nuevos, await ticksPendientes(admin));
      if (n > 0) await inngest.send(ticks(n));
    } else {
      const dia = hoyEnEstudio(new Date(nowISO));
      const suyos = estudios.filter(s => estaProtegido(s.id, dia) && !estaRetenido(s.id));
      if (suyos.length) {
        await encolarValoraciones(admin, suyos, nowISO).catch(err => Sentry.captureException(err, { tags: { area: 'cola' } }));
      }
      const fuera = estudios.filter(s => !estaProtegido(s.id, dia));
      for (let i = 0; i < fuera.length; i += TAMANO_LOTE) {
        await inngest.send(fuera.slice(i, i + TAMANO_LOTE).map(s => ({ name: EVENTS.VALORACIONES_ESTUDIO, data: { studioId: s.id, nowISO } })));
      }
      if (modo === 'drenar' || hayProtegidos()) {
        const n = await ticksPendientes(admin);
        if (n > 0) await inngest.send(ticks(n));
      }
    }
    return NextResponse.json({ ejecutadoEn: nowISO, estudios: estudios.length });
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'valoraciones' } });
    return errorInterno('cron/valoraciones:POST', err, 'Error pidiendo las valoraciones.');
  }
}
