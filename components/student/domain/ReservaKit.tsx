'use client';

import { useId, useState, type ReactNode } from 'react';
import { CaraInstructora } from '@/components/student/domain/InstructorCard';
import { CabeceraDePantalla } from '@/components/student/ui/Sheet';
import { Icono, type NombreIcono } from '@/components/student/ui/Icono';
import { diaCorto, horaCorta, textoDuracion } from '@/lib/student/ficha-clase-textos';
import type { Instructora } from '@/lib/student/tipos';

// Las piezas de la pantalla «Reserva» (la de la referencia): las comparten la de reservar con lo que tiene
// (`HojaReserva`), la de pagar y reservar (`HojaPagarYReservar`) y su carga, para que sean la MISMA pantalla a la vista.

/** La clase de la pantalla, con lo que pinta su tarjeta de arriba (lo opcional, si se sabe). */
export type ClaseDeLaReserva = {
  id: string; nombre: string; fecha: string; hora: string;
  duracionMin?: number | null; instructora?: string | null; lugar?: string | null; foto?: string | null;
  /** Quien la da, con su cara: va junto al nombre. */
  quien?: Instructora | null;
  /** Minutos para aceptar una plaza que se libera; 0 = se entra sola. */
  plazoEsperaMin?: number;
  /** El estudio aprueba cada reserva: de la lista de espera tampoco se entra solo. */
  requiereAprobacion?: boolean;
};

/** Arriba, la clase: foto y nombre; debajo, cuándo y cuánto dura a la izquierda, con quién y dónde a la derecha. */
export function TarjetaClase({ clase }: { clase: ClaseDeLaReserva }) {
  return (
    <section className="reserva__caja reserva__clase">
      <div className="reserva__clase-cabeza">
        {clase.foto
          // eslint-disable-next-line @next/next/no-img-element -- la foto de la clase, de cualquier origen
          ? <img src={clase.foto} alt="" className="reserva__clase-foto" loading="eager" decoding="async" />
          : <span aria-hidden className="reserva__clase-foto reserva__clase-foto--vacia"><Icono nombre="calendario" tamano={24} /></span>}
        <h3>{clase.nombre}</h3>
      </div>
      <div className="reserva__clase-datos">
        <span>
          <span className="t-num">{diaCorto(clase.fecha)} <span className="reserva__clase-hora">{horaCorta(clase.hora)}</span></span>
          {clase.duracionMin ? <span className="t-num">{textoDuracion(clase.duracionMin)}</span> : null}
        </span>
        {(clase.instructora || clase.lugar) && (
          <span>
            {clase.instructora && (
              <span className="reserva__clase-quien">
                {clase.quien && <CaraInstructora i={clase.quien} lado={16} />}
                <span>{clase.instructora}</span>
              </span>
            )}
            {clase.lugar && <span className="reserva__clase-lugar">{clase.lugar}</span>}
          </span>
        )}
      </div>
    </section>
  );
}

/** Una tarjeta que se pliega desde su título, con la altura animada. Lo plegado no recibe foco ni se lee. */
export function Plegable({ titulo, children, abierta = true, className = '' }: { titulo: string; children: ReactNode; abierta?: boolean; className?: string }) {
  const [ver, setVer] = useState(abierta);
  const id = useId();
  return (
    <section className={`reserva__caja reserva__plegable ${className}`.trim()} data-abierta={ver ? '' : undefined}>
      <h3>
        <button type="button" aria-expanded={ver} aria-controls={id} onClick={() => setVer((v) => !v)}>
          <span>{titulo}</span>
          <Icono nombre="chevron-derecha" tamano={20} aria-hidden />
        </button>
      </h3>
      <div id={id} className="reserva__pliegue" inert={!ver}><div>{children}</div></div>
    </section>
  );
}

/** «Acuerdos», «Tarjeta»…: la fila gris que abre su hoja. Con lo suyo hecho, una marca verde antes de la flecha. */
export function FilaQueAbre({ icono, children, hecho = false, deshabilitada = false, onClick, testId }: {
  icono?: NombreIcono; children: ReactNode; hecho?: boolean; deshabilitada?: boolean; onClick: () => void; testId?: string;
}) {
  return (
    <button type="button" className="reserva__fila-gris" data-testid={testId} disabled={deshabilitada} onClick={onClick}>
      {icono && <Icono nombre={icono} tamano={22} aria-hidden className="reserva__fila-icono" />}
      <span>{children}</span>
      {hecho && <><Icono nombre="hecho" tamano={20} aria-hidden className="reserva__fila-hecho" /><span className="sr-only">Hecho</span></>}
      <Icono nombre="chevron-derecha" tamano={18} aria-hidden />
    </button>
  );
}

/** El hueco de cada píldora mientras llegan, en dos columnas. */
const pastillas = [0, 1, 2, 3];

/** Lo que se ve mientras llegan las opciones: las mismas tarjetas, con sus medidas, para que al llegar no se mueva nada. */
export function TarjetasDeEspera() {
  return (
    <>
      <section aria-hidden className="reserva__caja reserva__espera">
        <i className="skel" style={{ width: '72%', height: 18 }} />
        <span className="reserva__espera-pastillas">{pastillas.map((n) => <i key={n} className="skel" />)}</span>
      </section>
      <section aria-hidden className="reserva__caja reserva__espera">
        <i className="skel" style={{ width: '44%', height: 18 }} />
        <span className="reserva__espera-metodos"><i className="skel" /><i className="skel" /></span>
        <i className="skel" style={{ height: 44 }} />
      </section>
      <section aria-hidden className="reserva__caja reserva__espera">
        <i className="skel" style={{ width: '50%', height: 18 }} />
        <i className="skel" style={{ height: 14 }} />
        <i className="skel" style={{ width: '60%', height: 14 }} />
      </section>
    </>
  );
}

/** El pie de la carga: el hueco del precio y el del botón. */
export function PieDeEspera() {
  return <span aria-hidden className="reserva__pie-fila reserva__espera-pie"><i className="skel" /><i className="skel" /></span>;
}

/**
 * La pantalla «Reserva» mientras se lee la clase: con su ✕ y su título, y las tarjetas en gris. Va en la propia página (no
 * es un diálogo): desde el horario se llega aquí directamente y la transición de página la trae desde la derecha.
 */
export function ReservaCargando({ onCerrar }: { onCerrar: () => void }) {
  return (
    <div className="pantalla-completa" data-abierta="" data-directa="" data-testid="reserva-cargando">
      <CabeceraDePantalla titulo="Reserva" onCerrar={onCerrar} />
      <div className="pantalla-completa__cuerpo">
        <div className="reserva" aria-busy>
          <p role="status" className="sr-only">Cargando tu reserva…</p>
          <section aria-hidden className="reserva__caja reserva__clase reserva__espera">
            <span className="reserva__clase-cabeza"><i className="skel" style={{ width: 56, height: 56 }} /><i className="skel" style={{ flex: 1, height: 20 }} /></span>
            <span className="reserva__espera-columnas"><i className="skel" /><i className="skel" /><i className="skel" /><i className="skel" /></span>
          </section>
          <TarjetasDeEspera />
        </div>
      </div>
      <div className="pantalla-completa__pie"><PieDeEspera /></div>
    </div>
  );
}
