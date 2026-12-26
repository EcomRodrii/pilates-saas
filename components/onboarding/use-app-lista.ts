'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que hace la pantalla que enseña su app recién puesta en marcha, sin cómo se
// ve: la usan «Tu estudio ya puede recibir reservas» (listo-para-reservar.tsx) y
// el «¡Listo!» del alta (components/alta-nueva/foco/pantalla-lista.tsx).
//
//   · Si un cliente nuevo puede reservar YA lo dice el servidor, y solo entonces
//     se promete.
//   · El enlace que se reparte es el de LA APP, nunca el de la página de reservas
//     (lib/enlaces-estudio.ts), y copiarlo, mandarlo o bajar su QR se apunta en el
//     embudo del alta.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from 'react';
import { origenPublico } from '@/lib/legal-info';
import { copiarAlPortapapeles } from '@/lib/utils';
import { useStudio } from '@/lib/studio-context';
import { avisoVentaOnline } from '@/lib/onboarding';
import {
  avisoListo, finalDelParrafo, leerRespuestaPuedeReservar, type RespuestaPuedeReservar,
} from '@/lib/onboarding/puede-reservar';
import { authHeader } from '@/lib/api-client';
import { rutaApp } from '@/lib/enlaces-estudio';
import { capturarEvento } from '@/lib/posthog-cliente';
import { apuntarEnlaceCompartido } from '@/lib/alta/embudo-cliente';
import { useRol } from '@/lib/permisos';

export function useAppLista({ slug, nombreEstudio, veredicto }: {
  slug: string;
  nombreEstudio: string;
  /**
   * La respuesta de `puedeReservarEnServidor` que ya trae quien publicó la
   * clase. Con ella no se vuelve a preguntar; sin ella (`undefined`), se
   * pregunta como siempre.
   */
  veredicto?: RespuestaPuedeReservar;
}) {
  const [copiado, setCopiado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // La frase grande dice «ya puede recibir reservas». Si una alumna nueva no va
  // a poder (exige bono, hay tarifas activas y no hay Stripe), se dice aquí
  // mismo, antes de que copie el enlace y lo mande (evaluación del 13-sep).
  const { studio, planesTarifa } = useStudio();
  // El embudo del alta es el de la propietaria (app/api/alta/paso solo la
  // admite a ella): quien no lo es no manda nada que se vaya a rechazar.
  const esPropietaria = useRol() === 'PROPIETARIO';
  const aviso = studio ? avisoVentaOnline({
    stripeAccountId: studio.stripeAccountId,
    reservaExigirPlan: studio.reservaExigirPlan ?? true,
    numPlanesActivos: planesTarifa.filter(p => p.activo).length,
  }) : null;

  // ⚠️ Pero ese aviso es una heurística del cliente, y se equivocaba justo en el
  // caso que más duele: con Stripe conectado y la verificación a medias
  // (`charges_enabled` en false) callaba, y la pantalla prometía «cualquiera con
  // este enlace puede reservar» mientras el «¿Lista para abrir?» de Inicio decía
  // que Stripe aún no cobra. Quien lo decide ahora es el servidor, con las mismas
  // reglas que la reserva de verdad; el aviso del cliente solo se queda mientras
  // contesta, o si no ha podido comprobarlo.
  const [srv, setSrv] = useState<RespuestaPuedeReservar | null>(veredicto ?? null);
  const traeVeredicto = veredicto !== undefined;
  useEffect(() => {
    if (traeVeredicto) return;
    const ctrl = new AbortController();
    authHeader()
      .then(headers => fetch('/api/onboarding/puede-reservar', { headers, signal: ctrl.signal }))
      .then(async res => leerRespuestaPuedeReservar(res.ok ? await res.json().catch(() => null) : null))
      .catch(() => leerRespuestaPuedeReservar(null))
      .then(r => { if (!ctrl.signal.aborted) setSrv(r); });
    return () => ctrl.abort();
  }, [traeVeredicto]);

  // `window.location.origin` y no una variable de entorno: el enlace que se
  // copia tiene que ser el del sitio donde ESTÁ, no el de producción cuando
  // alguien lo prueba en otro dominio.
  const url = typeof window === 'undefined' ? rutaApp(slug) : `${origenPublico(window.location.origin)}${rutaApp(slug)}`;

  const copiar = useCallback(async () => {
    setError(null);
    if (await copiarAlPortapapeles(url)) {
      capturarEvento('enlace_compartido', { via: 'copiar' });
      if (esPropietaria) apuntarEnlaceCompartido('copiar');
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
      return;
    }
    // ⚠️ Sin feedback falso de éxito: el portapapeles falla de verdad en
    // Safari fuera de un gesto y en contextos no seguros, y decir «Copiado»
    // con el portapapeles vacío es peor que no decir nada.
    setError('No hemos podido copiar. Selecciona el enlace y cópialo a mano.');
  }, [url, esPropietaria]);

  // La hoja nativa de compartir (WhatsApp, Instagram, Mensajes…) solo donde es
  // lo natural: un móvil o una tableta. En escritorio existe a medias y un
  // botón «Compartir» que abre un menú raro es peor que copiar. Quien usa esto
  // solo se pinta en el navegador (va por portal), así que no hay SSR aquí.
  const puedeCompartirNativo = typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  const compartir = useCallback(async () => {
    setError(null);
    try {
      await navigator.share({
        title: nombreEstudio,
        text: `¡Ya tienes la app de ${nombreEstudio}! Entra con tu email y reserva tus clases.`,
        url,
      });
      capturarEvento('enlace_compartido', { via: 'nativo' });
      if (esPropietaria) apuntarEnlaceCompartido('compartir');
    } catch (e) {
      // Cerrar la hoja sin elegir nada NO es un fallo, y no cuenta como compartido.
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError('No hemos podido abrir el menú de compartir. Copia el enlace y pégalo donde quieras.');
    }
  }, [url, nombreEstudio, esPropietaria]);

  return {
    /** El servidor ha comprobado que un cliente nuevo puede reservar. */
    comprobado: srv?.estado === 'SI',
    /** Publicada, pero con la página oculta: no la ve nadie de fuera. */
    oculta: srv?.estado === 'NO' && srv.motivo === 'PAGINA_OCULTA',
    aviso: avisoListo(srv, aviso),
    finalParrafo: finalDelParrafo(srv, aviso),
    url, error, copiado, copiar, puedeCompartirNativo, compartir,
    // wa.me y no la Web Share API: en escritorio no existe en medio navegador, y
    // WhatsApp es donde una propietaria de estudio ya tiene el grupo de sus alumnas.
    enlaceWhatsApp: `https://wa.me/?text=${encodeURIComponent(
      `¡Ya tienes la app de ${nombreEstudio}! Entra aquí con tu email y reserva tus clases: ${url}`,
    )}`,
    apuntarWhatsApp: () => {
      capturarEvento('enlace_compartido', { via: 'whatsapp' });
      if (esPropietaria) apuntarEnlaceCompartido('whatsapp');
    },
    apuntarQr: () => { if (esPropietaria) apuntarEnlaceCompartido('qr'); },
  };
}
