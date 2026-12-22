'use client';

// Clientes en Tentare Manager: buscar, y una ficha con el contacto y las próximas clases.
// ⚠️ Nombres y contactos NUNCA se guardan en el dispositivo (nada de `useLectura` con `guardar`).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { Cabecera, Esqueleto, Seccion, Vacio } from './piezas';
import { ErrorGestion, leerClientas, leerFichaClienta } from '@/lib/gestion/cliente';
import { fechaLarga, hoyISO } from '@/lib/student/formato';
import { horaEnZona } from '@/lib/student/agenda-instructora';

/** Lee del servidor y repite al pulsar «Reintentar». Una respuesta atrasada no pisa a la nueva. */
function useServidor<T>(cargar: () => Promise<T>) {
  const { alCaducar } = useManager();
  const [estado, setEstado] = useState<{ de: () => Promise<T>; datos?: T; error?: 'sin-red' | 'servidor' } | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    cargar().then(
      (datos) => { if (vivo) setEstado({ de: cargar, datos }); },
      (e) => {
        if (!vivo) return;
        if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
        setEstado({ de: cargar, error: e instanceof ErrorGestion && e.tipo === 'sin-red' ? 'sin-red' : 'servidor' });
      },
    );
    return () => { vivo = false; };
  }, [cargar, vuelta, alCaducar]);
  return { datos: estado?.datos, error: estado?.de === cargar ? estado.error : undefined, reintentar: () => { setEstado(null); setVuelta((v) => v + 1); } };
}

function Fallo({ error, reintentar }: { error: 'sin-red' | 'servidor'; reintentar: () => void }) {
  return (
    <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargarlo'}>
      <button type="button" className="gm-boton" onClick={reintentar}>Reintentar</button>
    </Vacio>
  );
}

export function Clientes() {
  const [texto, setTexto] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 250);
    return () => clearTimeout(t);
  }, [texto]);
  const cargar = useCallback(() => leerClientas(q), [q]);
  const { datos, error, reintentar } = useServidor(cargar);

  return (
    <main className="gm-pantalla">
      <Cabecera titulo="Clientes" />
      <label className="gm-buscar">
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar" aria-label="Buscar clientes" autoComplete="off" />
      </label>
      {error ? <Fallo error={error} reintentar={reintentar} />
        : !datos ? <Esqueleto />
          : datos.length === 0 ? <Vacio titulo={q ? 'Nadie con ese nombre' : 'Todavía no hay clientes'} />
            : (
              <Seccion etiqueta="Clientes">
                {datos.map((c) => (
                  <li key={c.id}>
                    <Link href={`/manager/clientes/${c.id}`} className="gm-fila gm-fila-boton">
                      <span className="gm-fila-centro"><span className="gm-fila-titulo">{c.nombre}</span></span>
                      <ChevronRight aria-hidden className="gm-chevron" size={18} />
                    </Link>
                  </li>
                ))}
              </Seccion>
            )}
    </main>
  );
}

export function FichaClienta() {
  const { id } = useParams<{ id: string }>();
  const cargar = useCallback(() => leerFichaClienta(id), [id]);
  const { datos, error, reintentar } = useServidor(cargar);
  const fila = (texto: string, detalle: string, href: string) => (
    <li>
      <a href={href} className="gm-fila gm-fila-boton">
        <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span><span className="gm-fila-detalle">{detalle}</span></span>
      </a>
    </li>
  );

  return (
    <main className="gm-pantalla">
      <Cabecera atras titulo={datos?.nombre ?? 'Cliente'} />
      {error ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto /> : (
        <>
          {(datos.telefono || datos.email) && (
            <Seccion etiqueta="Contacto">
              {datos.telefono && fila('Llamar', datos.telefono, `tel:${datos.telefono}`)}
              {datos.email && fila('Escribir', datos.email, `mailto:${datos.email}`)}
            </Seccion>
          )}
          {datos.proximas.length === 0 ? <Vacio titulo="Sin clases reservadas" /> : (
            <Seccion titulo="Próximas clases">
              {datos.proximas.map((p) => (
                <li key={p.sesionId}>
                  <Link href={`/manager/clase/${p.sesionId}`} className="gm-fila gm-fila-boton">
                    <span className="gm-fila-centro">
                      <span className="gm-fila-titulo">{p.clase}</span>
                      <span className="gm-fila-detalle">{fechaLarga(hoyISO(new Date(p.inicio)))} · {horaEnZona(p.inicio)}{p.enEspera ? ' · en espera' : ''}</span>
                    </span>
                    <ChevronRight aria-hidden className="gm-chevron" size={18} />
                  </Link>
                </li>
              ))}
            </Seccion>
          )}
        </>
      )}
    </main>
  );
}
