import type { NextRequest } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { motivoClaveDeAlta } from '@/lib/student/password-regla';
import { enviarAvisoCambioCuenta } from '@/lib/emails/cambio-cuenta-server';
import { comprobarCodigo } from '@/lib/cuenta/cambio-acceso';
import { cambiarContrasenaConSuSesion } from '@/lib/cuenta/contrasena-gotrue';
import { MAX_VERIFICACIONES_POR_VENTANA, VENTANA_ENVIOS_SEGUNDOS, textoResultado } from '@/lib/cuenta/cambio-acceso-reglas';
import { cortarAvisosDeLosDemas, cuentaParaCambio, echarOtrasSesiones, responder } from '@/lib/cuenta/cambio-acceso-ruta';

// Pone la contraseña nueva, solo con el código que se mandó al email de la cuenta. Sirve también a quien
// entró con Apple, Google o un código y nunca tuvo contraseña. Cierra las demás sesiones y avisa por correo.
// Body: { codigo, contrasena, conservar? } (`conservar`: endpoint de avisos de este dispositivo).
// Contesta { ok, otras } | { ok, reentrar: true } si el cambio ha cerrado también esta sesión.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const c = await cuentaParaCambio(req);
  if (!c.ok) return c.respuesta;
  const body = await req.json().catch(() => null) as { codigo?: unknown; contrasena?: unknown; conservar?: unknown } | null;
  const contrasena = typeof body?.contrasena === 'string' ? body.contrasena : '';
  // La regla antes que el código: con una contraseña que no vale no se gasta un intento.
  const falta = motivoClaveDeAlta(contrasena) ?? (contrasena.length > 72 ? 'La contraseña es demasiado larga.' : null);
  if (falta) return responder({ error: falta, campo: 'contrasena' }, 400);
  try {
    const limite = await rateLimit(`cambio-cuenta-verificar:${c.userId}`, { max: MAX_VERIFICACIONES_POR_VENTANA, windowSeconds: VENTANA_ENVIOS_SEGUNDOS });
    if (!limite.allowed) return responder({ error: 'Demasiados intentos. Espera unos minutos.' }, 429);
    const r = await comprobarCodigo(c.admin, { userId: c.userId, emailCuenta: c.email, proposito: 'contrasena', codigo: body?.codigo, secreto: c.secreto });
    if (r.resultado !== 'ok') return responder({ error: textoResultado(r.resultado), campo: 'codigo', resultado: r.resultado }, 400);

    const cambio = await cambiarContrasenaConSuSesion({
      url: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, token: c.token, contrasena,
    });
    // Con verificación en dos pasos, GoTrue pide que ESTA sesión la haya pasado (no vale el dispositivo de confianza).
    if (cambio.resultado === 'error' && cambio.codigo === 'insufficient_aal') {
      return responder({ error: 'Cierra sesión, vuelve a entrar con tu verificación en dos pasos y pide otro código.' }, 403);
    }
    if (cambio.resultado === 'error') {
      return errorInterno('app/cuenta/contrasena:actualizar', new Error(cambio.codigo), 'No se ha podido cambiar la contraseña.');
    }
    // Último recurso si el proyecto no deja hacerlo con su sesión: se cambia igual, pero GoTrue cierra también esta.
    if (cambio.resultado === 'requiere_servicio') {
      const { error } = await c.admin.auth.admin.updateUserById(c.userId, { password: contrasena });
      if (error) return errorInterno('app/cuenta/contrasena:actualizar', error, 'No se ha podido cambiar la contraseña.');
      // Ya no queda ninguna sesión viva: no hay nada que cerrar y hay que decirle que vuelva a entrar.
      await cortarAvisosDeLosDemas(c, 'contrasena', body?.conservar);
      await enviarAvisoCambioCuenta({ to: c.email, que: 'contrasena' });
      return responder({ ok: true, reentrar: true });
    }
    const otras = await echarOtrasSesiones(c, 'contrasena', body?.conservar);
    await enviarAvisoCambioCuenta({ to: c.email, que: 'contrasena' });
    return responder({ ok: true, otras });
  } catch (e) {
    return errorInterno('app/cuenta/contrasena:POST', e, 'No se ha podido cambiar la contraseña.');
  }
}
