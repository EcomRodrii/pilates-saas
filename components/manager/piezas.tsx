'use client';

// Las piezas de Tentare Manager. Una sola jerarquía por pantalla: título grande, listas planas agrupadas
// (como Ajustes de iOS) y nada de tarjetas dentro de tarjetas, iconos en cajas ni textos de ayuda fijos.
// Colores, radios, sombras y tiempos: los del panel (Polaris 2, `app/estilos/panel-sistema.css`).

import { useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { horaEnZona } from '@/lib/student/agenda-instructora';
import { enCurso } from '@/lib/gestion/agenda-reglas';
import { hayPantallaAnterior } from './recorrido';
import type { ClaseGestion } from '@/lib/gestion/cliente';

export function Cabecera({ titulo, sub, atras, accion }: {
  titulo: string; sub?: string | null; atras?: boolean; accion?: ReactNode;
}) {
  const router = useRouter();
  return (
    <header className="gm-cabecera">
      {atras && (
        <button
          type="button"
          className="gm-atras"
          onClick={() => (hayPantallaAnterior() ? router.back() : router.replace(INICIO_MANAGER))}
        >
          <ChevronLeft aria-hidden size={22} strokeWidth={2.2} />
          Atrás
        </button>
      )}
      <div className="gm-cabecera-fila">
        <h1 className="gm-titulo">{titulo}</h1>
        {accion}
      </div>
      {sub && <p className="gm-sub">{sub}</p>}
    </header>
  );
}

/** Una línea cuando lo que se ve no está al día. Sin red no es un error: se dice desde cuándo es. */
export function AvisoLectura({ error, leidoEn, sinRed, alReintentar }: {
  error: 'sin-red' | 'servidor' | null; leidoEn: number | null; sinRed?: boolean; alReintentar: () => void;
}) {
  if (!error && !sinRed) return null;
  const desde = leidoEn ? ` · datos de las ${horaEnZona(new Date(leidoEn).toISOString())}` : '';
  return (
    <p className="gm-aviso" role="status">
      {error === 'servidor' ? 'No se ha podido actualizar' : `Sin conexión${desde}`}
      <button type="button" className="gm-enlace" onClick={alReintentar}>Reintentar</button>
    </p>
  );
}

export function Seccion({ titulo, children, etiqueta }: { titulo?: string; children: ReactNode; etiqueta?: string }) {
  return (
    <section className="gm-seccion" aria-label={titulo ?? etiqueta}>
      {titulo && <h2 className="gm-seccion-titulo">{titulo}</h2>}
      <ul className="gm-lista">{children}</ul>
    </section>
  );
}

export function Vacio({ titulo, texto, children }: { titulo: string; texto?: string; children?: ReactNode }) {
  return (
    <div className="gm-vacio">
      <p className="gm-vacio-titulo">{titulo}</p>
      {texto && <p className="gm-vacio-texto">{texto}</p>}
      {children}
    </div>
  );
}

export function Esqueleto({ filas = 4 }: { filas?: number }) {
  return (
    <ul className="gm-lista gm-esqueleto" aria-hidden>
      {Array.from({ length: filas }, (_, i) => <li key={i} className="gm-fila"><span /></li>)}
    </ul>
  );
}

/**
 * Una clase en una lista: hora a la izquierda, qué y quién en medio, plazas a la derecha.
 * `ocupacion`: «6/8» (quien lleva el negocio y la instructora) o «6 reservas» (recepción, que no mira cifras).
 */
export function FilaClase({ clase, ahoraMs, conInstructora, ocupacion, soloLectura }: {
  clase: ClaseGestion; ahoraMs: number; conInstructora: boolean; ocupacion: 'plazas' | 'reservas';
  /** Calendario general del instructor: se ve, pero no se abre (la clase puede no ser suya). */
  soloLectura?: boolean;
}) {
  const vivo = enCurso(clase, ahoraMs);
  const detalle = [conInstructora ? clase.instructora : null, clase.sala].filter(Boolean).join(' · ');
  const derecha = clase.cancelada ? 'Cancelada'
    : ocupacion === 'plazas' ? `${clase.confirmadas}/${clase.aforo}`
      : `${clase.confirmadas} ${clase.confirmadas === 1 ? 'reserva' : 'reservas'}`;
  const contenido = (
    <>
        <span className="gm-hora">
          <span>{clase.hora}</span>
          <span className="gm-hora-fin">{clase.horaFin}</span>
        </span>
        <span className="gm-fila-centro">
          <span className="gm-fila-titulo">
            {clase.color && <span className="gm-punto" style={{ background: clase.color }} aria-hidden />}
            {clase.tipo}
          </span>
          {(detalle || vivo) && (
            <span className="gm-fila-detalle">
              {vivo && <span className="gm-en-curso">En curso</span>}
              {vivo && detalle ? ' · ' : ''}
              {detalle}
            </span>
          )}
        </span>
        <span className="gm-fila-dato gm-num">
          {derecha}
          {!clase.cancelada && clase.enEspera > 0 && <span className="gm-fila-espera">+{clase.enEspera} en espera</span>}
        </span>
        {!soloLectura && <ChevronRight aria-hidden className="gm-chevron" size={18} />}
    </>
  );
  const props = { className: 'gm-fila gm-fila-clase', 'data-cancelada': clase.cancelada || undefined, 'data-testid': 'clase-manager' };
  return (
    <li>
      {soloLectura ? <div {...props}>{contenido}</div> : <Link href={`/manager/clase/${clase.id}`} {...props}>{contenido}</Link>}
    </li>
  );
}

export interface AccionHoja { texto: string; peligro?: boolean; alElegir: () => void }

/**
 * Hoja de acciones de iOS: lo que se puede hacer con una fila, y «Cancelar». Con `<dialog>` nativo: foco
 * dentro, Esc cierra y el fondo no se toca mientras está abierta.
 */
export function HojaAcciones({ abierta, titulo, sub, acciones, alCerrar, textoCerrar = 'Cancelar' }: {
  abierta: boolean; titulo: string; sub?: string; acciones: AccionHoja[]; alCerrar: () => void;
  /** Para cuando «Cancelar» sería ambiguo (la propia acción es cancelar algo). */
  textoCerrar?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierta && !d.open) d.showModal();
    if (!abierta && d.open) d.close();
  }, [abierta]);
  return (
    <dialog
      ref={ref}
      className="gm-hoja"
      aria-label={titulo}
      onClose={alCerrar}
      onClick={(e) => { if (e.target === e.currentTarget) alCerrar(); }}
    >
      <div className="gm-hoja-grupo">
        <div className="gm-hoja-cabecera">
          <p className="gm-hoja-titulo">{titulo}</p>
          {sub && <p className="gm-hoja-sub">{sub}</p>}
        </div>
        {acciones.map((a) => (
          <button
            key={a.texto}
            type="button"
            className="gm-hoja-accion"
            data-peligro={a.peligro || undefined}
            onClick={() => { alCerrar(); a.alElegir(); }}
          >
            {a.texto}
          </button>
        ))}
      </div>
      <button type="button" className="gm-hoja-accion gm-hoja-cancelar" onClick={alCerrar}>{textoCerrar}</button>
    </dialog>
  );
}
