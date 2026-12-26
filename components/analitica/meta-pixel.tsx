'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { guardarDecision, decisionGuardada, seguirRuta } from '@/lib/meta-pixel-cliente';
import { EVENTO_DECISION, hostConPixel, rutaConPixel } from '@/lib/meta-pixel-reglas';
import './aviso-cookies.css';

// Qué se ve y qué se mide viene de UNA lectura: 'servidor' (aún sin navegador),
// 'apagado' (previews, local), 'pendiente' (sin decisión) o la decisión.
type Estado = 'servidor' | 'apagado' | 'pendiente' | 'si' | 'no';

function suscribir(avisar: () => void): () => void {
  window.addEventListener(EVENTO_DECISION, avisar);
  window.addEventListener('storage', avisar);
  return () => {
    window.removeEventListener(EVENTO_DECISION, avisar);
    window.removeEventListener('storage', avisar);
  };
}

function leer(): Estado {
  if (!hostConPixel(window.location.hostname)) return 'apagado';
  return decisionGuardada() ?? 'pendiente';
}

function useEstado(): Estado {
  return useSyncExternalStore(suscribir, leer, (): Estado => 'servidor');
}

/** «Rechazar» y «Aceptar», idénticos: ver aviso-cookies.css. */
function Botones({ ruta }: { ruta: string }) {
  return (
    <div className="ac-botones">
      <button type="button" className="ac-boton" onClick={() => guardarDecision('no', ruta)}>Rechazar</button>
      <button type="button" className="ac-boton" onClick={() => guardarDecision('si', ruta)}>Aceptar</button>
    </div>
  );
}

/** Una galleta con un mordisco y, de pepitas, las tres cápsulas del logo. */
function Galleta() {
  return (
    <svg className="ac-galleta" viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="ac-masa" x1="6" y1="4" x2="38" y2="42" gradientUnits="userSpaceOnUse"><stop stopColor="#ffe3c9" /><stop offset="1" stopColor="#ffb7cb" /></linearGradient>
        <linearGradient id="ac-pepita" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ff6fb0" /><stop offset="1" stopColor="#d81b78" /></linearGradient>
      </defs>
      <path d="M22 3a19 19 0 1 0 19 19.6 6.6 6.6 0 0 1-7.7-5.4 6.6 6.6 0 0 1-6.1-7.5A6.6 6.6 0 0 1 22 3Z" fill="url(#ac-masa)" />
      <g fill="url(#ac-pepita)">
        <rect x="11.5" y="13" width="5.4" height="11" rx="2.7" transform="rotate(38 14.2 18.5)" />
        <rect x="19.3" y="19.5" width="5.4" height="11" rx="2.7" transform="rotate(38 22 25)" />
        <rect x="27.8" y="24.5" width="5.4" height="11" rx="2.7" transform="rotate(38 30.5 30)" />
      </g>
    </svg>
  );
}

/**
 * Punto de montaje del píxel de Meta (root layout). Toda la decisión —dónde,
 * quién y con qué permiso— vive en `lib/meta-pixel-reglas.ts`.
 *
 * El aviso sale solo en las rutas que se miden y mientras no haya decisión;
 * cambiarla después se hace desde `/cookies` (`PreferenciasPublicidad`).
 */
export function MetaPixel() {
  const pathname = usePathname() ?? '/';
  const estado = useEstado();

  useEffect(() => { seguirRuta(pathname); }, [pathname, estado]);

  const visible = estado === 'pendiente' && rutaConPixel(pathname);
  const aviso = useRef<HTMLDivElement>(null);

  // ⚠️ El aviso es `fixed` y se pintaba ENCIMA del contenido: en un iPhone dentro
  // del navegador de un anuncio (390×664) quedaba justo sobre el botón
  // «Continuar» del paso 1 del alta (medido con `elementFromPoint`: devolvía el
  // aviso, no el botón). Mientras se ve, la página reserva su alto al final para
  // que todo se pueda subir por encima de él; al decidir, se devuelve.
  useEffect(() => {
    const el = aviso.current;
    if (!visible || !el) return;
    const previo = document.body.style.paddingBottom;
    const ajustar = () => { document.body.style.paddingBottom = `${el.offsetHeight + 24}px`; };
    ajustar();
    const observador = new ResizeObserver(ajustar);
    observador.observe(el);
    return () => {
      observador.disconnect();
      document.body.style.paddingBottom = previo;
    };
  }, [visible]);

  if (!visible) return null;
  return (
    <div
      ref={aviso}
      role="region"
      aria-label="Cookies de publicidad"
      className="ac ac--flotante"
    >
      <div className="ac-cuerpo">
        <Galleta />
        <div>
          <p className="ac-titulo">¿Nos aceptas una cookie?</p>
          <p className="ac-texto">
            Es de Meta y nos dice qué anuncios nos traen estudios. Solo si aceptas.{' '}
            <Link href="/cookies">Más detalles</Link>
          </p>
        </div>
      </div>
      <Botones ruta={pathname} />
    </div>
  );
}

/** Para `/cookies`: retirar o dar el permiso con la misma facilidad que se dio. */
export function PreferenciasPublicidad() {
  const estado = useEstado();
  if (estado === 'servidor' || estado === 'apagado') return null;
  const texto =
    estado === 'si' ? 'Ahora mismo: aceptadas.'
    : estado === 'no' ? 'Ahora mismo: rechazadas.'
    : 'Ahora mismo: sin decidir (no se usa ninguna).';
  return (
    <div className="not-prose ac ac--preferencias">
      <p className="ac-titulo">Cookie de publicidad de Meta</p>
      <p className="ac-texto">{texto}</p>
      <Botones ruta="/cookies" />
    </div>
  );
}
