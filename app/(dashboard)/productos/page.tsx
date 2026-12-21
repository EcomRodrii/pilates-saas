'use client';

import { AyudaDelPaso } from '@/components/guia/ayuda-del-paso';
import { authHeader } from '@/lib/api-client';
import { Suspense, useState, useId, useEffect, useRef, useMemo } from 'react';
import { Toast, type ToastVariante } from '@/components/ui/toast';
import { Interruptor as InterruptorUI } from '@/components/ui/interruptor';
import { useTutorial } from '@/lib/tutorial-context';
import { EJEMPLOS, type Ejemplo } from '@/lib/ayuda/ejemplos';
import { avisoCoberturaFallida } from '@/lib/planes/cobertura-fallida';
import { useStudio } from '@/lib/studio-context';
import { esRutaCongelada } from '@/lib/frozen-features';
import { useRol, puedeMoverDinero, puedeVerFinanzas } from '@/lib/permisos';
import { Plus, Pencil, Trash2, Tag, Users, Repeat, Zap, ShoppingBag, X, Search, Package, Check, Boxes, AlertTriangle, Image as ImageIcon } from 'lucide-react';
import type { PlanTarifa, ProductoPOS, TipoPlan } from '@/lib/types';
import { cn, uid, formatFechaLarga, hoyEnEstudio } from '@/lib/utils';
import { nombrePeriodo } from '@/lib/bono-logic';
import { estadoStock } from '@/lib/pos/ticket';
import { HojaStock } from '@/components/pos/hoja-stock';
import { subirFotoProducto, eliminarFotoProducto } from '@/lib/portal-storage';
import { FOTO_PRODUCTO_TIPOS as FOTO_TIPOS, FOTO_PRODUCTO_MAX_BYTES as FOTO_MAX_BYTES } from '@/lib/portal-storage';
import { PageHeader } from '@/components/ui/page-header';
import { PanelRegalo } from '@/components/regalo/panel-regalo';
import { MembresiasContratadas } from '@/components/membresias/contratadas';
import { VistaDeLaUrl, useUrlSigueALaVista } from '@/components/layout/vista-de-la-url';
import { EmptyState } from '@/components/ui/empty-state';
import { DashboardSheet } from '@/components/ui/dashboard-sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  planVacio, planAFormulario, formularioAPlan, erroresPlan, precioANumero,
  resumenCondicionesPlan, totalReparto, NOMBRE_TIPO_PLAN, EXPLICACION_TIPO_PLAN, PERIODICIDADES_CUOTA, tipoSugeridoPorNombre, tarifaDuplicada, precioSospechoso, agruparTiposClase,
  type FormularioPlan, type CampoPlan,
} from '@/lib/planes/formulario';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { clientasPorPlan } from '@/lib/planes/cifras-paquetes';
import { BOTON_VIVO, BotonVivo, PantallaVacia } from '@/components/dashboard/vivo';
import {
  CifrasPaquetes, EleccionTipoNueva, ListaPlanesNueva, SelectorTipo, SelectorVista, TarjetaAnadir, TarjetaPlanNueva, VacioPaquetes, useVistaPaquetes,
} from '@/components/productos/paquetes-nuevo';

type Tab = 'planes' | 'contratadas' | 'pos' | 'regalo';

// Paquetes (antes "Membresías", y antes de eso "Productos"): los 3 tipos de
// plan ya existentes (MENSUAL/BONO/PUNTUAL) se navegan como 3 pestañas por
// nombre de negocio en vez de una rejilla única sin filtrar — mismo dato,
// mejor organizado.
// "Clases sueltas" = PUNTUAL (antes «Bajo demanda», que sonaba a vídeo bajo demanda): se paga sesión a sesión, sin compromiso fijo, que
// es justo lo que ya significa ese tipo aquí.
//
// ⚠️ La pestaña de BONO se llamaba "Paquetes", que es ahora el nombre de la
// SECCIÓN entera: dejarlo daba un "Paquetes › Paquetes" donde no se sabía si
// el de dentro era el mismo de fuera o un subconjunto. Pasa a "Bonos", que es
// como se llama ese tipo en el resto del producto (`NOMBRE_TIPO_PLAN.BONO` es
// «Bono de sesiones», y la lógica entera habla de bonos: `bono-logic.ts`,
// «bono agotado», «Bonos activos» en la ficha de clienta).
type TipoPlanTab = 'MENSUAL' | 'BONO' | 'PUNTUAL';
const TIPO_TABS: { v: TipoPlanTab; label: string; singular: string; icon: React.ElementType }[] = [
  { v: 'MENSUAL', label: 'Cuotas', singular: 'cuota', icon: Repeat },
  { v: 'BONO', label: 'Bonos', singular: 'bono', icon: Zap },
  { v: 'PUNTUAL', label: 'Clases sueltas', singular: 'clase suelta', icon: Tag },
];

const ETIQUETA_TIPO_TAB = Object.fromEntries(TIPO_TABS.map(t => [t.v, t.label])) as Record<TipoPlanTab, string>;

const TIPO_LABEL: Record<string, string> = { MENSUAL: 'Mensual', BONO: 'Bono sesiones', PUNTUAL: 'Puntual' };
const TIPO_COLOR: Record<string, { bg: string; text: string }> = {
  MENSUAL: { bg: 'color-mix(in srgb, var(--brand) 10%, var(--card))', text: 'var(--brand-secondary)' },
  BONO: { bg: 'color-mix(in srgb, var(--warning) 12%, var(--card))', text: 'var(--warning)' },
  PUNTUAL: { bg: 'color-mix(in srgb, var(--success) 12%, var(--card))', text: 'var(--success)' },
};
const CAT_LABEL: Record<string, string> = { SESION: 'Sesión', PACK: 'Pack', PRODUCTO: 'Producto', OTRO: 'Otro' };
const CAT_COLOR: Record<string, { bg: string; text: string }> = {
  SESION: { bg: 'color-mix(in srgb, var(--brand) 10%, var(--card))', text: 'var(--brand-secondary)' },
  PACK: { bg: 'color-mix(in srgb, var(--warning) 12%, var(--card))', text: 'var(--warning)' },
  PRODUCTO: { bg: 'color-mix(in srgb, var(--success) 12%, var(--card))', text: 'var(--success)' },
  OTRO: { bg: 'var(--muted)', text: 'var(--muted-foreground)' },
};
function fmt(n: number) { return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

// ── Formulario de tarifa ──────────────────────────────────────────────────────

// El formulario y su derivación viven en lib/planes/formulario.ts. Había una
// segunda pantalla de tarifas (Configuración → Planes y tarifas) con su propia
// copia; se separaron, y esa separación costó dos bugs de dinero: un bono
// vendido aquí no generaba recibo y no caducaba nunca. Desde el 13-sep esta es
// la ÚNICA pantalla de tarifas. Los campos se pintan donde toque; lo que se
// GUARDA se decide en un solo sitio y está cubierto por tests.
//
// Rediseño (2026-09-05). Lo que había era una columna estrecha con los diez
// campos de la tabla puestos en fila, todos a la vez, tuvieran sentido o no
// para el tipo elegido: crear una cuota mensual pedía «número de sesiones» y
// «caduca a los (días)», que en un mensual no significan nada. Ahora:
//
//  · El TIPO se elige primero, en tarjetas que explican qué es cada uno, y el
//    resto del formulario se adapta — no se enseña ningún campo que no aplique.
//  · Los campos van agrupados por lo que decide la propietaria (qué es · qué
//    cuesta · qué condiciones · para qué clases), no por el orden de la tabla.
//  · Un RESUMEN en vivo enseña cómo va a quedar mientras se escribe, con las
//    condiciones ya redactadas (`resumenCondicionesPlan`) para que nadie tenga
//    que repetirlas a mano en la descripción.
//  · Los errores salen pegados a su campo, no como una frase suelta encima de
//    los botones que obligaba a adivinar de cuál hablaba.

const ICONO_TIPO: Record<TipoPlan, React.ElementType> = { MENSUAL: Repeat, BONO: Zap, PUNTUAL: Tag };

/** Un bloque del formulario, con su título. */
function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{titulo}</h3>
      {children}
    </section>
  );
}

/**
 * Etiqueta + control + ayuda + error, con el cableado de accesibilidad hecho.
 *
 * El error va en `aria-describedby` junto a la ayuda y enciende `aria-invalid`:
 * antes el único aviso era un párrafo suelto encima de los botones, que un
 * lector de pantalla nunca relacionaba con ninguna caja.
 */
function Campo({ id, etiqueta, ayuda, error, obligatorio, children }: {
  id: string; etiqueta: string; ayuda?: string; error?: string; obligatorio?: boolean;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => React.ReactNode;
}) {
  const idAyuda = ayuda ? `${id}-ayuda` : null;
  const idError = error ? `${id}-error` : null;
  const describedBy = [idError, idAyuda].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1.5">
        {etiqueta}
        {obligatorio && <span className="text-muted-foreground font-normal"> *</span>}
      </label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': describedBy })}
      {error && (
        <p id={idError!} role="alert" className="text-[12px] mt-1.5 font-medium" style={{ color: 'var(--destructive)' }}>
          {error}
        </p>
      )}
      {ayuda && <p id={idAyuda!} className="text-[12px] text-muted-foreground mt-1.5">{ayuda}</p>}
    </div>
  );
}

const CAJA = 'w-full border rounded-xl px-3 py-2.5 text-sm text-foreground bg-card outline-none transition-colors focus:border-brand focus:ring-2 focus:ring-[color-mix(in_srgb,var(--brand)_25%,transparent)]';
function cajaCls(error?: string) {
  return cn(CAJA, error ? 'border-[var(--destructive)]' : 'border-border');
}

/**
 * Interruptor de verdad: un <button role="switch">, alcanzable con tabulador.
 *
 * ⚠️ Se etiqueta con `aria-labelledby`, NUNCA con un <label htmlFor>: un
 * <label> solo puede etiquetar controles nativos, así que apuntando a un
 * <button> no lo anuncia ningún lector de pantalla y además el clic en el
 * texto no lo acciona. El texto va en un <span> con id y se le cuelga aquí,
 * y quien lo pinte le pone su propio onClick si quiere que el texto accione.
 */
function Interruptor({ activo, onChange, labelledBy, describedBy }: {
  activo: boolean; onChange: (v: boolean) => void; labelledBy: string; describedBy?: string;
}) {
  return <InterruptorUI on={activo} onChange={onChange} labelledBy={labelledBy} describedBy={describedBy} />;
}

/**
 * «mes» / «trimestre» / «semestre» / «año» para ESTE formulario.
 *
 * El formulario guarda los meses como texto (sale de una lista de botones), y
 * el resto del repo trabaja con el plan ya guardado. Un solo sitio donde se
 * hace la conversión, para que el precio, el resumen y la etiqueta no puedan
 * decir tres cosas distintas.
 */
function periodoDe(f: FormularioPlan): string {
  return nombrePeriodo({ periodicidadMeses: parseInt(f.periodicidadMeses, 10) });
}

/**
 * Cómo va a quedar, mientras se escribe.
 *
 * Es la misma información que la clienta verá en la tienda, así que enseña los
 * huecos: sin nombre pone «Sin nombre» en vez de no pintar nada, porque un
 * resumen que se calla no avisa de que falta algo.
 */
function ResumenPlan({ form, tiposClase }: { form: FormularioPlan; tiposClase: { id: string; nombre: string }[] }) {
  const precio = precioANumero(form.precio);
  const nombres = tiposClase.filter(tc => form.tiposClaseIds.includes(tc.id)).map(tc => tc.nombre);
  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-3">Así lo verá tu cliente</p>
      <div className="rounded-xl bg-card border border-border p-4 shadow-sm">
        <p className="font-bold text-foreground leading-tight break-words">
          {form.nombre.trim() || <span className="text-muted-foreground font-normal">Sin nombre todavía</span>}
        </p>
        <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
          {Number.isFinite(precio) && form.precio.trim() ? fmt(precio) : '—'} €
          {form.tipo === 'MENSUAL' && (
            <span className="text-sm font-medium text-muted-foreground"> / {periodoDe(form)}</span>
          )}
        </p>
        {form.descripcion.trim() && (
          <p className="mt-2 text-[13px] text-muted-foreground break-words">{form.descripcion.trim()}</p>
        )}
        {form.tipo === 'MENSUAL' && form.reparto && (
          <div className="mt-3 pt-3 border-t border-border space-y-3" data-testid="resumen-reparto">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Se cobra hoy</p>
              <p className="text-[13px] text-foreground">
                {Number.isFinite(precio) && form.precio.trim() ? `${fmt(precio)} €` : '—'} en un solo cobro, o la parte proporcional si la tienes activada.
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                Incluye {totalReparto(form.reparto)} sesiones
              </p>
              <ul className="space-y-1">
                {form.reparto.map(g => {
                  const acts = g.tipos.map(id => tiposClase.find(tc => tc.id === id)?.nombre ?? 'Actividad borrada');
                  return (
                    <li key={g.id} className="text-[13px] text-foreground">
                      {g.sesiones || '—'} de {acts.length === 0 ? '…' : acts.length === 1 ? acts[0] : `${acts.slice(0, -1).join(', ')} o ${acts[acts.length - 1]}`}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
        <ul className="mt-3 space-y-1">
          {resumenCondicionesPlan(form).map(linea => (
            <li key={linea} className="flex items-start gap-1.5 text-[13px] text-foreground">
              <Check size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--success)' }} />
              <span>{linea}</span>
            </li>
          ))}
        </ul>
        {!(form.tipo === 'MENSUAL' && form.reparto) && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Sirve para</p>
          <p className="text-[13px] text-foreground">
            {nombres.length === 0 ? 'Todas tus clases' : nombres.join(' · ')}
          </p>
        </div>
        )}
      </div>
      {!form.activo && (
        <p className="mt-3 text-[12px] text-muted-foreground">
          Ahora mismo está oculto: nadie puede comprarlo hasta que lo pongas a la venta.
        </p>
      )}
    </div>
  );
}

interface OcupacionCuota { maximo: number | null; ocupadas?: number; reservadas?: number; quedan?: number }

interface ActividadPeriodo { tipo_clase_id: string; tipo_nombre: string; sesiones: number; plazas_aforo: number; plazas_fijas: number; margen: number; oferta: number; demanda_solo_aqui: number; cabe: boolean; hay_calendario: boolean }
interface DisponibilidadPanel {
  completa: boolean; cerradaAMano: boolean; motivo: string;
  capacidad: { controlada: boolean; cabe: boolean; verificable: boolean; bloqueo: string | null };
  periodos: { n: number; desde: string; hasta: string; actividades: ActividadPeriodo[] }[];
  espera: { id: string; estado: string; creada_en: string; oferta_expira_en: string | null; avisada_en: string | null; socios?: { nombre?: string; apellidos?: string } | null }[];
}

/**
 * Preaviso de baja, capacidad compartida y estado de la tarifa («por qué está completa»). Todo lo decide la base: esto
 * solo lo cuenta, con las cifras que se pueden comprobar (oferta del calendario por actividad y periodo).
 */
function PreavisoYCapacidad({ form, set, planId, uid, visible, tocar }: {
  form: FormularioPlan;
  set: (k: 'bajaPreavisoDias' | 'controlaCapacidad', v: string | boolean) => void;
  planId?: string;
  uid: string;
  visible: string | undefined;
  tocar: () => void;
}) {
  const [d, setD] = useState<DisponibilidadPanel | null>(null);
  useEffect(() => {
    if (!planId) return;
    let vivo = true;
    (async () => {
      try {
        const res = await fetch(`/api/planes/disponibilidad?planId=${encodeURIComponent(planId)}`, { headers: await authHeader() });
        if (!res.ok || !vivo) return;
        const j = await res.json();
        // Solo se pinta una respuesta con la forma esperada (un `{}` o un error no debe romper el diálogo).
        if (j && Array.isArray(j.espera) && Array.isArray(j.periodos) && j.capacidad) setD(j as DisponibilidadPanel);
      } catch { /* sin cifras: los campos se pueden editar igual */ }
    })();
    return () => { vivo = false; };
  }, [planId]);
  const preaviso = form.bajaPreavisoDias.trim() !== '';
  const conReparto = form.reparto !== null;
  return (
    <div className="mt-5 border-t border-border pt-4 space-y-5">
      <div>
        <div className="flex items-start gap-2.5">
          <InterruptorUI on={preaviso} onChange={v => set('bajaPreavisoDias', v ? '7' : '')} labelledBy={`${uid}-preaviso-tx`} />
          <div>
            <span id={`${uid}-preaviso-tx`} onClick={() => set('bajaPreavisoDias', preaviso ? '' : '7')}
              className="text-sm font-medium text-foreground cursor-pointer select-none">Pedir preaviso para darse de baja</span>
            <p className="text-[12px] text-muted-foreground mt-0.5">
              {preaviso
                ? 'Antes de confirmar la baja se enseña si entra en plazo, cuándo es efectiva y el último cobro. Fuera de plazo se aplica el siguiente ciclo: un cobro más, nunca dos renovaciones.'
                : 'Apagado: la baja programada sigue hasta el final del periodo, como siempre.'}
            </p>
          </div>
        </div>
        {preaviso && (
          <div className="mt-3 pl-[52px]">
            <label htmlFor={`${uid}-preaviso`} className="text-sm font-medium text-foreground">Días antes del siguiente cobro</label>
            <div className="mt-1 flex items-center gap-2 max-w-[240px]">
              <input id={`${uid}-preaviso`} value={form.bajaPreavisoDias} onChange={e => set('bajaPreavisoDias', e.target.value)} onBlur={tocar}
                type="number" min="1" max="60" inputMode="numeric" aria-invalid={!!visible}
                className={cn('w-full rounded-lg border bg-background px-3 py-2 text-sm tabular-nums', visible ? 'border-destructive' : 'border-border')} />
              <span className="text-sm text-muted-foreground shrink-0">días</span>
            </div>
            {visible && <p className="mt-1 text-xs text-destructive">{visible}</p>}
            <p className="mt-1 text-xs text-muted-foreground max-w-[460px]">
              Se cuenta en días de calendario y en la hora del estudio: con 7 días y el cobro el día 1, el último día para avisar es el 25
              (el propio día 25 entra). La plaza no se libera hasta que la baja es efectiva.
            </p>
          </div>
        )}
      </div>

      {conReparto && (
        <div>
          <div className="flex items-start gap-2.5">
            <InterruptorUI on={form.controlaCapacidad} onChange={v => set('controlaCapacidad', v)} labelledBy={`${uid}-capacidad-tx`} />
            <div>
              <span id={`${uid}-capacidad-tx`} onClick={() => set('controlaCapacidad', !form.controlaCapacidad)}
                className="text-sm font-medium text-foreground cursor-pointer select-none">Vender solo si caben en el calendario</span>
              <p className="text-[12px] text-muted-foreground mt-0.5">
                Cada sesión de la cuota se cuenta una sola vez contra las plazas reales de las clases publicadas, junto a las demás cuotas con reparto,
                descontando plazas fijas y el margen para recuperaciones y sueltas. Es la misma regla en web, widget, mostrador y ficha. «Disponible para vender» sigue siendo tu cierre manual.
              </p>
            </div>
          </div>
        </div>
      )}

      {d && (d.completa || d.espera.length > 0 || d.capacidad.controlada) && (
        <div className="rounded-xl border border-border p-3 space-y-3" aria-label="Estado de la tarifa">
          <p className="text-sm font-medium text-foreground">
            {d.cerradaAMano ? 'Cerrada a mano' : d.completa ? 'Completa' : 'Con plazas'}
          </p>
          {d.completa && d.motivo && <p className="text-xs text-muted-foreground whitespace-pre-line">Por qué: {d.motivo}</p>}
          {d.capacidad.controlada && !d.capacidad.verificable && (
            <p className="text-xs text-warning">Algún periodo no tiene calendario publicado: no se puede comprobar y no se inventa una estimación.</p>
          )}
          {d.periodos.map(p => (
            <div key={p.n}>
              <p className="text-xs font-medium text-foreground">{p.n === 1 ? 'Este periodo' : 'Renovación'} · {p.desde} a {p.hasta}</p>
              {p.actividades.length === 0 || !p.actividades.some(a => a.hay_calendario)
                ? <p className="text-xs text-muted-foreground">Sin calendario publicado en este periodo.</p>
                : (
                  <table className="mt-1 w-full text-xs tabular-nums">
                    <thead><tr className="text-left text-muted-foreground"><th className="font-normal">Actividad</th><th className="font-normal text-right">Sesiones</th><th className="font-normal text-right">Plazas</th><th className="font-normal text-right">Fijas</th><th className="font-normal text-right">Margen</th><th className="font-normal text-right">Oferta</th></tr></thead>
                    <tbody>{p.actividades.map(a => (
                      <tr key={a.tipo_clase_id}><td>{a.tipo_nombre}</td><td className="text-right">{a.sesiones}</td><td className="text-right">{a.plazas_aforo}</td><td className="text-right">{a.plazas_fijas}</td><td className="text-right">{a.margen}/clase</td><td className="text-right font-medium">{a.oferta}</td></tr>
                    ))}</tbody>
                  </table>
                )}
            </div>
          ))}
          <div>
            <p className="text-xs font-medium text-foreground">Lista de espera ({d.espera.length})</p>
            {d.espera.length === 0
              ? <p className="text-xs text-muted-foreground">Nadie espera esta cuota.</p>
              : (
                <ol className="mt-1 space-y-0.5 text-xs">
                  {d.espera.map((e, i) => (
                    <li key={e.id} className="flex justify-between gap-2">
                      <span>{i + 1}. {[e.socios?.nombre, e.socios?.apellidos].filter(Boolean).join(' ') || 'Cliente'}</span>
                      <span className="text-muted-foreground">
                        {e.estado === 'OFRECIDA' ? `Plaza ofrecida${e.oferta_expira_en ? ` hasta ${new Date(e.oferta_expira_en).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}${e.avisada_en ? ' · avisada' : ' · aviso pendiente'}` : 'Esperando'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * «Máximo de altas activas» de una cuota. Vacío = sin límite. Cuenta las altas que hay AHORA (activas o en pausa, y las
 * bajas programadas hasta que se hacen efectivas) más las que están en camino; no es «Disponible para vender»: cerrar la
 * venta a mano sigue siendo cosa de ese interruptor y una baja no lo reabre.
 */
function MaximoAltas({ form, set, planId, uid, visible, tocar }: {
  form: FormularioPlan;
  set: (k: 'maxAltasActivas', v: string) => void;
  planId?: string;
  uid: string;
  visible: string | undefined;
  tocar: () => void;
}) {
  const [oc, setOc] = useState<OcupacionCuota | null>(null);
  useEffect(() => {
    if (!planId) return;
    let vivo = true;
    (async () => {
      try {
        const res = await fetch(`/api/planes/cupo-altas?planId=${encodeURIComponent(planId)}`, { headers: await authHeader() });
        if (res.ok && vivo) setOc(await res.json());
      } catch { /* sin cifras: el campo se puede editar igual */ }
    })();
    return () => { vivo = false; };
  }, [planId]);
  const activo = form.maxAltasActivas.trim() !== '';
  const maximoGuardado = oc?.maximo ?? null;
  const pasado = oc && oc.maximo != null && (oc.ocupadas ?? 0) + (oc.reservadas ?? 0) > oc.maximo;
  return (
    <div className="mt-5 border-t border-border pt-4">
      <div className="flex items-start gap-2.5">
        <InterruptorUI on={activo} onChange={v => set('maxAltasActivas', v ? (maximoGuardado ? String(maximoGuardado) : '10') : '')}
          labelledBy={`${uid}-max-altas-tx`} />
        <div>
          <span id={`${uid}-max-altas-tx`}
            onClick={() => set('maxAltasActivas', activo ? '' : '10')}
            className="text-sm font-medium text-foreground cursor-pointer select-none">
            Limitar las altas activas
          </span>
          <p className="text-[12px] text-muted-foreground mt-0.5">
            {activo
              ? 'Cuando se llene, nadie nuevo puede apuntarse a esta cuota (web, widget, mostrador o ficha). Quien ya la tiene no se toca.'
              : 'Sin límite: se puede vender todo lo que se quiera.'}
          </p>
        </div>
      </div>
      {activo && (
        <div className="mt-3 pl-[52px] space-y-3">
          <div>
            <label htmlFor={`${uid}-max-altas`} className="text-sm font-medium text-foreground">Máximo de altas activas</label>
            <div className="mt-1 flex items-center gap-2 max-w-[240px]">
              <input id={`${uid}-max-altas`} value={form.maxAltasActivas} onChange={e => set('maxAltasActivas', e.target.value)}
                onBlur={tocar} type="number" min="1" max="10000" inputMode="numeric" aria-invalid={!!visible}
                className={cn('w-full rounded-lg border bg-background px-3 py-2 text-sm tabular-nums', visible ? 'border-destructive' : 'border-border')} />
              <span className="text-sm text-muted-foreground shrink-0">plazas</span>
            </div>
            {visible && <p className="mt-1 text-xs text-destructive">{visible}</p>}
          </div>
          {oc && oc.maximo != null && (
            <dl className="grid grid-cols-3 gap-2 max-w-[420px] text-center" aria-label="Plazas de esta cuota">
              {([['Ocupadas', oc.ocupadas], ['Reservadas', oc.reservadas], ['Quedan', oc.quedan]] as const).map(([t, v]) => (
                <div key={t} className="rounded-lg border border-border px-2 py-2">
                  <dd className="text-lg font-semibold tabular-nums text-foreground">{v ?? 0}</dd>
                  <dt className="text-[11px] text-muted-foreground">{t}</dt>
                </div>
              ))}
            </dl>
          )}
          <p className="text-xs text-muted-foreground max-w-[420px]">
            Ocupan plaza las cuotas activas y en pausa (una baja programada la conserva hasta que se hace efectiva) y las
            reservadas son altas en camino: un pago a medias o una venta del mostrador sin terminar. Renovar no ocupa otra.
            Cerrar la venta a mano con «Disponible para vender» sigue cerrada aunque se libere una plaza.
          </p>
          {pasado && (
            <p className="text-xs text-warning max-w-[420px]">
              Ahora mismo hay más altas que el máximo. No se cancela a nadie: solo se frenan las nuevas hasta que bajen.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function PlanModal({ initial, tiposClase, tipoInicial, otrasTarifas, onSave, onClose, yaVendida = false, ejemplo, nuevo = false }: {
  initial?: PlanTarifa;
  /** Panel nuevo: el tipo se elige en tarjetas con ejemplos y el botón de guardar lleva el degradado. Lo que se guarda, igual. */
  nuevo?: boolean;
  /** Las tarifas que ya hay, para avisar de una repetida. */
  otrasTarifas: readonly Pick<PlanTarifa, 'id' | 'nombre' | 'tipo' | 'precio' | 'activo'>[];
  /**
   * Ya hay alguien con esta tarifa. Entonces «clase de prueba» no se puede
   * cambiar: cambiaría hacia atrás quién ha pagado ya matrícula y quién puede
   * renovar (lo impide también un trigger en la base).
   */
  yaVendida?: boolean;
  tiposClase: { id: string; nombre: string; archivadoEn?: string | null }[];
  // Al crear desde una pestaña concreta (Suscripciones/Bonos/Clases sueltas),
  // el formulario arranca con ese tipo ya puesto en vez de MENSUAL siempre —
  // si no, "Añadir" desde "Membresías" abría un formulario que decía Mensual.
  tipoInicial?: PlanTarifa['tipo'];
  /** Devuelve el error del servidor (el formulario lo enseña dentro y no se cierra) o `null` si se guardó. */
  onSave: (f: FormularioPlan) => Promise<string | null>;
  onClose: () => void;
  /** «Hazlo conmigo» (P1.3): la banda y el texto en gris; el estado inicial es el de siempre. */
  ejemplo?: Ejemplo;
}) {
  const uid = useId();
  // P0.3: se espera al servidor antes de cerrar, el botón no deja guardar dos
  // veces (un doble clic creaba dos tarifas) y el error sale AQUÍ, a la vista,
  // no en una píldora que el panel lateral tapaba.
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  // El estado llega un render tarde: con un doble clic, el segundo veía
  // `guardando` en falso. El ref corta en el acto (mismo criterio que BarraGuardar).
  const enVuelo = useRef(false);
  const [inicial] = useState<FormularioPlan>(() => {
    const base = initial ? planAFormulario(initial) : { ...planVacio(), tipo: tipoInicial ?? 'MENSUAL' };
    // Una clase suelta es UNA sesión y aquí ya no se pregunta, así que el campo
    // no está en pantalla. Las creadas con el formulario antiguo —que sí lo
    // enseñaba— pueden tener `sesiones` a null: sin esto, al abrirlas para
    // editar el guardado se bloquearía por un campo obligatorio invisible.
    return base.tipo === 'PUNTUAL' && !base.sesiones.trim() ? { ...base, sesiones: '1' } : base;
  });
  const [form, setForm] = useState<FormularioPlan>(inicial);
  // Una lista vacía significa «todas las clases» en la base de datos, así que
  // no se puede distinguir «aún no he elegido» de «vale para todas» mirando
  // solo el array: hace falta guardar la intención aparte.
  const [modoClases, setModoClases] = useState<'todas' | 'algunas'>(
    inicial.tiposClaseIds.length > 0 ? 'algunas' : 'todas',
  );
  // Los errores no saltan mientras se escribe por primera vez: un formulario
  // recién abierto en rojo por campos que aún no has tocado es ruido, no ayuda.
  const [tocados, setTocados] = useState<Record<string, boolean>>({});
  const [intentado, setIntentado] = useState(false);
  const [confirmandoCierre, setConfirmandoCierre] = useState(false);

  const set = (k: keyof FormularioPlan, v: string | boolean | string[] | FormularioPlan['reparto']) => setForm(f => ({ ...f, [k]: v }));
  const conReparto = form.tipo === 'MENSUAL' && form.reparto !== null;
  const filaNueva = () => ({ id: crypto.randomUUID(), sesiones: '2', tipos: [] as string[] });
  const tocar = (k: string) => setTocados(t => ({ ...t, [k]: true }));

  const errores = erroresPlan(form);
  const visible = (k: CampoPlan) => (intentado || tocados[k] ? errores[k] : undefined);
  const guardable = Object.keys(errores).length === 0;
  // ¿El campo que falla está de verdad en pantalla? `sesiones` y `validezDias`
  // solo se pintan para algunos tipos.
  const enPantalla: Record<CampoPlan, boolean> = {
    nombre: true, precio: true, limiteSemanal: !conReparto && form.limiteSemanal.trim() !== '',
    limiteMensual: form.tipo === 'MENSUAL' && !conReparto && form.limiteMensual.trim() !== '',
    reparto: conReparto, maxAltas: form.tipo === 'MENSUAL' && form.maxAltasActivas.trim() !== '',
    preaviso: form.tipo === 'MENSUAL' && form.bajaPreavisoDias.trim() !== '',
    sesiones: form.tipo === 'BONO', validezDias: form.tipo !== 'MENSUAL',
    matricula: form.matricula.trim() !== '',
    esPrueba: form.tipo !== 'MENSUAL',
  };
  const camposConErrorVisibles = (Object.keys(errores) as CampoPlan[]).some(c => enPantalla[c]);
  const sucio = JSON.stringify(form) !== JSON.stringify(inicial);

  // Cambiar de tipo no puede dejar puestos los datos del tipo anterior: si se
  // pasa de bono a mensual y luego se vuelve, las sesiones de antes seguirían
  // ahí sin que nadie las haya visto. Una clase suelta es UNA sesión por
  // definición, así que se pone sola y no se pregunta.
  function cambiarTipo(tipo: TipoPlan) {
    setForm(f => ({
      ...f,
      tipo,
      sesiones: tipo === 'PUNTUAL' ? '1' : tipo === 'MENSUAL' ? '' : f.sesiones,
      validezDias: tipo === 'MENSUAL' ? '' : f.validezDias,
      // Una cuota nunca es clase de prueba: se apaga, no se deja escondida.
      esPrueba: tipo === 'MENSUAL' ? false : f.esPrueba,
    }));
  }

  function intentarCerrar() {
    // Con el guardado en vuelo no se cierra: su error no tendría dónde salir.
    if (enVuelo.current) return;
    if (sucio) setConfirmandoCierre(true);
    else onClose();
  }

  function guardar() {
    setIntentado(true);
    if (!guardable) {
      // El error se pinta pegado a su campo, que con el modal desplazado queda
      // fuera de vista mientras el botón «Crear» está fijo abajo: se pulsaba y
      // «no pasaba nada». Se lleva el foco (y la vista) al primer campo con error.
      const orden: CampoPlan[] = ['nombre', 'precio', 'sesiones', 'validezDias', 'limiteSemanal', 'limiteMensual', 'reparto', 'matricula', 'esPrueba'];
      const sufijo: Partial<Record<CampoPlan, string>> = { nombre: 'nombre', precio: 'precio', sesiones: 'sesiones', validezDias: 'validez', limiteSemanal: 'limite', limiteMensual: 'limite-mes', reparto: 'reparto', matricula: 'matricula', esPrueba: 'validez' };
      const primero = orden.find(c => errores[c] && enPantalla[c]);
      if (primero) {
        setTimeout(() => {
          const el = document.getElementById(`${uid}-${sufijo[primero]}`);
          el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          el?.focus({ preventScroll: true });
        }, 0);
      }
      return;
    }
    if (enVuelo.current) return;
    enVuelo.current = true;
    setGuardando(true);
    setErrorGuardar(null);
    void onSave(modoClases === 'todas' && !conReparto ? { ...form, tiposClaseIds: [] } : form)
      .then(error => { if (error) setErrorGuardar(error); })
      // Una promesa rota no puede dejar el botón en «Guardando…» para siempre.
      .catch(() => setErrorGuardar('No hemos podido hablar con el servidor. Inténtalo de nuevo.'))
      .finally(() => { enVuelo.current = false; setGuardando(false); });
  }

  const esBono = form.tipo === 'BONO';
  const tipoSugerido = tipoSugeridoPorNombre(form.nombre, form.tipo);
  const repetida = initial ? null : tarifaDuplicada(form.nombre, form.tipo, otrasTarifas);
  const precioRaro = precioSospechoso(form.precio, form.tipo, otrasTarifas, initial?.id);
  const tituloAccion = initial
    ? 'Guardar cambios'
    : `Crear ${NOMBRE_TIPO_PLAN[form.tipo].toLowerCase()}`;

  return (
    <>
    <DashboardSheet
      open onClose={intentarCerrar}
      label={initial ? 'Editar tarifa' : 'Nueva tarifa'}
      closeOnBackdropClick={false}
      // ⚠️ `portal`: sin esto el modal se centra contra la PÁGINA, no contra la
      // ventana, y se corta por arriba. El contenedor del panel lleva la
      // animación `.panel-page-in`, que deja un `transform` puesto —y un
      // elemento con transform crea un "containing block" nuevo, así que el
      // `fixed inset-0` del backdrop deja de referirse al viewport. Con el
      // formulario antiguo (max-w-md, corto) apenas se notaba; este es más
      // alto y se salía de pantalla. Ver components/ui/dashboard-sheet.tsx.
      portal
      sheetClassName="bg-card rounded-2xl w-full max-w-3xl shadow-2xl flex flex-col max-h-[92vh]">
      <>
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <h2 className="font-bold text-foreground truncate">{initial ? 'Editar tarifa' : 'Nueva tarifa'}</h2>
            <p className="text-[12px] text-muted-foreground">
              {initial ? initial.nombre : 'Elige qué tipo es y rellena solo lo que haga falta.'}
            </p>
          </div>
          <button onClick={intentarCerrar} aria-label="Cerrar"
            className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {ejemplo && (
            <p data-testid="banda-ejemplo" className="mb-5 rounded-xl border border-dashed border-border bg-muted/50 px-3.5 py-2.5 text-[13px] leading-snug text-foreground">
              {ejemplo.banda}
            </p>
          )}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-8">
            <div className="space-y-6 min-w-0">

              <Seccion titulo="¿Qué tipo de tarifa es?">
                {nuevo ? <EleccionTipoNueva tipo={form.tipo} onElegir={cambiarTipo} /> : (
                <div role="radiogroup" aria-label="Tipo de tarifa" className="grid gap-2 sm:grid-cols-3">
                  {(['MENSUAL', 'BONO', 'PUNTUAL'] as TipoPlan[]).map(t => {
                    const Icono = ICONO_TIPO[t];
                    const puesto = form.tipo === t;
                    return (
                      <button
                        key={t} type="button" role="radio" aria-checked={puesto}
                        onClick={() => cambiarTipo(t)}
                        className={cn(
                          'text-left rounded-xl border p-3 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--ring)]',
                          puesto ? 'border-brand' : 'border-border hover:border-muted-foreground/40',
                        )}
                        style={puesto ? { backgroundColor: 'color-mix(in srgb, var(--brand) 8%, var(--card))' } : undefined}>
                        <Icono size={16} style={{ color: puesto ? 'var(--brand)' : 'var(--muted-foreground)' }} />
                        <p className="mt-1.5 text-sm font-semibold text-foreground">{NOMBRE_TIPO_PLAN[t]}</p>
                        <p className="mt-0.5 text-[12px] text-muted-foreground leading-snug">{EXPLICACION_TIPO_PLAN[t]}</p>
                      </button>
                    );
                  })}
                </div>
                )}
              </Seccion>

              <Seccion titulo="Nombre y descripción">
                <Campo id={`${uid}-nombre`} etiqueta="Nombre" obligatorio error={visible('nombre')}>
                  {p => (
                    <input {...p} value={form.nombre} onChange={e => set('nombre', e.target.value)}
                      onBlur={() => tocar('nombre')} className={cajaCls(visible('nombre'))}
                      placeholder={ejemplo?.placeholders.nombre ?? (esBono ? 'Ej. Bono 4 clases' : 'Ej. Mensual ilimitado')} />
                  )}
                </Campo>
                {repetida && (
                  <p role="status" data-testid="aviso-tarifa-repetida"
                    className="flex items-start gap-1.5 rounded-xl border border-warning/40 bg-card px-3 py-2.5 text-[13px] text-foreground">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                    <span>
                      Ya tienes «{repetida.nombre}» ({fmt(repetida.precio)} €{repetida.activo ? '' : ', sin poner a la venta'}).
                      Si quieres cambiarla, edítala en vez de crear otra igual.
                    </span>
                  </p>
                )}
                {!initial && tipoSugerido && (
                  <div role="alert" data-testid="aviso-nombre-tipo"
                    className="rounded-xl border border-warning/40 bg-card px-3 py-2.5 text-[13px] text-foreground">
                    <p className="flex items-start gap-1.5 font-semibold">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                      <span>
                        Has puesto «{form.nombre.trim()}», pero esta tarifa es una {NOMBRE_TIPO_PLAN[form.tipo].toLowerCase()}.
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground text-pretty">
                      {tipoSugerido === 'PUNTUAL'
                        ? 'Una cuota se cobra sola al cliente cado periodo hasta que se da de baja. Si quieres un único pago, cámbiala.'
                        : 'Un bono es un puñado de sesiones que se gastan al reservar y caduca. Si es lo que quieres, cámbiala; si no, ignora este aviso.'}
                    </p>
                    <button type="button" onClick={() => cambiarTipo(tipoSugerido)}
                      className="mt-2 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
                      Hacerla {NOMBRE_TIPO_PLAN[tipoSugerido].toLowerCase()}
                    </button>
                  </div>
                )}
                <Campo
                  id={`${uid}-desc`} etiqueta="Descripción"
                  ayuda="El argumento de venta, no las condiciones: esas las redacta Tentare sola ahí al lado.">
                  {p => (
                    <textarea {...p} value={form.descripcion} onChange={e => set('descripcion', e.target.value)}
                      rows={2} className={cn(CAJA, 'border-border resize-none')}
                      placeholder="Ej. Perfecto para empezar con Reformer." />
                  )}
                </Campo>
              </Seccion>

              <Seccion titulo="Precio">
                <Campo
                  id={`${uid}-precio`}
                  etiqueta={form.tipo === 'MENSUAL' ? `Precio al ${periodoDe(form)}` : 'Precio'}
                  obligatorio error={visible('precio')}
                  ayuda={form.tipo === 'MENSUAL'
                    ? `Se le cobra cada ${periodoDe(form)} hasta que se dé de baja.`
                    : 'Se le cobra una sola vez, al comprarlo.'}>
                  {p => (
                    <div className="relative max-w-[240px]">
                      <span aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">€</span>
                      {/* `type="text"` con `inputMode="decimal"`, no `type="number"`:
                          en español el separador es la coma, y un input numérico
                          la rechaza dejando el campo vacío sin decir por qué.
                          `precioANumero` entiende las dos. */}
                      <input {...p} value={form.precio} onChange={e => set('precio', e.target.value)}
                        onBlur={() => tocar('precio')} type="text" inputMode="decimal"
                        className={cn(cajaCls(visible('precio')), 'pl-7 pr-14 tabular-nums')}
                        placeholder={ejemplo?.placeholders.precio ?? '0,00'} />
                      {form.tipo === 'MENSUAL' && (
                        <span aria-hidden className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">/ {periodoDe(form)}</span>
                      )}
                    </div>
                  )}
                </Campo>
                {precioRaro && (
                  <p role="status" data-testid="aviso-precio-sospechoso"
                    className="flex items-start gap-1.5 rounded-xl border border-warning/40 bg-card px-3 py-2.5 text-[13px] text-foreground">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                    <span>
                      ¿Seguro que son {fmt(precioANumero(form.precio))} €? Tu tarifa más cara de este tipo cuesta {fmt(precioRaro.maxOtras)} €.
                      Si es correcto, sigue; si es una errata, corrígela antes de ponerla a la venta.
                    </span>
                  </p>
                )}
                {/* Una cuota no tiene por qué ser mensual: cobrar por
                    trimestres de septiembre a junio es lo normal en un estudio
                    de Pilates, y hasta ahora había que fingirlo con un bono sin
                    sesiones. Va pegado al precio a propósito — el número de
                    arriba es lo que se cobra CADA VEZ, no lo que sale al mes, y
                    esa confusión se paga en euros. */}
                {form.tipo === 'MENSUAL' && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">¿Cada cuánto se cobra?</p>
                    <div role="radiogroup" aria-label="Cada cuánto se cobra" className="flex flex-wrap gap-2">
                      {PERIODICIDADES_CUOTA.map(op => {
                        const puesto = parseInt(form.periodicidadMeses, 10) === op.meses;
                        return (
                          <button
                            key={op.meses} type="button" role="radio" aria-checked={puesto}
                            onClick={() => set('periodicidadMeses', String(op.meses))}
                            className={cn(
                              'rounded-xl border px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--ring)]',
                              puesto ? 'border-brand text-foreground' : 'border-border text-muted-foreground hover:border-muted-foreground/40',
                            )}
                            style={puesto ? { backgroundColor: 'color-mix(in srgb, var(--brand) 8%, var(--card))' } : undefined}>
                            {op.etiqueta}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Seccion>

              <Seccion titulo="Condiciones">
                {/* Solo lo que aplica al tipo elegido. Un mensual no tiene
                    sesiones ni caduca por días; una clase suelta es una
                    sesión por definición y no se pregunta. */}
                {form.tipo !== 'MENSUAL' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {esBono && (
                      <Campo id={`${uid}-sesiones`} etiqueta="Sesiones que incluye" obligatorio error={visible('sesiones')}>
                        {p => (
                          <div className="flex items-center gap-2">
                            <input {...p} value={form.sesiones} onChange={e => set('sesiones', e.target.value)}
                              onBlur={() => tocar('sesiones')} type="number" min="1" inputMode="numeric"
                              className={cn(cajaCls(visible('sesiones')), 'tabular-nums')} placeholder={ejemplo?.placeholders.sesiones ?? '4'} />
                            <span className="text-sm text-muted-foreground shrink-0">sesiones</span>
                          </div>
                        )}
                      </Campo>
                    )}
                    <Campo
                      id={`${uid}-validez`} etiqueta="Caducidad" error={visible('validezDias')}
                      ayuda="Empieza a contar cuando lo compra. Vacío = no caduca.">
                      {p => (
                        <div className="flex items-center gap-2">
                          <input {...p} value={form.validezDias} onChange={e => set('validezDias', e.target.value)}
                            onBlur={() => tocar('validezDias')} type="number" min="1" inputMode="numeric"
                            className={cn(cajaCls(visible('validezDias')), 'tabular-nums')} placeholder="Sin caducidad" />
                          <span className="text-sm text-muted-foreground shrink-0">días</span>
                        </div>
                      )}
                    </Campo>
                  </div>
                )}

                {/* El límite semanal era un input suelto con «Sin límite» de
                    marcador: parecía un campo a rellenar y no se entendía que
                    vacío ya era la respuesta. Ahora se activa a propósito. */}
                {!conReparto && (
                <div>
                  <div className="flex items-center gap-2.5">
                    <Interruptor
                      activo={form.limiteSemanal.trim() !== ''}
                      onChange={v => set('limiteSemanal', v ? '2' : '')}
                      labelledBy={`${uid}-limite-tx`} />
                    <span
                      id={`${uid}-limite-tx`}
                      onClick={() => set('limiteSemanal', form.limiteSemanal.trim() ? '' : '2')}
                      className="text-sm font-medium text-foreground cursor-pointer select-none">
                      Limitar cuántas clases puede reservar por semana
                    </span>
                  </div>
                  {form.limiteSemanal.trim() !== '' && (
                    <div className="mt-3 pl-[52px]">
                      <Campo id={`${uid}-limite`} etiqueta="Máximo por semana" error={visible('limiteSemanal')}>
                        {p => (
                          <div className="flex items-center gap-2 max-w-[240px]">
                            <input {...p} value={form.limiteSemanal} onChange={e => set('limiteSemanal', e.target.value)}
                              onBlur={() => tocar('limiteSemanal')} type="number" min="1" inputMode="numeric"
                              className={cn(cajaCls(visible('limiteSemanal')), 'tabular-nums')} />
                            <span className="text-sm text-muted-foreground shrink-0">por semana</span>
                          </div>
                        )}
                      </Campo>
                    </div>
                  )}
                </div>
                )}

                {/* Máximo AL MES, solo en cuotas mensuales: «1 clase a la semana» no deja adelantar una
                    clase a quien va a turnos, y sin tope semanal nada frena que vengan a más de las contratadas.
                    Mes natural (del 1 al último día, hora de Madrid); una recuperación no paga lo que lo pasa.
                    Se combina con el semanal de arriba y los dos son opcionales. */}
                {form.tipo === 'MENSUAL' && !conReparto && (
                  <div>
                    <div className="flex items-center gap-2.5">
                      <Interruptor
                        activo={form.limiteMensual.trim() !== ''}
                        onChange={v => set('limiteMensual', v ? '4' : '')}
                        labelledBy={`${uid}-limite-mes-tx`} />
                      <span
                        id={`${uid}-limite-mes-tx`}
                        onClick={() => set('limiteMensual', form.limiteMensual.trim() ? '' : '4')}
                        className="text-sm font-medium text-foreground cursor-pointer select-none">
                        Limitar cuántas clases puede hacer al mes
                      </span>
                    </div>
                    {form.limiteMensual.trim() !== '' && (
                      <div className="mt-3 pl-[52px]">
                        <Campo id={`${uid}-limite-mes`} etiqueta="Máximo por mes" error={visible('limiteMensual')}>
                          {p => (
                            <div className="flex items-center gap-2 max-w-[240px]">
                              <input {...p} value={form.limiteMensual} onChange={e => set('limiteMensual', e.target.value)}
                                onBlur={() => tocar('limiteMensual')} type="number" min="1" inputMode="numeric"
                                className={cn(cajaCls(visible('limiteMensual')), 'tabular-nums')} />
                              <span className="text-sm text-muted-foreground shrink-0">por mes</span>
                            </div>
                          )}
                        </Campo>
                        <p className="mt-2 text-xs text-muted-foreground max-w-[420px]">
                          Cuenta el mes natural, del 1 al último día. Las clases de más no las puede pagar con una recuperación.
                        </p>
                        <fieldset className="mt-4 max-w-[420px]">
                          <legend className="text-sm font-medium text-foreground">Si tiene clase fija y el mes trae cinco semanas</legend>
                          {([
                            [false, 'Viene todas las semanas', 'Se le reserva también la quinta, aunque pase del máximo.'],
                            [true, 'Se para en su máximo', 'Se le reservan las primeras del mes hasta llegar al máximo. Se aplica a lo que se le reserve desde que lo actives.'],
                          ] as const).map(([valor, titulo, ayuda]) => (
                            <label key={titulo} className="mt-2 flex items-start gap-2.5 cursor-pointer">
                              <input type="radio" name={`${uid}-quinta`} className="mt-1"
                                checked={form.plazaFijaRespetaLimiteMensual === valor}
                                onChange={() => set('plazaFijaRespetaLimiteMensual', valor)} />
                              <span>
                                <span className="block text-sm text-foreground">{titulo}</span>
                                <span className="block text-xs text-muted-foreground">{ayuda}</span>
                              </span>
                            </label>
                          ))}
                        </fieldset>
                      </div>
                    )}
                  </div>
                )}

                {/* Solo tiene efecto con algún tope (semanal, mensual o por actividad): sin tope no hay clase que gastar. */}
                {form.tipo === 'MENSUAL' && (conReparto || form.limiteSemanal.trim() !== '' || form.limiteMensual.trim() !== ''
                  || form.tiposClaseIds.some(id => (form.limitePorTipo[id] ?? '').trim() !== '')) && (
                  <div>
                    <div className="flex items-center gap-2.5">
                      <Interruptor
                        activo={form.cancelacionTardiaGastaClase}
                        onChange={v => set('cancelacionTardiaGastaClase', v)}
                        labelledBy={`${uid}-tardia-tx`}
                        describedBy={`${uid}-tardia-ayuda`} />
                      <span
                        id={`${uid}-tardia-tx`}
                        onClick={() => set('cancelacionTardiaGastaClase', !form.cancelacionTardiaGastaClase)}
                        className="text-sm font-medium text-foreground cursor-pointer select-none">
                        Si cancela fuera de plazo, pierde la clase
                      </span>
                    </div>
                    <p id={`${uid}-tardia-ayuda`} className="mt-1.5 pl-[52px] text-xs leading-relaxed text-muted-foreground max-w-[472px]">
                      {conReparto ? 'La sesión sigue gastada en su fila.' : 'La clase sigue contando para su máximo de la semana o del mes.'} Si cancela a tiempo, o la clase la cancelas tú, la recupera. Se aplica a lo que cancele desde que lo actives.
                    </p>
                  </div>
                )}

                {/* «Clase de prueba» (Tentare Widgets): la oferta de primera
                    visita. Solo clase suelta o bono; con ella encendida no hay
                    matrícula, y la caducidad es obligatoria (la base lo exige
                    igual). Una vez vendida, no se cambia. */}
                {form.tipo !== 'MENSUAL' && (
                  <div>
                    <div className="flex items-center gap-2.5">
                      <Interruptor
                        activo={form.esPrueba}
                        onChange={v => { if (yaVendida) return; set('esPrueba', v); if (v) { set('matricula', ''); set('matriculaGratisCupos', ''); } }}
                        labelledBy={`${uid}-prueba-tx`}
                        describedBy={`${uid}-prueba-ayuda`} />
                      <span
                        id={`${uid}-prueba-tx`}
                        onClick={() => { if (yaVendida) return; const v = !form.esPrueba; set('esPrueba', v); if (v) { set('matricula', ''); set('matriculaGratisCupos', ''); } }}
                        className={cn('text-sm font-medium text-foreground select-none', yaVendida ? 'cursor-not-allowed opacity-70' : 'cursor-pointer')}>
                        Es una clase de prueba
                      </span>
                    </div>
                    <p id={`${uid}-prueba-ayuda`} className="mt-1.5 pl-[52px] text-xs leading-relaxed text-muted-foreground">
                      {yaVendida
                        ? 'Ya hay clientes con esta tarifa: no se puede cambiar. Crea otra si quieres una clase de prueba.'
                        : 'Solo para quien viene por primera vez, una vez, y siempre con una clase. No sale en tus planes: se ofrece en el widget «Clase de prueba».'}
                    </p>
                    {visible('esPrueba') && <p role="alert" className="mt-1 pl-[52px] text-xs text-destructive">{visible('esPrueba')}</p>}
                  </div>
                )}

                {/* Matrícula: mismo patrón de interruptor que el límite
                    semanal, y por el mismo motivo — un campo suelto con «0» de
                    marcador parece algo a rellenar. La mayoría de tarifas no
                    tienen matrícula, así que apagada por defecto. */}
                {!form.esPrueba && <div>
                  <div className="flex items-center gap-2.5">
                    <Interruptor
                      activo={form.matricula.trim() !== ''}
                      onChange={v => set('matricula', v ? '30' : '')}
                      labelledBy={`${uid}-matricula-tx`} />
                    <span
                      id={`${uid}-matricula-tx`}
                      onClick={() => set('matricula', form.matricula.trim() ? '' : '30')}
                      className="text-sm font-medium text-foreground cursor-pointer select-none">
                      Cobrar matrícula al darse de alta
                    </span>
                  </div>
                  {form.matricula.trim() !== '' && (
                    <div className="mt-3 pl-[52px]">
                      <Campo
                        id={`${uid}-matricula`} etiqueta="Matrícula" error={visible('matricula')}
                        ayuda="Se cobra UNA vez, en el primer plan que contrata, y en un recibo aparte: las renovaciones no la vuelven a incluir. Se aplica al dar de alta o asignar el plan desde el panel; una compra por internet desde el portal todavía no la cobra.">
                        {p => (
                          <div className="relative max-w-[240px]">
                            <span aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">€</span>
                            <input {...p} value={form.matricula} onChange={e => set('matricula', e.target.value)}
                              onBlur={() => tocar('matricula')} type="text" inputMode="decimal"
                              className={cn(cajaCls(visible('matricula')), 'pl-7 tabular-nums')} placeholder="0,00" />
                          </div>
                        )}
                      </Campo>
                    </div>
                  )}
                </div>}

                {/* Venía solo en Configuración → Planes y tarifas, que era la
                    segunda pantalla de tarifas y se ha quitado (evaluación del
                    13-sep: «dos sitios para lo mismo»). Informativa, como allí:
                    no cambia el precio al pasar la fecha. */}
                <Campo
                  id={`${uid}-oferta`} etiqueta="Oferta hasta"
                  ayuda="Opcional. Marca el precio como oferta hasta esa fecha; al pasarla no cambia solo, lo cambias tú.">
                  {p => (
                    <input {...p} value={form.ofertaHasta} onChange={e => set('ofertaHasta', e.target.value)}
                      type="date" className={cn(cajaCls(), 'max-w-[240px]')} />
                  )}
                </Campo>
              </Seccion>

              {tiposClase.length > 0 && (
                <Seccion titulo="Clases incluidas">
                  {/* Antes eran unas pastillas sin estado claro y una frase
                      debajo («Sin marcar nada, sirve para todas tus clases»)
                      que era la regla de negocio entera escondida en letra
                      pequeña. Ahora la decisión se toma arriba y explícita. */}
                  <div role="radiogroup" aria-label="Clases incluidas" className={cn('grid gap-2', form.tipo === 'MENSUAL' ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                    {([['todas', 'Todas las clases', 'Sirve para cualquier clase de tu horario.'],
                       ['algunas', 'Solo algunas clases', 'Tú eliges en cuáles se puede usar.'],
                       ...(form.tipo === 'MENSUAL' ? [['reparto', 'Repartir por actividad', 'Tantas sesiones de una cosa y tantas de otra.'] as const] : []),
                      ] as const).map(([v, t, d]) => {
                      const elegido = v === 'reparto' ? conReparto : !conReparto && modoClases === v;
                      return (
                      <button
                        key={v} type="button" role="radio" aria-checked={elegido}
                        onClick={() => {
                          if (v === 'reparto') { if (!conReparto) set('reparto', [filaNueva()]); return; }
                          set('reparto', null);
                          setModoClases(v);
                          if (v === 'todas') set('tiposClaseIds', []);
                        }}
                        className={cn(
                          'text-left rounded-xl border p-3 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--ring)]',
                          elegido ? 'border-brand' : 'border-border hover:border-muted-foreground/40',
                        )}
                        style={elegido ? { backgroundColor: 'color-mix(in srgb, var(--brand) 8%, var(--card))' } : undefined}>
                        <p className="text-sm font-semibold text-foreground">{t}</p>
                        <p className="mt-0.5 text-[12px] text-muted-foreground leading-snug">{d}</p>
                      </button>
                      );
                    })}
                  </div>

                  {conReparto && form.reparto && (
                    <div id={`${uid}-reparto`} tabIndex={-1} className="space-y-3 outline-none">
                      {form.reparto.map((fila, i) => {
                        const filas = form.reparto!;
                        const cambiar = (cambio: Partial<typeof fila>) => {
                          tocar('reparto');
                          set('reparto', filas.map(x => x.id === fila.id ? { ...x, ...cambio } : x));
                        };
                        return (
                          <fieldset key={fila.id} className="rounded-xl border border-border p-3">
                            <legend className="px-1 text-[12px] font-semibold text-muted-foreground">Fila {i + 1}</legend>
                            <div className="flex items-center gap-2">
                              <input type="number" min="1" inputMode="numeric" value={fila.sesiones}
                                aria-label={`Sesiones de la fila ${i + 1}`}
                                onChange={e => cambiar({ sesiones: e.target.value })}
                                className={cn(cajaCls(undefined), 'tabular-nums w-20')} />
                              <span className="text-sm text-muted-foreground">sesiones al mes de</span>
                              {filas.length > 1 && (
                                <button type="button" className="ml-auto text-[12px] font-semibold text-muted-foreground hover:underline"
                                  onClick={() => set('reparto', filas.filter(x => x.id !== fila.id))}>
                                  Quitar
                                </button>
                              )}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {tiposClase.filter(tc => !tc.archivadoEn || fila.tipos.includes(tc.id)).map(tc => {
                                const puesto = fila.tipos.includes(tc.id);
                                const enOtra = filas.findIndex(x => x.id !== fila.id && x.tipos.includes(tc.id));
                                return (
                                  <button key={tc.id} type="button" aria-pressed={puesto} disabled={enOtra >= 0}
                                    title={enOtra >= 0 ? `Ya está en la fila ${enOtra + 1}` : undefined}
                                    onClick={() => cambiar({ tipos: puesto ? fila.tipos.filter(x => x !== tc.id) : [...fila.tipos, tc.id] })}
                                    className={cn(
                                      'rounded-full border px-3 py-1.5 text-[13px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
                                      puesto ? 'border-brand text-foreground font-semibold' : 'border-border text-muted-foreground hover:border-muted-foreground/40',
                                    )}
                                    style={puesto ? { backgroundColor: 'color-mix(in srgb, var(--brand) 8%, var(--card))' } : undefined}>
                                    {tc.nombre}
                                  </button>
                                );
                              })}
                            </div>
                          </fieldset>
                        );
                      })}
                      <button type="button" className="text-[13px] font-semibold text-brand-medio hover:underline"
                        onClick={() => set('reparto', [...form.reparto!, filaNueva()])}>
                        + Añadir otra fila
                      </button>
                      {visible('reparto') && <p role="alert" className="text-[12px]" style={{ color: 'var(--destructive)' }}>{visible('reparto')}</p>}
                      <p className="text-[12px] text-muted-foreground leading-snug">
                        Las actividades de una misma fila comparten sus sesiones. Cada periodo de cobro empieza de nuevo: lo que no use no se acumula. De momento no sirve para clases fijas.
                      </p>
                    </div>
                  )}

                  {!conReparto && modoClases === 'algunas' && (
                    <div className="rounded-xl border border-border overflow-hidden divide-y divide-border">
                      {/* Los activos, y un archivado solo si este plan ya lo
                          tenía: se ve (y se puede quitar), pero no se ofrece.
                          Agrupados por familia («Reformer», «Mat», «Yoga»…): con
                          15 tipos, marcar los cuatro Reformer eran cuatro clics. */}
                      {agruparTiposClase(tiposClase.filter(tc => !tc.archivadoEn || inicial.tiposClaseIds.includes(tc.id))).map(g => {
                        const ids = g.tipos.map(t => t.id);
                        const todosPuestos = ids.every(id => form.tiposClaseIds.includes(id));
                        return (
                          <div key={g.clave} role="group" aria-label={g.titulo} className="divide-y divide-border">
                            {g.tipos.length >= 2 && g.clave !== '_otras' && (
                              <div className="flex items-center justify-between bg-muted/40 px-3 py-1.5">
                                <span className="text-[12px] font-semibold text-muted-foreground">{g.titulo}</span>
                                <button type="button"
                                  onClick={() => set('tiposClaseIds', todosPuestos
                                    ? form.tiposClaseIds.filter(x => !ids.includes(x))
                                    : [...new Set([...form.tiposClaseIds, ...ids])])}
                                  className="text-[12px] font-semibold text-brand-medio hover:underline">
                                  {todosPuestos ? `Quitar todo ${g.titulo}` : `Marcar todo ${g.titulo}`}
                                </button>
                              </div>
                            )}
                            {g.tipos.map(tc => {
                              const puesto = form.tiposClaseIds.includes(tc.id);
                              return (
                                <label key={tc.id}
                                  className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors">
                                  <input
                                    type="checkbox" checked={puesto}
                                    onChange={() => set('tiposClaseIds', puesto
                                      ? form.tiposClaseIds.filter(x => x !== tc.id)
                                      : [...form.tiposClaseIds, tc.id])}
                                    className="w-4 h-4 rounded accent-[var(--brand)] shrink-0" />
                                  <span className="text-sm text-foreground">{tc.nombre}</span>
                                  {tc.archivadoEn && <span className="text-[12px] text-muted-foreground">archivado</span>}
                                </label>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {!conReparto && modoClases === 'algunas' && form.tiposClaseIds.length === 0 && (
                    <p role="status" className="text-[12px] text-muted-foreground">
                      No has marcado ninguna todavía, así que de momento sirve para todas.
                    </p>
                  )}
                </Seccion>
              )}

              <Seccion titulo="Disponibilidad">
                <div className="flex items-start gap-2.5">
                  <Interruptor activo={form.activo} onChange={v => set('activo', v)}
                    labelledBy={`${uid}-activo-tx`} describedBy={`${uid}-activo-ayuda`} />
                  <div>
                    <span
                      id={`${uid}-activo-tx`}
                      onClick={() => set('activo', !form.activo)}
                      className="text-sm font-medium text-foreground cursor-pointer select-none">
                      Disponible para vender
                    </span>
                    <p id={`${uid}-activo-ayuda`} className="text-[12px] text-muted-foreground mt-0.5">
                      {form.activo
                        ? 'Tus clientes pueden comprarlo desde la web y desde el mostrador.'
                        : 'Nadie nuevo puede comprarlo. Quien ya lo tenga lo conserva y lo sigue usando con normalidad.'}
                    </p>
                  </div>
                </div>

                {form.tipo === 'MENSUAL' && (
                  <MaximoAltas form={form} set={set} planId={initial?.id} uid={uid}
                    visible={visible('maxAltas')} tocar={() => tocar('maxAltas')} />
                )}
                {form.tipo === 'MENSUAL' && (
                  <PreavisoYCapacidad form={form} set={set} planId={initial?.id} uid={uid}
                    visible={visible('preaviso')} tocar={() => tocar('preaviso')} />
                )}
              </Seccion>
            </div>

            {/* En escritorio va pegado a la derecha mientras se rellena; en
                móvil cae debajo, que es el orden natural de leerlo: primero
                escribes, luego repasas. */}
            <aside className="lg:sticky lg:top-0 lg:self-start">
              <ResumenPlan form={form} tiposClase={tiposClase} />
            </aside>
          </div>
        </div>

        {/* Red de seguridad: un botón que no hace nada y no dice por qué es de
            las cosas que más desesperan. Los errores salen pegados a su campo,
            pero si el campo que falla no estuviera en pantalla —un tipo que lo
            esconde— el motivo se dice aquí igualmente. */}
        {intentado && !guardable && !camposConErrorVisibles && (
          <p role="alert" className="px-5 sm:px-6 pb-1 text-[12px] font-medium" style={{ color: 'var(--destructive)' }}>
            {Object.values(errores)[0]}
          </p>
        )}
        {errorGuardar && (
          <p role="alert" className="px-5 sm:px-6 pb-1 text-[13px] font-medium" style={{ color: 'var(--destructive)' }}>
            No se ha guardado: {errorGuardar}
          </p>
        )}
        <div className="px-5 sm:px-6 py-4 border-t border-border shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button onClick={intentarCerrar} disabled={guardando}
            className="px-4 py-2.5 rounded-xl border border-border text-sm font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40">
            Cancelar
          </button>
          {/* Guardando se lee entero (no al 40 %): es un estado, no un botón apagado. */}
          <button onClick={guardar} disabled={guardando} aria-busy={guardando}
            className={nuevo
              ? cn(BOTON_VIVO, 'h-11 px-5 text-sm disabled:opacity-40 aria-busy:opacity-100')
              : 'px-5 py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-40 aria-busy:opacity-100'}
            style={nuevo ? undefined : { backgroundColor: 'var(--brand)', color: 'var(--brand-foreground)' }}>
            {guardando ? 'Guardando…' : tituloAccion}
          </button>
        </div>
      </>
    </DashboardSheet>

    {/* Cerrar con cambios sin guardar tiraba el trabajo sin preguntar. */}
    <ConfirmDialog
      open={confirmandoCierre} onOpenChange={setConfirmandoCierre}
      titulo="¿Descartar los cambios?"
      descripcion="Lo que has escrito se perderá."
      textoConfirmar="Descartar" textoCancelar="Seguir editando" destructivo
      onConfirm={onClose} />
    </>
  );
}

// Etiqueta de existencias para el listado. `null` = este artículo no lleva
// control (una clase, un servicio) y entonces no se pinta nada: un "sin stock"
// en cada fila sería ruido, y un "0" sería mentira.
function EtiquetaStock({ stock, minimo }: { stock?: number | null; minimo?: number }) {
  const estado = estadoStock(stock, minimo ?? 0);
  if (estado === 'SIN_CONTROL') return null;
  const estilo =
    estado === 'AGOTADO' ? { color: 'var(--destructive)', texto: 'Agotado' }
    : estado === 'BAJO'  ? { color: 'var(--warning)', texto: `Quedan ${stock}` }
    :                      { color: 'var(--muted-foreground)', texto: `${stock} en stock` };
  return (
    <span className="text-[11px] font-semibold" style={{ color: estilo.color }}>
      {estilo.texto}
    </span>
  );
}

// ── ProductoPOS form modal ────────────────────────────────────────────────────

type PosFormData = {
  nombre: string; precio: string; categoria: ProductoPOS['categoria']; activo: boolean;
  descripcion: string; sku: string; codigoBarras: string;
  // Texto vacío = "no controla stock" (null en BD). Es DISTINTO de "0", que
  // significa agotado: un servicio con 0 no podría venderse nunca.
  stock: string; stockMinimo: string;
  // Texto vacío = hereda el IVA del estudio.
  ivaPct: string;
};

function PosModal({ initial, onSave, onClose, onDelete, onMoverStock }: {
  initial?: ProductoPOS;
  /** `foto` es el fichero recién elegido; `null` = quitar la que hubiera. */
  /** Devuelve el error del servidor (se enseña dentro) o `null` si se guardó. */
  onSave: (d: PosFormData, foto: File | null | undefined) => Promise<string | null>;
  onClose: () => void;
  onDelete?: () => void;
  /** Solo al EDITAR: abre el libro de existencias. Al crear no hay qué mover. */
  onMoverStock?: () => void;
}) {
  const uid = useId();
  const [form, setForm] = useState<PosFormData>({
    nombre: initial?.nombre ?? '',
    precio: initial?.precio?.toString() ?? '',
    categoria: initial?.categoria ?? 'PRODUCTO',
    activo: initial?.activo ?? true,
    descripcion: initial?.descripcion ?? '',
    sku: initial?.sku ?? '',
    codigoBarras: initial?.codigoBarras ?? '',
    stock: initial?.stock == null ? '' : String(initial.stock),
    stockMinimo: initial?.stockMinimo ? String(initial.stockMinimo) : '',
    ivaPct: initial?.ivaPct == null ? '' : String(initial.ivaPct),
  });
  const set = (k: keyof PosFormData, v: string | boolean) => setForm(f => ({ ...f, [k]: v }));
  const valid = form.nombre.trim() && form.precio && Number(form.precio) >= 0;
  // Mismo criterio que el formulario de tarifas (P0.3): esperar, no dejar
  // guardar dos veces y enseñar el error aquí dentro.
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const enVuelo = useRef(false);
  async function guardarProducto() {
    if (!valid || enVuelo.current) return;
    enVuelo.current = true;
    setGuardando(true);
    setErrorGuardar(null);
    try {
      const error = await onSave(form, foto);
      if (error) setErrorGuardar(error);
    } catch {
      setErrorGuardar('No hemos podido hablar con el servidor. Inténtalo de nuevo.');
    } finally {
      enVuelo.current = false;
      setGuardando(false);
    }
  }
  // Con el guardado en vuelo no se cierra: su error no tendría dónde salir.
  const cerrar = () => { if (!enVuelo.current) onClose(); };
  const controlaStock = form.stock.trim() !== '';

  // `undefined` = no se ha tocado la foto; `null` = quitarla; File = subir esa.
  const [foto, setFoto] = useState<File | null | undefined>(undefined);
  const [fotoError, setFotoError] = useState<string | null>(null);
  // El preview de un fichero recién elegido es un object URL; se revoca al
  // cambiarlo o al cerrar, porque si no el navegador lo retiene hasta recargar.
  const [previewLocal, setPreviewLocal] = useState<string | null>(null);
  useEffect(() => () => { if (previewLocal) URL.revokeObjectURL(previewLocal); }, [previewLocal]);

  const fotoActual = foto === null ? null : (previewLocal ?? initial?.imagenUrl ?? null);

  function elegirFoto(file: File | undefined) {
    if (!file) return;
    if (!FOTO_TIPOS.includes(file.type)) { setFotoError('Formato no admitido. Usa PNG, JPG o WEBP.'); return; }
    if (file.size > FOTO_MAX_BYTES) { setFotoError('La foto no puede superar 5 MB.'); return; }
    setFotoError(null);
    setPreviewLocal(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(file); });
    setFoto(file);
  }

  function quitarFoto() {
    setPreviewLocal(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
    setFoto(null);
    setFotoError(null);
  }

  return (
    // ⚠️ `sheetClassName` explícito, con tope de alto y scroll propio. Con el
    // de por defecto —que no lleva ninguno de los dos— este formulario crecía
    // más que la ventana, y como el fondo es `fixed inset-0` no había nada que
    // desplazar: la mitad de arriba (el título, el aspa de cerrar y el campo
    // Nombre, que es obligatorio) quedaba FUERA de la pantalla y no se podía
    // dar de alta un artículo. El modal de planes de esta misma página ya lo
    // hacía bien; este se quedó con el default.
    <DashboardSheet
      open onClose={cerrar} label={initial ? 'Editar producto' : 'Nuevo producto'} closeOnBackdropClick={false}
      // ⚠️ `portal`, por lo mismo que el modal de tarifas de esta misma página
      // (ver el comentario de arriba): el contenedor del panel lleva la
      // animación `.panel-page-in`, cuyo `transform` crea un "containing block"
      // nuevo, así que el `fixed inset-0` del fondo deja de medirse contra la
      // ventana. Este modal no lo tenía, y con el tope de alto puesto seguía
      // saliéndose 96 px por arriba — medido a 1024×768.
      portal
      sheetClassName="bg-card rounded-2xl w-full max-w-md shadow-2xl flex flex-col max-h-[92vh]">
      <>
        <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-bold text-foreground">{initial ? 'Editar producto' : 'Nuevo producto'}</h2>
          <button onClick={cerrar} aria-label="Cerrar" className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div>
            <label htmlFor={`${uid}-1`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Nombre *</label>
            <input id={`${uid}-1`} value={form.nombre} onChange={e => set('nombre', e.target.value)}
              className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
              placeholder="Ej. Calcetines antideslizantes" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-2`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Precio (€) *</label>
              <input id={`${uid}-2`} value={form.precio} onChange={e => set('precio', e.target.value)} type="number" min="0" step="0.01"
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                placeholder="0.00" />
            </div>
            <div>
              <label htmlFor={`${uid}-3`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Categoría</label>
              <select id={`${uid}-3`} value={form.categoria} onChange={e => set('categoria', e.target.value)}
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand bg-card">
                <option value="SESION">Sesión</option>
                <option value="PACK">Pack</option>
                <option value="PRODUCTO">Producto</option>
                <option value="OTRO">Otro</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={`${uid}-desc`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Descripción</label>
            <input id={`${uid}-desc`} value={form.descripcion} onChange={e => set('descripcion', e.target.value)}
              className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
              placeholder="Se ve bajo el nombre en la caja" />
          </div>

          {/* ── Foto ─────────────────────────────────────────────────────────
              La ve la socia en la app y el mostrador en el catálogo de la
              caja. Un artículo sin foto no se rompe: la caja pinta su inicial,
              igual que hacía antes de que esto existiera. */}
          <div>
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Foto</span>
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl border border-border bg-muted/40 overflow-hidden shrink-0 flex items-center justify-center">
                {fotoActual
                  // eslint-disable-next-line @next/next/no-img-element -- foto subida por el estudio, no un asset conocido en build
                  ? <img src={fotoActual} alt="" className="w-full h-full object-cover" />
                  : <ImageIcon size={18} className="text-muted-foreground" />}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer py-2 px-3 rounded-xl border border-border text-[13px] font-semibold text-foreground hover:bg-muted">
                  {fotoActual ? 'Cambiar' : 'Subir foto'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
                    onChange={e => elegirFoto(e.target.files?.[0])} />
                </label>
                {fotoActual && (
                  <button type="button" onClick={quitarFoto}
                    className="py-2 px-3 rounded-xl border border-border text-[13px] font-semibold text-muted-foreground hover:bg-muted">
                    Quitar
                  </button>
                )}
              </div>
            </div>
            {fotoError
              ? <p className="mt-1.5 text-[11.5px] text-destructive">{fotoError}</p>
              : <p className="mt-1.5 text-[11.5px] text-muted-foreground">PNG, JPG o WEBP, hasta 5 MB. En la caja se ve cuadrada.</p>}
          </div>

          {/* ── Existencias ──────────────────────────────────────────────────
              Dejar el stock VACÍO significa que este artículo no lleva control
              (una clase, un servicio). No es lo mismo que poner 0, que es
              "agotado" y bloquea la venta. Se dice explícitamente porque es la
              confusión que más cuesta después. */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-stock`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Existencias</label>
              {/* ⚠️ Al EDITAR no se teclea: se mueve. Un stock que se
                  sobrescribe a mano no deja rastro —se pasaba de 3 a 300 sin
                  que nada lo registrara— y ese es el hueco por el que se tapa
                  una merma. Al CREAR sí se escribe: es el saldo de apertura,
                  y ahí empieza el libro. */}
              <input id={`${uid}-stock`} value={form.stock} onChange={e => set('stock', e.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric" readOnly={Boolean(initial)}
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand read-only:bg-muted/40 read-only:text-muted-foreground"
                placeholder="Sin control" />
            </div>
            <div>
              <label htmlFor={`${uid}-min`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Avisar por debajo de</label>
              <input id={`${uid}-min`} value={form.stockMinimo} onChange={e => set('stockMinimo', e.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric" disabled={!controlaStock}
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand disabled:opacity-40"
                placeholder="0" />
            </div>
          </div>
          <p className="-mt-2 text-[11.5px] text-muted-foreground">
            {!initial
              ? (controlaStock
                  ? 'Es el saldo de apertura. A partir de ahí, cada movimiento queda apuntado.'
                  : 'Vacío = sin control de existencias. Pon 0 solo si quieres marcarlo como agotado.')
              : (controlaStock
                  ? 'La caja descuenta cada venta y no deja vender por debajo de 0.'
                  : 'Este artículo no lleva control de existencias.')}
          </p>

          {initial && controlaStock && onMoverStock && (
            <button type="button" onClick={onMoverStock}
              className="w-full h-11 rounded-xl border border-border text-sm font-semibold text-foreground inline-flex items-center justify-center gap-2">
              <Boxes size={15} /> Entradas, mermas y recuento
            </button>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor={`${uid}-iva`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">IVA (%)</label>
              <input id={`${uid}-iva`} value={form.ivaPct} onChange={e => set('ivaPct', e.target.value.replace(/[^0-9.,]/g, ''))}
                inputMode="decimal"
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                placeholder="Del estudio" />
            </div>
            <div>
              <label htmlFor={`${uid}-sku`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Referencia</label>
              <input id={`${uid}-sku`} value={form.sku} onChange={e => set('sku', e.target.value)}
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                placeholder="SKU" />
            </div>
            <div>
              <label htmlFor={`${uid}-ean`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5 block">Cód. barras</label>
              <input id={`${uid}-ean`} value={form.codigoBarras} onChange={e => set('codigoBarras', e.target.value.replace(/[^0-9A-Za-z-]/g, ''))}
                className="w-full border border-border rounded-xl px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                placeholder="Opcional" />
            </div>
          </div>
          <p className="-mt-2 text-[11.5px] text-muted-foreground">
            El precio es CON IVA incluido. Deja el IVA vacío para usar el del estudio.
            El código de barras se puede escanear en la caja desde el buscador.
          </p>

          <div className="flex items-center gap-2.5">
            <InterruptorUI on={form.activo} onChange={v => set('activo', v)} ariaLabel="Producto activo" />
            <span className="text-sm font-medium text-foreground">Producto activo</span>
          </div>
        </div>
        {errorGuardar && (
          <p role="alert" className="shrink-0 px-6 pt-3 text-[13px] font-medium" style={{ color: 'var(--destructive)' }}>
            No se ha guardado: {errorGuardar}
          </p>
        )}
        <div className="shrink-0 flex gap-3 px-6 pb-6 pt-4 border-t border-border">
          {initial && onDelete && (
            // `border-destructive/30`, no un `#FECACA` fijo: ese rosa claro se
            // eligió para fondo claro y en modo oscuro dibujaba una línea
            // brillante alrededor del botón de borrar.
            <button onClick={onDelete}
              className="py-2.5 px-3 rounded-xl border border-destructive/30 text-sm font-semibold text-destructive hover:bg-destructive/10"
              title="Eliminar producto">
              <Trash2 size={15} />
            </button>
          )}
          <button onClick={cerrar} disabled={guardando} className="flex-1 py-2.5 rounded-xl border border-border text-sm font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40">Cancelar</button>
          <button onClick={() => void guardarProducto()} disabled={!valid || guardando} aria-busy={guardando}
            className="flex-1 py-2.5 rounded-xl text-sm font-bold text-brand-foreground transition-all disabled:opacity-40 aria-busy:opacity-100"
            style={{ backgroundColor: 'var(--brand)' }}>
            {guardando ? 'Guardando…' : initial ? 'Guardar cambios' : 'Crear producto'}
          </button>
        </div>
      </>
    </DashboardSheet>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Productos() {
  const { planesTarifa: planesConArchivados, addPlan, updatePlan, deletePlan, productosPOS, addProductoPOS, updateProductoPOS, deleteProductoPOS, suscripciones, tiposClase, refrescarTrasVentaPOS, dataLoaded } = useStudio();
  const [tab, setTab] = useState<Tab>('planes');
  useUrlSigueALaVista('tab', tab, 'planes');
  const [tipoTab, setTipoTab] = useState<TipoPlanTab>('MENSUAL');
  const [busqueda, setBusqueda] = useState('');
  const [planModal, setPlanModal] = useState<PlanTarifa | null | 'new'>(null);
  // «Hazlo conmigo» (P1.3): el tutorial pide un ejemplo de bono y esta pantalla
  // abre su «Nuevo» de siempre, en la pestaña de bonos, con el ejemplo en gris.
  const tutorial = useTutorial();
  const [conEjemplo, setConEjemplo] = useState(false);
  const ejemploPedido = tutorial?.ejemplo === 'bono';
  const soltarEjemplo = tutorial?.soltarEjemplo;
  useEffect(() => {
    if (!ejemploPedido || !soltarEjemplo) return;
    soltarEjemplo();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Responde a una petición del tutorial, que vive en otro sitio.
    setTab('planes');
    setTipoTab('BONO');
    setConEjemplo(true);
    setPlanModal('new');
  }, [ejemploPedido, soltarEjemplo]);
  // Borrar una tarifa no se confirmaba: un clic de más y desaparecía sin
  // preguntar ni avisar. El otro formulario sí confirmaba — misma acción
  // destructiva, dos comportamientos.
  // Los archivados (eliminados con historial) no se enseñan: siguen en BD solo
  // para las suscripciones y ventas que ya los usaron.
  const planesTarifa = useMemo(() => planesConArchivados.filter(p => !p.archivadoEn), [planesConArchivados]);
  const [borrando, setBorrando] = useState<PlanTarifa | null>(null);
  // El aviso de la pantalla, con su variante: un fallo en rojo y 8 s, no en la
  // píldora neutra de antes (P0.3). Lo pinta el `<Toast>` de siempre, que se
  // cierra solo.
  const [aviso, setAvisoEstado] = useState<{ mensaje: string; variant: ToastVariante } | null>(null);
  const setAviso = (mensaje: string) => setAvisoEstado({ mensaje, variant: 'exito' });
  const setAvisoError = (mensaje: string) => setAvisoEstado({ mensaje, variant: 'error' });
  const [posModal, setPosModal] = useState<ProductoPOS | null | 'new'>(null);
  // Libro de existencias del artículo abierto. Va aparte del modal para que
  // cerrar la hoja no cierre también la ficha del producto.
  const [stockDe, setStockDe] = useState<string | null>(null);

  // CONGELADO (feature-freeze PMF): oculta la pestaña "Productos POS" mientras POS
  // esté congelado. La pestaña "Tarifas" es core de facturación y se
  // mantiene. El bloque de contenido POS sigue en el archivo, solo deja de ser
  // alcanzable. Reactivar = quitar '/pos' de RUTAS_CONGELADAS en lib/frozen-features.ts.
  const posCongelado = esRutaCongelada('/pos');
  // productos_pos exige puede_mover_dinero() en RLS (mismo criterio que
  // ventas_pos) — sin este gate, un MANAGER (que sí puede ver /productos, no
  // está en BLOQUEADO_MANAGER) vería la pestaña POS el día que se reactive y
  // sus altas/ediciones fallarían en silencio contra la RLS.
  const mueveDinero = puedeMoverDinero(useRol());
  // «Tarjeta regalo» la ve quien ve finanzas (la RLS de sus tablas lo exige); el POS, quien mueve dinero.
  const verFinanzas = puedeVerFinanzas(useRol());
  // «Contratadas» enseña saldos, deudas y recibos: la ve quien ve finanzas,
  // igual que la pestaña «Pagos» de la ficha.
  const TABS = ([['planes', 'Catálogo'], ['contratadas', 'Contratadas'], ['regalo', 'Tarjeta regalo'], ['pos', 'Productos de la caja']] as const)
    .filter(([v]) => (v !== 'pos' || (!posCongelado && mueveDinero)) && ((v !== 'regalo' && v !== 'contratadas') || verFinanzas));
  // Tarifa por la que se filtra «Contratadas» (desde «La tienen» del catálogo).
  const [planContratadas, setPlanContratadas] = useState<string | null>(null);
  function verContratadasDe(planId: string) {
    setPlanContratadas(planId);
    setTab('contratadas');
  }

  // Count active suscripciones per plan
  const susCount = (planId: string) => suscripciones.filter(s => s.planId === planId && s.estado === 'ACTIVA').length;

  // Panel nuevo (interruptor `panelNuevo`): cifras de colores, tarjetas por tipo y
  // vacíos que enseñan. Apagado, la pantalla de siempre.
  const panelNuevo = usePanelNuevo();
  // Lista (como «Cuotas» de Bonsai) o tarjetas; se recuerda en este navegador.
  const [vistaPaquetes, setVistaPaquetes] = useVistaPaquetes();
  const [hoy] = useState(() => hoyEnEstudio());
  // Quién tiene cada tarifa AHORA (en vigor, personas distintas), para las tarjetas nuevas.
  const clientasDe = useMemo(() => clientasPorPlan(suscripciones, hoy), [suscripciones, hoy]);
  const cuantasPorTipo = useMemo(() => {
    const n: Record<TipoPlanTab, number> = { MENSUAL: 0, BONO: 0, PUNTUAL: 0 };
    for (const p of planesTarifa) if (p.tipo in n) n[p.tipo as TipoPlanTab] += 1;
    return n;
  }, [planesTarifa]);
  const coberturaDe = (plan: PlanTarifa) => {
    const nombres = tiposClase.filter(tc => (plan.tiposClaseIds ?? []).includes(tc.id)).map(tc => tc.nombre);
    return nombres.length === 0 ? 'Sirve para todas las clases' : `Solo para ${nombres.join(' · ')}`;
  };
  // Una cifra de arriba lleva a su tipo de tarifa.
  function verTipo(t: TipoPlanTab) {
    setTab('planes');
    setTipoTab(t);
    setBusqueda('');
  }

  async function savePlan(f: FormularioPlan): Promise<string | null> {
    // La derivación (qué caduca, qué se descarta, qué es null) vive en
    // lib/planes/formulario.ts y la comparte con el formulario de Configuración.
    const datos = formularioAPlan(f);
    const editando = planModal && planModal !== 'new';
    const res = editando ? await updatePlan(planModal.id, datos) : await addPlan(datos);
    // La tarifa SÍ se guardó pero no a qué clases da acceso: no es «no se ha
    // guardado». Se cierra el formulario (otro «Crear» haría otra igual) y se
    // dice lo que pasó, en rojo, porque hay algo que arreglar.
    if (!res.ok && 'filaEscrita' in res) {
      setPlanModal(null);
      setConEjemplo(false);
      setAvisoError(avisoCoberturaFallida({ nombre: datos.nombre, editando: !!editando, aLaVenta: datos.activo, desactivada: res.desactivada }));
      return null;
    }
    // El error lo enseña el formulario, que se queda abierto con lo escrito.
    if (!res.ok) return res.error;
    setPlanModal(null);
    setConEjemplo(false);
    // Lo que se dice tiene que ser lo que pasa: una tarifa guardada con
    // «Disponible para vender» apagado NO sale en la Caja ni en la web, y
    // «ya está a la venta» fue justo lo que dejó a una dueña sin su cuota en la
    // Caja sin saber por qué.
    setAviso(!datos.activo
      ? `"${datos.nombre}" guardada, pero NO está a la venta: no sale en la Caja ni en la web`
      : editando ? 'Tarifa actualizada' : `"${datos.nombre}" ya está a la venta`);
    return null;
  }

  async function savePos(d: PosFormData, foto: File | null | undefined): Promise<string | null> {
    // Campo vacío → `null`, no `0`. En existencias y en IVA los dos valores
    // significan cosas distintas: null es "no controla / hereda", 0 es
    // "agotado / exento". El formulario deja vacío a propósito y aquí NO se
    // colapsa.
    const numeroONulo = (v: string) => {
      const t = v.trim().replace(',', '.');
      if (t === '') return null;
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    };
    const fields = {
      nombre: d.nombre.trim(),
      precio: parseFloat(d.precio) || 0,
      categoria: d.categoria,
      activo: d.activo,
      descripcion: d.descripcion.trim() || null,
      sku: d.sku.trim() || null,
      codigoBarras: d.codigoBarras.trim() || null,
      stock: numeroONulo(d.stock),
      stockMinimo: numeroONulo(d.stockMinimo) ?? 0,
      ivaPct: numeroONulo(d.ivaPct),
    };
    const editandoPos = posModal && posModal !== 'new' ? posModal : null;
    // ⚠️ El id se decide AQUÍ y no dentro de `addProductoPOS` porque la foto lo
    // necesita: la RLS de Storage exige que el artículo ya exista para aceptar
    // la subida (`avatars_path_autorizado`), así que primero se crea la fila y
    // solo después se sube — con el id que acabamos de fijar.
    const id = editandoPos?.id ?? `pos-${uid()}`;
    const res = editandoPos
      ? await updateProductoPOS(id, fields)
      : await addProductoPOS(fields, id);
    if (!res.ok) return res.error;

    // La foto va aparte y DESPUÉS: si falla, el artículo ya existe y se avisa
    // de lo que ha fallado de verdad — no se pierde el alta entera por una
    // imagen, ni se anuncia un éxito que no ha ocurrido.
    if (foto !== undefined) {
      const r = foto === null ? await eliminarFotoProducto(id) : await subirFotoProducto(id, foto);
      if ('error' in r) { setAvisoError(`Guardado, pero la foto no ha subido: ${r.error}`); setPosModal(null); return null; }
      const url = 'url' in r ? r.url : null;
      const resFoto = await updateProductoPOS(id, { imagenUrl: url });
      if (!resFoto.ok) { setAvisoError(`Guardado, pero la foto no ha quedado enlazada: ${resFoto.error}`); setPosModal(null); return null; }
    }
    setPosModal(null);
    // Antes guardar un producto no decía nada: se cerraba y ya.
    setAviso(editandoPos ? 'Producto guardado' : `"${fields.nombre}" creado`);
    return null;
  }

  const PLAN_ICONS: Record<string, React.ElementType> = { MENSUAL: Repeat, BONO: Zap, PUNTUAL: Tag };

  async function ponerALaVenta(plan: PlanTarifa) {
    const res = await updatePlan(plan.id, { activo: true });
    if (res.ok) setAviso(`"${plan.nombre}" ya está a la venta`); else setAvisoError(res.error);
  }

  const planesFiltrados = planesTarifa
    .filter(p => p.tipo === tipoTab)
    .filter(p => p.nombre.toLowerCase().includes(busqueda.trim().toLowerCase()));

  return (
    <div data-tour="paquetes-vista" className="space-y-6">
      <Suspense fallback={null}><VistaDeLaUrl nombre="tab" onValor={v => { const t = v ?? 'planes'; if (TABS.some(([x]) => x === t)) setTab(t as Tab); }} /></Suspense>
      <PageHeader
        title="Membresías"
        description={tab === 'contratadas' ? 'Quién tiene cada cuota o bono, su saldo y su próximo cobro' : posCongelado ? 'Cuotas, bonos y clases sueltas' : 'Cuotas, bonos, clases sueltas y productos de la caja'}
        actions={mueveDinero && tab !== 'regalo' && tab !== 'contratadas' && (panelNuevo ? (
          // La acción principal, con el degradado del logo.
          <span data-tour={tab === 'planes' ? 'paquetes-crear' : undefined} className="inline-flex">
            <BotonVivo
              label={tab === 'planes' ? 'Crear tarifa' : 'Nuevo producto'}
              Icono={Plus}
              onClick={() => tab === 'planes' ? setPlanModal('new') : setPosModal('new')}
            />
          </span>
        ) : (
          <button
            data-tour={tab === 'planes' ? 'paquetes-crear' : undefined}
            onClick={() => tab === 'planes' ? setPlanModal('new') : setPosModal('new')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-brand-foreground text-sm font-bold transition-colors"
            style={{ backgroundColor: 'var(--brand)' }}
          >
            <Plus size={15} />
            {tab === 'planes' ? 'Crear' : 'Nuevo producto'}
          </button>
        ))}
      />

      {panelNuevo && tab !== 'contratadas' && <CifrasPaquetes planes={planesTarifa} suscripciones={suscripciones} verFinanzas={verFinanzas} onTipo={verTipo} />}

      {/* Tabs — la pestaña "Productos de la caja" queda oculta con POS congelado (solo
          se muestra la barra si hay más de una pestaña). */}
      {TABS.length > 1 && (
        <div data-vistas-en-menu className="flex max-w-full gap-1 overflow-x-auto bg-muted p-1 rounded-xl w-fit">
          {TABS.map(([v, l]) => (
            <button key={v} onClick={() => setTab(v)}
              className="zona-tactil shrink-0 whitespace-nowrap px-4 py-2 rounded-lg text-sm font-semibold transition-all"
              style={tab === v ? { backgroundColor: 'var(--card)', color: 'var(--foreground)', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' } : { color: 'var(--muted-foreground)' }}>
              {l}
            </button>
          ))}
        </div>
      )}

      {/* ── PLANES, en el panel nuevo ── */}
      {tab === 'planes' && planesTarifa.length === 0 && <AyudaDelPaso paso="tarifas" />}
      {tab === 'planes' && panelNuevo && (planesTarifa.length === 0 ? (
        // Sin ninguna tarifa: el vacío que enseña. Lleva las dos anclas del
        // tutorial de la pantalla (los tipos y la lista), que aquí son la misma caja.
        <div data-tour="paquetes-tipos">
          <div data-tour="paquetes-lista">
            <VacioPaquetes puedeCrear={mueveDinero} onCrear={() => setPlanModal('new')} />
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SelectorTipo
              valor={tipoTab}
              onCambio={setTipoTab}
              cuantas={cuantasPorTipo}
              etiquetas={ETIQUETA_TIPO_TAB}
            />
            <span className="sm:ml-auto"><SelectorVista valor={vistaPaquetes} onCambio={setVistaPaquetes} /></span>
            <label className="relative w-full sm:w-[260px]">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                value={busqueda}
                onChange={e => setBusqueda(e.target.value)}
                placeholder={`Buscar en ${TIPO_TABS.find(t => t.v === tipoTab)?.label.toLowerCase()}...`}
                aria-label={`Buscar en ${TIPO_TABS.find(t => t.v === tipoTab)?.label.toLowerCase()}`}
                className="h-10 tactil:h-11 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none focus:border-brand"
              />
            </label>
          </div>

          {cuantasPorTipo[tipoTab] === 0 ? (
            <div data-tour="paquetes-lista">
              <VacioPaquetes tipo={tipoTab} puedeCrear={mueveDinero} onCrear={() => setPlanModal('new')} />
            </div>
          ) : planesFiltrados.length === 0 ? (
            <EmptyState compacto titulo={`Sin resultados para "${busqueda}".`} />
          ) : vistaPaquetes === 'lista' ? (
            <div data-tour="paquetes-lista" className="space-y-2">
              <p className="text-[13px] font-semibold text-foreground">
                {planesFiltrados.length} {planesFiltrados.length === 1 ? (TIPO_TABS.find(t => t.v === tipoTab)?.singular ?? 'tarifa') : (TIPO_TABS.find(t => t.v === tipoTab)?.label.toLowerCase() ?? 'tarifas')}
              </p>
              <ListaPlanesNueva
                filas={planesFiltrados.map(plan => ({ plan, clientas: clientasDe.get(plan.id) ?? 0, cobertura: coberturaDe(plan) }))}
                mueveDinero={mueveDinero}
                onEditar={plan => setPlanModal(plan)}
                onBorrar={plan => setBorrando(plan)}
                onPonerALaVenta={plan => ponerALaVenta(plan)}
                onVerContratadas={verFinanzas ? plan => verContratadasDe(plan.id) : undefined}
              />
            </div>
          ) : (
            <div data-tour="paquetes-lista" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {planesFiltrados.map(plan => (
                <TarjetaPlanNueva
                  key={plan.id}
                  plan={plan}
                  clientas={clientasDe.get(plan.id) ?? 0}
                  cobertura={coberturaDe(plan)}
                  mueveDinero={mueveDinero}
                  onEditar={() => setPlanModal(plan)}
                  onBorrar={() => setBorrando(plan)}
                  onPonerALaVenta={() => ponerALaVenta(plan)}
                  onVerContratadas={verFinanzas ? () => verContratadasDe(plan.id) : undefined}
                />
              ))}
              {mueveDinero && (
                <TarjetaAnadir texto={`Añadir ${TIPO_TABS.find(t => t.v === tipoTab)?.singular ?? 'tarifa'}`} onClick={() => setPlanModal('new')} />
              )}
            </div>
          )}
        </>
      ))}

      {/* ── PLANES: Suscripciones / Bonos / Clases sueltas ── */}
      {tab === 'planes' && !panelNuevo && (
        <>
          <div data-tour="paquetes-tipos" className="flex items-center gap-2 flex-wrap">
            {TIPO_TABS.map(t => {
              const activo = tipoTab === t.v;
              const Icon = t.icon;
              return (
                <button key={t.v} onClick={() => setTipoTab(t.v)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all border"
                  style={activo
                    ? { backgroundColor: 'color-mix(in srgb, var(--brand) 10%, var(--card))', color: 'var(--brand-secondary)', borderColor: 'var(--brand)' }
                    : { borderColor: 'transparent', color: 'var(--muted-foreground)' }}>
                  <Icon size={14} />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="relative max-w-sm">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
              placeholder={`Buscar en ${TIPO_TABS.find(t => t.v === tipoTab)?.label.toLowerCase()}...`}
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-border text-sm text-foreground outline-none focus:border-brand bg-card"
            />
          </div>

          {planesTarifa.filter(p => p.tipo === tipoTab).length === 0 ? (
            <div data-tour="paquetes-lista">
            <EmptyState
              icono={Package}
              escena="productos"
              titulo={`Aún no tienes ${TIPO_TABS.find(t => t.v === tipoTab)?.label.toLowerCase()}`}
              descripcion={mueveDinero
                ? 'Crea uno nuevo o cambia de pestaña para ver otro tipo.'
                : 'Cambia de pestaña para ver otro tipo. Crearlos es cosa del propietario o de recepción.'}
              cta={mueveDinero
                ? { label: `Añadir ${TIPO_TABS.find(t => t.v === tipoTab)?.singular ?? 'plan'}`, onClick: () => setPlanModal('new') }
                : undefined}
            />
            </div>
          ) : planesFiltrados.length === 0 ? (
            <EmptyState compacto titulo={`Sin resultados para "${busqueda}".`} />
          ) : (
          <div data-tour="paquetes-lista" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {planesFiltrados.map(plan => {
            const c = TIPO_COLOR[plan.tipo] ?? TIPO_COLOR.MENSUAL;
            const Icon = PLAN_ICONS[plan.tipo] ?? Tag;
            const count = susCount(plan.id);
            return (
              <div key={plan.id} className="bg-card rounded-2xl border border-border p-5 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: c.bg }}>
                      <Icon size={16} style={{ color: c.text }} />
                    </div>
                    <div>
                      <p className="font-bold text-foreground text-sm leading-tight">{plan.nombre}</p>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full mt-0.5 inline-block"
                        style={{ backgroundColor: c.bg, color: c.text }}>
                        {TIPO_LABEL[plan.tipo]}
                      </span>
                    </div>
                  </div>
                  {/* Las tarifas son dinero: la RLS de `planes_tarifa` exige
                      `puede_mover_dinero()` (PROPIETARIO o RECEPCION). Un
                      MANAGER llega a esta pantalla —/productos no está en
                      BLOQUEADO_MANAGER— y podía pulsar estos botones para
                      nada: el UPDATE se quedaba en cero filas y la pantalla
                      decía «Tarifa actualizada». Ofrecer lo que la cerradura
                      ya prohíbe es la mitad del bug; la otra mitad (dejar de
                      mentir cuando falla) está en `dbUpdatePlanTarifa`.
                      Leer sí puede: la lista se queda. */}
                  {mueveDinero && (
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => setPlanModal(plan)} aria-label="Editar plan"
                      className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground transition-colors">
                      <Pencil size={14} />
                    </button>
                    <button onClick={() => setBorrando(plan)} aria-label="Eliminar plan"
                      className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </div>
                  )}
                </div>

                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-2xl font-extrabold text-foreground">{fmt(plan.precio)} €</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {plan.tipo === 'MENSUAL' ? `al ${nombrePeriodo(plan)}` : plan.sesiones ? `${plan.sesiones} ${plan.sesiones > 1 ? 'sesiones' : 'sesión'}` : 'por sesión'}
                    </p>
                    {/* Una matrícula que solo se ve abriendo la tarifa es una
                        matrícula que se olvida de cobrar. */}
                    {plan.esPrueba && (
                      <p className="text-xs font-medium text-foreground mt-0.5">
                        Clase de prueba · solo primera visita, en el widget
                      </p>
                    )}
                    {(plan.matricula ?? 0) > 0 && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        + {fmt(plan.matricula ?? 0)} € de matrícula la primera vez
                      </p>
                    )}
                    {/* La caducidad no se veía en ningún sitio: había que abrir el
                        plan para saber si el bono expira, y hasta ahora ni eso. */}
                    {plan.tipo !== 'MENSUAL' && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {plan.validezDias ? `Caduca a los ${plan.validezDias} días` : 'Sin caducidad'}
                      </p>
                    )}
                    {/* A qué clases sirve, sin abrir la tarifa. Venía de la
                        antigua tabla «Planes y tarifas» de Configuración, que se
                        ha quitado: con ocho o diez tarifas, lo que separa un bono
                        de Reformer de una fuga de ingresos no puede quedar
                        escondido dentro de cada una. */}
                    <p className="text-xs text-muted-foreground mt-0.5" data-testid="cobertura-plan">
                      {(() => {
                        const nombres = tiposClase
                          .filter(tc => (plan.tiposClaseIds ?? []).includes(tc.id))
                          .map(tc => tc.nombre);
                        return nombres.length === 0 ? 'Sirve para todas las clases' : `Solo para ${nombres.join(' · ')}`;
                      })()}
                    </p>
                    {plan.ofertaHasta && (
                      <p className="text-xs font-semibold mt-0.5" style={{ color: 'var(--warning)' }}>
                        Oferta hasta {formatFechaLarga(plan.ofertaHasta)}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="flex items-center gap-1 text-muted-foreground">
                      <Users size={12} />
                      <span className="text-sm font-semibold text-foreground">{count}</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">activos</p>
                  </div>
                </div>

                {plan.descripcion && (
                  <p className="text-xs text-muted-foreground border-t border-muted pt-3">{plan.descripcion}</p>
                )}

                {plan.activo ? (
                  <div className="flex items-center gap-1.5">
                    <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--success)' }} />
                    <span className="text-xs font-medium" style={{ color: 'var(--success)' }}>A la venta</span>
                  </div>
                ) : (
                  // Un borrador (el que crea el alta, con precio 0) y una tarifa
                  // retirada se ven igual en la lista, pero en la Caja y en la web
                  // NO existen. Con un «Inactivo» pequeño y gris nadie lo notaba.
                  <div data-testid="plan-sin-vender" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2">
                    <span className="text-xs font-medium text-foreground">
                      {plan.precio > 0 ? 'No está a la venta: no sale en la Caja ni en la web' : 'Borrador: ponle precio y ponla a la venta'}
                    </span>
                    {mueveDinero && plan.precio > 0 && (
                      <button
                        type="button"
                        onClick={() => ponerALaVenta(plan)}
                        className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-brand-foreground hover:opacity-90"
                      >
                        Ponerla a la venta
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Add card — solo para quien puede escribir tarifas (ver el
              comentario de los botones de editar/eliminar). */}
          {mueveDinero && (
          <button onClick={() => setPlanModal('new')}
            className="bg-card rounded-2xl border-2 border-dashed border-border p-5 flex flex-col items-center justify-center gap-2 text-muted-foreground hover:border-brand hover:text-brand-medio transition-colors min-h-[160px]">
            <Plus size={20} />
            <span className="text-sm font-semibold">Añadir</span>
          </button>
          )}
          </div>
          )}
        </>
      )}

      {/* ── TARJETA REGALO ── */}
      {tab === 'contratadas' && verFinanzas && (
        <MembresiasContratadas
          avisos={{ ok: setAviso, error: setAvisoError }}
          planId={planContratadas}
          onPlanId={setPlanContratadas}
        />
      )}

      {tab === 'regalo' && <PanelRegalo />}

      {/* ── PRODUCTOS POS ── */}
      {/* Con el panel nuevo, sin productos: la pantalla vacía que enseña (Bonsai A4). */}
      {tab === 'pos' && panelNuevo && dataLoaded && productosPOS.length === 0 && (
        <PantallaVacia
          imagen="paquetes"
          tono="magenta"
          Icono={ShoppingBag}
          titulo="Vende algo más que clases"
          texto="Lo que añadas aquí se cobra en la Caja, junto con los bonos y las clases sueltas, y queda apuntado con lo demás."
          ejemplos={[
            { accion: 'Agua o una bebida', cuando: 'para quien sale de clase' },
            { accion: 'Calcetines antideslizantes', cuando: 'que te piden en la sala' },
            { accion: 'Una toalla o una esterilla', cuando: 'con su precio y su categoría' },
          ]}
          accion={{ label: 'Añadir mi primer producto', onClick: () => setPosModal('new'), Icono: Plus }}
        />
      )}
      {tab === 'pos' && !(panelNuevo && dataLoaded && productosPOS.length === 0) && (
        <div className="bg-card rounded-2xl border border-border overflow-hidden">
          {productosPOS.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-semibold text-foreground">Aún no hay productos POS</p>
              <p className="text-[13px] text-muted-foreground mt-1">Añade productos (agua, toallas, packs…) para venderlos en el terminal.</p>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <table className="w-full text-sm hidden sm:table">
                <thead>
                  <tr className="bg-muted border-b border-border">
                    {['Producto', 'Categoría', 'Precio', 'Estado', ''].map(h => (
                      <th key={h} className="text-left px-5 py-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-muted">
                  {productosPOS.map(p => {
                    const c = CAT_COLOR[p.categoria] ?? CAT_COLOR.OTRO;
                    return (
                      <tr key={p.id} className="hover:bg-muted transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: c.bg }}>
                              <ShoppingBag size={14} style={{ color: c.text }} />
                            </div>
                            <span className="font-semibold text-foreground">{p.nombre}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ backgroundColor: c.bg, color: c.text }}>
                            {CAT_LABEL[p.categoria]}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-bold text-foreground">{fmt(p.precio)} €</td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.activo ? 'var(--success)' : 'var(--muted-foreground)' }} />
                            <span className="text-xs font-medium" style={{ color: p.activo ? 'var(--success)' : 'var(--muted-foreground)' }}>
                              {p.activo ? 'Activo' : 'Inactivo'}
                            </span>
                          </div>
                          <EtiquetaStock stock={p.stock} minimo={p.stockMinimo} />
                        </td>
                        <td className="px-5 py-3.5">
                          <button onClick={() => setPosModal(p)} aria-label="Editar producto"
                            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground transition-colors">
                            <Pencil size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Mobile cards */}
              <div className="sm:hidden divide-y divide-muted">
                {productosPOS.map(p => {
                  const c = CAT_COLOR[p.categoria] ?? CAT_COLOR.OTRO;
                  return (
                    <button key={p.id} onClick={() => setPosModal(p)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-muted transition-colors">
                      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: c.bg }}>
                        <ShoppingBag size={14} style={{ color: c.text }} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground text-[13px] truncate" title={p.nombre}>{p.nombre}</p>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ backgroundColor: c.bg, color: c.text }}>
                            {CAT_LABEL[p.categoria]}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: p.activo ? 'var(--success)' : 'var(--muted-foreground)' }}>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.activo ? 'var(--success)' : 'var(--muted-foreground)' }} />
                            {p.activo ? 'Activo' : 'Inactivo'}
                          </span>
                          <EtiquetaStock stock={p.stock} minimo={p.stockMinimo} />
                        </div>
                      </div>
                      <span className="font-bold text-foreground text-[14px] shrink-0">{fmt(p.precio)} €</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="p-4 border-t border-border">
            <button onClick={() => setPosModal('new')}
              className="flex items-center gap-2 text-sm font-semibold text-brand-medio hover:text-[#6E9E0A] transition-colors">
              <Plus size={14} />
              Añadir producto
            </button>
          </div>
        </div>
      )}

      {/* Modals */}
      {planModal && (
        <PlanModal
          initial={planModal !== 'new' ? planModal : undefined}
          tipoInicial={tipoTab}
          tiposClase={tiposClase}
          otrasTarifas={planesTarifa}
          // Sin cast: el `as Parameters<...>` que había aquí silenciaba
          // cualquier desajuste futuro entre el formulario y el guardado —
          // justo el tipo de silencio que dejó a esta pantalla sin caducidad.
          onSave={savePlan}
          onClose={() => { setPlanModal(null); setConEjemplo(false); }}
          ejemplo={conEjemplo && planModal === 'new' ? EJEMPLOS.bono : undefined}
          yaVendida={planModal !== 'new' && !!planModal && suscripciones.some(s => s.planId === planModal.id)}
          nuevo={panelNuevo}
        />
      )}
      <ConfirmDialog
        open={borrando !== null}
        onOpenChange={o => !o && setBorrando(null)}
        titulo="¿Eliminar esta tarifa?"
        destructivo
        descripcion={borrando
          ? (susCount(borrando.id) > 0
              // Decir cuántas la tienen contratada ANTES de borrar: el recuento
              // ya se calculaba para pintarlo en la tarjeta, pero no se usaba
              // para avisar en el único momento en que importa.
              ? `"${borrando.nombre}" la tienen contratada ${susCount(borrando.id)} cliente${susCount(borrando.id) !== 1 ? 's' : ''}. Seguirán con su plan y se les seguirá cobrando; se archiva: desaparece del catálogo y no se puede vender más, pero conserva su historial.`
              : `"${borrando.nombre}" dejará de estar a la venta. No la tiene contratada nadie.`)
          : ''}
        textoConfirmar="Eliminar"
        onConfirm={async () => {
          if (borrando) {
            const res = await deletePlan(borrando.id);
            if (res.ok) setAviso(res.archivado ? `"${borrando.nombre}" archivado: ya no se vende y sus clientes conservan su plan` : `"${borrando.nombre}" eliminado`); else setAvisoError(res.error);
          }
          setBorrando(null);
        }}
      />
      {aviso && <Toast message={aviso.mensaje} variant={aviso.variant} onDismiss={() => setAvisoEstado(null)} />}
      {stockDe && (
        <HojaStock
          productoId={stockDe}
          onCerrar={() => setStockDe(null)}
          onCambio={refrescarTrasVentaPOS}
        />
      )}
      {posModal && (
        <PosModal
          initial={posModal !== 'new' ? posModal : undefined}
          onSave={savePos}
          onClose={() => setPosModal(null)}
          onMoverStock={posModal !== 'new' && posModal ? () => setStockDe(posModal.id) : undefined}
          onDelete={posModal !== 'new' && posModal ? async () => {
            const res = await deleteProductoPOS(posModal.id);
            if (!res.ok) { setAvisoError(res.error); return; }
            setPosModal(null);
          } : undefined}
        />
      )}
    </div>
  );
}
