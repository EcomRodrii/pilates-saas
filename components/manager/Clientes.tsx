'use client';

// Clientes en Tentare Manager: buscar, dar de alta, y una ficha con el contacto (que se edita), su bono o cuota, las
// próximas clases y las últimas.
// ⚠️ Nombres y contactos NUNCA se guardan en el dispositivo (nada de `useLectura` con `guardar`).

import { useCallback, useEffect, useState } from 'react';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import { ChevronRight, Mail, Pencil, Phone, Plus } from 'lucide-react';
import Link, { useRouter } from './enlace';
import { useManager } from './contexto';
import { Fallo, useRecordado, useServidor } from './use-servidor';
import { HojaCliente } from './HojaCliente';
import { MiCliente, MisClientes } from './MisClientes';
import { NotasCliente } from './NotasCliente';
import { Buscador, Cabecera, Enlaces, Esqueleto, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { EMPUJE } from './recorrido';
import { leerClientas, leerFichaClienta } from '@/lib/gestion/cliente';
import { ESTADO_CONTRATADA } from '@/lib/membresias/contratadas';
import { ETIQUETA_FILA } from '@/lib/asistencia/lista-clase';
import { puedeVerFichaClinica } from '@/lib/permisos-reglas';
import { fechaCorta, fechaLarga, hoyISO } from '@/lib/student/formato';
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
  const router = useRouter();
  // `?nuevo=1&nombre=`, como en la lista del ordenador.
  const pedido = useSearchParams();
  const direccion = usePathname();
  const [nuevo, setNuevo] = useState(() => pedido.has('nuevo'));

  return (
    <Pantalla>
      <Cabecera
        titulo="Clientes"
        accion={(
          <button type="button" className="gm-icono" onClick={() => setNuevo(true)}>
            <Plus aria-hidden size={22} />
            <span className="sr-only">Nuevo cliente</span>
          </button>
        )}
      />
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
      <HojaCliente
        abierta={nuevo}
        cliente={null}
        nombre={pedido.get('nombre') ?? undefined}
        alCerrar={() => {
          setNuevo(false);
          // Al recargar o volver atrás no se abre otra vez.
          if (pedido.has('nuevo')) window.history.replaceState(null, '', direccion);
        }}
        alGuardar={(id) => router.push(`/manager/clientes/${id}`, { transitionTypes: EMPUJE })}
      />
    </Pantalla>
  );
}

export function FichaClienta() {
  const { sesion } = useManager();
  const { id } = useParams<{ id: string }>();
  return sesion.capacidades.clientes ? <FichaDelEquipo id={id} /> : <MiCliente socioId={id} />;
}

function FichaDelEquipo({ id }: { id: string }) {
  const { sesion } = useManager();
  const cargar = useCallback(() => leerFichaClienta(id), [id]);
  const { datos, error, reintentar, recargar } = useServidor(cargar, `cliente:${id}`);
  const [editando, setEditando] = useState(false);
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
      <Cabecera
        atras
        titulo={datos?.nombre ?? 'Cliente'}
        accion={datos && (
          <button type="button" className="gm-icono" aria-label="Editar" onClick={() => setEditando(true)}><Pencil aria-hidden size={20} /></button>
        )}
      />
      {error ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto /> : (
        <>
          {(datos.telefono || datos.email) && (
            <Seccion etiqueta="Contacto">
              {datos.telefono && fila(Phone, 'Llamar', datos.telefono, `tel:${datos.telefono}`)}
              {datos.email && fila(Mail, 'Escribir', datos.email, `mailto:${datos.email}`)}
            </Seccion>
          )}
          {(datos.planes ?? []).length > 0 && (
            <Seccion titulo="Bono o cuota">
              {datos.planes.map((p) => (
                <li key={p.id} className="gm-fila">
                  <span className="gm-fila-centro">
                    <span className="gm-fila-titulo">{p.nombre}</span>
                    <span className="gm-fila-detalle">{[p.saldo === '—' ? null : p.saldo, p.hasta && `hasta el ${fechaCorta(p.hasta)}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  {p.estado !== 'ACTIVA' && <span className="gm-etiqueta">{ESTADO_CONTRATADA[p.estado].etiqueta}</span>}
                </li>
              ))}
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
          {(datos.ultimas ?? []).length > 0 && (
            <Seccion titulo="Últimas clases">
              {datos.ultimas.map((u) => (
                <li key={u.sesionId} className="gm-fila">
                  <span className="gm-fila-centro">
                    <span className="gm-fila-titulo">{u.clase}</span>
                    <span className="gm-fila-detalle">{fechaLarga(hoyISO(new Date(u.inicio)))}</span>
                  </span>
                  <span className="gm-fila-dato">{ETIQUETA_FILA[u.fila]}</span>
                </li>
              ))}
            </Seccion>
          )}
          <NotasCliente socioId={id} />
          <Enlaces
            titulo="Su ficha"
            a={[
              sesion.capacidades.verDinero && { href: `/clientas/${id}?pestana=pagos`, texto: 'Bono, cuota y pagos' },
              { href: `/clientas/${id}?pestana=reservas`, texto: 'Reservas y clase fija' },
              puedeVerFichaClinica(sesion.rol) && { href: `/clientas/${id}?pestana=salud`, texto: 'Salud' },
              { href: `/clientas/${id}?pestana=documentos`, texto: 'Documentos' },
              { href: `/clientas/${id}?pestana=datos`, texto: 'Datos y permisos' },
              { href: `/clientas/${id}?pestana=historia`, texto: 'Historial y más acciones' },
            ]}
          />
          <HojaCliente abierta={editando} cliente={datos} alCerrar={() => setEditando(false)} alGuardar={recargar} />
        </>
      )}
    </Pantalla>
  );
}
