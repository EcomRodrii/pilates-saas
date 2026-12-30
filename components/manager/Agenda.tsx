'use client';

// La agenda de Tentare Manager: una semana arriba (como el Calendario de iOS) y las clases del día elegido.
// El equipo ve la sede entera (y crea una clase puntual con «+»); el instructor, las suyas (y crea la suya, si el estudio
// le deja) y, aparte, el calendario general del estudio en solo lectura.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, QrCode, Search } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from './enlace';
import { FUNDIDO } from './recorrido';
import { TodasLasOpciones } from './DelPanel';
import { useManager } from './contexto';
import { useAhora } from './usos';
import { HojaClase } from './HojaClase';
import { AvisoLectura, Cabecera, Esqueleto, FilaClase, Pantalla, Seccion, Vacio } from './piezas';
import { leerAgenda, type ClaseGestion } from '@/lib/gestion/cliente';
import { useLectura } from '@/lib/gestion/use-lectura';
import { diasDeSemana, lunesDe } from '@/lib/gestion/agenda-reglas';
import { addDias, fechaLarga, hoyISO } from '@/lib/student/formato';

const LETRAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
// El día que se estaba mirando, para volver a él al salir de una clase. Solo la fecha y en memoria.
let diaVisto: string | null = null;
let ambitoVisto: 'suyas' | 'estudio' = 'suyas';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const mayuscula = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function Agenda() {
  const { sesion, sinRed, alCaducar } = useManager();
  const ahora = useAhora(5_000);
  const hoy = hoyISO(new Date(ahora));
  // `?fecha=` y `?nueva=1`, como en el calendario del ordenador.
  const pedido = useSearchParams();
  const direccion = usePathname();
  const fecha = pedido.get('fecha');
  const [dia, setDia] = useState(() => (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : diaVisto ?? hoy));
  useEffect(() => { diaVisto = dia; }, [dia]);
  const [nueva, setNueva] = useState(() => pedido.has('nueva'));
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
  const crea = equipo || sesion.creaClases;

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
    <Pantalla>
      <Cabecera
        titulo={`${mes}${anio}`}
        accion={(
          <>
            <button type="button" className="gm-icono" aria-label="Semana anterior" onClick={() => setDia(addDias(lunes, -7))}>
              <ChevronLeft aria-hidden size={22} />
            </button>
            <button type="button" className="gm-icono" aria-label="Semana siguiente" onClick={() => setDia(addDias(lunes, 7))}>
              <ChevronRight aria-hidden size={22} />
            </button>
            {crea && (
              <button type="button" className="gm-icono" onClick={() => setNueva(true)}>
                <Plus aria-hidden size={22} />
                <span className="sr-only">Nueva clase</span>
              </button>
            )}
            <Link href="/manager/buscar" transitionTypes={FUNDIDO} className="gm-icono" aria-label="Buscar"><Search aria-hidden size={22} /></Link>
            {sesion.qrAcceso && (
              <Link href="/manager/escanear" transitionTypes={FUNDIDO} className="gm-icono" aria-label="Escanear QR"><QrCode aria-hidden size={22} /></Link>
            )}
          </>
        )}
      />
      {semana}
      {!equipo && (
        <div className="gm-chips" role="group" aria-label="Qué calendario">
          <button type="button" className="gm-chip" aria-pressed={ambito === 'suyas'} onClick={() => setAmbito('suyas')}>Mis clases</button>
          <button type="button" className="gm-chip" aria-pressed={ambito === 'estudio'} onClick={() => setAmbito('estudio')}>Todo el estudio</button>
        </div>
      )}
      {hecho && <p className="gm-aviso" role="status">{hecho}</p>}
      <AvisoLectura error={error} leidoEn={leidoEn} sinRed={sinRed && !leidoEn} alReintentar={() => void refrescar()} />
      <div className="gm-seccion-cabecera" data-plana="">
        <h2 className="gm-seccion-titulo">{mayuscula(fechaLarga(dia))}</h2>
        {dia !== hoy && <button type="button" className="gm-enlace" onClick={() => setDia(hoy)}>Ir a hoy</button>}
      </div>
      {!datos ? (
        error ? (
          <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargar las clases'}>
            <button type="button" className="gm-boton" onClick={() => void refrescar()}>Reintentar</button>
          </Vacio>
        ) : <Esqueleto />
      ) : delDia.length === 0 ? (
        <Vacio titulo={equipo || general ? 'Sin clases este día' : 'No das clase este día'} />
      ) : (
        <Seccion etiqueta={fechaLarga(dia)} plana>
          {delDia.map((c) => (
            <FilaClase key={c.id} clase={c} ahoraMs={ahora} conInstructora={equipo || general} soloLectura={general} ocupacion={llegadas ? 'reservas' : 'plazas'} />
          ))}
        </Seccion>
      )}
      {crea && (
        <HojaClase
          modo={nueva ? { tipo: 'crear', fecha: dia < hoy ? hoy : dia, ...(dia < hoy ? { nota: 'Ese día ya ha pasado: se propone hoy.' } : {}) } : null}
          alCerrar={() => {
            setNueva(false);
            // Al recargar o volver atrás no se abre otra vez.
            if (pedido.has('nueva')) window.history.replaceState(null, '', direccion);
          }}
          alGuardar={(t) => { setHecho(t); void refrescar(); }}
        />
      )}
      <TodasLasOpciones ruta="/calendario" texto="Calendario completo" />
    </Pantalla>
  );
}
