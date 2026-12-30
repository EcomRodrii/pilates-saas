'use client';

// Equipo en el teléfono con el diseño aprobado (30-dic-2026): la lista, la hoja de cada persona y la actividad. Solo presentación:
// los datos, los permisos y lo que hace cada botón los trae la página, los mismos que en el ordenador.

import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight, CalendarOff, CirclePlus, Clock, Ellipsis, Mail, MessageCircle, Pencil, Phone, Plane, Send, Star, Trash2,
} from 'lucide-react';
import {
  Aviso, Boton, BotonCabecera, Buscador, Cabecera, Chips, Cifra, Cifras, Fila, Hoja, HojaAcciones, Mosaico, Renglon, RenglonSelector, Seccion, Sello, Tarjeta, Vacio, type Accion,
} from '@/components/movil/piezas';
import { ProfileAvatar } from '@/components/ui/profile-avatar';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { AUSENCIA_ETIQUETA, ausenciaHoy } from '@/lib/ausencias';
import type { AusenciaInstructora } from '@/lib/api-client';
import type { ActividadReciente, Rol } from '@/lib/types';
import { imparteClases } from '@/lib/equipo';
import { ausenciasProximas, quienMasClases, repartoSemana, sinTarifaConHoras, textoRangoAusencia } from '@/lib/equipo/cifras-equipo';
import { NOMBRE_PERSONA_ELIMINADA, puedeEliminarDefinitivamente } from '@/lib/equipo/eliminar-persona-reglas';
import { DIAS, DIAS_LARGOS, accion, cifras, estado, type AccionTipo, type MiembroCompleto } from '@/lib/equipo-tarjetas.ts';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { formatFechaHora, formatFechaLarga, hoyEnEstudio } from '@/lib/utils';

type Opcion = { valor: string; texto: string };
const euros = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const clasesDe = (m: MiembroCompleto) => m.semana.reduce((a, b) => a + b, 0);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function CabeceraEquipoMovil({ vista, onVista, pantallas, onNuevo }: {
  vista: 'equipo' | 'actividad'; onVista: (v: 'equipo' | 'actividad') => void; pantallas: readonly Accion[];
  /** Sin él, quien mira no puede dar de alta a nadie. */
  onNuevo?: () => void;
}) {
  const [mas, setMas] = useState(false);
  return (
    <>
      <Cabecera
        titulo={vista === 'equipo' ? 'Equipo' : 'Actividad'} vista={vista}
        vistas={[{ id: 'equipo', texto: 'Equipo', alElegir: () => onVista('equipo') }, { id: 'actividad', texto: 'Actividad', alElegir: () => onVista('actividad') }]}
      >
        {onNuevo && <BotonCabecera etiqueta="Nuevo miembro" Icono={CirclePlus} data-tour="equipo-nuevo" onClick={onNuevo} />}
        {pantallas.length > 0 && <BotonCabecera etiqueta="Más del equipo" Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setMas(true)} />}
      </Cabecera>
      <HojaAcciones abierta={mas} titulo="Equipo" acciones={pantallas} alCerrar={() => setMas(false)} />
    </>
  );
}

export function ListaEquipoMovil(p: {
  tarjetas: readonly MiembroCompleto[]; visibles: readonly MiembroCompleto[]; ausencias: readonly AusenciaInstructora[];
  cargando: boolean; fallo: boolean; onReintentar: () => void;
  esPropietaria: boolean; gestiona: boolean; irACalendario: boolean; irAPantallas: boolean;
  busca: string; onBusca: (t: string) => void; estado: string; onEstado: (v: string) => void; estados: Opcion[];
  rol: string; onRol: (v: string) => void; roles: Opcion[]; orden: string; onOrden: (v: string) => void; ordenes: Opcion[]; hayFiltro: boolean; onQuitarFiltros: () => void;
  onAbrir: (id: string) => void; onAusencias?: (id: string) => void; onNuevo?: () => void; hrefMigracion?: string;
}) {
  const [filtrar, setFiltrar] = useState(false);
  if (p.cargando) return <p className="mv-nota" role="status">Cargando el equipo…</p>;
  if (p.fallo) return <Vacio titulo="No hemos podido cargar tu equipo" accion={<Boton onClick={p.onReintentar}>Reintentar</Boton>}>Es un problema nuestro, no que te falten instructores. Vuelve a intentarlo.</Vacio>;
  if (p.tarjetas.length === 0) {
    return (
      <Vacio
        titulo="Añade a quien da clase contigo"
        accion={<div className="mv-botones">{p.onNuevo && <Boton tono="negro" onClick={p.onNuevo}>Añadir a mi primer instructor</Boton>}{p.hrefMigracion && <Link href={p.hrefMigracion} className="mv-boton">Traerlo de otro programa</Link>}</div>}
      >
        Verás a cada instructor con sus clases de la semana, cómo se llenan y qué día tiene libre.
      </Vacio>
    );
  }
  return (
    <>
      <Buscador valor={p.busca} alCambiar={p.onBusca} etiqueta="Buscar por nombre" alFiltrar={() => setFiltrar(true)} puestos={p.rol === 'todos' ? 0 : 1} />
      <Chips etiqueta="Estado" activo={p.estado} alElegir={p.onEstado} chips={p.estados.map(e => ({ id: e.valor, texto: e.texto }))} />
      <CifrasMovil {...p} />
      {p.visibles.length === 0 ? <Vacio titulo="Nadie con ese nombre" accion={<Boton onClick={p.onQuitarFiltros}>Ver todo el equipo</Boton>}>Prueba con otro filtro.</Vacio> : (
        <ul aria-label="Equipo">
          {p.visibles.map(m => {
            const clases = clasesDe(m);
            const fuera = ausenciaHoy([...p.ausencias], m.id);
            return (
              <li key={m.id}>
                <Fila
                  data-testid="fila-equipo" aria-label={`Abrir a ${m.nombre}`} alPulsar={() => p.onAbrir(m.id)}
                  mosaico={<MosaicoPersona m={m} />} titulo={m.nombre}
                  datos={[ETIQUETA_ROL[m.rol].label, (m.rol === 'INSTRUCTOR' || clases > 0) && `${plural(clases, 'clase', 'clases')} esta semana`]}
                  derecha={!m.activo ? <Sello>Inactiva</Sello> : fuera ? <Sello tono="azul">{AUSENCIA_ETIQUETA[fuera.tipo]}</Sello> : p.gestiona && !m.conAcceso ? <Sello tono="amarillo">Sin acceso</Sello> : null}
                />
              </li>
            );
          })}
        </ul>
      )}
      <SemanaMovil tarjetas={p.tarjetas} ausencias={p.ausencias} onAusencias={p.onAusencias} />
      <Hoja abierta={filtrar} titulo="Filtrar y ordenar" alCerrar={() => setFiltrar(false)}>
        <Tarjeta>
          {p.gestiona && <RenglonSelector texto="Rol" valor={p.rol} alCambiar={p.onRol} opciones={p.roles} />}
          <RenglonSelector texto="Ordenar" valor={p.orden} alCambiar={p.onOrden} opciones={p.ordenes} />
        </Tarjeta>
        <div className="mv-botones mv-hueco">
          <Boton tono="negro" onClick={() => setFiltrar(false)}>{p.visibles.length === 1 ? 'Ver a 1 persona' : `Ver a ${p.visibles.length} personas`}</Boton>
          {p.hayFiltro && <Boton onClick={p.onQuitarFiltros}>Quitar filtros</Boton>}
        </div>
      </Hoja>
    </>
  );
}

function MosaicoPersona({ m }: { m: MiembroCompleto }) {
  return m.fotoUrl || m.avatar
    ? <Mosaico><ProfileAvatar avatarId={m.avatar} fotoUrl={m.fotoUrl} nombre={m.nombre} color={m.color} size="md" /></Mosaico>
    : <Mosaico nombre={m.nombre} />;
}

function CifrasMovil({ tarjetas, esPropietaria, irACalendario, irAPantallas }: { tarjetas: readonly MiembroCompleto[]; esPropietaria: boolean; irACalendario: boolean; irAPantallas: boolean }) {
  const activos = tarjetas.filter(m => m.activo).length;
  const deBaja = tarjetas.length - activos;
  const clases = tarjetas.reduce((a, m) => a + clasesDe(m), 0);
  const top = useMemo(() => quienMasClases(tarjetas), [tarjetas]);
  // Tu propia ficha no cuenta en el coste del equipo (como en el ordenador).
  const coste = tarjetas.reduce((a, m) => a + (m.esYo ? 0 : (m.costeMes ?? 0)), 0);
  const sinTarifa = esPropietaria ? sinTarifaConHoras(tarjetas) : 0;
  return (
    <div data-testid="cifras-equipo">
      <Cifras>
        <Cifra que="Activos" cuanto={activos} neutra variacion={deBaja > 0 && `${deBaja} de baja`} />
        <Cifra que="Clases esta semana" cuanto={irACalendario ? <Link href="/calendario">{clases}</Link> : clases} />
        {esPropietaria
          ? <Cifra que="Coste del mes" cuanto={<CifraPrivada inline>{irAPantallas ? <Link href="/equipo/liquidaciones">{euros(coste)}</Link> : euros(coste)}</CifraPrivada>} mal={sinTarifa > 0} variacion={sinTarifa > 0 && `${sinTarifa} sin tarifa`} />
          : <Cifra que="Con acceso" cuanto={`${tarjetas.filter(m => m.conAcceso).length} de ${tarjetas.length}`} />}
        {top && <Cifra que="Más clases" cuanto={top.clases} neutra variacion={`${top.nombre.trim().split(/\s+/)[0]}${top.empatadas > 0 ? ` y ${top.empatadas} más` : ''}`} />}
      </Cifras>
    </div>
  );
}

function SemanaMovil({ tarjetas, ausencias, onAusencias }: { tarjetas: readonly MiembroCompleto[]; ausencias: readonly AusenciaInstructora[]; onAusencias?: (id: string) => void }) {
  const [hoy] = useState(() => hoyEnEstudio());
  const reparto = useMemo(() => repartoSemana(tarjetas), [tarjetas]);
  const porId = useMemo(() => new Map(tarjetas.map(m => [m.id, m])), [tarjetas]);
  const fuera = useMemo(() => ausenciasProximas(ausencias, hoy).filter(a => porId.get(a.instructorId)?.activo), [ausencias, hoy, porId]);
  const max = reparto[0]?.clases ?? 1;
  return (
    <>
      {reparto.length > 0 && (
        <>
          <Seccion titulo="Quién da las clases esta semana" />
          <Tarjeta etiqueta="Quién da las clases esta semana">
            {reparto.map(({ miembro: m, clases }) => (
              <Renglon key={m.id} texto={m.nombre} valor={<>{clases}<span className="sr-only"> {clases === 1 ? 'clase' : 'clases'}</span></>} fuerte derecha={<span className="mv-raya" aria-hidden><i style={{ width: `${Math.max((clases / max) * 100, 4)}%` }} /></span>} />
            ))}
          </Tarjeta>
        </>
      )}
      {fuera.length > 0 && (
        <>
          <Seccion titulo="Quién no está" />
          <Tarjeta etiqueta="Quién no está, hoy y en los próximos 30 días">
            {fuera.map(a => (
              <Renglon
                key={a.id} texto={porId.get(a.instructorId)!.nombre} nota={textoRangoAusencia(a.desde, a.hasta, hoy)} derecha={<Sello tono="azul">{AUSENCIA_ETIQUETA[a.tipo]}</Sello>}
                alPulsar={onAusencias && (() => onAusencias(a.instructorId))}
              />
            ))}
          </Tarjeta>
        </>
      )}
    </>
  );
}

/** Todo lo de una persona: dónde está ahora, su semana, cómo se llenan sus clases y lo que se puede hacer con su ficha. */
export function PersonaMovil(p: {
  m: MiembroCompleto; rolViewer: Rol; gestiona: boolean; daClases?: boolean; relacion?: 'CONTRATADA' | 'AUTONOMA' | null;
  pedido: boolean; diaSel: number | null; onDiaSel: (i: number) => void; onAccion: (tipo: AccionTipo) => void; pista: string; textoEnlaceBaja: string;
  onEditar: () => void; onEliminar: () => void; onEliminarDefinitivo: () => void; onValoraciones: () => void; onHoras: () => void;
  onAusencias: () => void; onEnlaceBaja: () => void; onReasignar: () => void;
  ausente?: AusenciaInstructora | null; invitando?: boolean; onInvitar?: () => void; avisoWhatsApp?: string | null;
}) {
  const { m } = p;
  const ahora = new Date();
  const est = estado(m, p.rolViewer, ahora);
  const cif = cifras(m, p.rolViewer, ahora);
  const acc = accion(m, p.rolViewer, { pedido: p.pedido });
  const clases = clasesDe(m);
  const max = Math.max(1, ...m.semana);
  const imparte = m.rol === 'INSTRUCTOR' || imparteClases({ rol: m.rol, daClases: p.daClases });
  const puedeEliminar = !m.activo && puedeEliminarDefinitivamente({ rolActor: p.rolViewer, esPropia: m.esYo, rolDeLaPersona: m.rol, activa: m.activo }).ok;
  const verContacto = (p.gestiona || m.esYo) && (m.email || m.telefono);
  return (
    <div data-miembro-hoja="">
      <div className="mv-ficha-persona">
        <ProfileAvatar avatarId={m.avatar} fotoUrl={m.fotoUrl} nombre={m.nombre} color={m.color} size="lg" />
        <p>
          <Sello tono={m.activo ? 'verde' : undefined}>{m.activo ? 'Activa' : 'Inactiva'}</Sello> <Sello>{ETIQUETA_ROL[m.rol].label}</Sello>
          {p.relacion && <> <span data-testid="relacion-tarjeta"><Sello>{p.relacion === 'AUTONOMA' ? 'Autónoma' : 'Contratada'}</Sello></span></>}
          {p.ausente && <> <Sello tono="azul">{AUSENCIA_ETIQUETA[p.ausente.tipo]}</Sello></>}
          {m.conAcceso && <> <Sello>Con acceso</Sello></>}
        </p>
      </div>
      <Tarjeta etiqueta="Ahora"><Renglon texto={est.titulo} nota={<>{est.etiqueta}{est.pie && ` · ${est.pie}`}</>} /></Tarjeta>
      {!m.conAcceso && m.email && p.gestiona && (
        <Tarjeta etiqueta="Acceso">
          <Renglon texto="Todavía sin acceso" nota="No ha entrado en Tentare" />
          {p.onInvitar && <Renglon Icono={Send} texto={p.invitando ? 'Enviando…' : 'Enviar invitación'} alPulsar={p.invitando ? undefined : p.onInvitar} />}
          {p.avisoWhatsApp && <a href={p.avisoWhatsApp} target="_blank" rel="noopener noreferrer" className="mv-renglon"><MessageCircle size={21} aria-hidden /><span data-centro>Avisar por WhatsApp</span></a>}
        </Tarjeta>
      )}
      {cif.verCifras && (
        <Cifras>
          <Cifra que="Ocupación" cuanto={cif.ocupacionTexto} />
          <Cifra que={cif.segundaEtiqueta} cuanto={cif.segundaValor} />
          {cif.frecuenciaTexto && <Cifra que="De media" cuanto={cif.frecuenciaTexto} />}
          {(p.rolViewer !== 'INSTRUCTOR' || m.esYo) && <Cifra que="Valoración" cuanto={cif.valoracionTexto} alPulsar={cif.conValoracion ? p.onValoraciones : undefined} />}
        </Cifras>
      )}
      {cif.verBarras && (
        <>
          <Seccion titulo="Esta semana"><span className="mv-gris">{plural(clases, 'clase', 'clases')}</span></Seccion>
          <Tarjeta dentro etiqueta="Su semana">
            <div className="mv-barras">
              {m.semana.map((n, i) => (
                <button key={i} type="button" aria-pressed={p.diaSel === i} aria-label={`${DIAS_LARGOS[i]}: ${plural(n, 'clase', 'clases')}`} onClick={() => p.onDiaSel(i)}>
                  <span><i data-vacia={n === 0 || undefined} style={{ height: n === 0 ? 6 : `${Math.max(14, (n / max) * 100)}%` }} /></span><small>{DIAS[i]}</small>
                </button>
              ))}
            </div>
            <p className="mv-gris">{p.diaSel === null ? (clases > 0 ? p.pista : 'Sin clases programadas esta semana.') : `${DIAS_LARGOS[p.diaSel]}: ${m.horasDia[p.diaSel] ?? 'Libre'}`}</p>
          </Tarjeta>
        </>
      )}
      <div className="mv-hueco">
        <Boton tono="negro" onClick={() => p.onAccion(acc.tipo)}>{acc.texto}</Boton>
        {acc.tipo === 'pedir' && <p className="mv-nota mv-centrada">{m.disponibilidadActualizadaEn ? `Respondió el ${formatFechaLarga(m.disponibilidadActualizadaEn)}` : 'Todavía no ha respondido'}</p>}
      </div>
      {p.gestiona && (
        <>
          <Seccion titulo="Gestionar" />
          <div role="group" aria-label={`Acciones de ${m.nombre}`}>
            <Tarjeta>
              <Renglon Icono={Pencil} texto="Editar ficha" alPulsar={p.onEditar} />
              {imparte && <Renglon Icono={Clock} texto="Horas del mes" alPulsar={p.onHoras} />}
              {imparte && <Renglon Icono={Plane} texto="Vacaciones y bajas" alPulsar={p.onAusencias} />}
              {cif.conValoracion && <Renglon Icono={Star} texto="Ver valoraciones" alPulsar={p.onValoraciones} />}
              {m.rol === 'INSTRUCTOR' && <Renglon Icono={CalendarOff} texto={p.textoEnlaceBaja} alPulsar={p.onEnlaceBaja} />}
              {imparte && <Renglon Icono={ArrowLeftRight} texto="Pasar sus clases a otra" alPulsar={p.onReasignar} />}
            </Tarjeta>
          </div>
        </>
      )}
      {verContacto && (
        <>
          <Seccion titulo="Contacto" />
          <Tarjeta>
            {m.email && <a href={`mailto:${m.email}`} className="mv-renglon"><Mail size={21} aria-hidden /><span data-centro>{m.email}</span></a>}
            {m.telefono && <a href={`tel:${m.telefono}`} className="mv-renglon"><Phone size={21} aria-hidden /><span data-centro>{m.telefono}</span></a>}
          </Tarjeta>
        </>
      )}
      {p.gestiona && (m.activo || puedeEliminar) && (
        <div className="mv-hueco">
          <Boton tono="rojo" data-testid={m.activo ? undefined : 'eliminar-definitivamente'} onClick={m.activo ? p.onEliminar : p.onEliminarDefinitivo}>
            <Trash2 size={18} aria-hidden /> {m.activo ? 'Dar de baja' : m.nombre === NOMBRE_PERSONA_ELIMINADA ? 'Completar la eliminación…' : 'Eliminar definitivamente…'}
          </Boton>
        </div>
      )}
    </div>
  );
}

export function ActividadMovil({ cambios, cargado }: { cambios: readonly ActividadReciente[]; cargado: boolean }) {
  if (cambios.length === 0) {
    return cargado ? <Vacio titulo="Aquí verás quién ha hecho qué">Cada cambio que hace tu equipo en el panel queda apuntado con quién lo hizo y cuándo.</Vacio> : <p className="mv-nota" role="status">Cargando…</p>;
  }
  return <Tarjeta rayas etiqueta="Quién ha hecho qué">{cambios.map(a => <Renglon key={a.id} texto={a.texto} nota={formatFechaHora(a.creadoEn)} />)}</Tarjeta>;
}

/** El control horario, explicado mientras quede alguien sin decir cómo trabaja. */
export function ControlHorarioMovil({ faltan, elegir }: { faltan: ReactNode; elegir: boolean }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <section data-testid="aviso-control-horario" aria-label="Control horario">
      <Aviso accion={elegir ? { texto: 'Elegir contratado o autónomo', href: '/equipo/liquidaciones' } : undefined}>
        <b>Control horario: dinos cómo trabaja cada instructor</b><br />
        <span data-testid="aviso-control-horario-faltan">{faltan}</span>{' '}
        <button type="button" className="mv-enlace" onClick={() => setAbierto(true)}>Cómo funciona</button>
      </Aviso>
      <Hoja abierta={abierto} titulo="Control horario" alCerrar={() => setAbierto(false)}>
        <div className="mv-lineas">
          <p>Tus instructores empiezan cada clase desde su app («Empezar clase») y Tentare anota si la dieron y a qué hora.</p>
          <p><b>Contratada</b>: además ficha su jornada, como exige la ley. <b>Autónoma</b>: no ficha, y se le paga por las clases que da.</p>
          <p>A fin de mes, una clase que terminó sin saberse si se dio no deja confirmar la liquidación: lo confirma ella desde su app, o tú en Tiempo trabajado.</p>
        </div>
        <div className="mv-hueco"><Tarjeta>
          <Renglon texto="Tiempo trabajado" href="/equipo/tiempo-trabajado" />
          <Renglon texto="Leer la guía completa" href="/ayuda/instructores/control-horario" />
        </Tarjeta></div>
      </Hoja>
    </section>
  );
}
