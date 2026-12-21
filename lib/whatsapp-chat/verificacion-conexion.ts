// Qué hay que haber comprobado EN SERVIDOR, contra Meta, antes de enseñar «Conectado» (Embedded Signup v4):
//   1. la cuenta (WABA) responde con el token del estudio;
//   2. el número pertenece a esa cuenta y responde;
//   3. la app de Tentare está SUSCRITA al webhook de esa cuenta (sin eso Meta no entrega mensajes y nada falla a la vista);
//   4. Coexistencia: si el número sigue usándose también en la app WhatsApp Business del móvil.
// Lo que el navegador diga (IDs del popup) no cuenta. PURO: las llamadas a Meta entran inyectadas.

export type Coexistencia = 'si' | 'no' | 'desconocida';

export interface LecturasMeta {
  /** `GET /{waba}` con el token; `ok:false` si Meta lo rechaza. */
  cuenta(): Promise<{ ok: boolean }>;
  /** `GET /{numero}?fields=…` con el token. `enAppBusiness` = `is_on_biz_app` (null si Meta no lo devuelve). */
  numero(): Promise<{ ok: boolean; enAppBusiness: boolean | null; wabaDelNumero: string | null }>;
  /** `GET /{waba}/subscribed_apps`: los ids de las apps suscritas; `null` si no se pudo leer. */
  appsSuscritas(): Promise<string[] | null>;
}

export interface ResultadoVerificacion {
  cuentaOk: boolean;
  numeroOk: boolean;
  suscrita: boolean;
  coexistencia: Coexistencia;
  /** Todo lo necesario para decir «Conectado»: cuenta, número y suscripción. */
  conectado: boolean;
  /** Qué falta, en castellano, para la propietaria. `null` si nada. */
  aviso: string | null;
}

export async function verificarConexion(l: LecturasMeta, p: { appId: string | null }): Promise<ResultadoVerificacion> {
  const [cuenta, numero, apps] = await Promise.all([
    l.cuenta().catch(() => ({ ok: false })),
    l.numero().catch(() => ({ ok: false, enAppBusiness: null, wabaDelNumero: null })),
    l.appsSuscritas().catch(() => null),
  ]);
  // Si Meta dice de qué cuenta es el número y no es esta, no se conecta aunque ambos respondan.
  const numeroOk = numero.ok;
  const cuentaOk = cuenta.ok;
  // Sin saber cuál es nuestra app (sin META_APP_ID) no se puede afirmar nada: no suscrita.
  const suscrita = !!apps && !!p.appId && apps.includes(p.appId);
  const coexistencia: Coexistencia = numero.enAppBusiness === null ? 'desconocida' : numero.enAppBusiness ? 'si' : 'no';
  const aviso = !cuentaOk
    ? 'Meta no ha confirmado tu cuenta de WhatsApp Business. Vuelve a conectar.'
    : !numeroOk
      ? 'Meta no ha confirmado tu número. Vuelve a conectar.'
      : !suscrita
        ? 'Tu número está conectado, pero Meta aún no entrega los mensajes a Tentare (falta la suscripción de la cuenta). Pulsa «Probar conexión» o vuelve a conectar.'
        : null;
  return { cuentaOk, numeroOk, suscrita, coexistencia, conectado: cuentaOk && numeroOk && suscrita, aviso };
}
