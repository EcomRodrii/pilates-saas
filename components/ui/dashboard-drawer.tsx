'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { anfitrionPortal } from '@/lib/panel-portal';
import { useDialogA11y } from './use-dialog-a11y';

// Equivalente a DashboardSheet (components/ui/dashboard-sheet.tsx) para los
// paneles laterales del dashboard — mismo problema de accesibilidad, pero
// entra deslizándose desde el borde (flex justify-end, h-full) en vez de
// aparecer como hoja centrada/inferior. Comparte la mecánica vía
// useDialogA11y.
export function DashboardDrawer({
  open,
  onClose,
  label,
  children,
  backdropClassName = 'fixed inset-0 z-50 flex justify-end bg-foreground/20',
  backdropStyle,
  sheetClassName = 'relative w-full lg:w-[420px] bg-card h-full flex flex-col shadow-[-20px_0_60px_-20px_rgba(0,0,0,0.3)]',
  sheetStyle,
  closeOnBackdropClick = true,
  // ⚠️ `true` por defecto desde 2026-09-13. Era opt-in (`false`), y opt-in quería
  // decir que cada caller tenía que acordarse — y doce no se acordaron, entre
  // ellos «Nueva clase» del calendario: el pie con el botón quedaba FUERA de la
  // ventana. Nadie pasaba `portal={false}` a propósito, y fuera del panel
  // `anfitrionPortal()` cae en `document.body`, así que `true` es seguro en
  // todas partes. Lo fija `lib/ui-paneles-en-portal.test.ts`.
  portal = true,
  desdeAbajo = false,
  flotante = false,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
  backdropClassName?: string;
  backdropStyle?: React.CSSProperties;
  sheetClassName?: string;
  sheetStyle?: React.CSSProperties;
  closeOnBackdropClick?: boolean;
  /**
   * Renderiza en `document.body` en vez de donde vive el caller.
   *
   * ⚠️ **Cualquier panel abierto desde una página del dashboard lo necesita.**
   * Históricamente, `PanelPageTransition` envolvía cada página en
   * `.panel-page-in`, con `fill-mode: both` sobre un fotograma final
   * `transform: none` — y "none" ANIMADO computa a `matrix(1, 0, 0, 1, 0, 0)`,
   * que sigue creando un containing block: el `fixed inset-0` de aquí se
   * anclaba a la caja de la página (medido en /configuración: 343×848 dentro de
   * un viewport de 375×812, 56px más abajo). Desde que el cambio de sección va
   * con View Transitions ese transform ya no existe, pero el portal se queda:
   * cualquier ancestro con transform/filter/backdrop-filter (la topbar lleva
   * `backdrop-blur`) provoca lo mismo, y un panel no debe depender de que
   * ninguna página lo tenga.
   *
   * Mismo problema y mismo remedio que `DashboardSheet`, que ya traía esta
   * prop; allí el sospechoso anotado era el `backdrop-blur` de la topbar.
   */
  portal?: boolean;
  /** Hoja que sube desde abajo (el móvil) en vez de entrar por el lado. */
  desdeAbajo?: boolean;
  /** Hoja separada del borde y con esquinas redondeadas (los formularios de crear/editar). */
  flotante?: boolean;
}) {
  const { sheetRef } = useDialogA11y({ open, onClose });

  // Se queda montado un instante más al cerrar, para que la animación de
  // salida se vea — con `if (!open) return null` a secas, el panel
  // desaparecía de golpe en vez de deslizarse. prefers-reduced-motion ya
  // acorta estas animaciones a ~0 vía globals.css, así que no hace falta
  // duplicar esa comprobación aquí.
  const [rendered, setRendered] = useState(open);
  const [cerrando, setCerrando] = useState(false);

  // Ajuste en render (no efecto) sobre el CAMBIO de `open`: es lo que documenta
  // React para reaccionar a que una prop cambie. Con efecto, al abrir se
  // pintaba un frame sin el panel —`rendered` seguía en false— y la animación
  // de entrada arrancaba un fotograma tarde.
  const [abiertoPrevio, setAbiertoPrevio] = useState(open);
  if (open !== abiertoPrevio) {
    setAbiertoPrevio(open);
    if (open) { setRendered(true); setCerrando(false); }
    else if (rendered) setCerrando(true);
  }

  if (!rendered) return null;

  const contenido = (
    <div
      className={`${backdropClassName} ${cerrando ? 'animate-drawer-backdrop-out' : 'animate-drawer-backdrop-in'}`}
      style={backdropStyle}
      onClick={closeOnBackdropClick ? onClose : undefined}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`${sheetClassName} ${desdeAbajo
          ? (cerrando ? 'animate-drawer-up-out' : 'animate-drawer-up-in')
          : flotante
            ? (cerrando ? 'animate-drawer-flotante-out' : 'animate-drawer-flotante-in')
            : (cerrando ? 'animate-drawer-sheet-out' : 'animate-drawer-sheet-in')}`}
        style={sheetStyle}
        onClick={e => e.stopPropagation()}
        onAnimationEnd={() => { if (cerrando) setRendered(false); }}
      >
        {children}
      </div>
    </div>
  );

  return portal ? createPortal(contenido, anfitrionPortal()) : contenido;
}
