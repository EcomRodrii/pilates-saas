import { Iphone, Portatil } from '../dispositivos';

// Capturas reales del producto (e2e/editions-capturas.spec.ts, con datos inventados) servidas en WebP a dos anchos.

export function CapturaApp({ nombre, alt, prioridad = false }: { nombre: string; alt: string; prioridad?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- WebP ya optimizado a dos anchos, sin el optimizador de Vercel
    <img
      src={`/editions/2027/capturas/${nombre}-780.webp`}
      srcSet={`/editions/2027/capturas/${nombre}-390.webp 390w, /editions/2027/capturas/${nombre}-780.webp 780w`}
      sizes="320px" width={780} height={1688} alt={alt} loading={prioridad ? 'eager' : 'lazy'} decoding="async"
    />
  );
}

export function CapturaPanel({ nombre, alt }: { nombre: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- WebP ya optimizado a dos anchos
    <img
      src={`/editions/2027/capturas/${nombre}-1920.webp`}
      srcSet={`/editions/2027/capturas/${nombre}-1200.webp 1200w, /editions/2027/capturas/${nombre}-1920.webp 1920w`}
      sizes="(max-width: 960px) 92vw, 60vw" width={1920} height={1200} alt={alt} loading="lazy" decoding="async"
    />
  );
}

/** La app nueva en tres pantallas, en abanico. */
export function AppCapturas() {
  return (
    <div className="fe27-abanico">
      <Iphone ancho={276} className="fe27-abanico-1"><CapturaApp nombre="app-clases" alt="La pestaña Clases de la app: la semana en una fila, «Hoy» marcado y la clase reservada con su instructor y su sala" /></Iphone>
      <Iphone ancho={300} className="fe27-abanico-2"><CapturaApp nombre="app-inicio" alt="El Inicio de la app del cliente en un estudio: la próxima clase, su hora, su instructor y su sala" /></Iphone>
      <Iphone ancho={276} className="fe27-abanico-3"><CapturaApp nombre="app-membresias" alt="«Mis membresías»: el bono con las sesiones que quedan, los próximos momentos y los recibos" /></Iphone>
    </div>
  );
}

/** Una pantalla real de la app del cliente, dentro de un iPhone. */
export function MovilReal({ nombre, alt, ancho = 300 }: { nombre: string; alt: string; ancho?: number }) {
  return (
    <div className="fe27-escena-movil">
      <Iphone ancho={ancho}><CapturaApp nombre={nombre} alt={alt} /></Iphone>
    </div>
  );
}

/** Una pantalla real del panel, dentro de un portátil. */
export function PanelReal({ nombre, alt }: { nombre: string; alt: string }) {
  return (
    <div className="fe27-escena-panel">
      <Portatil><CapturaPanel nombre={nombre} alt={alt} /></Portatil>
    </div>
  );
}
