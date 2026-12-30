'use client';

// Meta WhatsApp Embedded Signup v4 — el botón "Conectar WhatsApp" que
// sustituye a pegar el token a mano (ver WHATSAPP_AUDIT.md, META_SETUP.md).
// Mismo patrón que components/auth/turnstile-widget.tsx: un hook que carga su
// propio <Script> y expone una función de un solo uso — aquí `conectar()` en
// vez de `pedirToken()`.
//
// Sin NEXT_PUBLIC_META_APP_ID/NEXT_PUBLIC_META_CONFIG_ID no se monta nada
// (`disponible` en false): eso NO desconecta a nadie que ya tenga WhatsApp
// pegado a mano — es solo que el botón nuevo no aparece hasta que alguien
// complete la configuración de META_SETUP.md, y la pantalla cae al flujo
// manual existente (ver tab-integraciones.tsx).

import Script from 'next/script';
import { useCallback, useEffect, useRef, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { leerEventoRegistro } from '@/lib/whatsapp-chat/embedded-eventos';

declare global {
  interface Window {
    FB?: {
      init: (opts: { appId: string; autoLogAppEvents: boolean; xfbml: boolean; version: string }) => void;
      login: (
        callback: (response: { authResponse?: { code?: string } } | null) => void,
        opts: {
          config_id: string;
          response_type: 'code';
          override_default_response_type: true;
          extras: { setup: Record<string, never>; featureType?: string; sessionInfoVersion?: string };
        },
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

const APP_ID = process.env.NEXT_PUBLIC_META_APP_ID;
const CONFIG_ID = process.env.NEXT_PUBLIC_META_CONFIG_ID;
const API_VERSION = 'v21.0';
// Apagado de serie: cambia lo que ofrece la ventana de Meta y está sin probar con una cuenta real.
const COEXISTENCIA = process.env.NEXT_PUBLIC_META_COEXISTENCIA === '1';

export function whatsappEmbeddedSignupConfigurado(): boolean {
  return !!(APP_ID && CONFIG_ID);
}

type ResultadoConexion =
  | { ok: true; verifiedName: string | null; displayPhoneNumber: string | null; conectado: boolean; aviso: string | null; coexistencia: 'si' | 'no' | 'desconocida' }
  | { ok: false; error: string };

export function useWhatsappEmbeddedSignup() {
  const [conectando, setConectando] = useState(false);
  // Verdadero solo cuando `FB.init()` YA se llamó — no cuando `window.FB`
  // existe (el objeto lo crea el script antes de que nadie llame a `init`,
  // así que su sola presencia no basta como señal).
  const sdkListo = useRef(false);

  // Llama a `FB.init()` una sola vez. Se invoca desde tres sitios distintos
  // (ver más abajo) porque ninguno por separado es fiable.
  const inicializar = useCallback(() => {
    if (sdkListo.current || !APP_ID || !window.FB) return;
    window.FB.init({ appId: APP_ID, autoLogAppEvents: true, xfbml: true, version: API_VERSION });
    sdkListo.current = true;
  }, []);

  const onScriptLoad = useCallback(() => {
    window.fbAsyncInit = inicializar;
    // El SDK llama a `fbAsyncInit` él solo al cargar — pero si el script ya
    // estaba cargado/cacheado, `onLoad` de next/script puede no volver a
    // dispararse (documentado como bug real de producción en el hook
    // hermano, components/auth/turnstile-widget.tsx, con el mismo síntoma:
    // el estado que desbloqueaba el render se quedaba `false` para siempre).
    // Este fallback cubre el caso en que SÍ se dispara `onLoad` pero el SDK
    // no repite su propia llamada a `fbAsyncInit`.
    inicializar();
  }, [inicializar]);

  // Red de seguridad independiente de `onLoad`: si ni el SDK ni `onLoad`
  // llegan a llamar a `inicializar`, este sondeo lo hace en cuanto
  // `window.FB` aparece — mismo patrón que `useCaptcha` en
  // turnstile-widget.tsx (sondear el objeto es la única señal que no
  // depende de un evento que quizá ya ocurrió antes de montar el hook).
  useEffect(() => {
    if (!APP_ID) return;
    if (sdkListo.current) return;
    const sondeo = setInterval(() => {
      inicializar();
      if (sdkListo.current) clearInterval(sondeo);
    }, 150);
    return () => clearInterval(sondeo);
  }, [inicializar]);

  /**
   * `enApp`: el número ya se usa en WhatsApp Business y se pide la ventana de coexistencia. Sin él, la normal, para un número
   * nuevo.
   *
   * Abre el popup de Meta, captura el `code` + los IDs informativos del
   * `postMessage`, y los manda al backend para validar/guardar. Un solo
   * intento por llamada — quien llama decide si reintentar.
   */
  const conectar = useCallback((enApp = false): Promise<ResultadoConexion> => {
    return new Promise((resolve) => {
      if (!APP_ID || !CONFIG_ID) {
        resolve({ ok: false, error: 'Meta no está configurado en este entorno' });
        return;
      }
      // `sdkListo`, no `window.FB`: el objeto lo crea el script ANTES de que
      // `init()` se llame, así que su sola presencia no garantiza que
      // `FB.login` vaya a funcionar.
      if (!sdkListo.current || !window.FB) {
        resolve({ ok: false, error: 'Meta todavía se está cargando. Vuelve a intentarlo en unos segundos.' });
        return;
      }

      // Informativos y sin confianza: el servidor los revalida contra Meta antes de guardar nada.
      let datos: { wabaId?: string; phoneNumberId?: string; businessId?: string; coexistencia?: boolean } = {};
      let motivo: string | null = null;
      const onMessage = (event: MessageEvent) => {
        // Meta manda el evento desde su propio dominio — cualquier otro origen se ignora.
        if (event.origin !== 'https://www.facebook.com' && event.origin !== 'https://web.facebook.com') return;
        const ev = leerEventoRegistro(event.data);
        if (ev?.tipo === 'fin') datos = { wabaId: ev.wabaId, phoneNumberId: ev.phoneNumberId, businessId: ev.businessId, coexistencia: ev.coexistencia };
        else if (ev?.tipo === 'cancelado') motivo = ev.motivo;
      };
      window.addEventListener('message', onMessage);

      setConectando(true);
      window.FB.login(
        (response) => {
          window.removeEventListener('message', onMessage);
          (async () => {
            const code = response?.authResponse?.code;
            if (!code) {
              // Cerrar o cancelar no es un error. Si Meta dijo por qué no se puede, eso sí se enseña.
              setConectando(false);
              resolve({ ok: false, error: motivo ? `No se ha podido conectar: ${motivo}. Tu conexión actual no ha cambiado.` : '' });
              return;
            }
            if (!datos.wabaId || (!datos.phoneNumberId && !datos.coexistencia)) {
              setConectando(false);
              resolve({ ok: false, error: 'No hemos podido conectar tu WhatsApp. Vuelve a intentarlo.' });
              return;
            }
            try {
              const res = await fetch('/api/integrations/whatsapp/embedded-signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
                body: JSON.stringify({ code, ...datos }),
              });
              const data = (await res.json().catch(() => null)) as
                | { ok: true; verifiedName: string | null; displayPhoneNumber: string | null; connected?: boolean; aviso?: string | null; coexistencia?: 'si' | 'no' | 'desconocida' }
                | { ok: false; error: string }
                | null;
              if (!res.ok || !data || !data.ok) {
                const error = data && !data.ok ? data.error : 'No hemos podido conectar tu WhatsApp. Vuelve a intentarlo.';
                resolve({ ok: false, error });
                return;
              }
              resolve({
                ok: true, verifiedName: data.verifiedName, displayPhoneNumber: data.displayPhoneNumber,
                conectado: data.connected === true, aviso: data.aviso ?? null, coexistencia: data.coexistencia ?? 'desconocida',
              });
            } catch {
              resolve({ ok: false, error: 'No hemos podido conectar tu WhatsApp. Vuelve a intentarlo.' });
            } finally {
              setConectando(false);
            }
          })();
        },
        { config_id: CONFIG_ID, response_type: 'code', override_default_response_type: true, extras: { setup: {}, ...(COEXISTENCIA && enApp ? { featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' } : {}) } },
      );
    });
  }, []);

  const script = APP_ID ? (
    <Script src="https://connect.facebook.net/es_ES/sdk.js" strategy="afterInteractive" async defer crossOrigin="anonymous" onLoad={onScriptLoad} />
  ) : null;

  return { script, conectando, conectar, disponible: whatsappEmbeddedSignupConfigurado() };
}
