'use client';

import { useEffect } from 'react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { renovarSuscripcionPush } from '@/lib/student/push';
import { scopeDe } from '@/lib/student/sw-registro';
import { enVistaPreviaDelPanel } from '@/lib/student/vista-previa-panel';
import { AVISOS_CONCEDIDOS, esAppNativa } from '@/lib/nativo/puente';
import { capturarInstalacion } from '@/lib/student/instalar-prompt';

/**
 * Registra el service worker para la app de la alumna.
 *
 * Hasta ahora `/sw.js` solo se registraba dentro de `activarPush()`
 * (lib/notifications/push-client.ts:45), y su único llamador es la pantalla de
 * preferencias del PANEL: una alumna nunca llegaba a registrarlo, así que ni
 * había caché ni podía recibir avisos aunque los tuviera concedidos.
 *
 * Aquí se registra sin pedir permiso de notificaciones — son dos cosas
 * distintas y mezclarlas es lo que hace que las apps pidan permiso nada más
 * abrir. El permiso se pide cuando la alumna active los avisos, y `activarPush`
 * reutiliza este mismo registro.
 *
 * `scope` acotado a la app del estudio: sin eso el SW controlaría también el
 * panel y la landing, que no lo esperan.
 */
export function RegistroSW({ slug, studioId }: { slug: string; studioId: string }) {
  // Guarda el aviso de «instalar» del navegador desde que se abre la app (Chrome lo
  // lanza una vez y pronto; ver `lib/student/instalar-prompt.ts`). No pide nada a la alumna.
  useEffect(() => {
    if (esAppNativa() || enVistaPreviaDelPanel()) return;
    return capturarInstalacion();
  }, []);

  useEffect(() => {
    // En la app de iOS no hay service worker (ni hace falta caché): los avisos van
    // por APNs y se renuevan aquí igual que en la web.
    if (esAppNativa()) {
      void renovarSuscripcionPush(studioId, slug);
      const { data: sus } = supabasePortal.auth.onAuthStateChange((evento) => {
        if (evento === 'SIGNED_IN') void renovarSuscripcionPush(studioId, slug);
      });
      // Si acaba de aceptar el diálogo en esta misma pantalla, el iPhone se registra ya.
      const alConceder = () => { void renovarSuscripcionPush(studioId, slug); };
      window.addEventListener(AVISOS_CONCEDIDOS, alConceder);
      return () => { window.removeEventListener(AVISOS_CONCEDIDOS, alConceder); sus.subscription.unsubscribe(); };
    }
    if (!('serviceWorker' in navigator)) return;
    // En desarrollo el SW cachea el HTML de Next y las recargas dejan de
    // reflejar los cambios; no aporta nada y confunde mucho.
    if (process.env.NODE_ENV !== 'production') return;
    // Dentro de la vista previa de «Apariencia de tu app» (un iframe del panel)
    // no: registraría la app en el navegador de la propietaria y su caché
    // podría servirle la versión de antes mientras prueba estilos.
    if (enVistaPreviaDelPanel()) return;

    const scope = scopeDe(slug);
    navigator.serviceWorker.register('/sw.js', { scope })
      // Con el SW listo, se renueva la suscripción de este dispositivo si
      // la tiene (lib/student/push.ts). Vale para la alumna y la instructora:
      // las dos usan esta misma app.
      .then(() => {
        // La portada (`/portal/<slug>`, el `start_url` de la app instalada) queda
        // FUERA del scope con barra: sin este segundo registro no abría sin
        // conexión. Va después y aparte: la suscripción push sigue en el de la
        // barra, que es el que encuentra `getRegistration` (scope más largo).
        navigator.serviceWorker.register('/sw.js', { scope: scope.slice(0, -1) }).catch(() => {});
        return renovarSuscripcionPush(studioId, slug);
      })
      .catch(() => {
        // Un registro fallido no puede tumbar la app: sin SW simplemente no hay
        // caché ni push, y todo lo demás sigue funcionando contra la red.
      });
    // Iniciar sesión sin recargar la página (lo normal en una PWA): al cerrar
    // sesión se soltó el dispositivo, y sin esto no volvería a registrarse hasta
    // la próxima vez que se abra la app.
    const { data: sus } = supabasePortal.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_IN') void renovarSuscripcionPush(studioId, slug);
    });
    return () => sus.subscription.unsubscribe();
  }, [slug, studioId]);

  return null;
}
