'use client';

// Crear y editar una tarifa (cuota, bono o clase suelta), a página entera. Se ha movido aquí desde
// app/(dashboard)/productos/page.tsx sin cambiar lo que valida ni lo que guarda.

import { useState, useId, useEffect, useRef } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { authHeader } from '@/lib/api-client';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { textoApagado } from './aviso-apagar-clase-fija';
import type { FijasPorConfirmar } from '@/lib/supabase-data';
import { Interruptor as InterruptorUI } from '@/components/ui/interruptor';
import type { Ejemplo } from '@/lib/ayuda/ejemplos';
import type { PlanTarifa, TipoPlan } from '@/lib/types';
import { cn } from '@/lib/utils';
import { cicloInicialDe, nombrePeriodo } from '@/lib/bono-logic';
import { textosCompartidas } from '@/lib/planes/reparto-texto';
import { AVISO_RETIRA_DE_LA_VENTA, publicable, retiraDeLaVenta, ventaCerrada } from '@/lib/planes/venta-cerrada';
import { useStudio } from '@/lib/studio-context';
import {
  planVacio, planAFormulario, erroresPlan, precioANumero,
  resumenCondicionesPlan, totalReparto, NOMBRE_TIPO_PLAN, EXPLICACION_TIPO_PLAN, PERIODICIDADES_CUOTA, tipoSugeridoPorNombre, tarifaDuplicada, precioSospechoso, agruparTiposClase,
  type FormularioPlan, type CampoPlan, puedeContarSinReparto, esBonoCombinado, sesionesDeFila } from '@/lib/planes/formulario';
import { ventaAnticipadaActiva } from '@/lib/billing/inicio-servicio';
import { Bloque, Lateral, PaginaEdicion, campoPn } from '@/components/membresias/polaris';

function fmt(n: number) { return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

/** Una opción de un radiogroup en tarjeta. */
const opcionCls = (puesta: boolean) => cn(
  'text-left rounded-[var(--pn-radio-control,0.75rem)] border p-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  puesta ? 'border-foreground bg-muted' : 'border-border hover:bg-muted',
);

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

const CAJA = cn(campoPn, 'py-2');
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
function Interruptor({ activo, onChange, labelledBy, describedBy, disabled }: {
  activo: boolean; onChange: (v: boolean) => void; labelledBy: string; describedBy?: string; disabled?: boolean;
}) {
  return <InterruptorUI on={activo} onChange={onChange} labelledBy={labelledBy} describedBy={describedBy} disabled={disabled} />;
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

/** «Si lo compra hoy, vale hasta el 27 de enero de 2027, incluido»: el mismo cálculo con el que se entrega. */
function ejemploCaducidad(f: FormularioPlan, ahoraISO: string): string | undefined {
  const dias = /^\d{1,4}$/.test(f.validezDias.trim()) ? Number(f.validezDias) : 0;
  const { fechaFin } = dias > 0 ? cicloInicialDe({ tipo: 'BONO', sesiones: 1, validezDias: dias }, ahoraISO) : { fechaFin: null };
  if (!fechaFin) return undefined;
  const dia = new Date(`${fechaFin}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `Si lo compra hoy, vale hasta el ${dia}, incluido.`;
}

/**
 * Cómo va a quedar, mientras se escribe.
 *
 * Es la misma información que la clienta verá en la tienda, así que enseña los
 * huecos: sin nombre pone «Sin nombre» en vez de no pintar nada, porque un
 * resumen que se calla no avisa de que falta algo.
 */
function ResumenPlan({ form, tiposClase, cerrada }: { form: FormularioPlan; tiposClase: { id: string; nombre: string }[]; cerrada: boolean }) {
  const precio = precioANumero(form.precio);
  const nombres = tiposClase.filter(tc => form.tiposClaseIds.includes(tc.id)).map(tc => tc.nombre);
  const reparto = form.tipo === 'PUNTUAL' ? null : form.reparto;
  return (
    <div className="border-b border-border pb-4">
      <p className="text-[13px] font-semibold text-foreground mb-2">Así lo verá tu cliente</p>
      <div className="rounded-[var(--pn-radio-tarjeta,1rem)] bg-card border border-border p-4 shadow-[var(--pn-sombra-tarjeta)]">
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
        {reparto && (
          <div className="mt-3 pt-3 border-t border-border space-y-3" data-testid="resumen-reparto">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">{form.tipo === 'BONO' ? 'Se paga una vez' : 'Se cobra hoy'}</p>
              <p className="text-[13px] text-foreground">
                {Number.isFinite(precio) && form.precio.trim() ? `${fmt(precio)} €` : '—'}{form.tipo === 'BONO'
                  ? ' en un solo pago. No se renueva ni se vuelve a cobrar.'
                  : ' en un solo cobro, o la parte proporcional si la tienes activada.'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                Incluye {totalReparto(reparto)} {totalReparto(reparto) === 1 ? 'sesión' : 'sesiones'}
              </p>
              <ul className="space-y-1">
                {reparto.map(g => {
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
        {!reparto && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Sirve para</p>
          <p className="text-[13px] text-foreground">
            {nombres.length === 0 ? 'Todas tus clases' : nombres.join(' · ')}
          </p>
        </div>
        )}
      </div>
      {!form.activo && !cerrada && (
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
  set: (k: 'bajaPreavisoDias' | 'controlaCapacidad' | 'plazaFijaConReparto' | 'inicioServicio', v: string | boolean) => void;
  planId?: string;
  uid: string;
  visible: string | undefined;
  tocar: () => void;
}) {
  const [d, setD] = useState<DisponibilidadPanel | null>(null);
  const { studio } = useStudio();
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
            <InterruptorUI on={!!form.plazaFijaConReparto} onChange={v => set('plazaFijaConReparto', v)} labelledBy={`${uid}-fija-tx`} />
            <div>
              <span id={`${uid}-fija-tx`} onClick={() => set('plazaFijaConReparto', !form.plazaFijaConReparto)}
                className="text-sm font-medium text-foreground cursor-pointer select-none">Permitir clase fija</span>
              <p className="text-[12px] text-muted-foreground mt-0.5">
                {form.plazaFijaConReparto
                  ? 'Cada fecha gasta una sesión de su actividad, por orden de fecha. Sin sesiones ese periodo, la fecha queda pendiente: no ocupa sitio y no se gasta ningún bono. Si se da de baja, la clase fija termina; al reactivarla hay que dársela otra vez.'
                  : 'Apagado: con esta cuota se reserva clase a clase. Al encenderlo, las clases fijas que ya tengan sus clientas empiezan a reservarse y a gastar sesiones.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {(conReparto || puedeContarSinReparto(form)) && (
        <div>
          <div className="flex items-start gap-2.5">
            <InterruptorUI on={form.controlaCapacidad} onChange={v => set('controlaCapacidad', v)} labelledBy={`${uid}-capacidad-tx`} />
            <div>
              <span id={`${uid}-capacidad-tx`} onClick={() => set('controlaCapacidad', !form.controlaCapacidad)}
                className="text-sm font-medium text-foreground cursor-pointer select-none">Vender solo si caben en el calendario</span>
              <p className="text-[12px] text-muted-foreground mt-0.5">
                Cada sesión de la cuota se cuenta una sola vez contra las plazas reales de las clases publicadas, junto a las demás cuotas que lo tengan
                encendido (o repartidas por actividad), descontando plazas fijas y el margen para recuperaciones y sueltas. Es la misma regla en web, widget,
                mostrador y ficha. «Disponible para vender» sigue siendo tu cierre manual.{conReparto ? '' : ' Solo con tope semanal se cuentan 6 semanas.'}
              </p>
              {ventaAnticipadaActiva() && form.controlaCapacidad && form.periodicidadMeses === '1' && (
                <div className="mt-2">
                  <label htmlFor={`${uid}-inicio-servicio`} className="text-[12px] font-medium text-foreground">Empieza a partir del (venta anticipada)</label>
                  <input id={`${uid}-inicio-servicio`} type="date" value={form.inicioServicio} onChange={e => set('inicioServicio', e.target.value)}
                    className="mt-1 block rounded-md border border-border bg-background px-2 py-1 text-sm" />
                  <p className="text-[12px] text-muted-foreground mt-0.5">
                    Quien compre antes paga al comprar, ocupa plaza desde ese día y no puede reservar con la cuota hasta entonces. Solo se vende online hasta que llegue. Revisa la factura con tu gestoría.
                  </p>
                </div>
              )}
              {/* I-117: el máximo de clases va por mes natural y el aforo por periodo de cobro; solo cuadran cobrando el día 1. */}
              {form.controlaCapacidad && studio && !studio.cobroDia1Activo && (
                <p role="status" data-testid="aforo-sin-cobro-dia-1" className="text-[12px] text-warning mt-1">
                  Para que el cálculo cuadre, cobra las cuotas el día 1 (Configuración → Cobros). Si no, una clienta puede usar el máximo de dos meses dentro de un mismo periodo y contarse de menos.
                </p>
              )}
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

export function EditorTarifa({ initial, tiposClase, tipoInicial, otrasTarifas, onSave, onClose, yaVendida = false, ejemplo }: {
  initial?: PlanTarifa;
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
  onSave: (f: FormularioPlan, huellaFijas?: string) => Promise<string | FijasPorConfirmar | null>;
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
  /** El cambio afecta a reservas ya hechas: hasta que se confirme no se guarda nada. */
  const [porConfirmar, setPorConfirmar] = useState<FijasPorConfirmar | null>(null);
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

  const set = (k: keyof FormularioPlan, v: string | boolean | string[] | FormularioPlan['reparto']) => setForm(f => ({ ...f, [k]: v }));
  const { studio } = useStudio();
  const bonoCombinado = esBonoCombinado(form);
  // Con la venta de bonos combinados cerrada, ni «Disponible para vender» ni «Asignable desde el panel» lo venden.
  const cerrada = ventaCerrada({ tipo: form.tipo, repartoSesiones: form.reparto }, studio?.bonosCombinadosVentaAbierta);
  // Y uno nuevo se guarda en borrador, diga lo que diga el formulario: el interruptor sale apagado y sin poder tocarse.
  const sePublica = publicable({ tipo: form.tipo, repartoSesiones: form.reparto }, studio?.bonosCombinadosVentaAbierta, initial);
  const aLaVenta = form.activo && sePublica;
  // Convertir en combinado algo que hoy se vende lo dejaría oculto: no se guarda.
  const retira = retiraDeLaVenta({ tipo: form.tipo, repartoSesiones: form.reparto }, studio?.bonosCombinadosVentaAbierta, initial);
  const conReparto = form.tipo !== 'PUNTUAL' && form.reparto !== null;
  // Un bono puede repartir por actividad si el estudio lo tiene encendido; el que ya lo hacía se puede seguir editando.
  const bonosCombinados = studio?.bonosCombinadosActivo === true || (initial?.tipo === 'BONO' && !!initial.repartoSesiones);
  const [ahoraISO] = useState(() => new Date().toISOString());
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
    sesiones: form.tipo === 'BONO' && !conReparto, validezDias: form.tipo !== 'MENSUAL',
    matricula: form.matricula.trim() !== '',
    esPrueba: form.tipo !== 'MENSUAL' && !conReparto,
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
      reparto: tipo === 'BONO' && !bonosCombinados ? null : f.reparto,
    }));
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
    if (retira) {
      setErrorGuardar(AVISO_RETIRA_DE_LA_VENTA);
      return;
    }
    void enviar();
  }

  /** `huella`: lo que el estudio acaba de confirmar. */
  async function enviar(huella?: string) {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setGuardando(true);
    setErrorGuardar(null);
    try {
      const datos = { ...form, activo: aLaVenta };
      const r = await onSave(modoClases === 'todas' && !conReparto ? { ...datos, tiposClaseIds: [] } : datos, huella);
      if (typeof r === 'string') setErrorGuardar(r);
      else if (r) setPorConfirmar(r);
    } catch {
      // Una promesa rota no puede dejar el botón en «Guardando…» para siempre.
      setErrorGuardar('No hemos podido hablar con el servidor. Inténtalo de nuevo.');
    } finally {
      enVuelo.current = false;
      setGuardando(false);
    }
  }

  const esBono = form.tipo === 'BONO';
  const puedeRepartir = form.tipo === 'MENSUAL' || (esBono && bonosCombinados);
  const nombresTipo = new Map(tiposClase.map(tc => [tc.id, tc.nombre]));
  const tipoSugerido = tipoSugeridoPorNombre(form.nombre, form.tipo);
  const repetida = initial ? null : tarifaDuplicada(form.nombre, form.tipo, otrasTarifas);
  const precioRaro = precioSospechoso(form.precio, form.tipo, otrasTarifas, initial?.id);
  return (
    <PaginaEdicion
      etiqueta={initial ? 'Editar tarifa' : 'Nueva tarifa'}
      seccion="Membresías"
      miga={initial ? initial.nombre : 'Nueva tarifa'}
      sucio={sucio}
      guardando={guardando}
      textoGuardar={initial ? 'Guardar cambios' : `Crear ${NOMBRE_TIPO_PLAN[form.tipo].toLowerCase()}`}
      onGuardar={guardar}
      onSalir={onClose}
      pie={<>
        {/* Un botón que no hace nada y no dice por qué desespera: si el campo que falla no está en pantalla, se dice aquí. */}
        {intentado && !guardable && !camposConErrorVisibles && <p role="alert" className="mx-auto max-w-[951px] text-[13px] font-medium text-destructive">{Object.values(errores)[0]}</p>}
        {errorGuardar && <p role="alert" className="mx-auto max-w-[951px] text-[13px] font-medium text-destructive">No se ha guardado: {errorGuardar}</p>}
      </>}
      lateral={<>
        <Lateral titulo="Estado">
          <div className="flex items-center justify-between gap-3">
            <span id={`${uid}-activo-tx`} onClick={() => sePublica && set('activo', !form.activo)} className={cn('select-none text-[13px] font-medium text-foreground', sePublica && 'cursor-pointer')}>Disponible para vender</span>
            <Interruptor activo={retira ? inicial.activo : aLaVenta} disabled={!sePublica} onChange={v => set('activo', v)} labelledBy={`${uid}-activo-tx`} describedBy={`${uid}-activo-ayuda`} />
          </div>
          <p id={`${uid}-activo-ayuda`} className="mt-1.5 text-[12px] text-muted-foreground">
            {retira
              ? AVISO_RETIRA_DE_LA_VENTA
              : !sePublica
              ? 'La venta de bonos combinados está cerrada. Se guarda sin poner a la venta: cuando se abra, actívalo aquí.'
              : cerrada
              ? 'La venta de bonos combinados está cerrada: ahora no se puede comprar ni asignar, aunque lo actives. Quien ya lo tenga lo conserva y lo sigue usando con normalidad.'
              : form.activo
                ? 'Tus clientes pueden comprarlo desde la web y desde el mostrador.'
                : 'Nadie nuevo puede comprarlo. Quien ya lo tenga lo conserva y lo sigue usando con normalidad.'}
          </p>
          {!form.activo && !retira && (
            <>
              <div className="mt-3 flex items-center justify-between gap-3">
                <span id={`${uid}-interna-tx`} onClick={() => set('ventaInterna', !form.ventaInterna)} className="cursor-pointer select-none text-[13px] font-medium text-foreground">Asignable desde el panel</span>
                <Interruptor activo={form.ventaInterna} onChange={v => set('ventaInterna', v)} labelledBy={`${uid}-interna-tx`} />
              </div>
              <p className="mt-1.5 text-[12px] text-muted-foreground">
                {form.ventaInterna && !cerrada
                  ? 'No se ve en la web ni en la app, pero tu equipo puede dársela a una clienta, con su cobro y sus límites de siempre.'
                  : 'Tampoco tu equipo puede asignarla.'}
              </p>
            </>
          )}
        </Lateral>
        <ResumenPlan form={form} tiposClase={tiposClase} cerrada={cerrada} />
      </>}
    >
          {ejemplo && (
            <p data-testid="banda-ejemplo" className="rounded-[var(--pn-radio-control,0.75rem)] border border-dashed border-border bg-muted px-3.5 py-2.5 text-[13px] leading-snug text-foreground">
              {ejemplo.banda}
            </p>
          )}
          <h1 className="text-[20px] font-semibold text-foreground">{initial ? 'Editar tarifa' : 'Nueva tarifa'}</h1>

              <Bloque titulo="¿Qué tipo de tarifa es?">
                <div role="radiogroup" aria-label="Tipo de tarifa" className="grid gap-2 sm:grid-cols-3">
                  {(['MENSUAL', 'BONO', 'PUNTUAL'] as TipoPlan[]).map(t => (
                    <button key={t} type="button" role="radio" aria-checked={form.tipo === t} onClick={() => cambiarTipo(t)} className={opcionCls(form.tipo === t)}>
                      <span className="block text-[13px] font-semibold text-foreground max-md:text-[15px]">{NOMBRE_TIPO_PLAN[t]}</span>
                      <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">{EXPLICACION_TIPO_PLAN[t]}</span>
                    </button>
                  ))}
                </div>
              </Bloque>

              <Bloque titulo="Nombre y descripción">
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
                  ayuda={form.tipo === 'MENSUAL' && conReparto
                    ? 'Si dice cuántas clases lleva («2 de Reformer + 2 de Yoga al mes»), también resume la cuota en «Mi cuenta».'
                    : 'El argumento de venta, no las condiciones: esas las redacta Tentare sola ahí al lado.'}>
                  {p => (
                    <textarea {...p} value={form.descripcion} onChange={e => set('descripcion', e.target.value)}
                      rows={2} className={cn(CAJA, 'border-border resize-none')}
                      placeholder="Ej. Perfecto para empezar con Reformer." />
                  )}
                </Campo>
              </Bloque>

              <Bloque titulo="Precio">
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
                              puesto ? 'border-foreground bg-muted text-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                            )}>
                            {op.etiqueta}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Bloque>

              <Bloque titulo="Condiciones">
                {/* Solo lo que aplica al tipo elegido. Un mensual no tiene
                    sesiones ni caduca por días; una clase suelta es una
                    sesión por definición y no se pregunta. */}
                {form.tipo !== 'MENSUAL' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {bonoCombinado && (
                      <div data-testid="total-combinado">
                        <p className="mb-1.5 text-sm font-medium text-foreground">Sesiones que incluye</p>
                        <p className="py-2 text-sm text-foreground"><b className="tabular-nums">{totalReparto(form.reparto)}</b> en total</p>
                        <p className="mt-1.5 text-[12px] text-muted-foreground">Es la suma de lo que repartes abajo, en «Clases incluidas».</p>
                      </div>
                    )}
                    {esBono && !conReparto && (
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
                      id={`${uid}-validez`} etiqueta="Caducidad" error={visible('validezDias')} obligatorio={bonoCombinado}
                      ayuda={bonoCombinado
                        ? ejemploCaducidad(form, ahoraISO) ?? 'Empieza a contar cuando lo compra.'
                        : 'Empieza a contar cuando lo compra. Vacío = no caduca.'}>
                      {p => (
                        <div className="flex items-center gap-2">
                          <input {...p} value={form.validezDias} onChange={e => set('validezDias', e.target.value)}
                            onBlur={() => tocar('validezDias')} type="number" min="1" inputMode="numeric"
                            className={cn(cajaCls(visible('validezDias')), 'tabular-nums')} placeholder={bonoCombinado ? '30' : 'Sin caducidad'} />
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
                {form.tipo !== 'MENSUAL' && !conReparto && (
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
              </Bloque>

              {tiposClase.length > 0 && (
                <Bloque titulo="Clases incluidas">
                  {/* Antes eran unas pastillas sin estado claro y una frase
                      debajo («Sin marcar nada, sirve para todas tus clases»)
                      que era la regla de negocio entera escondida en letra
                      pequeña. Ahora la decisión se toma arriba y explícita. */}
                  <div role="radiogroup" aria-label="Clases incluidas" className={cn('grid gap-2', puedeRepartir ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                    {([['todas', 'Todas las clases', 'Sirve para cualquier clase de tu horario.'],
                       ['algunas', 'Solo algunas clases', 'Tú eliges en cuáles se puede usar.'],
                       ...(puedeRepartir ? [['reparto', 'Repartir por actividad', 'Tantas sesiones de una cosa y tantas de otra.'] as const] : []),
                      ] as const).map(([v, t, d]) => {
                      const elegido = v === 'reparto' ? conReparto : !conReparto && modoClases === v;
                      return (
                      <button
                        key={v} type="button" role="radio" aria-checked={elegido}
                        onClick={() => {
                          if (v === 'reparto') { if (!conReparto) setForm(f => ({ ...f, reparto: [filaNueva()], esPrueba: false })); return; }
                          set('reparto', null);
                          setModoClases(v);
                          if (v === 'todas') set('tiposClaseIds', []);
                        }}
                        className={opcionCls(elegido)}>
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
                              <span className="text-sm text-muted-foreground">{sesionesDeFila(fila.sesiones) === 1 ? 'sesión' : 'sesiones'} {esBono ? 'incluidas' : 'al mes'} de</span>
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
                                      puesto ? 'border-foreground bg-muted text-foreground font-semibold' : 'border-border text-muted-foreground hover:bg-muted',
                                    )}>
                                    {tc.nombre}
                                  </button>
                                );
                              })}
                            </div>
                          </fieldset>
                        );
                      })}
                      <button type="button" className="text-[13px] font-semibold text-foreground hover:underline"
                        onClick={() => set('reparto', [...form.reparto!, filaNueva()])}>
                        + Añadir otra fila
                      </button>
                      {visible('reparto') && <p role="alert" className="text-[12px]" style={{ color: 'var(--destructive)' }}>{visible('reparto')}</p>}
                      {esBono ? (
                        <div className="space-y-1 text-[12px] leading-snug text-muted-foreground" data-testid="ayuda-combinado">
                          {textosCompartidas(form.reparto.map(g => ({ sesiones: sesionesDeFila(g.sesiones) ?? 0, tipos: g.tipos })), nombresTipo)
                            .map(x => <p key={x} className="font-semibold text-foreground">{x}.</p>)}
                          <p>Las actividades de una misma fila comparten sus sesiones; las de filas distintas no se mezclan nunca. Al acabarse o caducar, tu cliente compra otro: no se renueva solo.</p>
                          {yaVendida && <p>Quien ya lo compró conserva lo suyo: lo que cambies vale para las compras nuevas.</p>}
                        </div>
                      ) : (
                        <p className="text-[12px] text-muted-foreground leading-snug">
                          Las actividades de una misma fila comparten sus sesiones. Cada periodo de cobro empieza de nuevo: lo que no use no se acumula.
                        </p>
                      )}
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
                                  className="text-[12px] font-semibold text-foreground hover:underline">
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
                                    className="w-4 h-4 rounded accent-[var(--foreground)] shrink-0" />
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
                </Bloque>
              )}

              {form.tipo === 'MENSUAL' && (
              <Bloque titulo="Disponibilidad">
                {form.tipo === 'MENSUAL' && (
                  <MaximoAltas form={form} set={set} planId={initial?.id} uid={uid}
                    visible={visible('maxAltas')} tocar={() => tocar('maxAltas')} />
                )}
                {form.tipo === 'MENSUAL' && (
                  <PreavisoYCapacidad form={form} set={set} planId={initial?.id} uid={uid}
                    visible={visible('preaviso')} tocar={() => tocar('preaviso')} />
                )}
              </Bloque>
              )}
      <ConfirmDialog
        open={!!porConfirmar}
        onOpenChange={v => { if (!v) setPorConfirmar(null); }}
        titulo="Este cambio afecta a reservas"
        descripcion={porConfirmar ? textoApagado(porConfirmar) : undefined}
        textoConfirmar="Guardar igualmente"
        textoCancelar="Cancelar"
        destructivo
        onConfirm={() => { if (porConfirmar) void enviar(porConfirmar.huella); }}
      />
    </PaginaEdicion>
  );
}
