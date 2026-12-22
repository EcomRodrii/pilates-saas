'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { Sheet } from '@/components/student/ui/Sheet';
import { Icono } from '@/components/student/ui/Icono';
import { Foto } from '@/components/student/ui/Foto';
import { getClases, getInstructoras } from '@/lib/student/datos';
import { horaAhora, hoyISO } from '@/lib/student/formato';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import type { Clase, Instructora } from '@/lib/student/tipos';

const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** El buscador de la cabecera, como la referencia: pantalla entera y los próximos horarios de cada clase. */
export function BuscadorEstudio() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState('');
  const [datos, setDatos] = useState<{ clases: Clase[]; instructoras: Instructora[] } | null>(null);
  const [fallo, setFallo] = useState(false);
  const rotulo = `Buscar en ${estudio.nombre}`;
  const campo = useRef<HTMLInputElement>(null);
  // La hoja lleva el foco a su panel al abrirse: el campo lo toma justo después.
  useEffect(() => {
    if (!abierto) return;
    const t = setTimeout(() => campo.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [abierto]);

  useEffect(() => {
    if (!abierto || datos) return;
    let vivo = true;
    void Promise.all([getClases(estudio.slug), getInstructoras(estudio.slug)])
      .then(([clases, instructoras]) => { if (vivo) { setDatos({ clases, instructoras }); setFallo(false); } })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [abierto, datos, estudio.slug]);

  const texto = sinTildes(q.trim());
  const hoy = hoyISO();
  const ahora = horaAhora();
  const quien = new Map((datos?.instructoras ?? []).map((i) => [i.id, i.nombre]));
  const grupos = new Map<string, Clase[]>();
  if (texto) {
    for (const c of datos?.clases ?? []) {
      if (c.fecha < hoy || (c.fecha === hoy && c.hora <= ahora)) continue;
      if (!sinTildes(`${c.nombre} ${c.tipo} ${quien.get(c.instructoraId) ?? ''}`).includes(texto)) continue;
      const clave = `${c.nombre}·${c.instructoraId}`;
      grupos.set(clave, [...(grupos.get(clave) ?? []), c]);
    }
  }
  const cerrar = () => { setAbierto(false); setQ(''); };

  return (
    <>
      <button type="button" className="buscador-estudio" onClick={() => setAbierto(true)} aria-haspopup="dialog">
        <Icono nombre="buscar" tamano={19} />
        <span>{rotulo}</span>
      </button>
      <Sheet open={abierto} onClose={cerrar} label={rotulo}>
        {abierto && (
          <>
            <div className="cabecera-hoja buscador-pantalla__cab">
              <label className="buscador-estudio">
                <Icono nombre="buscar" tamano={19} />
                <input ref={campo} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={rotulo} aria-label={rotulo} />
              </label>
              <button type="button" className="boton-redondo tap" onClick={cerrar} aria-label="Cerrar"><Icono nombre="cerrar" tamano={18} /></button>
            </div>
            {!texto && <p className="buscador-pantalla__nota">Busca clases y instructores en {estudio.nombre}</p>}
            {texto && fallo && <p className="buscador-pantalla__nota" role="alert">No hemos podido buscar. Revisa la conexión.</p>}
            {texto && !datos && !fallo && <p className="buscador-pantalla__nota" role="status">Buscando…</p>}
            {texto && datos && grupos.size === 0 && <p className="buscador-pantalla__nota" role="status">Nada con «{q.trim()}».</p>}
            <ul className="buscador-pantalla__lista">
              {[...grupos.values()].map((clases) => {
                const c = clases[0];
                return (
                  <li key={c.id} className="card">
                    <div className="buscador-pantalla__arriba">
                      <Foto src={c.fotoUrl} ancho={48} alto={48} sizes="48px" style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover' }} />
                      <span>
                        <small>{c.duracionMin} min</small>
                        <b>{c.nombre}</b>
                        <small>{quien.get(c.instructoraId)}</small>
                      </span>
                    </div>
                    <div className="buscador-pantalla__horas">
                      {clases.slice(0, 3).map((x) => (
                        <Link key={x.id} href={href(`/reservar/${x.id}`)} onClick={cerrar} transitionTypes={TRANSICION_ADELANTE} className="tap">
                          {DIAS[new Date(`${x.fecha}T12:00:00Z`).getUTCDay()]}. {x.hora}
                        </Link>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Sheet>
    </>
  );
}
