import type { NextRequest } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { enviarAvisoCambioCuenta } from '@/lib/emails/cambio-cuenta-server';
import { comprobarCodigo, comprobarCodigoActual } from '@/lib/cuenta/cambio-acceso';
import { MAX_VERIFICACIONES_POR_VENTANA, VENTANA_ENVIOS_SEGUNDOS, textoResultado } from '@/lib/cuenta/cambio-acceso-reglas';
import { cuentaParaCambio, echarOtrasSesiones, responder } from '@/lib/cuenta/cambio-acceso-ruta';

// Cambia el email de la cuenta con los dos códigos: el del buzón actual (es ella) y el del nuevo (es suyo).
// El email nuevo sale de la fila del código, nunca del cuerpo. Cierra las demás sesiones (esta sigue) y
// avisa al email antiguo.
// Las fichas de sus estudios guardan su propio email de contacto y no se tocan: son datos de cada estudio.
// Body: { codigo, codigoNuevo }. Solo con { codigo } (primer paso de la pantalla) dice si el del buzón actual
// es bueno, sin gastarlo ni cambiar nada.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const c = await cuentaParaCambio(req);
  if (!c.ok) return c.respuesta;
  const body = await req.json().catch(() => null) as { codigo?: unknown; codigoNuevo?: unknown; conservar?: unknown } | null;
  try {
    const limite = await rateLimit(`cambio-cuenta-verificar:${c.userId}`, { max: MAX_VERIFICACIONES_POR_VENTANA, windowSeconds: VENTANA_ENVIOS_SEGUNDOS });
    if (!limite.allowed) return responder({ error: 'Demasiados intentos. Espera unos minutos.' }, 429);
    if (body?.codigoNuevo === undefined) {
      const paso = await comprobarCodigoActual(c.admin, { userId: c.userId, emailCuenta: c.email, codigo: body?.codigo, secreto: c.secreto });
      return paso === 'ok' ? responder({ ok: true }) : responder({ error: textoResultado(paso), resultado: paso }, 400);
    }
    const r = await comprobarCodigo(c.admin, {
      userId: c.userId, emailCuenta: c.email, proposito: 'email', codigo: body?.codigo, codigoNuevo: body?.codigoNuevo, secreto: c.secreto,
    });
    if (r.resultado !== 'ok') return responder({ error: textoResultado(r.resultado), resultado: r.resultado }, 400);
    if (!r.emailNuevo) return responder({ error: textoResultado('sin_codigo'), resultado: 'sin_codigo' }, 400);

    // Confirmado ya con su código: sin otro enlace de GoTrue.
    const { error } = await c.admin.auth.admin.updateUserById(c.userId, { email: r.emailNuevo, email_confirm: true });
    if (error) {
      if (error.code === 'email_exists' || /already.*registered|already exists/i.test(error.message)) {
        return responder({ error: 'Ese email ya tiene otra cuenta en Tentare.' }, 409);
      }
      return errorInterno('app/cuenta/email:actualizar', error, 'No se ha podido cambiar el email.');
    }
    await echarOtrasSesiones(c, 'email', body.conservar);
    await enviarAvisoCambioCuenta({ to: c.email, que: 'email', emailNuevo: r.emailNuevo });
    return responder({ ok: true, email: r.emailNuevo });
  } catch (e) {
    return errorInterno('app/cuenta/email:POST', e, 'No se ha podido cambiar el email.');
  }
}
