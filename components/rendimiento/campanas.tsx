'use client';

// Rendimiento · Campañas y atribución. Una campaña es un enlace a la página de reservas con
// su etiqueta (`?ref=camp-…`) y un QR, y sus resultados son los del embudo y las altas
// filtrados por esa etiqueta. No envía nada a nadie (las campañas por correo son del módulo
// Marketing, congelado).
//
// Solo PROPIETARIO/MANAGER (`puedeGestionarPortalHome`), como la RLS de
// `campanas_enlace` y de `widget_eventos`: este gate es defensa en profundidad.
// Los ingresos, solo con `puedeVerFinanzas`: a MANAGER la base se los da a null y aquí no se
// pintan. El gasto lo apunta quien crea la campaña, y su coste por cliente sí lo ve.
import { useId, useState } from 'react';
import { Megaphone, Pencil, Search, Trash2 } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { puedeGestionarPortalHome, puedeVerFinanzas } from '@/lib/permisos-reglas';
import { dbActualizarCampanaEnlace, dbBorrarCampanaEnlace, dbCrearCampanaEnlace } from '@/lib/supabase-data';
import {
  CAMPANA_AUTOPILOT, CANALES, enlaceDeCampana, etiquetaDeCampana, nombreDeCanal, validarCampana,
  type CampanaEnlace, type DatosCampana, type EntradaCampana, type EstadoCampana,
} from '@/lib/crecimiento/campanas';
import { rutaPaginaReservas } from '@/lib/enlaces-estudio';
import { formatEuro } from '@/lib/utils';
import { btnSecondary, inputCls } from '@/components/configuracion/estilos';
import { BotonVivo } from '@/components/dashboard/vivo';
import { Campo } from '@/components/configuracion/formulario-estudio';
import { BotonCopiar, useOrigen } from '@/components/configuracion/tab-estudio-enlaces';
import { BotonQr } from '@/components/configuracion/dialogo-qr';
import { TabCrecimientoWeb } from '@/components/configuracion/tab-crecimiento-web';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MenuAcciones } from '@/components/ui/menu-acciones';
import type { MostrarToast } from '@/components/ui/toast';
import { CABECERA_TABLA, CELDA, FiltroLista, Insignia, NoSePudo, TARJETA, Tarjeta, TituloBloque, diaCorto, type TonoInsignia } from './piezas';
import { useCampanas, type CampanaConResultado } from './usar-campanas';

const VACIA: EntradaCampana = { nombre: '', canal: 'instagram', inicio: '', fin: '', gasto: '' };

const ESTADO: Record<EstadoCampana, { texto: string; tono: TonoInsignia }> = {
  activa: { texto: 'Activa', tono: 'exito' },
  programada: { texto: 'Programada', tono: 'info' },
  finalizada: { texto: 'Finalizada', tono: 'neutro' },
};

export function EstadoCampanaInsignia({ estado }: { estado: EstadoCampana }) {
  return <Insignia tono={ESTADO[estado].tono} punto>{ESTADO[estado].texto}</Insignia>;
}

export type Edicion = { tipo: 'nueva' } | { tipo: 'editar'; campana: CampanaEnlace } | null;
type Filtro = 'todas' | 'activas' | 'autopilot' | 'finalizadas';

const esDeAutopilot = (c: CampanaEnlace) => c.etiqueta === CAMPANA_AUTOPILOT.etiqueta;
const PASA: Record<Filtro, (x: CampanaConResultado) => boolean> = {
  todas: () => true,
  activas: x => x.estado === 'activa',
  autopilot: x => esDeAutopilot(x.campana),
  finalizadas: x => x.estado === 'finalizada',
};
const sinAcentos = (t: string) => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** `edicion` la lleva la pantalla: «Crear campaña» está en su cabecera. */
export function CampanasYAtribucion({ slug, showToast, edicion, onEdicion }: {
  slug: string; showToast: MostrarToast; edicion: Edicion; onEdicion: (e: Edicion) => void;
}) {
  const { studio } = useStudio();
  const rol = useRol();
  const puedeVer = puedeGestionarPortalHome(rol);
  const verDinero = puedeVerFinanzas(rol);
  const origen = useOrigen();
  const { campanas, incompletas, recargar } = useCampanas();
  const [borrando, setBorrando] = useState<CampanaEnlace | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [busca, setBusca] = useState('');

  if (!puedeVer || !studio) return null;
  const rutaReservas = rutaPaginaReservas(slug);
  const todas = campanas ?? [];
  const visibles = todas.filter(x => PASA[filtro](x) && sinAcentos(x.campana.nombre).includes(sinAcentos(busca.trim())));

  async function borrar(c: CampanaEnlace) {
    const r = await dbBorrarCampanaEnlace(c.id);
    if (!r.ok) { showToast(r.error, { variant: 'error' }); return; }
    showToast('Campaña borrada');
    recargar();
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="campanas-titulo" className="flex flex-col gap-4">
        <TituloBloque id="campanas-titulo" sub="Un enlace y un QR para cada acción —un post, un flyer, una colaboración— y cuántos clientes te trae. Tentare no envía nada: tú lo compartes donde quieras.">Campañas</TituloBloque>

        {edicion && (
          <FormularioCampana
            key={edicion.tipo === 'editar' ? edicion.campana.id : 'nueva'}
            edicion={edicion}
            ocupadas={new Set(todas.map(x => x.campana.etiqueta))}
            enlaceDe={etiqueta => enlaceDeCampana(origen, rutaReservas, etiqueta)}
            onCancelar={() => onEdicion(null)}
            onGuardar={async (datos, etiqueta) => {
              const r = edicion.tipo === 'nueva'
                ? await dbCrearCampanaEnlace(studio.id, etiqueta, datos)
                : await dbActualizarCampanaEnlace(edicion.campana.id, datos);
              if (!r.ok) return r.error;
              showToast(edicion.tipo === 'nueva' ? 'Campaña creada: copia su enlace o descarga su QR' : 'Campaña guardada');
              onEdicion(null);
              recargar();
              return null;
            }}
          />
        )}

        {campanas === undefined ? <div role="status" aria-label="Cargando campañas" className={`${TARJETA} h-28 animate-pulse bg-muted`} />
          : campanas === null ? <Tarjeta sinRelleno><NoSePudo texto="No hemos podido leer tus campañas. Vuelve a intentarlo en un momento." onReintentar={recargar} /></Tarjeta>
            : campanas.length === 0 ? (edicion === null && (
              <Tarjeta>
                <div className="flex flex-col items-start gap-3 py-2">
                  <span className="inline-flex size-10 items-center justify-center rounded-full bg-muted text-foreground" aria-hidden><Megaphone size={18} /></span>
                  <div className="max-w-[56ch]">
                    <p className="text-[14px] font-semibold text-foreground">Mide qué acción te llena las clases</p>
                    <p className="mt-1 text-[13px] text-muted-foreground text-pretty">
                      Crea una campaña para cada cosa que hagas: un post de Instagram, un flyer en el gimnasio de al lado, un evento o una colaboración. Cada una tiene su enlace y su QR, y aquí verás sus visitas, sus reservas y los clientes nuevos que trae.
                    </p>
                  </div>
                  <BotonVivo label="Crear mi primera campaña" onClick={() => onEdicion({ tipo: 'nueva' })} />
                </div>
              </Tarjeta>
            )) : (
              <div className={`${TARJETA} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-border [&>[role=group]]:border-b-0">
                  <FiltroLista etiqueta="Qué campañas ver" valor={filtro} onCambio={setFiltro} opciones={[
                    { id: 'todas', label: 'Todas', n: todas.length },
                    { id: 'activas', label: 'Activas', n: todas.filter(PASA.activas).length },
                    { id: 'autopilot', label: 'De Autopilot', n: todas.filter(PASA.autopilot).length },
                    { id: 'finalizadas', label: 'Finalizadas', n: todas.filter(PASA.finalizadas).length },
                  ]} />
                  <label className="relative m-2 min-w-40 flex-1 sm:max-w-60">
                    <span className="sr-only">Buscar una campaña</span>
                    <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar" className={`${inputCls} pl-8`} />
                  </label>
                </div>
                {visibles.length === 0 ? <p className="px-5 py-6 text-[13px] text-muted-foreground">Ninguna campaña con ese filtro.</p> : (
                  // `relative`: sin él, el «sr-only» de la cabecera se mide contra la página y la ensancha en el móvil.
                  <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[860px] text-[13px]">
                      <thead>
                        <tr className={`${CABECERA_TABLA} border-t-0`}>
                          <th scope="col" className={CELDA}>Campaña</th><th scope="col" className={CELDA}>Estado</th><th scope="col" className={CELDA}>Canal</th>
                          <th scope="col" className={`${CELDA} text-right`}>Visitas</th><th scope="col" className={`${CELDA} text-right`}>Reservas</th><th scope="col" className={`${CELDA} text-right`}>Clientes nuevos</th>
                          {verDinero && <th scope="col" className={`${CELDA} text-right`}>Ingresos 30 días</th>}
                          <th scope="col" className={`${CELDA} text-right`}>Coste por cliente</th>
                          <th scope="col" className={CELDA}><span className="sr-only">Acciones</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {visibles.map(x => (
                          <FilaCampana
                            key={x.campana.id}
                            fila={x}
                            verDinero={verDinero}
                            enlace={enlaceDeCampana(origen, rutaReservas, x.campana.etiqueta)}
                            slug={slug}
                            estudio={studio.nombre}
                            showToast={showToast}
                            onEditar={() => onEdicion({ tipo: 'editar', campana: x.campana })}
                            onBorrar={() => setBorrando(x.campana)}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground text-pretty">
                  {incompletas && <span role="status">No hemos podido leer todos los resultados; donde falta un dato verás «—». </span>}
                  Cuenta desde que creas la campaña. Los clientes nuevos son los que se dieron de alta llegando por su enlace o su QR, con sus reservas{verDinero ? ' y lo que pagaron (neto de devoluciones)' : ''} en sus primeros 30 días. El coste sale del gasto que apuntas al crearla.
                </p>
              </div>
            )}
      </section>

      <section aria-labelledby="atribucion-titulo" className="flex flex-col gap-4">
        <TituloBloque id="atribucion-titulo" sub="De dónde vienen las visitas, las reservas y los clientes nuevos de tu página y tus widgets.">Atribución</TituloBloque>
        <TabCrecimientoWeb showToast={showToast} />
      </section>

      <ConfirmDialog
        open={borrando !== null}
        onOpenChange={v => { if (!v) setBorrando(null); }}
        titulo={`¿Borrar «${borrando?.nombre ?? ''}»?`}
        descripcion="Su enlace y su QR seguirán llevando a tu página de reservas, pero aquí dejarás de ver sus resultados."
        textoConfirmar="Borrar campaña"
        destructivo
        onConfirm={() => { if (borrando) void borrar(borrando); setBorrando(null); }}
      />
    </div>
  );
}

function FilaCampana({ fila: { campana: c, estado, resultado: r }, verDinero, enlace, slug, estudio, showToast, onEditar, onBorrar }: {
  fila: CampanaConResultado; verDinero: boolean; enlace: string; slug: string; estudio: string;
  showToast: MostrarToast; onEditar: () => void; onBorrar: () => void;
}) {
  const cifra = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toLocaleString('es-ES'));
  const fechas = [c.inicio && `desde el ${diaCorto(c.inicio)}`, c.fin && `hasta el ${diaCorto(c.fin)}`].filter(Boolean).join(' ');
  const num = `${CELDA} text-right tabular-nums text-foreground`;
  return (
    <tr>
      <th scope="row" className={`${CELDA} max-w-[18rem] text-left font-normal max-sm:min-w-44`}>
        <span className="block font-semibold text-foreground [overflow-wrap:anywhere]">{c.nombre}</span>
        <span className="block text-[12px] text-muted-foreground">{esDeAutopilot(c) ? 'Autopilot' : 'Creada por ti'}{fechas && ` · ${fechas}`}</span>
      </th>
      <td className={CELDA}><EstadoCampanaInsignia estado={estado} /></td>
      <td className={`${CELDA} text-muted-foreground`}>{nombreDeCanal(c.canal)}</td>
      <td className={num}>{cifra(r?.visitas)}</td>
      <td className={num}>{cifra(r?.reservas)}</td>
      <td className={num}>
        {cifra(r?.altas)}
        {r?.altasQueReservaron != null && r.altasQueReservaron > 0 && <span className="block text-[12px] text-muted-foreground">{r.altasQueReservaron} {r.altasQueReservaron === 1 ? 'reservó' : 'reservaron'}</span>}
      </td>
      {verDinero && <td className={num}>{r?.ingresos30Dias == null ? '—' : formatEuro(r.ingresos30Dias)}</td>}
      <td className={num}>
        {r?.costePorAlta != null ? formatEuro(r.costePorAlta) : '—'}
        {c.gasto !== null && <span className="block text-[12px] text-muted-foreground">Gasto: {formatEuro(c.gasto)}</span>}
      </td>
      <td className={CELDA}>
        <span className="flex items-center justify-end gap-2 whitespace-nowrap">
          <BotonCopiar texto={enlace} que={`El enlace de «${c.nombre}»`} showToast={showToast} compacto />
          <BotonQr destino="reservas" url={enlace} slug={slug} estudio={estudio} nombreEnlace={c.nombre} />
          <MenuAcciones etiqueta={`Más acciones de «${c.nombre}»`} acciones={[
            { texto: 'Editar', icono: Pencil, onClick: onEditar },
            { texto: 'Borrar', icono: Trash2, onClick: onBorrar, peligro: true, separar: true, nota: 'Su enlace seguirá funcionando' },
          ]} />
        </span>
      </td>
    </tr>
  );
}

function FormularioCampana({ edicion, ocupadas, enlaceDe, onCancelar, onGuardar }: {
  edicion: Exclude<Edicion, null>;
  ocupadas: ReadonlySet<string>;
  enlaceDe: (etiqueta: string) => string;
  onCancelar: () => void;
  /** Devuelve el error a enseñar, o `null` si se guardó. */
  onGuardar: (datos: DatosCampana, etiqueta: string) => Promise<string | null>;
}) {
  const tituloId = useId();
  const [e, setE] = useState<EntradaCampana>(() => edicion.tipo === 'editar'
    ? {
      nombre: edicion.campana.nombre, canal: edicion.campana.canal, inicio: edicion.campana.inicio ?? '',
      fin: edicion.campana.fin ?? '', gasto: edicion.campana.gasto === null ? '' : String(edicion.campana.gasto).replace('.', ','),
    }
    : VACIA);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (c: Partial<EntradaCampana>) => { setE(x => ({ ...x, ...c })); setError(null); };
  // La etiqueta sale del nombre al crear y ya no cambia (puede estar impresa).
  const etiqueta = edicion.tipo === 'editar' ? edicion.campana.etiqueta : etiquetaDeCampana(e.nombre, ocupadas);

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    const v = validarCampana(e);
    if (!v.ok) { setError(v.error); return; }
    setGuardando(true);
    const fallo = await onGuardar(v.datos, etiqueta);
    setGuardando(false);
    if (fallo) setError(fallo);
  }

  return (
    <form onSubmit={enviar} aria-labelledby={tituloId} className={`${TARJETA} space-y-4 p-5`} noValidate>
      <h3 id={tituloId} className="text-[14px] font-semibold text-foreground">{edicion.tipo === 'nueva' ? 'Nueva campaña' : 'Editar campaña'}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo label="Nombre" ayuda="Para ti y para el enlace: «Flyer gimnasio enero», «Post Reformer»… Nunca el nombre, el correo ni el teléfono de una persona.">
          {id => <input id={id} className={inputCls} value={e.nombre} maxLength={80} autoFocus onChange={x => cambiar({ nombre: x.target.value })} />}
        </Campo>
        <Campo label="Canal">
          {id => (
            <select id={id} className={inputCls} value={e.canal} onChange={x => cambiar({ canal: x.target.value })}>
              {CANALES.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          )}
        </Campo>
        <Campo label="Desde (opcional)">
          {id => <input id={id} type="date" className={inputCls} value={e.inicio} onChange={x => cambiar({ inicio: x.target.value })} />}
        </Campo>
        <Campo label="Hasta (opcional)">
          {id => <input id={id} type="date" className={inputCls} value={e.fin} min={e.inicio || undefined} onChange={x => cambiar({ fin: x.target.value })} />}
        </Campo>
        <Campo label="Gasto (opcional)" ayuda="Lo que te ha costado: el anuncio, la impresión… Con él verás el coste por cliente nuevo.">
          {id => <input id={id} inputMode="decimal" className={inputCls} placeholder="0,00 €" value={e.gasto} onChange={x => cambiar({ gasto: x.target.value })} />}
        </Campo>
      </div>
      <div className="rounded-lg bg-muted/40 px-3 py-2 text-[12px]">
        <p className="text-muted-foreground">{edicion.tipo === 'nueva' ? 'Su enlace será' : 'Su enlace (no cambia, aunque cambies el nombre)'}</p>
        <p className="break-all font-medium text-foreground">{enlaceDe(etiqueta)}</p>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <BotonVivo type="submit" disabled={guardando} label={edicion.tipo === 'nueva' ? 'Crear campaña' : 'Guardar'} />
        <button type="button" className={btnSecondary} onClick={onCancelar} disabled={guardando}>Cancelar</button>
      </div>
    </form>
  );
}
