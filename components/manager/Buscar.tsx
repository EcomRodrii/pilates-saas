'use client';

// Buscar en Manager: personas y clases de los próximos días, cada quien lo suyo (el equipo, la sede; el
// instructor, sus clientes y sus clases). Y, para el equipo, las secciones del menú por su nombre. ⚠️ Nada de lo buscado ni lo encontrado se guarda en el dispositivo.

import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import Link from './enlace';
import { useManager } from './contexto';
import { Fallo, useRecordado, useServidor } from './use-servidor';
import { useAhora } from './usos';
import { Buscador, Esqueleto, FilaClase, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { hayKiosco, KIOSCO, seccionesDe } from './pestanas';
import { adelantar, EMPUJE, FUNDIDO } from './recorrido';
import { leerAgenda, leerClientas } from '@/lib/gestion/cliente';
import { leerMisClientes } from '@/lib/gestion/cliente-instructor';
import { buscarClases, coincide } from '@/lib/gestion/buscar-reglas';
import { addDias, etiquetaDia, hoyISO } from '@/lib/student/formato';

const DIAS = 7;
type Que = 'todo' | 'clientes' | 'clases';
const CHIPS: Array<[Que, string]> = [['todo', 'Todo'], ['clientes', 'Clientes'], ['clases', 'Clases']];

export function Buscar() {
  const { sesion } = useManager();
  const ahora = useAhora(5_000);
  const hoy = hoyISO(new Date(ahora));
  const [texto, setTexto] = useRecordado('buscar', '');
  const [q, setQ] = useState(() => texto.trim());
  const [que, setQue] = useRecordado<Que>('buscar-que', 'todo');
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 250);
    return () => clearTimeout(t);
  }, [texto]);

  // Todo sale del servidor con la sesión de quien busca. Sin texto no se pide nada.
  const hay = q !== '';
  const clientesDelEquipo = sesion.capacidades.clientes;
  const verClientes = clientesDelEquipo || sesion.rol === 'INSTRUCTOR';
  const cargarPersonas = useCallback(async () => {
    if (!hay || !verClientes) return [];
    if (clientesDelEquipo) return leerClientas(q);
    return (await leerMisClientes(sesion)).filter((a) => coincide(q, a.nombre)).map((a) => ({ id: a.socioId, nombre: a.nombre }));
  }, [hay, q, sesion, clientesDelEquipo, verClientes]);
  const cargarClases = useCallback(() => (hay ? leerAgenda(sesion, hoy, addDias(hoy, DIAS - 1)) : Promise.resolve([])), [hay, sesion, hoy]);
  const personas = useServidor(cargarPersonas, `buscar-personas:${q}`);
  const agenda = useServidor(cargarClases, `buscar-clases:${hoy}:${hay}`);

  const conPersonas = que !== 'clases' && verClientes;
  const conClases = que !== 'clientes';
  const clases = buscarClases(agenda.datos ?? [], q, ahora);
  const { equipo, llegadas } = sesion.capacidades;
  const secciones = que === 'todo' && equipo ? [...seccionesDe(sesion), ...(hayKiosco(sesion) ? [KIOSCO] : [])].filter((s) => coincide(q, s.texto, s.busca)) : [];
  const error = (conPersonas && personas.error) || (conClases && agenda.error);
  const esperando = texto.trim() !== q || (conPersonas && !personas.datos) || (conClases && !agenda.datos);
  const nada = (!conPersonas || personas.datos?.length === 0) && (!conClases || clases.length === 0) && secciones.length === 0;

  return (
    <Pantalla>
      <header className="gm-cabecera gm-cabecera-buscar">
        <h1 className="sr-only">Buscar</h1>
        <Buscador valor={texto} alCambiar={setTexto} etiqueta="Buscar" />
      </header>
      {verClientes && (
        <div className="gm-chips" role="group" aria-label="Qué buscar">
          {CHIPS.map(([valor, nombre]) => (
            <button key={valor} type="button" className="gm-chip" aria-pressed={que === valor} onClick={() => setQue(valor)}>{nombre}</button>
          ))}
        </div>
      )}
      {!texto.trim() ? <Vacio icono={<Search size={28} />} titulo={verClientes ? 'Busca clientes y clases' : 'Busca clases'} texto="Por nombre, por quién da la clase o por sala." />
        : error ? <Fallo error={error} reintentar={() => { personas.reintentar(); agenda.reintentar(); }} />
          : esperando ? <Esqueleto />
            : nada ? <Vacio icono={<Search size={28} />} titulo="Sin resultados" texto={conClases ? `Las clases se buscan en los próximos ${DIAS} días.` : undefined} />
              : (
                <>
                  {conPersonas && !!personas.datos?.length && (
                    <Seccion titulo="Clientes" plana>
                      {personas.datos.map((c) => (
                        <li key={c.id}>
                          <Link href={`/manager/clientes/${c.id}`} transitionTypes={EMPUJE} onClick={() => adelantar(c.id, { titulo: c.nombre })} className="gm-fila gm-fila-boton">
                            <Iniciales nombre={c.nombre} />
                            <span className="gm-fila-centro"><span className="gm-fila-titulo">{c.nombre}</span></span>
                          </Link>
                        </li>
                      ))}
                    </Seccion>
                  )}
                  {conClases && clases.length > 0 && (
                    <Seccion titulo="Clases" plana>
                      {clases.map((c) => (
                        <FilaClase key={c.id} clase={c} ahoraMs={ahora} dia={etiquetaDia(c.fecha, hoy)} conInstructora={equipo} ocupacion={llegadas ? 'reservas' : 'plazas'} />
                      ))}
                    </Seccion>
                  )}
                  {secciones.length > 0 && (
                    <Seccion titulo="Ir a" plana>
                      {secciones.map((s) => (
                        <li key={s.href}>
                          <Link href={s.href} transitionTypes={FUNDIDO} className="gm-fila gm-fila-boton">
                            <span className="gm-fila-centro"><span className="gm-fila-titulo">{s.texto}</span></span>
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
