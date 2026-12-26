'use client';

// Clientes en Tentare Manager: buscar, y una ficha con el contacto y las próximas clases.
// ⚠️ Nombres y contactos NUNCA se guardan en el dispositivo (nada de `useLectura` con `guardar`).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronRight, Mail, Phone } from 'lucide-react';
import { useManager } from './contexto';
import { Fallo, useRecordado, useServidor } from './use-servidor';
import { MiCliente, MisClientes } from './MisClientes';
import { Buscador, Cabecera, Esqueleto, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { EMPUJE } from './recorrido';
import { leerClientas, leerFichaClienta } from '@/lib/gestion/cliente';
import { fechaLarga, hoyISO } from '@/lib/student/formato';
import { horaEnZona } from '@/lib/student/agenda-instructora';

/** El instructor ve solo a los clientes de sus clases, por su propia ruta. */
export function Clientes() {
  const { sesion } = useManager();
  return sesion.capacidades.clientes ? <ClientesDelEquipo /> : <MisClientes />;
}

function ClientesDelEquipo() {
  const [texto, setTexto] = useRecordado('clientes', '');
  const [q, setQ] = useState(() => texto.trim());
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 250);
    return () => clearTimeout(t);
  }, [texto]);
  const cargar = useCallback(() => leerClientas(q), [q]);
  const { datos, error, reintentar } = useServidor(cargar, `clientes:${q}`);

  return (
    <Pantalla>
      <Cabecera titulo="Clientes" />
      <Buscador valor={texto} alCambiar={setTexto} etiqueta="Buscar clientes" />
      {error ? <Fallo error={error} reintentar={reintentar} />
        : !datos ? <Esqueleto />
          : datos.length === 0 ? <Vacio titulo={q ? 'Nadie con ese nombre' : 'Todavía no hay clientes'} />
            : (
              <Seccion etiqueta="Clientes" plana>
                {datos.map((c) => (
                  <li key={c.id}>
                    <Link href={`/manager/clientes/${c.id}`} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
                      <Iniciales nombre={c.nombre} />
                      <span className="gm-fila-centro"><span className="gm-fila-titulo">{c.nombre}</span></span>
                    </Link>
                  </li>
                ))}
              </Seccion>
            )}
    </Pantalla>
  );
}

export function FichaClienta() {
  const { sesion } = useManager();
  const { id } = useParams<{ id: string }>();
  return sesion.capacidades.clientes ? <FichaDelEquipo id={id} /> : <MiCliente socioId={id} />;
}

function FichaDelEquipo({ id }: { id: string }) {
  const cargar = useCallback(() => leerFichaClienta(id), [id]);
  const { datos, error, reintentar } = useServidor(cargar, `cliente:${id}`);
  const fila = (Icono: typeof Phone, texto: string, detalle: string, href: string) => (
    <li>
      <a href={href} className="gm-fila gm-fila-boton">
        <Icono aria-hidden size={20} />
        <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span><span className="gm-fila-detalle">{detalle}</span></span>
      </a>
    </li>
  );

  return (
    <Pantalla>
      <Cabecera atras titulo={datos?.nombre ?? 'Cliente'} />
      {error ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto /> : (
        <>
          {(datos.telefono || datos.email) && (
            <Seccion etiqueta="Contacto">
              {datos.telefono && fila(Phone, 'Llamar', datos.telefono, `tel:${datos.telefono}`)}
              {datos.email && fila(Mail, 'Escribir', datos.email, `mailto:${datos.email}`)}
            </Seccion>
          )}
          {datos.proximas.length === 0 ? <Vacio titulo="Sin clases reservadas" /> : (
            <Seccion titulo="Próximas clases" contador={datos.proximas.length}>
              {datos.proximas.map((p) => (
                <li key={p.sesionId}>
                  <Link href={`/manager/clase/${p.sesionId}`} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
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
    </Pantalla>
  );
}
