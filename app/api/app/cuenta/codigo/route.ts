import type { NextRequest } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { esDominioReservado } from '@/lib/emails/dominios-reservados';
import { rebotesDeEmails } from '@/lib/emails/rebotes-consulta';
import { enviarCodigoCambioCuenta } from '@/lib/emails/cambio-cuenta-server';
import { anularCodigo, pedirCodigo } from '@/lib/cuenta/cambio-acceso';
import { emailNormalizado, emailOculto, MAX_ENVIOS_POR_VENTANA, VENTANA_ENVIOS_SEGUNDOS, type Proposito } from '@/lib/cuenta/cambio-acceso-reglas';
import { cuentaParaCambio, responder } from '@/lib/cuenta/cambio-acceso-ruta';

// Pide el código para cambiar el acceso de la cuenta (lib/cuenta/cambio-acceso.ts).
// Body: { proposito: 'contrasena' } | { proposito: 'email', email: string }.
// Contesta { enviado: true, a: [emails ocultos] } | { espera: segundos } | { error }.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const c = await cuentaParaCambio(req);
  if (!c.ok) return c.respuesta;
  const body = await req.json().catch(() => null) as { proposito?: unknown; email?: unknown } | null;
  const proposito: Proposito | null = body?.proposito === 'contrasena' || body?.proposito === 'email' ? body.proposito : null;
  if (!proposito) return responder({ error: 'Petición no válida.' }, 400);

  let emailNuevo: string | null = null;
  if (proposito === 'email') {
    emailNuevo = emailNormalizado(body?.email);
    if (!emailNuevo) return responder({ error: 'Escribe un email válido.' }, 400);
    if (emailNuevo === c.email) return responder({ error: 'Ese ya es tu email.' }, 400);
    if (esDominioReservado(emailNuevo)) return responder({ error: 'A ese email no podemos escribir. Usa otro.' }, 400);
  }
  try {
    const destinos = [c.email, ...(emailNuevo ? [emailNuevo] : [])];
    // Un buzón que rebota no recibirá nada: decirlo ya, no «te lo hemos enviado». Si la lectura falla, se intenta.
    const rotos = await rebotesDeEmails(c.admin, destinos).catch(() => new Map());
    if (emailNuevo && rotos.has(emailNuevo)) return responder({ error: 'A ese email no le llegan nuestros correos. Usa otro.' }, 400);
    if (rotos.has(c.email)) return responder({ error: 'A tu email actual no le llegan nuestros correos. Escríbenos a soporte@tentare.app.' }, 409);

    const p = await pedirCodigo(c.admin, { userId: c.userId, emailCuenta: c.email, proposito, emailNuevo, secreto: c.secreto });
    if ('espera' in p) return responder({ espera: p.espera }, 429);
    // El límite por cuenta se cuenta solo cuando de verdad va a salir un correo.
    const limite = await rateLimit(`cambio-cuenta-envio:${c.userId}`, { max: MAX_ENVIOS_POR_VENTANA, windowSeconds: VENTANA_ENVIOS_SEGUNDOS });
    if (!limite.allowed) {
      await anularCodigo(c.admin, c.userId, proposito);
      return responder({ error: 'Has pedido demasiados códigos. Espera unos minutos.' }, 429);
    }
    const envios = await Promise.all([
      enviarCodigoCambioCuenta({ to: c.email, codigo: p.codigo, que: proposito === 'email' ? 'email_actual' : 'contrasena' }),
      ...(emailNuevo && p.codigoNuevo ? [enviarCodigoCambioCuenta({ to: emailNuevo, codigo: p.codigoNuevo, que: 'email_nuevo' })] : []),
    ]);
    if (envios.some((e) => !e.ok)) {
      await anularCodigo(c.admin, c.userId, proposito);
      return responder({ error: 'No hemos podido enviar el código. Inténtalo de nuevo en unos minutos.' }, 502);
    }
    return responder({ enviado: true, a: destinos.map(emailOculto) });
  } catch (e) {
    return errorInterno('app/cuenta/codigo:POST', e, 'No se ha podido enviar el código.');
  }
}
