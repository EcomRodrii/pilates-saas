'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Search } from 'lucide-react';
import { EN, ESTADOS, PANEL, pasa, type Estado, type FilaIndice, type Filtro } from '@/lib/editions/2027/etiquetas';
import type { Dispositivo } from '@/lib/editions/2027/contenido';
import { CopiarEnlace } from './copiar-enlace';

// Todas las novedades en una lista que se busca y se filtra, con su enlace directo, su guía y su pantalla del panel. Sale
// entera del servidor: sin JavaScript es la misma lista, sin filtros que funcionen a medias.

export interface GrupoIndice { id: string; numero: string; nombre: string; filas: FilaIndice[] }

const TODO: Filtro = { texto: '', estado: 'todos', en: 'todos', tipo: 'todos', plan: false };

export function IndiceNovedades({ grupos }: { grupos: GrupoIndice[] }) {
  const [q, setQ] = useState<Filtro>(TODO);
  const buscador = useRef<HTMLInputElement>(null);
  // Lo que se escribe antes de que la página responda no llega a React: se recoge al arrancar, o la lista saldría sin filtrar.
  useEffect(() => {
    const texto = buscador.current?.value;
    if (texto) setQ((a) => ({ ...a, texto }));
  }, []);
  const total = useMemo(() => grupos.reduce((s, g) => s + g.filas.length, 0), [grupos]);
  // El mismo número que la portada, que solo cuenta lo que ya está.
  const proximas = useMemo(() => grupos.reduce((s, g) => s + g.filas.filter((f) => f.estado === 'proximamente').length, 0), [grupos]);
  const vistos = useMemo(() => grupos.map((g) => ({ ...g, filas: g.filas.filter((f) => pasa(f, q)) })).filter((g) => g.filas.length > 0), [grupos, q]);
  const n = vistos.reduce((s, g) => s + g.filas.length, 0);
  const cambiar = (c: Partial<Filtro>) => setQ((a) => ({ ...a, ...c }));

  return (
    <>
      <form className="fe27-filtros" role="search" aria-label="Buscar en las novedades" onSubmit={(e) => e.preventDefault()}>
        <label className="fe27-filtros-buscar">
          <span>Buscar</span>
          <span className="fe27-campo"><Search aria-hidden="true" /><input ref={buscador} type="search" value={q.texto} onChange={(e) => cambiar({ texto: e.target.value })} placeholder="bono, QR, widget…" autoComplete="off" /></span>
        </label>
        <label>
          <span>Estado</span>
          <select value={q.plan ? 'plan' : q.estado} onChange={(e) => (e.target.value === 'plan' ? cambiar({ plan: true, estado: 'todos' }) : cambiar({ plan: false, estado: e.target.value as Estado | 'todos' }))}>
            <option value="todos">Todos</option>
            {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            <option value="plan">Según el plan</option>
          </select>
        </label>
        <label>
          <span>Dónde</span>
          <select value={q.en} onChange={(e) => cambiar({ en: e.target.value as Dispositivo | 'todos' })}>
            <option value="todos">En todas partes</option>
            {Object.entries(EN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={q.tipo} onChange={(e) => cambiar({ tipo: e.target.value as Filtro['tipo'] })}>
            <option value="todos">Todo</option>
            <option value="lanzamiento">Lanzamientos</option>
            <option value="mejora">Mejoras</option>
          </select>
        </label>
        <p className="fe27-filtros-cuenta" role="status">{n === total ? `${total - proximas} novedades${proximas ? ` y ${proximas} próximamente` : ''}` : `${n} de ${total}`}</p>
      </form>

      {n === 0 && (
        <p className="fe27-filtros-vacio">
          Nada con esos filtros. <button type="button" onClick={() => setQ(TODO)}>Quitar los filtros</button>
        </p>
      )}

      <div className="fe27-lista">
        {vistos.map((g) => (
          <section key={g.id} aria-labelledby={`indice-${g.id}`}>
            <h3 id={`indice-${g.id}`}><a href={`#${g.id}`}><span>{g.numero}</span> {g.nombre}</a></h3>
            <ul>
              {g.filas.map((f) => (
                <li key={f.id} data-tipo={f.tipo}>
                  <div>
                    <a href={`#${f.id}`} className="fe27-lista-nombre">{f.titulo}</a>
                    <p><span data-estado={f.estado}>{f.plan && f.estado === 'disponible' ? 'Según el plan' : ESTADOS[f.estado]}</span> · {f.en.map((d) => EN[d]).join(', ')}</p>
                  </div>
                  <div className="fe27-lista-acciones">
                    {f.ayuda && <a href={`/ayuda/${f.ayuda}`} aria-label={`Guía: ${f.titulo}`} title="Leer la guía"><BookOpen aria-hidden="true" /></a>}
                    {f.accion && <a href={`${PANEL}${f.accion}`} aria-label={`Abrir en tu panel: ${f.titulo}`} title="Abrir en tu panel"><ArrowUpRight aria-hidden="true" /></a>}
                    <CopiarEnlace id={f.id} titulo={f.titulo} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
