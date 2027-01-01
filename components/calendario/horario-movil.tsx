'use client';

// «Horario» en el teléfono (30-dic-2026): lo que se repite cada semana, visto por clase o por cliente. Los datos, los permisos y
// las acciones son los del ordenador (`vista-horario.tsx`, `clases-fijas-por-alumna.tsx`): aquí solo cambia la forma.

import { hastaElDia } from '@/lib/student/plaza-fija';
import { useState, type ReactNode } from 'react';
import { CalendarDays, Pin, RefreshCw, UserRound } from 'lucide-react';
import {
  Aviso, Boton, Buscador, Chips, Cifra, Cifras, FilaConBoton, Hoja, HojaAcciones, HojaElegir, Mosaico, Renglon, Seccion, Sello, Tarjeta, Vacio, type Accion, type Tono,
} from '@/components/movil/piezas';
import { FichaPlazaFija } from '@/components/socios/ficha-plaza-fija';
import type { VistaHorarioProps } from '@/components/calendario/vista-horario';
import type { MostrarToast } from '@/components/ui/toast';
import type { TarjetaHorario } from '@/lib/horario-fijo';
import type { clasesFijasPorAlumna, EstadoClaseFija, FiltroEstadoClaseFija } from '@/lib/plazas-fijas-por-alumna';
import { diasHastaFin, nombreSerie } from '@/lib/series-renovacion';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** Por clase: una fila por clase que se repite; al pulsarla, lo que se puede hacer con ella. */
export function HorarioMovil({ p, colorDe, finDe }: {
  p: VistaHorarioProps; colorDe: (tipoId: string) => string; finDe: (t: TarjetaHorario) => { texto: string; aviso: boolean };
}) {
  const [abierta, setAbierta] = useState<TarjetaHorario | null>(null);
  if (!p.horario) {
    return p.error
      ? <div role="alert"><Vacio titulo="No se ha podido cargar el horario" accion={<Boton onClick={p.onReintentar}>Reintentar</Boton>}>{p.error}</Vacio></div>
      : <p className="mv-nota" role="status">Cargando el horario…</p>;
  }
  const { dias, huerfanas } = p.horario;
  const tarjetas = dias.flatMap(d => d.tarjetas);
  const nFijas = tarjetas.reduce((n, t) => n + t.plazasFijas.length, 0);
  const nPronto = tarjetas.filter(t => !t.renovacionAutomatica && !t.noRenovar && diasHastaFin(p.hoy, t.ultimaFecha) <= 30).length;
  const nombreDe = (t: TarjetaHorario) => nombreSerie(t, p.nombreTipo, p.nombreSala);
  const acciones: Accion[] = abierta ? [
    { texto: 'Ver la próxima clase', icono: CalendarDays, alElegir: () => p.onVerClase(abierta) },
    ...(p.puedeAsignarPlaza ? [{ texto: 'Añadir clase fija', nota: 'Que un cliente venga cada semana a este hueco', icono: Pin, alElegir: () => p.onAnadirPlaza(abierta) }] : []),
    ...(p.puedeRenovar ? [{ texto: 'Renovar', nota: finDe(abierta).texto, icono: RefreshCw, alElegir: () => p.onRenovar(abierta) }] : []),
  ] : [];
  return (
    <div data-testid="vista-horario">
      {tarjetas.length > 0 && (
        <div data-testid="resumen-horario">
          <Cifras>
            <Cifra que="Se repiten" cuanto={tarjetas.length} />
            <Cifra que="Clases fijas" cuanto={nFijas} />
            {nPronto > 0 && <Cifra que="Terminan en un mes" cuanto={nPronto} />}
          </Cifras>
        </div>
      )}
      {huerfanas.length > 0 && (
        <div data-testid="plazas-sin-clase">
          <Aviso tono="amarillo">
            <b>{huerfanas.length === 1 ? 'Una clase fija apunta a un horario que ya no existe' : `${huerfanas.length} clases fijas apuntan a un horario que ya no existe`}</b><br />
            Cámbialas a la clase nueva desde la ficha de cada cliente.
          </Aviso>
          <Tarjeta>
            {huerfanas.map(pf => (
              <Renglon key={pf.id} texto={p.nombreClienta(pf.socioId)} nota={`${DIAS[pf.diaSemana]} ${pf.horaInicio.slice(0, 5)} · ${p.nombreSala(pf.salaId) ?? 'Sala'}`} href={`/clientas/${pf.socioId}`} />
            ))}
          </Tarjeta>
        </div>
      )}
      {dias.length === 0 && (
        <Vacio titulo="Tu semana, siempre igual" accion={p.onCrearRecurrente && <Boton tono="negro" onClick={p.onCrearRecurrente}>Crear clase recurrente</Boton>}>
          Una clase recurrente sale aquí con su horario, hasta cuándo va y quién viene fija.
        </Vacio>
      )}
      {dias.map(d => (
        <section key={d.diaSemana} aria-label={DIAS[d.diaSemana]}>
          <Seccion titulo={DIAS[d.diaSemana]} n={d.tarjetas.length} />
          <ul>
            {d.tarjetas.map(t => {
              const enPausa = t.plazasFijas.filter(x => x.enPausa).length;
              const sinCuota = t.plazasFijas.filter(x => x.sinCuota).length;
              const activas = t.plazasFijas.filter(x => !x.enPausa && !x.sinCuota).length;
              const fin = finDe(t);
              const nombres = t.plazasFijas.map(x => p.nombreClienta(x.socioId) + (x.hasta ? ` (${hastaElDia(x.hasta)})` : ''));
              return (
                <li key={`${t.serieId}-${t.diaSemana}`} data-testid="tarjeta-horario" aria-label={nombreDe(t)}>
                  <FilaConBoton
                    mosaico={<Mosaico><span className="mv-hora"><b>{t.hora}</b></span></Mosaico>}
                    titulo={<><i className="mv-punto" style={{ background: colorDe(t.tipoClaseId) }} aria-hidden />{p.nombreTipo(t.tipoClaseId) ?? 'Clase'}</>}
                    lee={`Qué hacer con ${nombreDe(t)}`}
                    datos={[p.nombreInstructora(t.instructorId) ?? 'Sin instructor', p.nombreSala(t.salaId) ?? 'Sala']}
                    abajo={(
                      <span className="mv-lineas">
                        <span>{activas}/{t.aforo} con clase fija{enPausa > 0 && ` · ${enPausa} en pausa`}{sinCuota > 0 && ` · ${sinCuota} sin cuota`}</span>
                        {nombres.length > 0 && <span className="mv-gris">{nombres.slice(0, 4).join(', ')}{nombres.length > 4 && ` y ${nombres.length - 4} más`}</span>}
                        {fin.aviso ? <Sello tono="amarillo">{fin.texto}</Sello> : <span className="mv-gris">{fin.texto}</span>}
                      </span>
                    )}
                    alPulsar={() => setAbierta(t)}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {tarjetas.length > 0 && p.alumnasPidenPlaza !== undefined && (
        <div data-testid="aviso-peticiones-plaza-fija">
          <Seccion titulo="Desde la app" />
          <Tarjeta>
            <Renglon
              texto={p.alumnasPidenPlaza ? 'Tus clientes pueden pedir su clase fija' : 'Tus clientes no pueden pedir su clase fija'}
              nota={p.alumnasPidenPlaza
                ? p.plazasSeApruebanSolas ? 'Se da sola si cumple tus reglas; la que no, la decides en Resumen.' : 'Lo decides en Resumen.'
                : 'Se la das tú, aquí o en su ficha.'}
            />
            {!p.alumnasPidenPlaza && p.hrefAjustePeticiones && <Renglon texto="Dejar que la pidan ellos" href={p.hrefAjustePeticiones} />}
          </Tarjeta>
        </div>
      )}
      <HojaAcciones abierta={!!abierta} titulo={abierta ? nombreDe(abierta) : ''} acciones={acciones} alCerrar={() => setAbierta(null)} />
    </div>
  );
}

const TONO_FIJA: Record<EstadoClaseFija, Tono | undefined> = { activa: 'verde', pausa_programada: undefined, en_pausa: undefined, vuelta_por_decidir: 'amarillo' };

type Alumna = ReturnType<typeof clasesFijasPorAlumna>[number];

/** Por cliente: qué tiene fijo cada uno. Al pulsar, la misma sección de clases fijas de su ficha. */
export function FijasPorClienteMovil(p: {
  todas: Alumna[]; visibles: Alumna[]; nClases: number; nAvisos: number;
  texto: string; onTexto: (t: string) => void; estado: FiltroEstadoClaseFija; onEstado: (e: FiltroEstadoClaseFija) => void;
  filtros: ReadonlyArray<{ valor: FiltroEstadoClaseFija; label: string }>;
  dia: number | null; onDia: (d: number | null) => void; dias: ReadonlyArray<{ v: number; corto: string; largo: string }>;
  tipoDe: (id: string | null) => string | null; salaDe: (id: string) => string; estadoTexto: (e: EstadoClaseFija) => string; fecha: (ymd: string | null | undefined) => string;
  puedeGestionar: boolean; onToast: MostrarToast;
}) {
  const [filtrar, setFiltrar] = useState(false);
  const [abierta, setAbierta] = useState<Alumna | null>(null);
  if (p.todas.length === 0) {
    return <Vacio titulo="Nadie tiene clase fija todavía">Una clase fija le reserva sola su plaza cada semana. Dásela desde la ficha del cliente, o en «Horario» pulsando la clase.</Vacio>;
  }
  const diaDe = (v: number) => p.dias.find(d => d.v === v)?.corto ?? '—';
  const linea = (f: Alumna['filas'][number]): ReactNode => {
    const tipo = p.tipoDe(f.plaza.tipoClaseId);
    const pausada = f.estado === 'en_pausa' || f.estado === 'pausa_programada';
    return (
      <span key={f.plaza.id} className="mv-lineas">
        <span>{diaDe(f.plaza.diaSemana)} {f.plaza.horaInicio.slice(0, 5)} · {tipo ? `${tipo} · ` : ''}{p.salaDe(f.plaza.salaId)}</span>
        <span className="mv-gris">
          {f.estado !== 'activa' && <Sello tono={TONO_FIJA[f.estado]}>{p.estadoTexto(f.estado)}</Sello>}{' '}
          {f.plaza.vigenciaHasta ? `Hasta el ${p.fecha(f.plaza.vigenciaHasta)}` : 'Sin fecha de fin'}{pausada && f.plaza.pausaHasta ? ` · pausa hasta el ${p.fecha(f.plaza.pausaHasta)}` : ''}
        </span>
        {(f.sinCuota || f.sinClase || f.estado === 'vuelta_por_decidir') && (
          <span className="mv-alerta" role="status">
            {f.sinCuota ? 'Sin cuota que incluya esta clase: no se le reserva nada hasta que tenga una'
              : f.sinClase ? 'Sin clase en este horario: la clase se movió, cámbiala a la nueva'
              : 'Su pausa acabó y su sitio está libre: decide su vuelta en Resumen'}
          </span>
        )}
      </span>
    );
  };
  return (
    <section aria-label="Clases fijas por cliente">
      <Buscador valor={p.texto} alCambiar={p.onTexto} etiqueta="Buscar cliente" alFiltrar={() => setFiltrar(true)} puestos={p.dia === null ? 0 : 1} />
      <Chips etiqueta="Estado" activo={p.estado} alElegir={id => p.onEstado(id as FiltroEstadoClaseFija)} chips={p.filtros.map(f => ({ id: f.valor, texto: f.label }))} />
      <Cifras>
        <Cifra que="Clientes" cuanto={p.todas.length} />
        <Cifra que="Clases fijas" cuanto={p.nClases} />
        {p.nAvisos > 0 && <Cifra que="Con aviso" cuanto={p.nAvisos} puesta={p.estado === 'con_aviso'} alPulsar={() => p.onEstado(p.estado === 'con_aviso' ? 'todas' : 'con_aviso')} />}
      </Cifras>
      {p.visibles.length === 0 ? <Vacio titulo="Ningún cliente con esos filtros" /> : (
        <ul>
          {p.visibles.map(a => (
            <li key={a.socioId} aria-label={a.nombre}>
              <FilaConBoton
                mosaico={<Mosaico nombre={a.nombre} />} titulo={a.nombre}
                lee={p.puedeGestionar ? `Gestionar las clases fijas de ${a.nombre}` : `Ver la ficha de ${a.nombre}`}
                abajo={<span className="mv-lineas">{a.filas.map(linea)}</span>}
                {...(p.puedeGestionar ? { alPulsar: () => setAbierta(a) } : { href: `/clientas/${a.socioId}` })}
              />
            </li>
          ))}
        </ul>
      )}
      <HojaElegir
        abierta={filtrar} titulo="Día" alCerrar={() => setFiltrar(false)} valor={p.dia === null ? '' : String(p.dia)}
        opciones={[{ id: '', texto: 'Todos los días' }, ...p.dias.map(d => ({ id: String(d.v), texto: d.largo }))]}
        alElegir={v => p.onDia(v === '' ? null : Number(v))}
      />
      <Hoja grande abierta={!!abierta} titulo={abierta?.nombre ?? ''} etiqueta={abierta ? `Clases fijas de ${abierta.nombre}` : 'Clases fijas'} alCerrar={() => setAbierta(null)}>
        {abierta && (
          <>
            <Tarjeta><Renglon Icono={UserRound} texto="Abrir su ficha" href={`/clientas/${abierta.socioId}`} /></Tarjeta>
            <div className="mv-adapta mv-hueco"><FichaPlazaFija socioId={abierta.socioId} onToast={p.onToast} /></div>
          </>
        )}
      </Hoja>
    </section>
  );
}
