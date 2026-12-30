'use client';

// Informes en el teléfono (diseño aprobado): los cinco temas en el título, el periodo debajo y cada bloque en su tarjeta. Los
// cálculos y los bloques son los de `app/(dashboard)/informes/page.tsx`; al imprimir salen los cinco, como en el ordenador.

import { useId, useState, type ReactNode } from 'react';
import { Ellipsis, Info } from 'lucide-react';
import { Aviso, BotonCabecera, Cabecera, HojaAcciones, Pantalla, Tarjeta, type Accion } from '@/components/movil/piezas';

export function InformesMovil({ vistas, vista, alElegir, acciones, periodo, actualizado, descargando, incompletos, children }: {
  vistas: ReadonlyArray<{ id: string; nombre: string }>; vista: string; alElegir: (id: string) => void; acciones: readonly Accion[];
  periodo: ReactNode; actualizado: string; descargando?: string; incompletos: boolean; children: ReactNode;
}) {
  const [mas, setMas] = useState(false);
  const elegida = vistas.find((v) => v.id === vista);
  return (
    <Pantalla data-tour="informes-vista">
      <div className="mv-fuera-del-papel">
        <Cabecera
          titulo={vista === 'resumen' ? 'Informes' : elegida?.nombre ?? 'Informes'} vista={vista}
          vistas={vistas.map((v) => ({ id: v.id, texto: v.nombre, alElegir: () => alElegir(v.id) }))}
        >
          <BotonCabecera etiqueta="Más acciones" Icono={Ellipsis} aria-busy={descargando === 'loading'} onClick={() => setMas(true)} />
        </Cabecera>
        <HojaAcciones abierta={mas} titulo="Informes" sub={`Se actualizó hoy a las ${actualizado}`} acciones={acciones} alCerrar={() => setMas(false)} />
        {periodo}
        {descargando === 'loading' && <p role="status" className="mv-gris">Preparando la descarga…</p>}
      </div>
      {incompletos && (
        <Aviso tono="amarillo">
          Algunos datos no se han podido cargar del todo por un fallo de conexión: las cifras de esta página pueden estar incompletas. Recarga la página; si sigue pasando, contacta con soporte.
        </Aviso>
      )}
      <div className="mv-adapta mv-informe">{children}</div>
    </Pantalla>
  );
}

export interface HechoMovil { que: ReactNode; cuanto: ReactNode; dif?: number | null; difTexto?: ReactNode; nota?: ReactNode; barra?: number; apagado?: boolean }

/** Cifras de una tarjeta, una por renglón: el valor a la derecha y, debajo, su diferencia y (si la lleva) su barra. */
export function HechosMovil({ hechos, etiqueta, ...resto }: { hechos: readonly HechoMovil[]; etiqueta?: string; 'data-testid'?: string }) {
  return (
    <Tarjeta rayas etiqueta={etiqueta} {...resto}>
      {hechos.map((h, i) => (
        <div key={i} className="mv-hecho" data-apagado={h.apagado || undefined}>
          <span>{h.que}</span><strong>{h.cuanto}</strong>
          {(h.nota || h.dif != null) && <small>{h.nota}</small>}
          {h.dif != null && <em data-mal={h.dif < 0 || undefined} data-neutra={h.dif === 0 || undefined}>{h.difTexto}</em>}
          {h.barra != null && <i aria-hidden><b style={{ width: `${Math.max(0, Math.min(100, h.barra))}%` }} /></i>}
        </div>
      ))}
    </Tarjeta>
  );
}

/** Las cuatro cifras del periodo. */
export function TitularMovil({ hechos }: { hechos: readonly HechoMovil[] }) {
  return <HechosMovil hechos={hechos} data-testid="informe-titular" etiqueta="Las cifras del periodo" />;
}

/** Título de una parte del informe, con lo que cuenta a un toque. */
export function ParteMovil({ titulo, n, explicacion, children, ...resto }: { titulo: string; n?: number; explicacion?: ReactNode; children: ReactNode; 'data-testid'?: string }) {
  const [abierta, setAbierta] = useState(false);
  const id = useId();
  return (
    <div {...resto}>
      <div className="mv-seccion mv-parte">
        <h3>{titulo}</h3>{n != null && <span data-n>{n}</span>}
        {explicacion && <button type="button" className="pm-info" aria-label={`Qué cuenta «${titulo}»`} aria-expanded={abierta} aria-controls={id} onClick={() => setAbierta((v) => !v)}><Info size={18} aria-hidden /></button>}
      </div>
      {explicacion && <p id={id} hidden={!abierta} className="mv-nota">{explicacion}</p>}
      {children}
    </div>
  );
}
