'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { CheckSquare, ChevronDown, ChevronLeft, ChevronRight, DoorOpen, ListFilter, MoreHorizontal, Plus, QrCode, Repeat, Upload, Users, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { HojaMovil } from '@/components/ui/hoja-movil';
import { PageHeader } from '@/components/ui/page-header';
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { BOTON_VIVO } from '@/components/dashboard/vivo';

// La cabecera del Calendario, en dos filas (aprobada el 1-oct-2026):
//   1. La pantalla y sus herramientas: título, ayuda, ventana flotante y ampliar
//      junto al título; Buscar, Escanear QR, Importar horario, Seleccionar
//      varias y Crear clase a la derecha, CON SU NOMBRE (antes, por debajo de
//      1536 px solo quedaban iconos).
//   2. Qué estás mirando: ‹ Hoy ›, la fecha (que se toca para elegir otro día),
//      Día · Semana · Horario, y las salas y las instructoras.
// Nada de lo que había se ha quitado; solo el Mes, que pasó a ser la fecha.
//
// En el móvil, tres filas como en la maqueta aprobada (k8): título con «+»
// redondo; herramientas y «Filtrar»; la fecha y Día · Semana · Horario. ‹ Hoy ›
// no cabe ahí: la tira de días lleva al día, y la fecha trae «Hoy» y «Semana
// que viene». Antes eran seis filas y la lista empezaba a media pantalla.

export type VistaCalendario = 'dia' | 'semana' | 'horario';

const VISTAS: { id: VistaCalendario; texto: string; titulo: string }[] = [
  { id: 'dia', texto: 'Día', titulo: 'Un día, sala por sala, a su hora' },
  { id: 'semana', texto: 'Semana', titulo: 'La semana entera, por franjas' },
  { id: 'horario', texto: 'Horario', titulo: 'Las clases que se repiten: hasta cuándo van, quién viene fija y las clases fijas que ofreces' },
];

function Herramienta({ icono: Icono, texto, compacta, activa, href, onClick, titulo }: {
  icono: LucideIcon;
  texto: string;
  compacta: boolean;
  activa?: boolean;
  href?: string;
  onClick?: () => void;
  titulo?: string;
}) {
  const clase = cn(
    'zona-tactil inline-flex min-h-11 items-center gap-1.5 rounded-lg border text-[13px] font-medium transition-colors md:min-h-9',
    compacta ? 'w-11 justify-center md:w-9' : 'px-3',
    activa ? 'border-brand bg-brand text-brand-foreground' : 'border-border bg-card text-foreground hover:bg-muted',
  );
  const contenido = (
    <>
      <Icono size={15} aria-hidden className={activa ? '' : 'text-muted-foreground'} />
      {!compacta && texto}
    </>
  );
  if (href) {
    return <Link href={href} className={clase} title={titulo ?? texto} aria-label={texto}>{contenido}</Link>;
  }
  return (
    <button type="button" onClick={onClick} className={clase} title={titulo ?? texto} aria-label={texto} aria-pressed={activa}>
      {contenido}
    </button>
  );
}

export function FiltroCabecera({ icono: Icono, valor, onCambio, opciones, etiqueta }: {
  icono: LucideIcon;
  valor: string;
  onCambio: (v: string) => void;
  opciones: { valor: string; texto: string }[];
  etiqueta: string;
}) {
  const activo = valor !== opciones[0]?.valor;
  return (
    <label className={cn(
      'relative inline-flex min-h-11 min-w-0 items-center rounded-lg border bg-card text-[13px] text-foreground md:min-h-9 tactil:md:min-h-11',
      activo ? 'border-foreground/40 font-medium' : 'border-border',
    )}>
      <Icono size={14} className="pointer-events-none absolute left-2.5 text-muted-foreground" aria-hidden />
      <select
        aria-label={etiqueta}
        value={valor}
        onChange={e => onCambio(e.target.value)}
        className="min-h-11 w-full min-w-0 max-w-[13rem] cursor-pointer appearance-none truncate bg-transparent pl-8 pr-8 text-base focus:outline-none md:min-h-9 tactil:md:min-h-11 pointer-fine:text-[13px]"
      >
        {opciones.map(o => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 text-muted-foreground" aria-hidden />
    </label>
  );
}

export interface CabeceraCalendarioProps {
  /** `false` con el Calendario aún sin clases: su tutorial («Cada bloque es una clase…») no se abre solo. */
  tutorialAbreSolo?: boolean;
  vista: VistaCalendario;
  onVista: (v: VistaCalendario) => void;
  /** La instructora no tiene Horario. */
  conHorario: boolean;
  /** Herramientas solo con icono (no caben con su nombre). */
  compacta: boolean;
  /** El botón de la ventana flotante, junto al título (solo en un ordenador). */
  ventana?: ReactNode;
  buscador: ReactNode;
  hrefEscanear: string | null;
  hrefImportar: string | null;
  /** «Repetir este mes» (P1.7): null = apagado (interruptor, migración o rol). */
  repetirMes?: { texto: string; onAbrir: () => void } | null;
  seleccion: { activa: boolean; onAlternar: () => void } | null;
  onCrear: (() => void) | null;
  /** ‹ Hoy › y la fecha; null en Horario, que no es un rango de fechas. */
  navegacion: {
    onAnterior: () => void;
    onSiguiente: () => void;
    onHoy: () => void;
    textoAnterior: string;
    textoSiguiente: string;
    fecha: ReactNode;
  } | null;
  salas: { id: string; nombre: string }[];
  instructoras: { id: string; nombre: string }[];
  filtroSala: string;
  filtroInstructora: string;
  onSala: (v: string) => void;
  onInstructora: (v: string) => void;
}

export function CabeceraCalendario(p: CabeceraCalendarioProps) {
  // En el móvil las salas y las instructoras van detrás de «Filtrar»: dos
  // desplegables recortados («Todas las sa…») se comían una fila entera.
  const [verFiltros, setVerFiltros] = useState(false);
  const hayFiltros = p.salas.length > 1 || p.instructoras.length > 1;
  const filtrando = p.filtroSala !== 'todas' || p.filtroInstructora !== '';
  // Panel nuevo (14-oct-2026): como en Bonsai, una sola acción principal a la
  // vista («Crear clase», con el degradado del logo) y las herramientas en «Más».
  // Seleccionar varias sigue fuera mientras está activa: hay que poder salir.
  const panelNuevo = usePanelNuevo();
  const formaMovil = usePanelMovil() && panelNuevo;
  const router = useRouter();
  const herramientas: AccionMenu[] = [
    ...(p.hrefEscanear ? [{ texto: 'Escanear QR', icono: QrCode, nota: 'El QR de un cliente en la puerta', onClick: () => router.push(p.hrefEscanear!) }] : []),
    ...(p.hrefImportar ? [{ texto: 'Importar horario', icono: Upload, nota: 'De un Excel o de otra plataforma', onClick: () => router.push(p.hrefImportar!) }] : []),
    ...(p.repetirMes ? [{ texto: p.repetirMes.texto, icono: Repeat, nota: 'Crear el mes siguiente con las clases que se repiten', onClick: p.repetirMes.onAbrir }] : []),
    ...(p.seleccion && !p.seleccion.activa ? [{ texto: 'Seleccionar varias', icono: CheckSquare, nota: 'Para cambiarles el instructor de una vez', onClick: p.seleccion.onAlternar }] : []),
  ];
  return (
    <div data-calendario-cabecera className="relative space-y-2.5 escritorio-bajo:space-y-2">
      <PageHeader
        title="Calendario"
        badge={p.ventana}
        tutorialAbreSolo={p.tutorialAbreSolo}
        // En el móvil el «+» va en absoluto arriba a la derecha: sin este hueco
        // (solo en la fila del TÍTULO, la de herramientas no se estrecha) se
        // montaba encima de «Cómo funciona» (panel nuevo, 15-oct-2026). Y
        // «Cómo funciona» se queda en icono para que la fila del título no crezca.
        className={cn('sm:items-center', p.onCrear && 'max-md:[&>:first-child]:pr-14 max-md:[&_[data-boton-tutorial-texto]]:sr-only max-md:[&_[data-testid=boton-tutorial]]:px-2')}
        actions={
          <>
            {p.buscador}
            {panelNuevo && herramientas.length > 0 && (
              <MenuAcciones
                etiqueta="Más herramientas"
                claseBoton="zona-tactil inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted md:min-h-9"
                boton={<><MoreHorizontal size={16} aria-hidden /><span className={p.compacta ? 'sr-only' : ''}>Más</span></>}
                acciones={herramientas}
              />
            )}
            {panelNuevo && p.seleccion?.activa && (
              <Herramienta icono={CheckSquare} texto="Salir de selección" activa onClick={p.seleccion.onAlternar} compacta={false} />
            )}
            {!panelNuevo && p.hrefEscanear && <Herramienta icono={QrCode} texto="Escanear QR" titulo="Escanear el QR de un cliente en la puerta" href={p.hrefEscanear} compacta={p.compacta} />}
            {!panelNuevo && p.hrefImportar && <Herramienta icono={Upload} texto="Importar horario" titulo="Traer tu horario de un Excel o de otra plataforma" href={p.hrefImportar} compacta={p.compacta} />}
            {!panelNuevo && p.repetirMes && <Herramienta icono={Repeat} texto={p.repetirMes.texto} titulo="Crear el mes siguiente con las clases que se repiten cada semana" onClick={p.repetirMes.onAbrir} compacta={p.compacta} />}
            {!panelNuevo && p.seleccion && (
              <Herramienta
                icono={CheckSquare}
                texto={p.seleccion.activa ? 'Salir de selección' : 'Seleccionar varias'}
                titulo="Marcar varias clases para cambiarles el instructor de una vez"
                activa={p.seleccion.activa}
                onClick={p.seleccion.onAlternar}
                compacta={p.compacta && !p.seleccion.activa}
              />
            )}
            {hayFiltros && !formaMovil && p.vista !== 'horario' && (
              <button
                type="button"
                onClick={() => setVerFiltros(v => !v)}
                aria-expanded={verFiltros}
                aria-label={filtrando ? 'Filtrar (hay un filtro puesto)' : 'Filtrar por sala o instructor'}
                className={cn(
                  'relative ml-auto flex size-11 items-center justify-center rounded-lg border bg-card text-muted-foreground md:hidden',
                  verFiltros || filtrando ? 'border-foreground/40 text-foreground' : 'border-border',
                )}
              >
                <ListFilter size={16} />
                {filtrando && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand-medio" aria-hidden />}
              </button>
            )}
            {p.onCrear && (
              // En el móvil, «+» redondo arriba a la derecha, a la altura del
              // título (la fila de herramientas queda libre); el nombre sigue ahí
              // para el lector de pantalla.
              <button
                type="button"
                onClick={p.onCrear}
                data-tour="calendario-nueva-clase"
                title="Crear clase"
                className={panelNuevo
                  ? cn(BOTON_VIVO, 'min-h-11 px-4 text-[13.5px] max-md:absolute max-md:-top-1.5 max-md:right-0 max-md:size-11 max-md:px-0 md:min-h-9')
                  : 'inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-[13.5px] font-semibold text-brand-foreground transition-[filter] hover:brightness-95 max-md:absolute max-md:-top-1.5 max-md:right-0 max-md:size-11 max-md:justify-center max-md:rounded-full max-md:px-0 md:min-h-9'}
              >
                <Plus size={16} aria-hidden className="max-md:size-5" /><span className="max-md:sr-only">Crear clase</span>
              </button>
            )}
          </>
        }
      />

      {/* En el teléfono con la forma nueva: la fecha, con sus flechas y «Hoy»; las vistas en una fila y los filtros en su hoja. */}
      {formaMovil ? (
        <>
          {p.navegacion && (
            <div data-calendario-fecha className="flex items-center gap-1">
              <span className="min-w-0 flex-1">{p.navegacion.fecha}</span>
              <button type="button" className="pm-redondo" onClick={p.navegacion.onAnterior} aria-label={p.navegacion.textoAnterior}><ChevronLeft size={20} aria-hidden /></button>
              <button type="button" className="pm-pildora" onClick={p.navegacion.onHoy}>Hoy</button>
              <button type="button" className="pm-redondo" onClick={p.navegacion.onSiguiente} aria-label={p.navegacion.textoSiguiente}><ChevronRight size={20} aria-hidden /></button>
            </div>
          )}
          <div className="pm-fila-filtros">
            <div className="overflow-x-auto">
              <div data-tour="calendario-vistas" data-vivo="pildoras" role="group" aria-label="Vista">
                {VISTAS.filter(v => v.id !== 'horario' || p.conHorario).map(v => (
                  <button key={v.id} type="button" onClick={() => p.onVista(v.id)} aria-pressed={p.vista === v.id}>{v.texto}</button>
                ))}
              </div>
            </div>
            {hayFiltros && p.vista !== 'horario' && (
              <button type="button" className="pm-redondo" aria-haspopup="dialog" data-puestos={filtrando || undefined} aria-label={filtrando ? 'Filtrar (hay un filtro puesto)' : 'Filtrar por sala o instructor'} onClick={() => setVerFiltros(true)}>
                <ListFilter size={18} aria-hidden />
              </button>
            )}
          </div>
          <HojaMovil abierta={verFiltros} titulo="Filtrar" alCerrar={() => setVerFiltros(false)} pie={<button type="button" className="pm-boton" onClick={() => setVerFiltros(false)}>Ver el calendario</button>}>
            <div className="pm-ajustes">
              {p.salas.length > 1 && (
                <label>
                  <span>Sala</span>
                  <select value={p.filtroSala} onChange={e => p.onSala(e.target.value)}>
                    <option value="todas">Todas las salas</option>
                    {p.salas.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                  </select>
                </label>
              )}
              {p.instructoras.length > 1 && (
                <label>
                  <span>Instructor</span>
                  <select value={p.filtroInstructora} onChange={e => p.onInstructora(e.target.value)}>
                    <option value="">Todos los instructores</option>
                    {p.instructoras.map(i => <option key={i.id} value={i.id}>{i.nombre}</option>)}
                  </select>
                </label>
              )}
              {filtrando && <button type="button" onClick={() => { p.onSala('todas'); p.onInstructora(''); }}><span>Quitar filtros</span></button>}
            </div>
          </HojaMovil>
        </>
      ) : (
      <div className="flex flex-wrap items-center gap-2 max-md:gap-x-1.5 md:gap-2.5">
        {p.navegacion && (
          <>
            {/* Con el dedo (el iPad, que es `md`), 44 como en el móvil: van pegados
                en un grupo con borde, así que la zona no puede crecer hacia los lados. */}
            <span className="inline-flex items-center rounded-lg border border-border bg-card max-md:hidden">
              <button type="button" onClick={p.navegacion.onAnterior} aria-label={p.navegacion.textoAnterior} title={p.navegacion.textoAnterior}
                className="flex size-11 items-center justify-center rounded-l-lg text-muted-foreground hover:bg-muted hover:text-foreground md:size-9 tactil:md:size-11">
                <ChevronLeft size={16} />
              </button>
              <button type="button" onClick={p.navegacion.onHoy}
                className="min-h-11 border-x border-border px-3 text-[13px] font-medium text-foreground hover:bg-muted md:min-h-9 tactil:md:min-h-11">
                Hoy
              </button>
              <button type="button" onClick={p.navegacion.onSiguiente} aria-label={p.navegacion.textoSiguiente} title={p.navegacion.textoSiguiente}
                className="flex size-11 items-center justify-center rounded-r-lg text-muted-foreground hover:bg-muted hover:text-foreground md:size-9 tactil:md:size-11">
                <ChevronRight size={16} />
              </button>
            </span>
            {p.navegacion.fecha}
          </>
        )}
        <span data-tour="calendario-vistas" className="inline-flex items-center gap-0.5 rounded-xl bg-muted p-1 max-md:ml-auto" role="group" aria-label="Vista">
          {VISTAS.filter(v => v.id !== 'horario' || p.conHorario).map(v => (
            <button
              key={v.id}
              type="button"
              onClick={() => p.onVista(v.id)}
              aria-pressed={p.vista === v.id}
              title={v.titulo}
              className={cn(
                'zona-tactil min-h-11 min-w-11 rounded-lg px-2 text-[13px] font-medium transition-colors md:min-h-8 md:min-w-0 md:px-3.5',
                p.vista === v.id ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {v.texto}
            </button>
          ))}
        </span>
        {p.vista !== 'horario' && (
          <span className={cn('min-w-0 items-center gap-2 max-md:w-full max-md:[&>label]:flex-1 md:ml-auto md:flex', verFiltros || filtrando ? 'flex' : 'hidden')}>
            {p.salas.length > 1 && (
              <FiltroCabecera
                icono={DoorOpen}
                etiqueta="Filtrar por sala"
                valor={p.filtroSala}
                onCambio={p.onSala}
                opciones={[{ valor: 'todas', texto: 'Todas las salas' }, ...p.salas.map(s => ({ valor: s.id, texto: s.nombre }))]}
              />
            )}
            {p.instructoras.length > 1 && (
              <FiltroCabecera
                icono={Users}
                etiqueta="Filtrar por instructor"
                valor={p.filtroInstructora}
                onCambio={p.onInstructora}
                opciones={[{ valor: '', texto: 'Todos los instructores' }, ...p.instructoras.map(i => ({ valor: i.id, texto: i.nombre }))]}
              />
            )}
          </span>
        )}
      </div>
      )}
    </div>
  );
}
