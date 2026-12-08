'use client';

import Link from 'next/link';
import { usePortalHref } from '@/components/student/contexto';
import { Icono, type NombreIcono } from '@/components/student/ui/Icono';
import { TarjetaClaseNueva } from '@/components/student/domain/TarjetaClaseNueva';
import { etiquetaDia } from '@/lib/student/formato';
import type { Clase, Instructora } from '@/lib/student/tipos';

export interface FilaInicio { href: string; icono: NombreIcono; label: string; valor?: string }

/** Inicio con el diseño nuevo: su próxima clase y, en una lista, todo lo suyo en el estudio. */
export function InicioNuevo({ proxima, hoy, primeraClase, filas }: {
  proxima: { clase: Clase; instructora?: Instructora; reservaId: string } | null;
  hoy: string;
  /** A la recién llegada le habla su propia tarjeta: aquí no se repite «no tienes reservas». */
  primeraClase: boolean;
  filas: FilaInicio[];
}) {
  const href = usePortalHref();
  return (
    <>
      {!primeraClase && (
        <section aria-label="Tu próxima clase" style={{ marginTop: 10 }}>
          <h2 className="titulo-seccion">Próximamente para ti</h2>
          {proxima ? (
            <TarjetaClaseNueva
              clase={proxima.clase} instructora={proxima.instructora}
              cuando={`${proxima.clase.fecha === hoy ? 'Hoy' : etiquetaDia(proxima.clase.fecha)}, ${proxima.clase.hora}`}
              texto="Ver reserva" destino={href('/mis-reservas/' + proxima.reservaId)}
            />
          ) : (
            <div className="tarjeta-vacia">
              <p>Aún no hay reservas</p>
              <span>Tus próximas clases aparecerán aquí.</span>
              <Link href={href('/reservar')} className="btn btn--primary">Ver el horario</Link>
            </div>
          )}
        </section>
      )}
      <nav aria-label="Accesos rápidos">
        <h2 className="titulo-seccion">Lo tuyo</h2>
        <ul className="lista-inicio">
          {filas.map((f) => (
            <li key={f.label}>
              <Link href={f.href}>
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
