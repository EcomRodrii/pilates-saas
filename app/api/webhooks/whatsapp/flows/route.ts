import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { firmaMetaValida } from '@/lib/meta-firma';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { cifrarRespuestaFlow, descifrarPeticionFlow, type PeticionFlow } from '@/lib/whatsapp-chat/flows-cripto';
import { leerFlowToken } from '@/lib/whatsapp-chat/flows-token';
import { reservasWhatsappEnAlguno } from '@/lib/whatsapp-chat/interruptor';
import { clasesParaFlow } from '@/lib/whatsapp-chat/reservas-servidor';
import { cuandoCorto } from '@/lib/whatsapp-chat/dialogo';

// Endpoint de datos de WhatsApp Flows (elegir clase). APAGADO por defecto: sin `WHATSAPP_RESERVAS_ACTIVO` y sin la clave privada
// `WHATSAPP_FLOWS_PRIVATE_KEY` (PEM) contesta 503 y no hace nada. No está registrado en Meta ni aprobado: ver docs/WHATSAPP-RESERVAS.md.
//
// Meta firma el cuerpo con el App Secret (`x-hub-signature-256`, 432 si no cuadra) y lo cifra (RSA-OAEP + AES-128-GCM; 421 si no se
// puede descifrar, para que Meta pida la clave pública otra vez). Acciones: `ping` (salud) y `INIT`/`data_exchange` (devuelve las
// clases con plaza real a una persona IDENTIFICADA, según el `flow_token` firmado por este servidor). La elección vuelve por el
// webhook normal como `sesion_id` y el motor lo revalida todo: el Flow no autoriza nada ni guarda estado.

export const runtime = 'nodejs';
const MAX_FILAS = 20;

const texto = (s: string, status = 200) => new NextResponse(s, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export async function POST(req: NextRequest) {
  const clavePrivada = process.env.WHATSAPP_FLOWS_PRIVATE_KEY;
  const appSecret = process.env.META_APP_SECRET;
  if (!reservasWhatsappEnAlguno(process.env.WHATSAPP_RESERVAS_ACTIVO) || !clavePrivada || !appSecret) return NextResponse.json({ error: 'No disponible' }, { status: 503 });

  const crudo = await req.text();
  if (!firmaMetaValida(appSecret, crudo, req.headers.get('x-hub-signature-256'))) return NextResponse.json({ error: 'Firma no válida' }, { status: 432 });

  let d;
  try { d = descifrarPeticionFlow(JSON.parse(crudo) as PeticionFlow, clavePrivada.replace(/\\n/g, '\n')); }
  catch { return NextResponse.json({ error: 'No se puede descifrar' }, { status: 421 }); }

  const responder = (r: unknown) => texto(cifrarRespuestaFlow(r, d.claveAes, d.vector));
  const c = (d.cuerpo ?? {}) as { action?: unknown; flow_token?: unknown };

  if (c.action === 'ping') return responder({ data: { status: 'active' } });

  if (c.action === 'INIT' || c.action === 'data_exchange') {
    const secreto = process.env.WHATSAPP_FLOWS_TOKEN_SECRET;
    const t = secreto ? leerFlowToken(secreto, c.flow_token, Date.now()) : null;
    const admin = getSupabaseAdmin();
    if (!t || !admin) return responder({ screen: 'CLASES', data: { clases: [], aviso: 'Este formulario ha caducado. Vuelve a pedir tu reserva por el chat.' } });
    try {
      const clases = await clasesParaFlow(admin, t.studioId, t.contactoRef);
      if (!clases) return responder({ screen: 'CLASES', data: { clases: [], aviso: 'Para reservar necesitamos identificarte. Escríbenos «Reservar» en el chat.' } });
      return responder({
        screen: 'CLASES',
        data: {
          clases: clases.slice(0, MAX_FILAS).map((x) => ({
            id: x.sesionId, title: `${x.tipo} · ${cuandoCorto(x.inicioISO)}`.slice(0, 30), description: (x.ubicacion ?? '').slice(0, 72),
          })),
          aviso: clases.length ? '' : 'Ahora mismo no hay clases con plaza. Escríbenos «Hablar con el estudio».',
        },
      });
    } catch (e) {
      Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'flows' } });
      return responder({ screen: 'CLASES', data: { clases: [], aviso: 'No hemos podido cargar las clases. Inténtalo en un momento.' } });
    }
  }
  // Cualquier otra acción (BACK, errores del cliente…): sin datos nuevos.
  return responder({ data: { acknowledged: true } });
}
