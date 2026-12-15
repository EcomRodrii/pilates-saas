'use client';

import Link from 'next/link';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import { usePortalHref } from '@/components/student/contexto';
import { Icono, type NombreIcono } from '@/components/student/ui/Icono';
import { TarjetaClaseNueva } from '@/components/student/domain/TarjetaClaseNueva';
import { SaldoFidelidad } from '@/components/student/domain/SaldoFidelidad';
import { etiquetaDia, horaFin } from '@/lib/student/formato';
import type { Clase, Instructora } from '@/lib/student/tipos';

export interface FilaInicio { href: string; icono: NombreIcono; label: string; valor?: string }

/** Inicio con el diseño nuevo: su próxima clase y, en una lista, todo lo suyo en el estudio. */
export function InicioNuevo({ proxima, hoy, primeraClase, filas, fidelidad, destacado, completadas }: {
  proxima: { clase: Clase; instructora?: Instructora; reservaId: string; enCurso: boolean } | null;
  hoy: string;
  /** A la recién llegada le habla su propia tarjeta: aquí no se repite «no tienes reservas». */
  primeraClase: boolean;
  filas: FilaInicio[];
  /** Sus clases ya hechas en este estudio: la fila que lleva al historial. */
  completadas: number;
  /** Lo que va en el sitio de su próxima clase cuando aún no ha venido nunca: delante de la lista. */
  destacado?: React.ReactNode;
  /** Sus créditos, con el nombre de su estudio. Sin nada configurado, no hay tarjeta. */
  fidelidad?: { href: string; saldo: number; moneda: string; frase: string | null; hitos: number[]; pct: number } | null;
}) {
  const href = usePortalHref();
  return (
    <>
      {!primeraClase && (
        <section aria-label={proxima?.enCurso ? 'Tu clase de ahora' : 'Tu próxima clase'} style={{ marginTop: 10 }}>
          <h2 className="titulo-seccion">{proxima?.enCurso ? 'Tu clase, en curso' : 'Tu próximo Me Time'}</h2>
          {proxima ? (
            <TarjetaClaseNueva
              clase={proxima.clase} instructora={proxima.instructora}
              cuando={proxima.enCurso
                ? `Hasta las ${horaFin(proxima.clase.hora, proxima.clase.duracionMin)}`
                : `${proxima.clase.fecha === hoy ? 'Hoy' : etiquetaDia(proxima.clase.fecha)}, ${proxima.clase.hora}`}
              texto="Ver reserva" destino={href('/mis-reservas/' + proxima.reservaId)}
            />
          ) : (
            <div className="tarjeta-vacia">
              <span aria-hidden className="tarjeta-vacia__icono"><Icono nombre="calendario" tamano={24} /></span>
              <p>Un momento para ti</p>
              <span>Elige tu clase. Este rato es para ti.</span>
              <Link href={href('/reservar')} className="btn btn--primary">Ver el horario</Link>
            </div>
          )}
        </section>
      )}
      {destacado}
      {fidelidad && (
        <Link href={fidelidad.href} transitionTypes={TRANSICION_ADELANTE} className="saldo-fid" data-testid="fidelidad-inicio">
          <SaldoFidelidad {...fidelidad} />
          <span className="boton-suave">Ver y canjear</span>
        </Link>
      )}
      <section aria-label="Reservas anteriores">
        <h2 className="titulo-seccion">Reservas anteriores</h2>
        {completadas > 0 ? (
          <Link href={href('/mis-reservas')} transitionTypes={TRANSICION_ADELANTE} className="fila-completadas">
            <Icono nombre="trofeo" tamano={21} />
            <span>Reservas completadas</span>
            <strong className="t-num">{completadas}</strong>
          </Link>
        ) : (
          <div className="tarjeta-vacia">
            <span aria-hidden className="tarjeta-vacia__icono"><Icono nombre="mis-clases" tamano={24} /></span>
            <p>Todavía no hay reservas anteriores</p>
            <span>Tus reservas anteriores aparecerán aquí.</span>
            <Link href={href('/reservar')} className="btn btn--ghost">Buscar una clase</Link>
          </div>
        )}
      </section>
      <nav aria-label="Accesos rápidos">
        <h2 className="titulo-seccion">My Space</h2>
        <ul className="lista-inicio">
          {filas.map((f) => (
            <li key={f.label}>
              <Link href={f.href} transitionTypes={TRANSICION_ADELANTE} className="fila-toque">
                <Icono nombre={f.icono} tamano={21} />
                <span>{f.label}</span>
                {f.valor && <em>{f.valor}</em>}
                <Icono nombre="chevron-derecha" tamano={17} />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
