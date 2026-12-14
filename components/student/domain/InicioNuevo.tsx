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
export function InicioNuevo({ proxima, hoy, primeraClase, filas, fidelidad }: {
  proxima: { clase: Clase; instructora?: Instructora; reservaId: string; enCurso: boolean } | null;
  hoy: string;
  /** A la recién llegada le habla su propia tarjeta: aquí no se repite «no tienes reservas». */
  primeraClase: boolean;
  filas: FilaInicio[];
  /** Sus créditos, con el nombre de su estudio. Sin nada configurado, no hay tarjeta. */
  fidelidad?: { href: string; saldo: number; moneda: string; frase: string | null; hitos: number[]; pct: number } | null;
}) {
  const href = usePortalHref();
  return (
    <>
      {!primeraClase && (
        <section aria-label={proxima?.enCurso ? 'Tu clase de ahora' : 'Tu próxima clase'} style={{ marginTop: 10 }}>
          <h2 className="titulo-seccion">{proxima?.enCurso ? 'Tu clase, en curso' : 'Tu próximo momento'}</h2>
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
              <p>¿Un poquito de Me Time?</p>
              <span>Elige una clase y hazte un hueco. Tu próxima reserva aparecerá aquí.</span>
              <Link href={href('/reservar')} className="btn btn--primary">Ver el horario</Link>
            </div>
          )}
        </section>
      )}
      {fidelidad && (
        <Link href={fidelidad.href} transitionTypes={TRANSICION_ADELANTE} className="saldo-fid" data-testid="fidelidad-inicio">
          <SaldoFidelidad {...fidelidad} />
          <span className="boton-suave">Ver y canjear</span>
        </Link>
      )}
      <nav aria-label="Accesos rápidos">
        <h2 className="titulo-seccion">Tu espacio</h2>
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
