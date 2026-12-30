'use client';

// El Calendario en el teléfono con el diseño aprobado (30-dic-2026): el mes como título, que despliega las vistas; la semana en
// una tira; las cifras que filtran, y las clases en filas. Solo presentación: los datos, los permisos y lo que hace cada botón
// llegan de la página, los mismos que en el ordenador.

import { useState, type ReactNode } from 'react';
import { CirclePlay, CirclePlus, Ellipsis, ListFilter, QrCode, Repeat, Search, SquareCheck, Upload, UserCheck } from 'lucide-react';
import {
  Aviso, BarraSeleccion, Boton, BotonCabecera, Buscador, Cabecera, Cifra, Cifras, Fila, Hoja, HojaAcciones, Mosaico, Periodo, RenglonInterruptor,
  RenglonSelector, Seccion, Sello, Tarjeta, Vacio, type Accion, type Tono, type Vista,
} from '@/components/movil/piezas';
import { useTutorialDePantalla } from '@/components/tutorial/boton-tutorial';
import type { CabeceraCalendarioProps } from '@/components/calendario/cabecera-calendario';
import type { FilaColumna } from '@/components/calendario/columna-calendario';
import type { ClaseDeAgenda, VistaAgendaProps } from '@/components/calendario/vista-agenda';
import { buscarSesiones, type SesionBuscable } from '@/lib/calendario-busqueda';
import type { FiltroResumen, MarcaClase, ResumenVista, TipoAviso } from '@/lib/calendario/marca-clase';
import { PINTA } from '@/lib/calendario-estado';
import { ratioOcupacion } from '@/lib/ocupacion';
import { capitalizarPrimera, horaEstudio } from '@/lib/utils';

export interface FiltrosCalendarioMovil {
  soloConApuntadas: boolean;
  onSoloConApuntadas: (v: boolean) => void;
  tipos: FilaColumna[];
  onTipo: (id: string) => void;
  instructoras: FilaColumna[];
  onInstructora: (id: string) => void;
  hayApagadas: boolean;
  onVerTodo: () => void;
}

export interface CabeceraCalendarioMovilProps extends Omit<CabeceraCalendarioProps, 'compacta' | 'ventana' | 'buscador' | 'instructoras' | 'filtroInstructora' | 'onInstructora'> {
  /** El mes que se está viendo. */
  titulo: string;
  /** Vistas que en el ordenador están en otro sitio: «Clases fijas» y «Plazas libres». */
  masVistas: readonly Vista[];
  vistaActual: string;
  filtros: FiltrosCalendarioMovil;
  busqueda: { candidatas: SesionBuscable[]; texto: string; onTexto: (t: string) => void; onSeleccionar: (id: string) => void };
}

export function CabeceraCalendarioMovil(p: CabeceraCalendarioMovilProps) {
  const [hoja, setHoja] = useState<'mas' | 'filtros' | 'buscar' | null>(null);
  const cerrar = () => setHoja(null);
  const tutorial = useTutorialDePantalla(p.tutorialAbreSolo);
  const f = p.filtros;
  const conFechas = p.vista !== 'horario';
  const puestos = (p.filtroSala !== 'todas' ? 1 : 0) + (f.soloConApuntadas ? 1 : 0) + f.tipos.filter(t => t.apagada).length + f.instructoras.filter(i => i.apagada).length;
  const buscando = p.busqueda.texto.trim();
  const acciones: Accion[] = [
    ...(conFechas ? [{ texto: 'Buscar clase', icono: Search, alElegir: () => setHoja('buscar') }] : []),
    ...(p.hrefEscanear ? [{ texto: 'Escanear QR', nota: 'El QR de un cliente en la puerta', icono: QrCode, href: p.hrefEscanear }] : []),
    ...(p.seleccion && !p.seleccion.activa ? [{ texto: 'Seleccionar varias', nota: 'Para cambiarles el instructor o eliminarlas de una vez', icono: SquareCheck, alElegir: p.seleccion.onAlternar }] : []),
    ...(p.hrefImportar ? [{ texto: 'Importar horario', nota: 'De un Excel o de otra plataforma', icono: Upload, href: p.hrefImportar }] : []),
    ...(p.repetirMes ? [{ texto: p.repetirMes.texto, nota: 'Crear el mes siguiente con las clases que se repiten', icono: Repeat, alElegir: p.repetirMes.onAbrir }] : []),
    ...(tutorial ? [{ texto: 'Cómo funciona', icono: CirclePlay, alElegir: tutorial.abrir }] : []),
  ];
  return (
    <>
      <Cabecera
        titulo={p.titulo}
        vista={p.vistaActual}
        tour="calendario-vistas"
        vistas={[
          { id: 'dia', texto: 'Día', alElegir: () => p.onVista('dia') },
          { id: 'semana', texto: 'Semana', alElegir: () => p.onVista('semana') },
          ...(p.conHorario ? [{ id: 'horario', texto: 'Horario', alElegir: () => p.onVista('horario') }] : []),
          ...p.masVistas,
        ]}
      >
        {conFechas && <BotonCabecera etiqueta={puestos ? `Filtrar (${puestos} puestos)` : 'Filtrar'} Icono={ListFilter} aria-haspopup="dialog" data-puestos={puestos || undefined} onClick={() => setHoja('filtros')} />}
        {p.onCrear && <BotonCabecera etiqueta="Crear clase" Icono={CirclePlus} data-tour="calendario-nueva-clase" onClick={p.onCrear} />}
        {acciones.length > 0 && <BotonCabecera etiqueta="Más herramientas" Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setHoja('mas')} />}
      </Cabecera>
      <HojaAcciones abierta={hoja === 'mas'} titulo="Calendario" acciones={acciones} alCerrar={cerrar} />
      {buscando && (
        <Aviso alCerrar={() => p.busqueda.onTexto('')}><b>Buscando «{buscando}»</b><br />Lo que no coincide se ve apagado.</Aviso>
      )}
      <BuscarClase abierta={hoja === 'buscar'} alCerrar={cerrar} {...p.busqueda} />
      <Hoja grande abierta={hoja === 'filtros'} titulo="Filtrar" alCerrar={cerrar} accion={puestos > 0 ? <button type="button" className="mv-enlace" onClick={() => { f.onVerTodo(); p.onSala('todas'); }}>Ver todo</button> : undefined}>
        <Tarjeta>
          {p.salas.length > 1 && (
            <RenglonSelector texto="Sala" valor={p.filtroSala} alCambiar={p.onSala} opciones={[{ valor: 'todas', texto: 'Todas las salas' }, ...p.salas.map(s => ({ valor: s.id, texto: s.nombre }))]} />
          )}
          <RenglonInterruptor texto="Solo con clientes apuntados" valor={f.soloConApuntadas} alCambiar={f.onSoloConApuntadas} />
        </Tarjeta>
        <Interruptores titulo="Tipos de clase" filas={f.tipos} alCambiar={f.onTipo} />
        <Interruptores titulo="Instructores" filas={f.instructoras} alCambiar={f.onInstructora} />
        <p className="mv-nota">Lo que apagas no desaparece: sus clases se ven más claras.</p>
        <Boton tono="negro" className="mv-boton mv-hueco" onClick={cerrar}>Ver el calendario</Boton>
      </Hoja>
      {p.navegacion && (
        <Periodo
          texto={p.navegacion.fecha} anterior={p.navegacion.textoAnterior} siguiente={p.navegacion.textoSiguiente}
          alAnterior={p.navegacion.onAnterior} alSiguiente={p.navegacion.onSiguiente}
        >
          <button type="button" className="mv-pastilla" onClick={p.navegacion.onHoy}>Hoy</button>
        </Periodo>
      )}
    </>
  );
}

function Interruptores({ titulo, filas, alCambiar }: { titulo: string; filas: FilaColumna[]; alCambiar: (id: string) => void }) {
  if (filas.length < 2 && !filas.some(f => f.apagada)) return null;
  return (
    <>
      <Seccion titulo={titulo} />
      <Tarjeta etiqueta={titulo}>
        {filas.map(f => (
          <RenglonInterruptor
            key={f.id} valor={!f.apagada} alCambiar={() => alCambiar(f.id)}
            texto={<span><i className="mv-punto" style={{ background: f.color }} aria-hidden />{f.nombre}</span>}
            nota={f.clases === 1 ? '1 clase' : `${f.clases} clases`}
          />
        ))}
      </Tarjeta>
    </>
  );
}

const DIA_CORTO = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });

function BuscarClase({ abierta, alCerrar, candidatas, texto, onTexto, onSeleccionar }: { abierta: boolean; alCerrar: () => void } & CabeceraCalendarioMovilProps['busqueda']) {
  const resultados = abierta && texto.trim() ? buscarSesiones(candidatas, texto, new Date()) : [];
  return (
    <Hoja grande abierta={abierta} titulo="Buscar clase" alCerrar={alCerrar}>
      <Buscador valor={texto} alCambiar={onTexto} etiqueta="Buscar clase" />
      <div data-testid="buscador-resultados">
        {!texto.trim() ? <p className="mv-nota">Escribe una clase, una sala o un instructor. Salen las de cualquier fecha.</p>
          : resultados.length === 0 ? <Vacio titulo="Ninguna clase coincide">Prueba con otro nombre.</Vacio>
          : resultados.map(r => (
            <Fila
              key={r.id} titulo={r.tipoClaseNombre} datos={[DIA_CORTO.format(new Date(r.inicio)), r.salaNombre, r.instructorNombre]}
              mosaico={<Mosaico><span className="mv-hora"><b>{horaEstudio(r.inicio)}</b></span></Mosaico>}
              alPulsar={() => { alCerrar(); onTexto(''); onSeleccionar(r.id); }}
            />
          ))}
      </div>
    </Hoja>
  );
}

/** Clases, ocupación y lo que hay que mirar. Cada aviso se toca y deja claras solo sus clases. */
export function CifrasCalendario({ resumen, activo, onFiltro }: { resumen: ResumenVista; activo: FiltroResumen | null; onFiltro: (f: FiltroResumen | null) => void }) {
  return (
    <div data-testid="resumen-calendario">
      <Cifras>
        <Cifra que="Clases" cuanto={resumen.clases} />
        {resumen.ocupacion != null && <Cifra que="Ocupación" cuanto={`${Math.round(resumen.ocupacion * 100)} %`} />}
        {resumen.cifras.map(c => (
          <Cifra key={c.filtro} que={capitalizarPrimera(c.texto)} cuanto={c.n} puesta={activo === c.filtro} alPulsar={() => onFiltro(activo === c.filtro ? null : c.filtro)} />
        ))}
      </Cifras>
    </div>
  );
}

const DIA_LARGO = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const TONO_AVISO: Partial<Record<TipoAviso, Tono>> = {
  'sin-cubrir': 'rosa', conflicto: 'rosa', buscando: 'amarillo', incidencia: 'amarillo', 'pasar-lista': 'amarillo', 'en-curso': 'verde', siguiente: 'azul',
};

export function AgendaMovil({ modo, dias, marcadas, onSeleccionar, atenuada, marcaDe, accion, siguiente, enSeleccion }: VistaAgendaProps & { accion?: ReactNode; siguiente?: ReactNode; enSeleccion?: boolean }) {
  return (
    <div data-agenda={modo}>
      {dias.map(d => (
        <section key={d.clave} data-agenda-dia={d.clave} aria-label={modo === 'semana' ? DIA_LARGO.format(d.fecha) : undefined}>
          <Seccion titulo={capitalizarPrimera(DIA_LARGO.format(d.fecha).replace(',', ''))}>
            {modo === 'dia' ? accion : d.esHoy ? <Sello tono="azul">Hoy</Sello> : null}
          </Seccion>
          {modo === 'dia' && siguiente}
          {d.sesiones.length === 0
            ? modo === 'dia' ? <Vacio titulo={d.cerrado ? 'El centro está cerrado' : 'No hay clases este día'} /> : <p className="mv-nota">{d.cerrado ? 'Cerrado' : 'Sin clases'}</p>
            : <ul>{d.sesiones.map(c => (
              <ClaseEnFila
                key={c.sesion.id} clase={c} enSeleccion={enSeleccion} marcada={marcadas?.has(c.sesion.id) ?? false} atenuada={atenuada?.(c) ?? false}
                marca={marcaDe?.(c.sesion.id) ?? null} onSeleccionar={() => onSeleccionar(c.sesion.id)}
              />
            ))}</ul>}
        </section>
      ))}
    </div>
  );
}

function ClaseEnFila({ clase, marcada, enSeleccion, atenuada, marca, onSeleccionar }: { clase: ClaseDeAgenda; marcada: boolean; enSeleccion?: boolean; atenuada: boolean; marca: MarcaClase | null; onSeleccionar: () => void }) {
  const { sesion, tipo, instructor, reservasSesion, estado } = clase;
  const confirmadas = reservasSesion.filter(r => r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA').length;
  const enEspera = reservasSesion.filter(r => r.estado === 'LISTA_ESPERA').length;
  const { aviso, extra } = marca ?? { aviso: null, extra: null };
  // Un aviso corto va de sello; el texto entero (una incidencia, por qué está sin cubrir), entre los datos.
  const sello = aviso ? <Sello tono={TONO_AVISO[aviso.tipo]}>{aviso.corto}</Sello>
    : extra?.tipo === 'floja' ? <Sello tono="amarillo">Va floja</Sello>
    : extra?.tipo === 'llena' ? <Sello tono="azul">Llena</Sello>
    : !marca && estado !== 'PROGRAMADA' ? <Sello>{PINTA[estado].label}</Sello> : null;
  return (
    <li data-agenda-clase={sesion.id} data-atenuada={atenuada || undefined}>
      <Fila
        alPulsar={onSeleccionar}
        aria-pressed={enSeleccion ? marcada : undefined}
        data-pasada={sesion.cancelada || estado === 'FINALIZADA' ? '' : undefined}
        mosaico={<Mosaico marcado={marcada}><span className="mv-hora"><b>{horaEstudio(sesion.inicio)}</b><small>{horaEstudio(sesion.fin)}</small></span></Mosaico>}
        titulo={<><i className="mv-punto" style={{ background: tipo.color }} aria-hidden />{tipo.nombre}{sesion.serieId && <Repeat size={14} className="mv-en-linea mv-serie" role="img" aria-label="Se repite cada semana" />}</>}
        datos={[
          `${confirmadas} de ${sesion.aforoMaximo}`, instructor?.nombre ?? 'Sin instructor', clase.salaNombre,
          enEspera > 0 && `${enEspera} en espera`,
          aviso && aviso.texto !== aviso.corto && aviso.tipo !== 'en-curso' && aviso.tipo !== 'siguiente' && aviso.texto,
          extra?.tipo === 'fijas' && extra.texto,
        ]}
        derecha={<span className="mv-lado">{sello}<span className="mv-raya" aria-hidden><i style={{ width: `${Math.min(100, Math.round(ratioOcupacion(confirmadas, sesion.aforoMaximo) * 100))}%` }} /></span></span>}
      />
    </li>
  );
}

/** Marcar varias clases: cuántas van y qué se hace con ellas. */
export function BarraClasesMarcadas({ n, instructores, onPasarlas, onMarcarTodas, onEliminar, onSalir }: {
  n: number; instructores: ReadonlyArray<{ id: string; nombre: string }>; onPasarlas: (id: string) => void; onMarcarTodas: () => void;
  /** Null: su papel no puede eliminarlas. */
  onEliminar: (() => void) | null; onSalir: () => void;
}) {
  const [hoja, setHoja] = useState<'que' | 'quien' | null>(null);
  return (
    <>
      <BarraSeleccion etiqueta="Clases marcadas" texto={n === 0 ? 'Toca las clases' : `${n} ${n === 1 ? 'marcada' : 'marcadas'}`}>
        <button type="button" aria-haspopup="dialog" onClick={() => setHoja('que')}>{n === 0 ? 'Más' : 'Qué hacer'}</button>
        <button type="button" data-suave="" onClick={onSalir}>Salir</button>
      </BarraSeleccion>
      <HojaAcciones
        abierta={hoja === 'que'} titulo={n === 0 ? 'Marcar clases' : n === 1 ? '1 clase marcada' : `${n} clases marcadas`} alCerrar={() => setHoja(null)}
        acciones={[
          ...(n > 0 && instructores.length > 0 ? [{ texto: 'Pasarlas a otra persona', nota: 'Cambia quién las da', icono: UserCheck, alElegir: () => setHoja('quien') }] : []),
          { texto: 'Marcar todas las de esta vista', icono: SquareCheck, alElegir: onMarcarTodas },
          ...(n > 0 && onEliminar ? [{ texto: 'Eliminar', peligro: true, alElegir: onEliminar }] : []),
        ]}
      />
      <HojaAcciones abierta={hoja === 'quien'} titulo="Pasarlas a…" alCerrar={() => setHoja(null)} acciones={instructores.map(i => ({ texto: i.nombre, alElegir: () => onPasarlas(i.id) }))} />
    </>
  );
}
