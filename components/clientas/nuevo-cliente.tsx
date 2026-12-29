'use client';

// «Nuevo cliente» del panel nuevo: página entera en dos columnas (en el móvil, apilada). Solo pinta y recoge: el alta,
// el recibo, la bienvenida, la firma y los permisos siguen en app/(dashboard)/clientas/page.tsx y en `addSocio`.

import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronsUpDown, CirclePlus, Hash, Loader2, Pencil, Search, UserRound, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CamposExtraFields } from '@/components/socios/campos-extra-fields';
import { asignableEnPanel } from '@/lib/planes/asignable';
import { ETIQUETA_GENERO, GENEROS, generoDe, type Genero } from '@/lib/genero';
import { normalizarNombre } from '@/lib/etiquetas/etiquetas';
import { prorrateoDeAlta } from '@/lib/billing/prorrateo';
import { promocionMatriculaVigente } from '@/lib/billing/primer-plan';
import { emiteFacturas } from '@/lib/factura-automatica';
import { cn, formatEuro, hoyEnEstudio } from '@/lib/utils';
import type { CampoPersonalizado, MetodoCobro, PlanTarifa, Studio } from '@/lib/types';
import {
  LIENZO_CLIENTE, ayudaCl, botonChip, botonOscuro, botonRedondoCl, cajaCampoCl, campoCl, campoFlotanteCl, chipEtiquetaCl, etiquetaCampoCl, rotuloFlotanteCl, tarjetaCl, tituloCl,
} from '@/components/clientas/cliente-estilo';

export interface DatosNuevoCliente {
  nombre: string;
  apellidos: string;
  email: string;
  telefono: string;
  nif: string;
  planId: string;
  genero: Genero | '';
  cobroPagado: boolean;
  cobroMetodo: Exclude<MetodoCobro, 'SEPA'>;
  camposExtra: Record<string, string | number | boolean | null>;
}

const METODOS: { valor: DatosNuevoCliente['cobroMetodo']; texto: string }[] = [
  { valor: 'EFECTIVO', texto: 'Efectivo' },
  { valor: 'TARJETA', texto: 'Tarjeta (datáfono)' },
  { valor: 'BIZUM', texto: 'Bizum' },
  { valor: 'TRANSFERENCIA', texto: 'Transferencia' },
];

function Seccion({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className={cn(tituloCl, 'px-1 md:px-0')}>{titulo}</h2>
      {subtitulo && <p className="mt-0.5 px-1 text-[13px] text-[var(--cl-gris)] md:px-0 md:text-[12px]">{subtitulo}</p>}
      <div className="mt-2.5 md:mt-3">{children}</div>
    </section>
  );
}

function FilaAbrir({ icono, titulo, detalle, onClick }: { icono: ReactNode; titulo: string; detalle?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left md:min-h-[38px] md:gap-2.5 md:px-4 md:py-2">
      <span className="shrink-0 text-[var(--cl-gris)] [&_svg]:size-5 md:[&_svg]:size-[14px]" aria-hidden>{icono}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium md:text-[12px] md:font-normal">{titulo}</span>
        {detalle && <span className="block text-[13px] text-[var(--cl-gris)] text-pretty md:text-[11.5px]">{detalle}</span>}
      </span>
      <ChevronRight className="size-5 shrink-0 text-[var(--cl-gris)] md:size-[14px]" aria-hidden />
    </button>
  );
}

const dialogoCl = cn(LIENZO_CLIENTE, 'max-w-[calc(100vw-24px)] gap-0 rounded-[18px] bg-[var(--cl-tarjeta)] p-4 sm:max-w-[420px]');

export function NuevoCliente({
  datos, onCambiar, firma, onFirma, aceptado, onAceptado, exigeMayorDeEdad = false, altaMinima = false, edadConfirmada = false, onEdadConfirmada, nota, onNota, etiquetas, onEtiquetas, etiquetasDelEstudio,
  planes, studio, textoLegal, campos, veDatosPrivados, mueveDinero, verNotas, guardando, error, onCancelar, onCrear,
}: {
  datos: DatosNuevoCliente;
  onCambiar: (cambios: Partial<DatosNuevoCliente>) => void;
  firma: string;
  onFirma: (v: string) => void;
  aceptado: boolean;
  onAceptado: (v: boolean) => void;
  /** Estudio sin menores: el equipo confirma «tiene 18 años o más» (declaración; no se verifica ni se guarda). */
  exigeMayorDeEdad?: boolean;
  /** Alta mínima del estudio: apellidos opcionales (solo nombre y correo). */
  altaMinima?: boolean;
  edadConfirmada?: boolean;
  onEdadConfirmada?: (v: boolean) => void;
  nota: string;
  onNota: (v: string) => void;
  etiquetas: readonly string[];
  onEtiquetas: (v: string[]) => void;
  etiquetasDelEstudio: readonly string[];
  planes: readonly PlanTarifa[];
  studio: Pick<Studio, 'cobroProporcionalAltaActivo' | 'cobroProporcionalDiasMinimos' | 'modoFacturacion' | 'bonosCombinadosVentaAbierta'> | null | undefined;
  textoLegal: string;
  campos: CampoPersonalizado[];
  veDatosPrivados: boolean;
  mueveDinero: boolean;
  verNotas: boolean;
  guardando: boolean;
  error: string | null;
  onCancelar: () => void;
  onCrear: () => void;
}) {
  // El plan se elige en su ventana y solo entra en el alta al pulsar Guardar.
  const [plan, setPlan] = useState<Pick<DatosNuevoCliente, 'planId' | 'cobroPagado' | 'cobroMetodo'> | null>(null);
  const [notaEnEdicion, setNotaEnEdicion] = useState<string | null>(null);
  const [verEtiquetas, setVerEtiquetas] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const faltan = [!datos.nombre.trim() && 'Nombre', (!altaMinima && !datos.apellidos.trim()) && 'Apellidos', !aceptado && 'aceptar la política y las condiciones', exigeMayorDeEdad && !edadConfirmada && 'confirmar que tiene 18 años o más'].filter(Boolean);
  const puedeCrear = !guardando && faltan.length === 0;
  const elegido = planes.find(p => p.id === datos.planId) ?? null;
  const planEnVentana = plan ? planes.find(p => p.id === plan.planId) ?? null : null;
  const prorrateo = planEnVentana && studio?.cobroProporcionalAltaActivo === true
    ? prorrateoDeAlta(planEnVentana, hoyEnEstudio(), studio.cobroProporcionalDiasMinimos)
    : null;

  const limpio = normalizarNombre(busqueda);
  const opciones = [...new Set([...etiquetasDelEstudio, ...etiquetas])].filter(e => e.toLowerCase().includes(limpio.toLowerCase()));
  const hayExacta = [...etiquetasDelEstudio, ...etiquetas].some(e => e.toLowerCase() === limpio.toLowerCase());
  const alternar = (e: string) => onEtiquetas(etiquetas.includes(e) ? etiquetas.filter(x => x !== e) : [...etiquetas, e]);

  const notas = verNotas && (
    <section className="md:border-b md:border-[var(--cl-borde)] md:pb-4">
      <div className="flex items-center justify-between px-1 md:px-0">
        <h2 className={tituloCl}>Notas</h2>
        <button type="button" onClick={() => setNotaEnEdicion(nota)} aria-label="Editar notas" className="zona-tactil hidden size-6 items-center justify-center rounded-md hover:bg-[var(--cl-chip)] md:flex">
          <Pencil size={14} aria-hidden />
        </button>
      </div>
      <p className="mt-2 hidden whitespace-pre-line text-[12px] leading-[18px] text-[var(--cl-gris)] md:block">
        {nota || 'Las notas son privadas y no se compartirán con el cliente.'}
      </p>
      <div className={cn(tarjetaCl, 'mt-2.5 md:hidden')}>
        <FilaAbrir icono={<CirclePlus />} titulo={nota ? 'Editar nota' : 'Agregar nota'} detalle={nota || undefined} onClick={() => setNotaEnEdicion(nota)} />
      </div>
    </section>
  );

  const bloqueEtiquetas = (
    <section>
      <h2 className={cn(tituloCl, 'hidden md:block')}>Etiquetas</h2>
      <div className={cn(tarjetaCl, 'md:hidden')}>
        <FilaAbrir icono={<Hash />} titulo="Etiquetas" detalle={etiquetas.length ? etiquetas.join(', ') : undefined} onClick={() => setVerEtiquetas(true)} />
      </div>
      <button type="button" onClick={() => setVerEtiquetas(true)} className="mt-2 hidden min-h-[34px] w-full flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--cl-campo)] bg-[var(--cl-tarjeta)] px-2 py-1.5 text-left md:flex">
        {etiquetas.length === 0
          ? <span className={chipEtiquetaCl}><CirclePlus size={12} aria-hidden /> Agregar etiquetas</span>
          : etiquetas.map(e => <span key={e} className={chipEtiquetaCl}>{e}</span>)}
      </button>
    </section>
  );

  return (
    <div data-testid="nuevo-cliente" data-pantalla-formulario="" className={cn(LIENZO_CLIENTE, 'min-h-dvh pb-28')}>
      {/* Móvil: Cancelar · Nuevo cliente · Crear cliente. */}
      <div data-cabecera-formulario="" className="sticky top-0 z-20 flex items-center gap-2 bg-[var(--background)] py-2 md:hidden">
        <button type="button" onClick={onCancelar} className="zona-tactil min-h-11 rounded-full border border-[var(--cl-borde)] bg-[var(--cl-tarjeta)] px-4 text-[14px] font-medium shadow-[0_1px_3px_rgba(0,0,0,0.06)]">Cancelar</button>
        <p className="min-w-0 flex-1 truncate text-center text-[14px] font-semibold">Nuevo cliente</p>
        <button type="button" onClick={onCrear} disabled={!puedeCrear} className={cn(botonOscuro, 'min-h-11')}>
          {guardando && <Loader2 size={14} className="animate-spin" aria-hidden />}
          Crear cliente
        </button>
      </div>

      {/* Escritorio: migas a la izquierda y la barra oscura centrada. */}
      <div className="sticky top-0 z-20 hidden h-[52px] items-center bg-[var(--background)] md:flex">
        <button type="button" onClick={onCancelar} aria-label="Volver a clientes" className={botonRedondoCl}><ArrowLeft size={15} aria-hidden /></button>
        <p className="ml-3 flex items-center gap-1.5 text-[12.5px] font-medium"><UserRound size={14} aria-hidden /> Clientes</p>
        <div className="ml-auto flex items-center gap-1.5 rounded-[12px] bg-foreground p-1 pl-3 text-background shadow-[0_8px_20px_-8px_rgba(0,0,0,0.35)] xl:absolute xl:left-1/2 xl:ml-0 xl:-translate-x-1/2">
          <span className="mr-2 text-[12px] font-medium">Cambios no guardados</span>
          <button type="button" onClick={onCancelar} className="min-h-6 rounded-[8px] bg-background/15 px-2.5 text-[12px] font-semibold hover:bg-background/25">Cancelar</button>
          <button type="button" onClick={onCrear} disabled={!puedeCrear} className="inline-flex min-h-6 items-center gap-1.5 rounded-[8px] bg-background px-2.5 text-[12px] font-semibold text-foreground disabled:opacity-40">
            {guardando && <Loader2 size={12} className="animate-spin" aria-hidden />}
            Crear cliente
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[951px] md:pt-1">
        <h1 className="hidden text-[22px] font-semibold tracking-[-0.01em] md:block">Nuevo cliente</h1>
        {error && <p role="alert" className="mt-3 rounded-[10px] bg-destructive/10 px-3 py-2 text-[13px] text-destructive md:text-[12px]">No se ha guardado. {error}</p>}

        <div className="mt-2 grid items-start gap-5 md:mt-5 md:grid-cols-[minmax(0,656fr)_minmax(200px,253fr)] md:gap-[42px]">
          <div className="min-w-0 space-y-5">
            <Seccion titulo="Datos del cliente">
              <div className={cn(tarjetaCl, 'overflow-hidden')}>
                <div className="space-y-3 p-3 md:space-y-4 md:p-[14px]">
                  <div className="grid gap-3 md:grid-cols-2 md:gap-2.5">
                    <label className={cajaCampoCl}>
                      <input className={campoFlotanteCl} placeholder=" " value={datos.nombre} required autoComplete="off" onChange={e => onCambiar({ nombre: e.target.value })} />
                      <span className={rotuloFlotanteCl}>Nombre</span>
                    </label>
                    <label className={cajaCampoCl}>
                      <input className={campoFlotanteCl} placeholder=" " value={datos.apellidos} required={!altaMinima} autoComplete="off" onChange={e => onCambiar({ apellidos: e.target.value })} />
                      <span className={rotuloFlotanteCl}>{altaMinima ? 'Apellidos (opcional)' : 'Apellidos'}</span>
                    </label>
                  </div>
                  <div>
                    <label>
                      <span className={etiquetaCampoCl}>Género (opcional)</span>
                      <span className="relative block">
                        <select className={cn(campoCl, 'appearance-none pr-8')} value={datos.genero} onChange={e => onCambiar({ genero: generoDe(e.target.value) ?? '' })}>
                          <option value="">Sin indicar</option>
                          {GENEROS.map(g => <option key={g} value={g}>{ETIQUETA_GENERO[g]}</option>)}
                        </select>
                        <ChevronsUpDown size={14} aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--cl-gris)]" />
                      </span>
                    </label>
                    <p className={ayudaCl}>Solo cambia cómo se escribe de esta persona en el panel.</p>
                  </div>
                  <label className={cajaCampoCl}>
                    <input className={campoFlotanteCl} placeholder=" " type="email" value={datos.email} autoComplete="off" onChange={e => onCambiar({ email: e.target.value })} />
                    <span className={rotuloFlotanteCl}>Correo electrónico (opcional)</span>
                  </label>
                  <label className={cajaCampoCl}>
                    <input className={campoFlotanteCl} placeholder=" " type="tel" value={datos.telefono} autoComplete="off" onChange={e => onCambiar({ telefono: e.target.value })} />
                    <span className={rotuloFlotanteCl}>Número de teléfono (opcional)</span>
                  </label>
                  {campos.some(c => c.activo) && (
                    <div className="grid gap-3 md:grid-cols-2">
                      <CamposExtraFields campos={campos} values={datos.camposExtra} onChange={(id, v) => onCambiar({ camposExtra: { ...datos.camposExtra, [id]: v } })} inputClassName={campoCl} />
                    </div>
                  )}
                </div>
                <p className="border-t border-[var(--cl-borde)] bg-[var(--cl-banda)] px-[14px] py-3 text-[12.5px] leading-[18px] text-[var(--cl-gris)] md:text-[11.5px]">
                  Con correo recibe la bienvenida para entrar en su app. Sin correo, la ficha se crea igual y se lo puedes poner después.
                </p>
              </div>
            </Seccion>

            {mueveDinero && (
              <Seccion titulo="Plan o bono" subtitulo="Su plan y su primer recibo">
                <div className={tarjetaCl}>
                  <FilaAbrir
                    icono={<CirclePlus />}
                    titulo={elegido ? `${elegido.nombre} · ${formatEuro(elegido.precio)}` : 'Asignar plan o bono'}
                    detalle={elegido ? [
                      datos.cobroPagado ? `Ya cobrado · ${METODOS.find(m => m.valor === datos.cobroMetodo)?.texto}` : 'Pendiente de cobro',
                      // Es su primer plan por definición: la matrícula se anuncia ANTES de crear la ficha (recibo aparte, una sola vez).
                      (elegido.matricula ?? 0) > 0
                        ? (promocionMatriculaVigente(elegido, hoyEnEstudio())
                          ? `+ ${formatEuro(elegido.matricula ?? 0)} de matrícula (gratis si queda plaza en la promoción)`
                          : `+ ${formatEuro(elegido.matricula ?? 0)} de matrícula, una sola vez`)
                        : null,
                    ].filter(Boolean).join(' · ') : undefined}
                    onClick={() => setPlan({ planId: datos.planId, cobroPagado: datos.cobroPagado, cobroMetodo: datos.cobroMetodo })}
                  />
                </div>
              </Seccion>
            )}

            {veDatosPrivados && (
              <Seccion titulo="Datos de facturación">
                <div className={cn(tarjetaCl, 'p-3 md:p-[14px]')}>
                  <label className={cajaCampoCl}>
                    <input className={campoFlotanteCl} placeholder=" " value={datos.nif} autoComplete="off" onChange={e => onCambiar({ nif: e.target.value })} />
                    <span className={rotuloFlotanteCl}>NIF (opcional)</span>
                  </label>
                  <p className={ayudaCl}>Solo hace falta si vas a hacerle factura con su NIF. Se puede añadir más adelante.</p>
                </div>
              </Seccion>
            )}

            <Seccion titulo="Condiciones y firma">
              <div className={cn(tarjetaCl, 'space-y-3 p-3 md:p-[14px]')}>
                <details className="group">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-[14px] font-medium md:min-h-0 md:text-[12px] [&::-webkit-details-marker]:hidden">
                    Ver política de privacidad y condiciones
                    <ChevronDown size={14} className="shrink-0 text-[var(--cl-gris)] transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="mt-2 h-52 overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-[var(--cl-borde)] bg-[var(--cl-banda)] p-3 text-[11.5px] leading-relaxed">{textoLegal}</div>
                </details>
                <label className="flex min-h-9 cursor-pointer items-start gap-2 text-[14px] leading-snug md:min-h-0 md:text-[12px]">
                  <input type="checkbox" checked={aceptado} onChange={e => onAceptado(e.target.checked)} className="mt-0.5 size-[18px] accent-[#303030] md:size-[14px]" />
                  He leído y acepto la política de privacidad y las condiciones del servicio del estudio
                </label>
                {/* La casilla la marca el equipo, no el cliente: sin su firma la aceptación NO se guarda
                    (ver `aceptacionContrato` en clientas/page.tsx). Se dice aquí, donde se marca. */}
                {aceptado && !firma.trim() && (
                  <p role="status" data-testid="aceptacion-pendiente" className="rounded-[10px] bg-[var(--cl-banda)] px-3 py-2 text-[13px] leading-snug md:text-[11.5px]">
                    {veDatosPrivados
                      ? 'Quedará pendiente de aceptar: se le pedirá la primera vez que entre a reservar. Si está delante, que firme abajo y queda aceptada ya.'
                      : 'Quedará pendiente de aceptar: se le pedirá la primera vez que entre a reservar.'}
                  </p>
                )}
                {exigeMayorDeEdad && (
                  <label className="flex min-h-9 cursor-pointer items-start gap-2 text-[14px] leading-snug md:min-h-0 md:text-[12px]">
                    <input type="checkbox" checked={edadConfirmada} onChange={e => onEdadConfirmada?.(e.target.checked)} className="mt-0.5 size-[18px] accent-[#303030] md:size-[14px]" />
                    Confirmo que tiene 18 años o más (el estudio no admite menores; es una confirmación del equipo, no se verifica ningún documento)
                  </label>
                )}
                {veDatosPrivados && (
                  <div>
                    <label className={cajaCampoCl}>
                      <input className={campoFlotanteCl} value={firma} placeholder="Nombre completo del cliente" autoComplete="off" onChange={e => onFirma(e.target.value)} />
                      <span className={rotuloFlotanteCl}>Firma del cliente (opcional)</span>
                    </label>
                    <p className={ayudaCl}>
                      {firma.trim()
                        ? `Se guardará como firmado por ${firma.trim()}, recogido presencialmente en el estudio.`
                        : 'Solo si está delante y firma. Si lo dejas vacío, la aceptación queda pendiente.'}
                    </p>
                  </div>
                )}
              </div>
            </Seccion>

            {faltan.length > 0 && (
              <p className="px-1 text-[12.5px] text-[var(--cl-gris)] md:text-[11.5px]">Falta {faltan.join(', ')} para crear la ficha.</p>
            )}
          </div>

          <div className="min-w-0 space-y-5 md:space-y-4">
            {notas}
            {bloqueEtiquetas}
          </div>
        </div>
      </div>

      <Dialog open={plan !== null} onOpenChange={o => { if (!o) setPlan(null); }}>
        <DialogContent className={dialogoCl}>
          <DialogTitle className="text-[15px] font-semibold md:text-[13px]">Asignar plan o bono</DialogTitle>
          <DialogDescription className="sr-only">Elige su plan y di si ya te lo ha pagado.</DialogDescription>
          {plan && (
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={etiquetaCampoCl}>Plan o bono</span>
                <span className="relative block">
                  <select className={cn(campoCl, 'appearance-none pr-8')} value={plan.planId} onChange={e => setPlan({ ...plan, planId: e.target.value })}>
                    <option value="">Sin plan</option>
                    {planes.filter(p => asignableEnPanel(p, studio)).map(p => <option key={p.id} value={p.id}>{p.nombre} · {formatEuro(p.precio)}</option>)}
                  </select>
                  <ChevronsUpDown size={14} aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--cl-gris)]" />
                </span>
              </label>
              {prorrateo && !prorrateo.mesCompleto && <p className={ayudaCl}>{prorrateo.frase}</p>}
              {plan.planId && (
                <fieldset className="space-y-2">
                  <legend className={etiquetaCampoCl}>¿Ya te lo ha pagado?</legend>
                  {([[false, 'Pendiente de cobro', 'El recibo queda pendiente en Cobros.'], [true, 'Ya cobrado', emiteFacturas(studio?.modoFacturacion) ? 'Cuenta como ingreso de hoy y se emite su factura.' : 'Cuenta como ingreso de hoy.']] as const).map(([valor, titulo, detalle]) => (
                    <label key={titulo} className={cn('flex min-h-11 cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2', plan.cobroPagado === valor ? 'border-[var(--cl-texto)] bg-[var(--cl-banda)]' : 'border-[var(--cl-borde)]')}>
                      <input type="radio" name="cobro-alta" checked={plan.cobroPagado === valor} onChange={() => setPlan({ ...plan, cobroPagado: valor })} className="mt-0.5 accent-[#303030]" />
                      <span className="text-[13.5px] md:text-[12px]">
                        <span className="block font-medium">{titulo}</span>
                        <span className="block text-[var(--cl-gris)]">{detalle}</span>
                      </span>
                    </label>
                  ))}
                  {plan.cobroPagado && (
                    <select className={campoCl} aria-label="Cómo te lo ha pagado" value={plan.cobroMetodo} onChange={e => setPlan({ ...plan, cobroMetodo: e.target.value as DatosNuevoCliente['cobroMetodo'] })}>
                      {METODOS.map(m => <option key={m.valor} value={m.valor}>{m.texto}</option>)}
                    </select>
                  )}
                </fieldset>
              )}
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={botonChip} onClick={() => setPlan(null)}>Cancelar</button>
            <button type="button" className={botonOscuro} onClick={() => { if (plan) onCambiar(plan.planId ? plan : { ...plan, cobroPagado: false }); setPlan(null); }}>Guardar</button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={notaEnEdicion !== null} onOpenChange={o => { if (!o) setNotaEnEdicion(null); }}>
        <DialogContent className={dialogoCl}>
          <DialogTitle className="text-[15px] font-semibold md:text-[13px]">Agregar nota</DialogTitle>
          <DialogDescription className="sr-only">Nota interna sobre este cliente.</DialogDescription>
          <div className="mt-4 rounded-[10px] border border-[var(--cl-campo)] focus-within:border-[var(--cl-foco)] focus-within:ring-1 focus-within:ring-[var(--cl-foco)]">
            <textarea autoFocus rows={3} value={notaEnEdicion ?? ''} onChange={e => setNotaEnEdicion(e.target.value.slice(0, 4000))} aria-label="Nota" className="block w-full resize-none bg-transparent px-3 pt-2 text-[16px] outline-none md:text-[12.5px]" />
            <p className="px-3 pb-2 text-right text-[11px] text-[var(--cl-gris)]">{(notaEnEdicion ?? '').length}/4000</p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={botonChip} onClick={() => setNotaEnEdicion(null)}>Cancelar</button>
            <button type="button" className={botonOscuro} onClick={() => { onNota((notaEnEdicion ?? '').trim()); setNotaEnEdicion(null); }}>Guardar</button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={verEtiquetas} onOpenChange={o => { if (!o) { setVerEtiquetas(false); setBusqueda(''); } }}>
        <DialogContent className={dialogoCl}>
          <DialogTitle className="text-[15px] font-semibold md:text-[13px]">Agregar etiquetas</DialogTitle>
          <DialogDescription className="sr-only">Busca una etiqueta o crea una nueva.</DialogDescription>
          <div className="relative mt-4">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--cl-gris)]" />
            <input className={cn(campoCl, 'pl-9 md:pl-9')} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar o agregar etiquetas" aria-label="Buscar o agregar etiquetas" />
            {busqueda && <button type="button" onClick={() => setBusqueda('')} aria-label="Borrar la búsqueda" className="zona-tactil absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--cl-gris)]"><X size={14} aria-hidden /></button>}
          </div>
          <p className="mt-2 text-[11.5px] text-[var(--cl-gris)]">{opciones.length} {opciones.length === 1 ? 'resultado' : 'resultados'}</p>
          <ul className="mt-1 max-h-56 space-y-0.5 overflow-y-auto">
            {opciones.map(e => (
              <li key={e}>
                <button type="button" onClick={() => alternar(e)} aria-pressed={etiquetas.includes(e)} className="flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-2 text-left text-[14px] hover:bg-[var(--cl-chip)] md:min-h-7 md:text-[12px]">
                  <span aria-hidden className={cn('flex size-[18px] items-center justify-center rounded-[5px] border md:size-[14px]', etiquetas.includes(e) ? 'border-[#303030] bg-[#303030] text-white' : 'border-[var(--cl-campo)]')}>
                    {etiquetas.includes(e) && <Check size={11} />}
                  </span>
                  {e}
                </button>
              </li>
            ))}
            {limpio && !hayExacta && (
              <li>
                <button type="button" onClick={() => { onEtiquetas([...etiquetas, limpio]); setBusqueda(''); }} className="flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-2 text-left text-[14px] hover:bg-[var(--cl-chip)] md:min-h-7 md:text-[12px]">
                  <CirclePlus size={15} aria-hidden /> Agregar «{limpio}»
                </button>
              </li>
            )}
          </ul>
          <div className="mt-3 flex justify-end">
            <button type="button" className={botonOscuro} onClick={() => { setVerEtiquetas(false); setBusqueda(''); }}>Listo</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
