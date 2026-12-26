'use client';

// Lo que espera un sí o un no en la sede: las reservas, aquí mismo y sin abrir cada clase, y las peticiones de clase fija.

import { useState } from 'react';
import Link from 'next/link';
import { useManager } from './contexto';
import { PeticionesClaseFija } from './PeticionesClaseFija';
import { Fallo, useServidor } from './use-servidor';
import { Cabecera, Esqueleto, Pantalla, Seccion, Vacio } from './piezas';
import { SoloSi } from './SoloSi';
import { EMPUJE } from './recorrido';
import { decidirReserva, leerPorAprobar } from '@/lib/gestion/cliente-clase';
import { leerPeticiones } from '@/lib/gestion/cliente-decidir';
import { horaEnZona } from '@/lib/student/agenda-instructora';
import { etiquetaDia, hoyISO } from '@/lib/student/formato';

export function PorAprobar() {
  const { sesion } = useManager();
  return <SoloSi puede={sesion.capacidades.equipo}><Lista /></SoloSi>;
}

function Lista() {
  const { alCaducar } = useManager();
  const { datos, error, reintentar } = useServidor(leerPorAprobar);
  const fijas = useServidor(leerPeticiones);
  const [hechas, setHechas] = useState<readonly string[]>([]);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [nota, setNota] = useState<{ texto: string; error: boolean } | null>(null);
  const quedan = (datos ?? []).filter((r) => !hechas.includes(r.reservaId));

  const decidir = async (reservaId: string, aprobar: boolean) => {
    setOcupada(reservaId);
    setNota(null);
    const r = await decidirReserva(reservaId, aprobar);
    setOcupada(null);
    if (!r.ok && r.sesionCaducada) { alCaducar(); return; }
    setNota({ texto: r.ok ? r.texto : r.error, error: !r.ok });
    // Sigue pendiente (su límite semanal, un corte) o ya no: si falla, lo dice la lista al volver a leerla.
    if (r.ok) setHechas((h) => [...h, reservaId]); else reintentar();
  };

  // Lo que se ha podido leer se enseña ya; «nada por aprobar» solo se dice sabiendo las dos cosas.
  const fallo = error ?? fijas.error;
  const peticiones = fijas.datos ?? [];

  return (
    <Pantalla>
      <Cabecera atras titulo="Por aprobar" />
      {nota && <p className="gm-aviso" role={nota.error ? 'alert' : 'status'} data-error={nota.error || undefined}>{nota.texto}</p>}
      {quedan.length > 0 && (
        <Seccion titulo={peticiones.length > 0 ? 'Reservas' : undefined} etiqueta="Reservas por aprobar" plana>
          {quedan.map((r) => (
            <li key={r.reservaId} className="gm-por-aprobar" data-testid="por-aprobar">
              <Link href={`/manager/clase/${r.sesionId}`} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
                <span className="gm-fila-centro">
                  <span className="gm-fila-titulo">{r.nombre}</span>
                  <span className="gm-fila-detalle">{r.clase} · {etiquetaDia(hoyISO(new Date(r.inicio)))}, {horaEnZona(r.inicio)}</span>
                </span>
              </Link>
              <span className="gm-por-aprobar-botones">
                <button type="button" className="gm-enlace" aria-label={`Rechazar a ${r.nombre}`} disabled={ocupada !== null} onClick={() => void decidir(r.reservaId, false)}>Rechazar</button>
                <button type="button" className="gm-boton" aria-label={`Aprobar a ${r.nombre}`} disabled={ocupada !== null} aria-busy={ocupada === r.reservaId || undefined} onClick={() => void decidir(r.reservaId, true)}>Aprobar</button>
              </span>
            </li>
          ))}
        </Seccion>
      )}
      <PeticionesClaseFija
        peticiones={peticiones}
        recargar={fijas.recargar}
        alDecidir={(texto) => { setNota({ texto, error: false }); fijas.recargar(); }}
      />
      {fallo ? <Fallo error={fallo} reintentar={() => { if (error) reintentar(); if (fijas.error) fijas.reintentar(); }} />
        : !datos || !fijas.datos ? <Esqueleto />
          : quedan.length + peticiones.length === 0 && <Vacio titulo="Nada por aprobar" />}
    </Pantalla>
  );
}
