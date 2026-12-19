'use client';

// Crecimiento F2 — Campañas como enlaces y QR medidos. Vive en «Mi web →
// Widgets», junto a «Cómo le va a tu página»: una campaña es un enlace a la
// página de reservas con su etiqueta (`?ref=camp-…`) y un QR, y sus resultados
// son los mismos números de esa pantalla filtrados por la etiqueta. No envía
// nada a nadie (las campañas por correo son del módulo Marketing, congelado).
//
// Solo PROPIETARIO/MANAGER (`puedeGestionarPortalHome`), como la RLS de
// `campanas_enlace` y de `widget_eventos`: este gate es defensa en profundidad.
// El dinero (compraron, ingresos) solo con `puedeVerFinanzas`; a MANAGER la
// base se lo da a null y aquí no se pinta.
import { useEffect, useId, useMemo, useState } from 'react';
import { Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { puedeGestionarPortalHome, puedeVerFinanzas } from '@/lib/permisos-reglas';
import {
  dbActualizarCampanaEnlace, dbBorrarCampanaEnlace, dbCampanasEnlace, dbClientasNuevasPorOrigen,
  dbCrearCampanaEnlace, dbEmbudoWidgetPorOrigen,
} from '@/lib/supabase-data';
import {
  CANALES, desdeDeCampanas, enlaceDeCampana, estadoDeCampana, etiquetaDeCampana, nombreDeCanal,
  ordenarCampanas, resultadosDeCampanas, validarCampana,
  type CampanaEnlace, type DatosCampana, type EntradaCampana, type EstadoCampana, type FilaClientasNuevas, type ResultadoCampana,
} from '@/lib/crecimiento/campanas';
import type { FilaEmbudoOrigen } from '@/lib/widgets/embudo';
import { rutaPaginaReservas } from '@/lib/enlaces-estudio';
import { cn, formatEuro, hoyEnEstudio } from '@/lib/utils';
import { btnPrimary, btnSecondary, cardCls, inputCls } from '@/components/configuracion/estilos';
import { Campo } from '@/components/configuracion/formulario-estudio';
import { BotonCopiar, useOrigen } from '@/components/configuracion/tab-estudio-enlaces';
import { BotonQr } from '@/components/configuracion/dialogo-qr';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { MostrarToast } from '@/components/ui/toast';

const VACIA: EntradaCampana = { nombre: '', canal: 'instagram', inicio: '', fin: '', gasto: '' };

const ESTADO: Record<EstadoCampana, { texto: string; cls: string }> = {
  activa: { texto: 'Activa', cls: 'bg-success/15 text-success' },
  programada: { texto: 'Programada', cls: 'bg-muted text-foreground' },
  finalizada: { texto: 'Finalizada', cls: 'bg-muted text-muted-foreground' },
};

type Edicion = { tipo: 'nueva' } | { tipo: 'editar'; campana: CampanaEnlace } | null;

// `MostrarToast`: la pantalla de Configuración pasa el toast de verdad, que pinta los errores en rojo.
export function TabCampanas({ slug, showToast }: { slug: string; showToast: MostrarToast }) {
  const { studio } = useStudio();
  const rol = useRol();
  const puedeVer = puedeGestionarPortalHome(rol);
  const verDinero = puedeVerFinanzas(rol);
  const origen = useOrigen();
  // `undefined` = cargando; `null` = no se pudo leer.
  const [campanas, setCampanas] = useState<CampanaEnlace[] | null | undefined>(undefined);
  const [embudo, setEmbudo] = useState<FilaEmbudoOrigen[] | null>([]);
  const [nuevas, setNuevas] = useState<FilaClientasNuevas[] | null>([]);
  const [recarga, setRecarga] = useState(0);
  const [edicion, setEdicion] = useState<Edicion>(null);
  const [borrando, setBorrando] = useState<CampanaEnlace | null>(null);

  useEffect(() => {
    if (!puedeVer) return;
    let vigente = true;
    dbCampanasEnlace().then(async cs => {
      if (!vigente) return;
      setCampanas(cs);
      const desde = cs ? desdeDeCampanas(cs) : null;
      if (!desde) return;
      const [e, n] = await Promise.all([dbEmbudoWidgetPorOrigen(desde), dbClientasNuevasPorOrigen(desde)]);
      if (!vigente) return;
      setEmbudo(e);
      setNuevas(n);
    });
    return () => { vigente = false; };
  }, [puedeVer, recarga]);

  const hoy = hoyEnEstudio();
  const ordenadas = useMemo(() => (campanas ? ordenarCampanas(campanas, hoy) : []), [campanas, hoy]);
  const resultados = useMemo(() => resultadosDeCampanas(ordenadas, embudo, nuevas), [ordenadas, embudo, nuevas]);

  if (!puedeVer || !studio) return null;
  const rutaReservas = rutaPaginaReservas(slug);

  async function borrar(c: CampanaEnlace) {
    const r = await dbBorrarCampanaEnlace(c.id);
    if (!r.ok) { showToast(r.error, { variant: 'error' }); return; }
    showToast('Campaña borrada');
    setRecarga(x => x + 1);
  }

  return (
    <section aria-labelledby="campanas-titulo" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[60ch]">
          <h4 id="campanas-titulo" className="text-[15px] font-semibold text-foreground">Campañas</h4>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground text-pretty">
            Un enlace y un QR para cada acción —un post, un flyer, una colaboración— y cuántas clientas te trae. Tentare no envía nada a nadie: tú lo compartes donde quieras.
          </p>
        </div>
        {edicion === null && campanas && campanas.length > 0 && (
          <button type="button" className={btnPrimary} onClick={() => setEdicion({ tipo: 'nueva' })}>
            <Plus size={15} aria-hidden />Crear campaña
          </button>
        )}
      </div>

      {edicion && (
        <FormularioCampana
          key={edicion.tipo === 'editar' ? edicion.campana.id : 'nueva'}
          edicion={edicion}
          ocupadas={new Set((campanas ?? []).map(c => c.etiqueta))}
          enlaceDe={etiqueta => enlaceDeCampana(origen, rutaReservas, etiqueta)}
          onCancelar={() => setEdicion(null)}
          onGuardar={async (datos, etiqueta) => {
            const r = edicion.tipo === 'nueva'
              ? await dbCrearCampanaEnlace(studio.id, etiqueta, datos)
              : await dbActualizarCampanaEnlace(edicion.campana.id, datos);
            if (!r.ok) return r.error;
            showToast(edicion.tipo === 'nueva' ? 'Campaña creada: copia su enlace o descarga su QR' : 'Campaña guardada');
            setEdicion(null);
            setRecarga(x => x + 1);
            return null;
          }}
        />
      )}

      {campanas === undefined ? (
        <div className={`${cardCls} h-28 animate-pulse`} aria-busy="true" aria-label="Cargando campañas" />
      ) : campanas === null ? (
        <div className={`${cardCls} p-5`}>
          <p className="text-[12.5px] text-muted-foreground">No hemos podido leer tus campañas. Vuelve a intentarlo en un momento.</p>
        </div>
      ) : campanas.length === 0 ? (
        edicion === null && (
          <div className={`${cardCls} flex flex-col items-start gap-3 p-6`}>
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-muted text-foreground" aria-hidden><Megaphone size={18} /></span>
            <div className="max-w-[56ch]">
              <p className="text-[14px] font-semibold text-foreground">Mide qué acción te llena las clases</p>
              <p className="mt-1 text-[12.5px] text-muted-foreground text-pretty">
                Crea una campaña para cada cosa que hagas: un post de Instagram, un flyer en el gimnasio de al lado, un evento o una colaboración. Cada una tiene su enlace y su QR, y aquí verás sus visitas, sus reservas y las clientas nuevas que trae.
              </p>
            </div>
            <button type="button" className={btnPrimary} onClick={() => setEdicion({ tipo: 'nueva' })}>
              <Plus size={15} aria-hidden />Crear campaña
            </button>
          </div>
        )
      ) : (
        <>
          {(embudo === null || nuevas === null) && (
            <p role="status" className="text-[12px] text-muted-foreground">No hemos podido leer todos los resultados; donde falta un dato verás «—».</p>
          )}
          <ul className="space-y-3">
            {ordenadas.map(c => (
              <FilaCampana
                key={c.id}
                campana={c}
                estado={estadoDeCampana(c, hoy)}
                resultado={resultados.get(c.etiqueta)}
                verDinero={verDinero}
                enlace={enlaceDeCampana(origen, rutaReservas, c.etiqueta)}
                slug={slug}
                estudio={studio.nombre}
                showToast={showToast}
                onEditar={() => setEdicion({ tipo: 'editar', campana: c })}
                onBorrar={() => setBorrando(c)}
              />
            ))}
          </ul>
          <p className="text-[11.5px] text-muted-foreground text-pretty">
            Cuenta desde que creas la campaña. Las clientas nuevas son las que se dieron de alta llegando por su enlace o su QR, con sus reservas{verDinero ? ' y lo que pagaron (neto de devoluciones)' : ''} en sus primeros 30 días.
          </p>
        </>
      )}

      <ConfirmDialog
        open={borrando !== null}
        onOpenChange={v => { if (!v) setBorrando(null); }}
        titulo={`¿Borrar «${borrando?.nombre ?? ''}»?`}
        descripcion="Su enlace y su QR seguirán llevando a tu página de reservas, pero aquí dejarás de ver sus resultados."
        textoConfirmar="Borrar campaña"
        destructivo
        onConfirm={() => { if (borrando) void borrar(borrando); setBorrando(null); }}
      />
    </section>
  );
}

function FilaCampana({ campana: c, estado, resultado: r, verDinero, enlace, slug, estudio, showToast, onEditar, onBorrar }: {
  campana: CampanaEnlace;
  estado: EstadoCampana;
  resultado: ResultadoCampana | undefined;
  verDinero: boolean;
  enlace: string;
  slug: string;
  estudio: string;
  showToast: MostrarToast;
  onEditar: () => void;
  onBorrar: () => void;
}) {
  const cifra = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toLocaleString('es-ES'));
  const dinero = verDinero && r?.ingresos30Dias !== null && r?.ingresos30Dias !== undefined;
  const fechas = [c.inicio && `desde el ${fechaCorta(c.inicio)}`, c.fin && `hasta el ${fechaCorta(c.fin)}`].filter(Boolean).join(' ');
  return (
    <li className={`${cardCls} p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]">{c.nombre}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
            <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', ESTADO[estado].cls)}>{ESTADO[estado].texto}</span>
            <span>{nombreDeCanal(c.canal)}</span>
            {fechas && <span>· {fechas}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BotonCopiar texto={enlace} que={`El enlace de «${c.nombre}»`} showToast={showToast} compacto />
          <BotonQr destino="reservas" url={enlace} slug={slug} estudio={estudio} nombreEnlace={c.nombre} />
          <button type="button" className={btnSecondary} onClick={onEditar} aria-label={`Editar «${c.nombre}»`}><Pencil size={14} aria-hidden /></button>
          <button type="button" className={btnSecondary} onClick={onBorrar} aria-label={`Borrar «${c.nombre}»`}><Trash2 size={14} aria-hidden /></button>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Dato termino="Visitas" valor={cifra(r?.visitas)} />
        <Dato termino="Reservas" valor={cifra(r?.reservas)} />
        <Dato termino="Clientas nuevas" valor={cifra(r?.altas)} />
        {dinero
          ? <Dato termino="Ingresos 30 días" valor={formatEuro(r?.ingresos30Dias ?? 0)} />
          : <Dato termino="Nuevas que reservaron" valor={cifra(r?.altasQueReservaron)} />}
        {c.gasto !== null && (
          <Dato termino="Coste por clienta nueva" valor={r?.costePorAlta != null ? formatEuro(r.costePorAlta) : '—'} nota={`Gasto: ${formatEuro(c.gasto)}`} />
        )}
      </dl>
      <p className="mt-3 select-all break-all text-[11.5px] text-muted-foreground">{enlace}</p>
    </li>
  );
}

function Dato({ termino, valor, nota }: { termino: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-lg bg-muted/40 px-3 py-2">
      <dt className="text-[11px] text-muted-foreground">{termino}</dt>
      <dd className="text-[15px] font-semibold tabular-nums text-foreground">{valor}</dd>
      {nota && <dd className="text-[11px] text-muted-foreground">{nota}</dd>}
    </div>
  );
}

function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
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
    <form onSubmit={enviar} aria-labelledby={tituloId} className={`${cardCls} space-y-4 p-5`} noValidate>
      <h5 id={tituloId} className="text-[13px] font-semibold text-foreground">{edicion.tipo === 'nueva' ? 'Nueva campaña' : 'Editar campaña'}</h5>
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
        <Campo label="Gasto (opcional)" ayuda="Lo que te ha costado: el anuncio, la impresión… Con él verás el coste por clienta nueva.">
          {id => <input id={id} inputMode="decimal" className={inputCls} placeholder="0,00 €" value={e.gasto} onChange={x => cambiar({ gasto: x.target.value })} />}
        </Campo>
      </div>
      <div className="rounded-lg bg-muted/40 px-3 py-2 text-[12px]">
        <p className="text-muted-foreground">{edicion.tipo === 'nueva' ? 'Su enlace será' : 'Su enlace (no cambia, aunque cambies el nombre)'}</p>
        <p className="break-all font-medium text-foreground">{enlaceDe(etiqueta)}</p>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btnPrimary} disabled={guardando}>{edicion.tipo === 'nueva' ? 'Crear campaña' : 'Guardar'}</button>
        <button type="button" className={btnSecondary} onClick={onCancelar} disabled={guardando}>Cancelar</button>
      </div>
    </form>
  );
}
