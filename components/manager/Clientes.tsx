'use client';

// Clientes en Tentare Manager: buscar, y una ficha con el contacto y las próximas clases.
// ⚠️ Nombres y contactos NUNCA se guardan en el dispositivo (nada de `useLectura` con `guardar`).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { Fallo, useServidor } from './use-servidor';
import { MiCliente, MisClientes } from './MisClientes';
import { Cabecera, Esqueleto, Seccion, Vacio } from './piezas';
import { leerClientas, leerFichaClienta } from '@/lib/gestion/cliente';
import { fechaLarga, hoyISO } from '@/lib/student/formato';
import { horaEnZona } from '@/lib/student/agenda-instructora';

/** El instructor ve solo a los clientes de sus clases, por su propia ruta. */
export function Clientes() {
  const { sesion } = useManager();
  return sesion.capacidades.clientes ? <ClientesDelEquipo /> : <MisClientes />;
}

function ClientesDelEquipo() {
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
  const { sesion } = useManager();
  const { id } = useParams<{ id: string }>();
  return sesion.capacidades.clientes ? <FichaDelEquipo id={id} /> : <MiCliente socioId={id} />;
}

function FichaDelEquipo({ id }: { id: string }) {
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
