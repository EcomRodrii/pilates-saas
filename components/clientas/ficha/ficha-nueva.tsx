'use client';

// La ficha de cliente del panel nuevo: dos columnas en escritorio (cifras, plan y actividad a la izquierda; contacto,
// grupos, facturación, etiquetas y notas a la derecha) y apilada en el móvil. Solo pinta: los datos, los permisos y lo
// que se puede hacer llegan decididos desde components/clientas/ficha-clienta.tsx.

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronDown, Copy, MoreHorizontal, Pencil, CirclePlus, UserRound, X } from 'lucide-react';
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones';
import { Boton, Chips, Renglon, Seccion, Tarjeta, Vacio } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { useStudio } from '@/lib/studio-context';
import { cn, horaEstudio, hoyEnEstudio } from '@/lib/utils';
import { fechaCorta } from '@/lib/clientas/textos';
import { textoVisibilidad, type VisibilidadNota } from '@/lib/clientas/notas';
import type { EventoHistoria, ItemHistoria } from '@/lib/clientas/historia';
import type { MostrarToast } from '@/components/ui/toast';
import type { Rol } from '@/lib/types';
import type { CeldaCabecera } from '@/components/clientas/ficha/piezas-ficha';
import {
  LIENZO_CLIENTE, botonChip, botonOscuro, botonRedondoCl, chipEtiquetaCl, tarjetaCl, tituloCl,
} from '@/components/clientas/cliente-estilo';

/** Migas arriba: volver, «Clientes / Nombre» y, a la derecha, «Más acciones». */
export function BarraFicha({ nombre, seccion, menu, onVolver, onResumen, conVolver }: {
  nombre: string;
  /** La sección abierta (Pagos, Reservas…); sin ella, la ficha. */
  seccion?: string | null;
  menu: AccionMenu[];
  onVolver: (e: React.MouseEvent) => void;
  onResumen: () => void;
  conVolver: boolean;
}) {
  return (
    <div className={cn(LIENZO_CLIENTE, 'flex min-h-[52px] items-center gap-3')}>
      {seccion ? (
        <button type="button" onClick={onResumen} aria-label="Volver a su ficha" className={botonRedondoCl}><ArrowLeft size={16} aria-hidden /></button>
      ) : conVolver ? (
        <Link href="/clientas" onClick={onVolver} aria-label="Volver a clientes" className={botonRedondoCl}><ArrowLeft size={16} aria-hidden /></Link>
      ) : null}
      <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-medium">
        <span className="hidden items-center gap-1.5 md:flex">
          <UserRound size={14} aria-hidden /> Clientes <span className="text-[var(--cl-gris)]">/</span>
        </span>
        {seccion ? (
          <>
            <button type="button" onClick={onResumen} className="hidden min-w-0 truncate hover:underline md:block">{nombre}</button>
            <span className="hidden text-[var(--cl-gris)] md:inline">/</span>
            <span className="min-w-0 truncate text-[14px] font-semibold md:text-[12.5px]">{seccion}</span>
          </>
        ) : (
          <span className="hidden min-w-0 truncate md:block">{nombre}</span>
        )}
      </p>
      {menu.length > 0 && (
        <MenuAcciones
          acciones={menu}
          claseBoton="zona-tactil flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--cl-borde)] bg-[var(--cl-tarjeta)] text-[var(--cl-texto)] shadow-[0_1px_3px_rgba(0,0,0,0.06)] transition-colors hover:bg-[var(--cl-chip)] md:h-[27px] md:w-auto md:gap-1.5 md:px-3 md:text-[12px] md:font-medium"
          boton={<><MoreHorizontal size={20} className="md:hidden" aria-hidden /><span className="hidden md:inline">Más acciones</span><ChevronDown size={14} className="hidden md:block" aria-hidden /></>}
        />
      )}
    </div>
  );
}

/** La franja de cifras: en escritorio, una fila sin caja; en el móvil, dos por dos en tarjeta. */
export function FranjaFicha({ celdas, estrecha }: { celdas: CeldaCabecera[]; estrecha: boolean }) {
  return (
    <dl className={cn(tarjetaCl, 'grid grid-cols-2 gap-x-3 gap-y-4 p-4', !estrecha && 'md:grid-cols-4 md:gap-x-0 md:gap-y-0 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:py-2 md:shadow-none')}>
      {celdas.map((c, i) => {
        const contenido = (
          <>
            <dt className="text-[12.5px] text-[var(--cl-gris)] md:text-[11.5px]">{c.etiqueta}</dt>
            <dd className={cn('mt-1 text-[14px] font-semibold text-pretty md:text-[12px]', c.tono === 'problema' && 'text-destructive')}>
              {c.valor}
              {c.detalle && <span className="mt-0.5 block text-[12px] font-normal text-[var(--cl-gris)] md:text-[11px]">{c.detalle}</span>}
            </dd>
          </>
        );
        const cls = cn('min-w-0 text-left', !estrecha && 'md:px-4', !estrecha && i > 0 && 'md:border-l md:border-[var(--cl-borde)]');
        return c.onClick
          ? <button key={c.etiqueta} type="button" onClick={c.onClick} className={cn(cls, 'flex flex-col justify-start')}>{contenido}</button>
          : <div key={c.etiqueta} className={cls}>{contenido}</div>;
      })}
    </dl>
  );
}

// El dibujo de la tarjeta: una hoja de calendario sobre su círculo.
function DibujoPlan() {
  return (
    <svg viewBox="0 0 88 92" className="hidden h-[84px] w-[80px] shrink-0 sm:block" aria-hidden>
      <circle cx="44" cy="48" r="40" fill="#cfd8d8" opacity="0.55" />
      <path d="M4 50a40 40 0 0 0 80 0l-12 14H16z" fill="#2f8f87" />
      <rect x="18" y="8" width="54" height="68" rx="7" fill="#fff" stroke="#e1e6e6" />
      <rect x="27" y="19" width="22" height="6" rx="3" fill="#1f6fa8" />
      <rect x="27" y="35" width="15" height="14" rx="4" fill="#dbeae9" />
      <circle cx="34.5" cy="42" r="4" fill="#2f8f87" />
      <rect x="47" y="38" width="17" height="4" rx="2" fill="#d5d9d9" />
      <rect x="27" y="54" width="15" height="14" rx="4" fill="#f3e2df" />
      <circle cx="34.5" cy="61" r="4" fill="#c8584b" />
      <rect x="47" y="57" width="17" height="4" rx="2" fill="#d5d9d9" />
    </svg>
  );
}

export interface ProximaDeFicha {
  id: string;
  clase: string;
  cuando: string;
  enEspera: boolean;
  extra?: ReactNode;
}

export function PlanYProximaClase({ plan, proximas, acciones, children }: {
  plan: { nombre: string; lineas: ReactNode[] } | null;
  proximas: ProximaDeFicha[];
  acciones: ReactNode;
  /** Avisos del plan: baja programada, pausa. */
  children?: ReactNode;
}) {
  return (
    <section id="plan" data-tour="ficha-plan">
      <h2 className={cn(tituloCl, 'px-1 md:px-0')}>Plan y próxima clase</h2>
      <div className={cn(tarjetaCl, 'mt-2.5 p-4 md:mt-3 md:px-[14px]')}>
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1 text-[14px] md:text-[12px]">
            {plan ? (
              <>
                <p className="font-semibold">{plan.nombre}</p>
                {plan.lineas.map((l, i) => <div key={i} className="mt-0.5 text-[var(--cl-gris)] text-pretty">{l}</div>)}
              </>
            ) : (
              <p>No tiene ningún plan ni bono ahora mismo.</p>
            )}
            {proximas.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {proximas.map(p => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{p.clase}</span>
                    <span className="text-[var(--cl-gris)]">{p.cuando}</span>
                    <span className={cn('rounded-[7px] px-1.5 py-0.5 text-[12px] font-medium md:text-[11px]', p.enEspera ? 'bg-[#ffef9d] text-[#4f4700]' : 'bg-[#cdfee1] text-[#0c5132]')}>
                      {p.enEspera ? 'En lista de espera' : 'Confirmada'}
                    </span>
                    {p.extra}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={cn('mt-1', plan && 'mt-3')}>No tiene ninguna clase reservada.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2 md:gap-1.5">{acciones}</div>
          </div>
          <DibujoPlan />
        </div>
        {children}
      </div>
    </section>
  );
}

function tituloDia(dia: string, hoyISO: string): string {
  return dia === hoyISO ? 'Hoy' : fechaCorta(dia, hoyISO);
}

/** «Actividad»: la caja para escribir y, debajo, su línea de tiempo por días. */
export function ActividadFicha({ socioId, iniciales, rol, puedeNotas, onContacto, items, hoyISO, quedan, onVerMas, accion, onToast }: {
  socioId: string;
  /** De quien escribe (tú). */
  iniciales: string;
  rol: Rol;
  puedeNotas: boolean;
  /** Abre «Apuntar un contacto»; null sin permiso. */
  onContacto: (() => void) | null;
  items: ItemHistoria[];
  hoyISO: string;
  quedan: number;
  onVerMas: () => void;
  accion: (e: EventoHistoria) => ReactNode;
  onToast: MostrarToast;
}) {
  const movil = usePanelMovil();
  const { addNota } = useStudio();
  const [texto, setTexto] = useState('');
  const [visibilidad, setVisibilidad] = useState<VisibilidadNota>('EQUIPO');
  const [guardando, setGuardando] = useState(false);

  async function publicar() {
    const limpio = texto.trim();
    if (!limpio || guardando) return;
    setGuardando(true);
    const res = await addNota(socioId, limpio, { visibilidad });
    setGuardando(false);
    if (!res.ok) { onToast(res.error, { variant: 'error' }); return; }
    setTexto('');
    onToast('Nota añadida');
  }

  const eventos = items.flatMap(i => (i.tipo === 'EVENTO' ? [i.evento] : []));
  const diaDe = (e: EventoHistoria) => (e.cuando.length === 10 ? e.cuando : hoyEnEstudio(new Date(e.cuando)));

  if (movil) return (
    <section className="mv" aria-label="Actividad">
      {puedeNotas && (
        <>
          <div className="mv-comentar">
            <textarea className="mv-control" rows={texto ? 3 : 1} value={texto} onChange={e => setTexto(e.target.value.slice(0, 4000))} placeholder="Añadir nota interna…" aria-label="Añadir nota interna" />
            <button type="button" className="mv-pastilla" data-negra onClick={() => void publicar()} disabled={!texto.trim() || guardando}>{guardando ? 'Guardando…' : 'Añadir nota'}</button>
          </div>
          {texto.trim() && (
            <Chips etiqueta="Quién la lee" activo={visibilidad} alElegir={v => setVisibilidad(v as VisibilidadNota)} chips={(['EQUIPO', 'PRIVADA'] as const).map(v => ({ id: v, texto: textoVisibilidad(v, rol) }))} />
          )}
          <p className="mv-texto-largo mv-hueco-poco">Las notas solo las ve el equipo.</p>
        </>
      )}
      {onContacto && <Boton onClick={onContacto}>Registrar contacto</Boton>}
      {eventos.length === 0 ? <Vacio titulo="Todavía no ha pasado nada">Sus clases, sus cobros y vuestros contactos saldrán aquí.</Vacio> : (
        <ol className="mv-crono">
          {eventos.map((e, i) => {
            const dia = diaDe(e);
            return (
              <li key={e.id}>
                {(i === 0 || dia !== diaDe(eventos[i - 1])) && <h3>{tituloDia(dia, hoyISO)}</h3>}
                <div data-mal={e.tono === 'problema' || undefined}>
                  <p><b>{e.titulo}</b>{e.cuando.length > 10 && <time>{horaEstudio(e.cuando)}</time>}</p>
                  {(e.detalle || e.quien) && <small>{[e.quien, e.detalle].filter(Boolean).join(' · ')}</small>}
                  {accion(e)}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {quedan > 0 && <Boton onClick={onVerMas}>Ver más ({quedan})</Boton>}
    </section>
  );

  return (
    <section>
      <h2 className={cn(tituloCl, 'px-1 md:px-0')}>Actividad</h2>
      {(puedeNotas || onContacto) && (
        <div className={cn(tarjetaCl, 'mt-2.5 overflow-hidden md:mt-3')}>
          {puedeNotas && (
            <div className="flex items-start gap-3 p-4 md:px-[10px] md:py-[14px]">
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-[#5b21ee] text-[12px] font-medium text-white">{iniciales}</span>
              <textarea
                rows={texto ? 3 : 1}
                value={texto}
                onChange={e => setTexto(e.target.value.slice(0, 4000))}
                placeholder="Añadir nota interna…"
                aria-label="Añadir nota interna"
                className="min-h-9 w-full resize-none !border-0 !bg-transparent py-2 text-[16px] outline-none placeholder:text-[var(--cl-gris)] md:text-[12.5px]"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 bg-[var(--cl-banda)] px-4 py-2.5 md:px-[14px]">
            {onContacto && <button type="button" onClick={onContacto} className={botonChip}>Registrar contacto</button>}
            {puedeNotas && texto.trim() && (
              <div role="radiogroup" aria-label="Quién la lee" className="inline-flex gap-1">
                {(['EQUIPO', 'PRIVADA'] as const).map(v => (
                  <button key={v} type="button" role="radio" aria-checked={visibilidad === v} onClick={() => setVisibilidad(v)} className={cn(botonChip, visibilidad === v && 'ring-1 ring-[var(--cl-texto)]')}>
                    {textoVisibilidad(v, rol)}
                  </button>
                ))}
              </div>
            )}
            {puedeNotas && (
              <button type="button" onClick={() => void publicar()} disabled={!texto.trim() || guardando} className={cn(botonOscuro, 'ml-auto')}>
                {guardando ? 'Guardando…' : 'Añadir nota'}
              </button>
            )}
          </div>
        </div>
      )}
      {puedeNotas && <p className="mt-2 text-right text-[12px] text-[var(--cl-gris)] md:text-[11px]">Las notas solo las ve el equipo</p>}

      {eventos.length === 0 ? (
        <p className="mt-4 px-1 text-[13px] text-[var(--cl-gris)] md:text-[12px]">Todavía no ha pasado nada que contar.</p>
      ) : (
        <ol className="relative mt-2">
          <span aria-hidden className="absolute bottom-2 left-[32px] top-0 w-[2px] rounded-full bg-[var(--cl-borde)]" />
          {eventos.map((e, i) => {
            const dia = diaDe(e);
            const nuevoDia = i === 0 || dia !== diaDe(eventos[i - 1]);
            return (
              <li key={e.id}>
                {nuevoDia && <p className="pb-1.5 pl-[61px] pt-4 text-[12.5px] text-[var(--cl-gris)] md:text-[11.5px]">{tituloDia(dia, hoyISO)}</p>}
                <div className="relative flex items-baseline gap-3 py-1.5">
                  <span aria-hidden className="relative z-10 ml-[26px] flex size-[14px] shrink-0 translate-y-[2px] items-center justify-center rounded-[5px] bg-[var(--cl-borde)]">
                    <span className={cn('size-[6px] rounded-full bg-[var(--cl-texto)]', e.tono === 'problema' && 'bg-destructive')} />
                  </span>
                  <div className="min-w-0 flex-1 pl-[9px] text-[14px] md:text-[12px]">
                    <p className="text-pretty">{e.titulo}{e.quien ? <span className="text-[var(--cl-gris)]"> · {e.quien}</span> : null}</p>
                    {e.detalle && <p className="mt-0.5 line-clamp-3 text-[var(--cl-gris)] text-pretty">{e.detalle}</p>}
                  </div>
                  {accion(e)}
                  {e.cuando.length > 10 && <time className="shrink-0 text-[12px] text-[var(--cl-gris)] md:text-[11px]">{horaEstudio(e.cuando)}</time>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {quedan > 0 && (
        <button type="button" onClick={onVerMas} className={cn(botonChip, 'ml-[61px] mt-2')}>Ver más ({quedan})</button>
      )}
    </section>
  );
}

function SeccionLateral({ titulo, accion, children, ultima }: { titulo: string; accion?: ReactNode; children: ReactNode; ultima?: boolean }) {
  return (
    <section className={cn('py-4 first:pt-0', !ultima && 'border-b border-[var(--cl-borde)]')}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold md:text-[12px]">{titulo}</h3>
        {accion}
      </div>
      <div className="mt-1.5 text-[14px] leading-[20px] md:text-[12px] md:leading-[18px]">{children}</div>
    </section>
  );
}

const iconoSeccion = 'zona-tactil flex size-7 items-center justify-center rounded-md text-[var(--cl-texto)] hover:bg-[var(--cl-chip)] md:size-6';

export interface LateralFichaProps {
  contacto: {
    email: string | null;
    telefono: string | null;
    waHref: string | null;
    telHref: string | null;
    lineas: ReactNode[];
    menu: AccionMenu[];
    onWhatsApp: () => void;
    onLlamar: () => void;
  };
  grupos: { id: string; texto: string }[];
  onGrupos: () => void;
  /** null = su rol no ve datos privados: la sección no se pinta. */
  facturacion: { nif: string | null; onEditar: (() => void) | null } | null;
  etiquetas: { nombre: string }[];
  onAnadirEtiqueta: (() => void) | null;
  onQuitarEtiqueta: ((nombre: string) => void) | null;
  /** null = su rol no ve notas internas. */
  notas: { lista: { id: string; texto: string }[]; onEditar: () => void } | null;
  extra: { etiqueta: string; valor: string }[];
  onCopiado: MostrarToast;
}

export function LateralFicha({ contacto, grupos, onGrupos, facturacion, etiquetas, onAnadirEtiqueta, onQuitarEtiqueta, notas, extra, onCopiado }: LateralFichaProps) {
  const movil = usePanelMovil();
  if (movil) return (
    <>
      <Tarjeta rayas>
        {contacto.email
          ? <Renglon texto={contacto.email} nota="Tocar para copiar" flecha={false} derecha={<Copy size={17} aria-hidden />} alPulsar={() => { void navigator.clipboard.writeText(contacto.email!).then(() => onCopiado('Correo copiado'), () => onCopiado('No se ha podido copiar', { variant: 'error' })); }} />
          : <Renglon texto="No tiene correo electrónico" />}
        <Renglon texto={contacto.telefono ?? 'No tiene teléfono'} />
        {facturacion && <Renglon texto={`NIF: ${facturacion.nif || 'no proporcionado'}`} derecha={facturacion.onEditar && <Pencil size={17} aria-label="Editar los datos de facturación" />} flecha={false} alPulsar={facturacion.onEditar ?? undefined} />}
        {extra.map(x => <Renglon key={x.etiqueta} texto={x.etiqueta} valor={x.valor} />)}
      </Tarjeta>
      {contacto.lineas.map((l, i) => <p key={i} className="mv-texto-largo">{l}</p>)}
      <Seccion titulo="Grupos" />
        <Tarjeta rayas>{grupos.length === 0 ? <Renglon texto="No tiene ninguna plaza fija" alPulsar={onGrupos} /> : grupos.map(g => <Renglon key={g.id} texto={g.texto} alPulsar={onGrupos} />)}</Tarjeta>
      <Seccion titulo="Etiquetas" />
        <Tarjeta rayas>
          {etiquetas.length === 0 && <Renglon texto="Sin etiquetas" />}
          {etiquetas.map(e => <Renglon key={e.nombre} texto={e.nombre} derecha={onQuitarEtiqueta && <button type="button" className="mv-mas" aria-label={`Quitar la etiqueta ${e.nombre}`} onClick={() => onQuitarEtiqueta(e.nombre)}><X size={18} aria-hidden /></button>} />)}
          {onAnadirEtiqueta && <Renglon Icono={CirclePlus} texto="Añadir etiqueta" alPulsar={onAnadirEtiqueta} />}
        </Tarjeta>
      {notas && (
        <>
        <Seccion titulo="Notas" />
          <Tarjeta rayas>
            {notas.lista.slice(0, 3).map(n => <Renglon key={n.id} texto={<span className="mv-nota">{n.texto}</span>} />)}
            <Renglon Icono={Pencil} texto={notas.lista.length === 0 ? 'Escribir una nota' : 'Ver y editar las notas'} alPulsar={notas.onEditar} />
          </Tarjeta>
        </>
      )}
    </>
  );
  return (
    <div className={cn(tarjetaCl, 'px-4 py-4 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none')}>
      <SeccionLateral
        titulo="Contacto y acceso"
        accion={contacto.menu.length > 0 ? <MenuAcciones acciones={contacto.menu} etiqueta="Acciones de contacto" claseBoton={iconoSeccion} /> : undefined}
      >
        {contacto.email ? (
          <p className="flex items-start gap-1.5">
            <a href={`mailto:${contacto.email}`} className="min-w-0 break-all text-[var(--cl-enlace)]">{contacto.email}</a>
            <button
              type="button"
              aria-label="Copiar el correo"
              onClick={() => { void navigator.clipboard.writeText(contacto.email!).then(() => onCopiado('Correo copiado'), () => onCopiado('No se ha podido copiar', { variant: 'error' })); }}
              className="zona-tactil mt-0.5 shrink-0 text-[var(--cl-gris)]"
            >
              <Copy size={13} aria-hidden />
            </button>
          </p>
        ) : (
          <p className="text-[var(--cl-gris)]">No tiene correo electrónico</p>
        )}
        <p className={cn(!contacto.telefono && 'text-[var(--cl-gris)]')}>{contacto.telefono ?? 'No tiene teléfono'}</p>
        {contacto.lineas.map((l, i) => <div key={i} className="text-[var(--cl-gris)] text-pretty">{l}</div>)}
        {(contacto.waHref || contacto.telHref) && (
          <div className="mt-2.5 flex flex-wrap gap-2 md:gap-1.5">
            {contacto.waHref && <a href={contacto.waHref} target="_blank" rel="noopener noreferrer" onClick={contacto.onWhatsApp} className={botonChip}>WhatsApp</a>}
            {contacto.telHref && <a href={contacto.telHref} onClick={contacto.onLlamar} className={botonChip}>Llamar</a>}
          </div>
        )}
      </SeccionLateral>

      <SeccionLateral titulo="Grupos">
        {grupos.length === 0 ? (
          <p className="text-[var(--cl-gris)]">No tiene ninguna plaza fija</p>
        ) : (
          <ul className="space-y-1">
            {grupos.map(g => (
              <li key={g.id}>
                <button type="button" onClick={onGrupos} className="zona-tactil text-left hover:underline underline-offset-2">{g.texto}</button>
              </li>
            ))}
          </ul>
        )}
      </SeccionLateral>

      {facturacion && (
        <SeccionLateral
          titulo="Datos de facturación"
          accion={facturacion.onEditar ? <button type="button" onClick={facturacion.onEditar} aria-label="Editar los datos de facturación" className={iconoSeccion}><Pencil size={14} aria-hidden /></button> : undefined}
        >
          <p>NIF: {facturacion.nif || 'no proporcionado'}</p>
        </SeccionLateral>
      )}

      {extra.length > 0 && (
        <SeccionLateral titulo="Datos adicionales">
          {extra.map(x => <p key={x.etiqueta}>{x.etiqueta}: {x.valor}</p>)}
        </SeccionLateral>
      )}

      <SeccionLateral
        titulo="Etiquetas"
        ultima={!notas}
        accion={onAnadirEtiqueta ? <button type="button" onClick={onAnadirEtiqueta} aria-label="Añadir etiqueta" className={iconoSeccion}><CirclePlus size={15} aria-hidden /></button> : undefined}
      >
        <div className="flex min-h-[34px] flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--cl-campo)] bg-[var(--cl-tarjeta)] px-2 py-1.5 tactil:gap-4">
          {etiquetas.length === 0 && <span className="text-[var(--cl-gris)]">Sin etiquetas</span>}
          {etiquetas.map(e => (
            <span key={e.nombre} className={chipEtiquetaCl}>
              {e.nombre}
              {onQuitarEtiqueta && (
                <button type="button" onClick={() => onQuitarEtiqueta(e.nombre)} aria-label={`Quitar la etiqueta ${e.nombre}`} className="zona-tactil -mr-0.5 rounded-full p-0.5 opacity-60 hover:opacity-100"><X size={11} aria-hidden /></button>
              )}
            </span>
          ))}
        </div>
      </SeccionLateral>

      {notas && (
        <SeccionLateral
          titulo="Notas"
          ultima
          accion={<button type="button" onClick={notas.onEditar} aria-label="Ver y editar las notas" className={iconoSeccion}><Pencil size={14} aria-hidden /></button>}
        >
          {notas.lista.length === 0 ? (
            <p className="text-[var(--cl-gris)]">Ninguna</p>
          ) : (
            <ul className="space-y-2">
              {notas.lista.slice(0, 3).map(n => <li key={n.id} className="line-clamp-4 whitespace-pre-line text-pretty">{n.texto}</li>)}
            </ul>
          )}
        </SeccionLateral>
      )}
    </div>
  );
}
