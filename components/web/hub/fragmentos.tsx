import type { ReactNode } from 'react';
import { AppAlumna } from '@/components/web/home/piezas';
import { Foto, type NombreFoto } from '@/components/home-nueva/foto';

// ─────────────────────────────────────────────────────────────────────────────
// Las pantallas de los índices (/funcionalidades y /soluciones). Hasta el 24-dic-2026 eran dibujos hechos con HTML; ahora son capturas del
// panel y de la app de verdad (e2e/landing-panel-capturas.spec.ts y e2e/landing-capturas.spec.ts), ampliadas y sin el menú lateral para
// que se lean al tamaño de una tarjeta. Al rehacer las capturas se actualizan solas.
//
// Los nombres, las horas y las cifras son de un estudio INVENTADO. Todo va `aria-hidden` dentro de un <figure> con su descripción: un
// lector de pantalla no debe leer cifras de ejemplo como si fueran de su estudio. Server Components: nada de esto entra en el JavaScript.
// ─────────────────────────────────────────────────────────────────────────────

function Escena({ descripcion, clase, children }: { descripcion: string; clase: string; children: ReactNode }) {
  return (
    <figure className={`hx-fig ${clase}`}>
      <div className="hx-fig-piezas" aria-hidden="true">{children}</div>
      <figcaption className="hx-oculto">{descripcion}</figcaption>
    </figure>
  );
}

const Pantalla = ({ foto, descripcion }: { foto: NombreFoto; descripcion: string }) => (
  <Escena clase="hx-fig--panel" descripcion={descripcion}><Foto nombre={foto} sizes="(max-width: 1000px) 160vw, 1080px" /></Escena>
);

export const EscenaReservas = () => <Pantalla foto="productoCalendario" descripcion="El calendario de la semana en el panel de Tentare, con datos de ejemplo: cada clase con su sala, su instructor y las plazas ocupadas." />;
export const EscenaCobros = () => <Pantalla foto="productoCobros" descripcion="La pantalla de cobros del panel de Tentare, con datos de ejemplo: lo cobrado este mes, lo que está pendiente y las próximas cuotas." />;
export const EscenaEquipo = () => <Pantalla foto="productoEquipo" descripcion="La pantalla de equipo del panel de Tentare, con datos de ejemplo: cada instructor con sus clases de la semana y su ocupación." />;
export const EscenaInformes = () => <Pantalla foto="productoInformes" descripcion="Los informes del panel de Tentare, con datos de ejemplo: ingresos, ocupación y clientes comparados con el mes anterior." />;

/** Clientes y app: la app del cliente con la marca de su estudio. */
export const EscenaAlumnas = () => (
  <Escena clase="hx-fig--app" descripcion="La app del cliente con la marca de su estudio, en un iPhone y con datos de ejemplo: las sesiones que le quedan en su bono, su próxima clase y sus recibos.">
    <AppAlumna captura="miPlan" escala={0.74} />
  </Escena>
);
