'use client';

// La agenda de Tentare Manager: una semana arriba (como el Calendario de iOS) y las clases del día elegido.
// El equipo ve la sede entera (y crea una clase puntual con «+»); el instructor, las suyas y, aparte,
// el calendario general del estudio en solo lectura.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useManager } from './contexto';
import { useAhora } from './usos';
import { HojaClase } from './HojaClase';
import { AvisoLectura, Cabecera, Esqueleto, FilaClase, Seccion, Vacio } from './piezas';
import { leerAgenda, type ClaseGestion } from '@/lib/gestion/cliente';
import { useLectura } from '@/lib/gestion/use-lectura';
import { diasDeSemana, lunesDe } from '@/lib/gestion/agenda-reglas';
import { addDias, fechaLarga, hoyISO } from '@/lib/student/formato';

const LETRAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
// El día que se estaba mirando, para volver a él al salir de una clase. Solo la fecha y en memoria.
let diaVisto: string | null = null;
let ambitoVisto: 'suyas' | 'estudio' = 'suyas';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export function Agenda() {
  const { sesion, sinRed, alCaducar } = useManager();
  const ahora = useAhora();
  const hoy = hoyISO(new Date(ahora));
  const [dia, setDia] = useState(() => diaVisto ?? hoy);
  useEffect(() => { diaVisto = dia; }, [dia]);
  const [nueva, setNueva] = useState(false);
  const [ambito, setAmbito] = useState(ambitoVisto);
  useEffect(() => { ambitoVisto = ambito; }, [ambito]);
  const [hecho, setHecho] = useState<string | null>(null);
  const lunes = lunesDe(dia);
  const dias = useMemo(() => diasDeSemana(lunes), [lunes]);

  const cargar = useCallback(() => leerAgenda(sesion, lunes, addDias(lunes, 6), ambito), [sesion, lunes, ambito]);
  const { datos, leidoEn, error, refrescar } = useLectura<ClaseGestion[]>({ sesion, que: `semana:${ambito}:${lunes}`, cargar, guardar: true, alCaducar });

  const conClases = useMemo(() => new Set((datos ?? []).filter((c) => !c.cancelada).map((c) => c.fecha)), [datos]);
  const delDia = (datos ?? []).filter((c) => c.fecha === dia).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
  const mes = MESES[Number(dia.slice(5, 7)) - 1] ?? '';
  const anio = dia.slice(0, 4) === hoy.slice(0, 4) ? '' : ` ${dia.slice(0, 4)}`;
  const { equipo, llegadas } = sesion.capacidades;
  const general = !equipo && ambito === 'estudio';

  const semana = (
    <div className="gm-semana" role="group" aria-label="Semana">
      {dias.map((d, i) => (
        <button
          key={d}
          type="button"
          className="gm-dia"
          aria-pressed={d === dia}
          aria-label={fechaLarga(d)}
          data-hoy={d === hoy || undefined}
          onClick={() => setDia(d)}
        >
          <span className="gm-dia-letra">{LETRAS[i]}</span>
          <span className="gm-dia-numero gm-num">{Number(d.slice(8))}</span>
          <span className="gm-dia-punto" data-visible={conClases.has(d) || undefined} />
        </button>
      ))}
    </div>
  );

  return (
    <main className="gm-pantalla">
      <Cabecera
        titulo={`${mes}${anio}`}
        accion={sesion.capacidades.equipo ? (
          <button type="button" className="gm-boton gm-boton-corto" onClick={() => setNueva(true)}>
            <Plus aria-hidden size={18} />
            Nueva clase
          </button>
        ) : null}
      />
      <div className="gm-fechas" role="group" aria-label="Navegación de fechas">
        <button type="button" className="gm-icono" aria-label="Semana anterior" onClick={() => setDia(addDias(lunes, -7))}>
          <ChevronLeft aria-hidden size={22} />
        </button>
        {dia !== hoy && <button type="button" className="gm-enlace" onClick={() => setDia(hoy)}>Hoy</button>}
        <button type="button" className="gm-icono" aria-label="Semana siguiente" onClick={() => setDia(addDias(lunes, 7))}>
          <ChevronRight aria-hidden size={22} />
        </button>
      </div>
      {semana}
      {!equipo && (
        <div className="gm-ambito" role="group" aria-label="Qué calendario">
          <button type="button" className="gm-ambito-opcion" aria-pressed={ambito === 'suyas'} onClick={() => setAmbito('suyas')}>Mis clases</button>
          <button type="button" className="gm-ambito-opcion" aria-pressed={ambito === 'estudio'} onClick={() => setAmbito('estudio')}>Todo el estudio</button>
        </div>
      )}
      {hecho && <p className="gm-aviso" role="status">{hecho}</p>}
      <AvisoLectura error={error} leidoEn={leidoEn} sinRed={sinRed && !leidoEn} alReintentar={() => void refrescar()} />
      {!datos ? (
        error ? (
          <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargar la agenda'}>
            <button type="button" className="gm-boton" onClick={() => void refrescar()}>Reintentar</button>
          </Vacio>
        ) : <Esqueleto />
      ) : delDia.length === 0 ? (
        <Vacio titulo={equipo || general ? 'Sin clases este día' : 'No das clase este día'} />
      ) : (
        <Seccion titulo={fechaLarga(dia)}>
          {delDia.map((c) => (
            <FilaClase key={c.id} clase={c} ahoraMs={ahora} conInstructora={equipo || general} soloLectura={general} ocupacion={llegadas ? 'reservas' : 'plazas'} />
          ))}
        </Seccion>
      )}
      {sesion.capacidades.equipo && (
        <HojaClase
          modo={nueva ? { tipo: 'crear', fecha: dia < hoy ? hoy : dia, ...(dia < hoy ? { nota: 'Ese día ya ha pasado: se propone hoy.' } : {}) } : null}
          alCerrar={() => setNueva(false)}
          alGuardar={(t) => { setHecho(t); void refrescar(); }}
        />
      )}
    </main>
  );
}
