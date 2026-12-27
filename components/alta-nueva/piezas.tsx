'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Las piezas de «Tu primera clase» sobre el Calendario: los campos, la cabecera
// y el error al guardar. Con los tokens de la marca: nada de color escrito a mano.
// ─────────────────────────────────────────────────────────────────────────────

import { WhatsAppIcon } from '@/components/icons/brand-icons';
import { SOPORTE_WHATSAPP } from '@/components/layout/whatsapp-fab';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';

export const CLASE_CAMPO =
  'h-11 w-full rounded-xl border border-input bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-[15px]';
export const CLASE_ETIQUETA = 'text-[14px] font-semibold text-foreground';
export const CLASE_AYUDA = 'mt-1 text-[13px] leading-[18px] text-muted-foreground';
export const CLASE_ERROR = 'mt-1 text-[13px] font-medium leading-[18px] text-destructive';

/** La etiqueta, el titular y la frase. */
export function CabeceraPaso({ etiqueta, titulo, sub, tituloRef }: {
  etiqueta: string;
  titulo: string;
  sub?: React.ReactNode;
  tituloRef?: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="mt-7 min-w-0">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground" data-testid="etiqueta-paso">{etiqueta}</p>
        <h1 ref={tituloRef} tabIndex={-1} className="mt-2 text-[26px] font-semibold leading-[31px] tracking-[-0.02em] text-foreground outline-none sm:text-[31px] sm:leading-9">
          {titulo}
        </h1>
        {sub && <p className="mt-2.5 max-w-[48ch] text-[16px] leading-[25px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** «¿Dudas? Escríbenos · Te responde una persona»: el WhatsApp de soporte, el mismo de Primeros pasos (decisión D5). */
export function WhatsAppPersona({ nombreEstudio }: { nombreEstudio: string }) {
  const href = enlaceWhatsApp(SOPORTE_WHATSAPP, `Hola, soy de ${nombreEstudio || 'mi estudio'} y estoy poniendo en marcha Tentare:`);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-10 items-center gap-2.5 rounded-full border border-border bg-card px-3 py-1.5 text-[14px] font-medium leading-[17px] text-foreground shadow-xs transition-colors hover:bg-muted sm:pl-3 sm:pr-4"
    >
      <WhatsAppIcon size={18} />
      <span>
        <span className="sm:hidden">¿Dudas?</span>
        <span className="hidden sm:inline">¿Dudas? Escríbenos</span>
        <small className="hidden text-[12px] font-normal leading-[15px] text-muted-foreground sm:block">Te responde una persona</small>
      </span>
    </a>
  );
}

/** Un mensaje de error de guardado, para lectores de pantalla también. */
export function ErrorGuardado({ mensaje }: { mensaje: string | null }) {
  if (!mensaje) return null;
  return (
    <p role="alert" data-testid="error-guardar" className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-[13.5px] leading-5 text-destructive">
      {mensaje}
    </p>
  );
}
