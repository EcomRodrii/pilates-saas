'use client';

// Las clases que se repiten y se acaban. Antes de renovar se ve qué se crearía: lo calcula la misma función que renueva,
// sin guardar nada. Lo que se dice al terminar sale de lo que contesta el servidor.

import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { HojaAcciones, HojaCompleta } from './hojas';
import { Cabecera, Datos, Esqueleto, Pantalla, Seccion, Vacio } from './piezas';
import { SoloSi } from './SoloSi';
import { Fallo, useServidor } from './use-servidor';
import { leerSeriesPorRenovar, noRenovarSerie, renovarSerie, simularRenovacion, type SerieConNombre } from '@/lib/gestion/cliente-decidir';
import {
  fechaDMY, MAX_SEMANAS_RENOVACION, resumenSimulacion, semanasValidas, textoFinSerie, textoTrasRenovar, type ResultadoRenovarSerie,
} from '@/lib/series-renovacion';
import { hoyISO } from '@/lib/student/formato';

export function Renovar() {
  const { sesion } = useManager();
  return <SoloSi puede={sesion.capacidades.equipo}><Lista /></SoloSi>;
}

function Lista() {
  const { sesion } = useManager();
  const cargar = useCallback(() => leerSeriesPorRenovar(sesion), [sesion]);
  const { datos, error, reintentar, recargar } = useServidor(cargar, 'renovar');
  const [vista, setVista] = useState<{ serie: SerieConNombre; vez: number } | null>(null);
  const [vez, setVez] = useState(0);
  const [nota, setNota] = useState<string | null>(null);
  const [hoy] = useState(() => hoyISO());

  const hecho = (texto: string) => { setVista(null); setNota(texto); recargar(); };

  return (
    <Pantalla>
      <Cabecera atras titulo="Clases que se acaban" />
      {nota && <p className="gm-aviso" role="status">{nota}</p>}
      {error && !datos ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto />
        : datos.length === 0 ? <Vacio titulo="Ninguna se acaba pronto" /> : (
          <Seccion etiqueta="Clases que se acaban" plana>
            {datos.map((s) => (
              <li key={s.serieId} data-testid="serie-por-renovar">
                <button type="button" className="gm-fila gm-fila-boton" onClick={() => { setNota(null); setVez(vez + 1); setVista({ serie: s, vez }); }}>
                  <span className="gm-fila-centro">
                    <span className="gm-fila-titulo">{s.nombre}</span>
                    <Datos>{[
                      <span key="fin" data-peligro={s.terminada || undefined}>{textoFinSerie(s.ultimaFecha, hoy)}</span>,
                      s.plazasFijas > 0 && <span key="fijas">{s.plazasFijas === 1 ? '1 con clase fija' : `${s.plazasFijas} con clase fija`}</span>,
                      s.renovacionAutomatica && <span key="sola">Se renueva sola</span>,
                    ]}</Datos>
                  </span>
                  <ChevronRight aria-hidden className="gm-chevron" size={18} />
                </button>
              </li>
            ))}
          </Seccion>
        )}
      <HojaCompleta abierta={vista !== null} titulo="Renovar clase" alCerrar={() => setVista(null)}>
        {vista && <Formulario key={vista.vez} serie={vista.serie} alHacer={hecho} />}
      </HojaCompleta>
    </Pantalla>
  );
}

function Formulario({ serie, alHacer }: { serie: SerieConNombre; alHacer: (texto: string) => void }) {
  const { alCaducar } = useManager();
  const { serieId } = serie;
  // `null`: sin tocar, las semanas de la última vez.
  const [semanas, setSemanas] = useState<string | null>(null);
  const [vista, setVista] = useState<ResultadoRenovarSerie | null>(null);
  const [intento, setIntento] = useState(0);
  const [guardando, setGuardando] = useState<'renovar' | 'dejar' | null>(null);
  const [preguntando, setPreguntando] = useState(false);
  const [error, setError] = useState<{ texto: string; alMirar: boolean } | null>(null);

  const n = semanas === null ? null : Number(semanas);
  const valida = n === null || semanasValidas(n);
  // Solo se renueva lo que se está viendo.
  const alDia = vista !== null && valida && (n === null || vista.semanas === n);

  useEffect(() => {
    if (!valida || alDia) return;
    let vivo = true;
    const t = setTimeout(() => {
      void simularRenovacion(serieId, n).then((r) => {
        if (!vivo) return;
        if (r.ok) { setError(null); setVista(r.resultado); return; }
        if (r.sesionCaducada) { alCaducar(); return; }
        setError({ texto: r.error, alMirar: true });
      });
    }, n === null ? 0 : 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [serieId, n, valida, alDia, intento, alCaducar]);

  const puede = alDia && vista.creadas > 0 && vista.periodoActual !== null && guardando === null;

  async function renovar() {
    if (!puede || !vista || vista.periodoActual === null) return;
    setGuardando('renovar');
    setError(null);
    const r = await renovarSerie(serieId, vista.semanas, vista.periodoActual);
    setGuardando(null);
    if (r.ok) alHacer(textoTrasRenovar(r.resultado));
    else if (r.sesionCaducada) alCaducar();
    else setError({ texto: r.error, alMirar: false });
  }

  async function dejar() {
    if (guardando) return;
    setGuardando('dejar');
    setError(null);
    const r = await noRenovarSerie(serieId);
    setGuardando(null);
    if (r.ok) alHacer(r.texto);
    else if (r.sesionCaducada) alCaducar();
    else setError({ texto: r.error, alMirar: false });
  }

  return (
    <form className="gm-formulario" onSubmit={(e) => { e.preventDefault(); void renovar(); }}>
      <div className="gm-campos">
        <ul className="gm-frases">
          <li data-fuerte>{serie.nombre}</li>
          <li>Sigue con el horario, la sala, el instructor y el aforo de su última clase.</li>
        </ul>
        <label className="gm-campo">Semanas más
          <input
            type="number" inputMode="numeric" min={1} max={MAX_SEMANAS_RENOVACION} enterKeyHint="done"
            value={semanas ?? (vista ? String(vista.semanas) : '')} disabled={guardando !== null}
            onChange={(e) => { setError(null); setSemanas(e.target.value); }}
          />
        </label>
        {!valida ? <p className="gm-frases" role="alert" data-tono="mal">Elige entre 1 y {MAX_SEMANAS_RENOVACION} semanas.</p>
          : alDia ? (
            <ul className="gm-frases" data-testid="renovar-resumen">
              <li>Del {fechaDMY(vista.desde)} al {fechaDMY(vista.hasta)}.</li>
              {resumenSimulacion(vista).map((f) => (
                <li key={f.texto} data-tono={f.tono}>{f.texto}{f.detalle && <ul>{f.detalle.map((d) => <li key={d}>{d}</li>)}</ul>}</li>
              ))}
            </ul>
          ) : !error && <p className="gm-frases" role="status">Mirando el calendario…</p>}
      </div>
      {error && (
        <p className="gm-nota" role="alert" data-error>
          {error.texto}{error.alMirar && <> <button type="button" className="gm-enlace" onClick={() => { setError(null); setIntento(intento + 1); }}>Reintentar</button></>}
        </p>
      )}
      <div className="gm-formulario-pie">
        <button type="submit" className="gm-boton" disabled={!puede} aria-busy={guardando === 'renovar' || undefined}>
          {guardando === 'renovar' ? 'Renovando…' : alDia ? `Renovar ${vista.semanas === 1 ? '1 semana' : `${vista.semanas} semanas`}` : 'Renovar'}
        </button>
        <button type="button" className="gm-boton-secundario" disabled={guardando !== null} aria-busy={guardando === 'dejar' || undefined} onClick={() => setPreguntando(true)}>No renovar</button>
      </div>
      <HojaAcciones
        confirmar
        abierta={preguntando}
        titulo="¿No renovar esta clase?"
        sub={serie.plazasFijas > 0 ? 'Cuando se acabe, ese hueco se queda sin clase y sus clases fijas, sin reserva.' : 'Cuando se acabe, ese hueco se queda sin clase.'}
        acciones={[{ texto: 'No renovar', peligro: true, alElegir: () => void dejar() }]}
        alCerrar={() => setPreguntando(false)}
      />
    </form>
  );
}
