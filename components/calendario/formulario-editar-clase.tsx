'use client';

// «Editar clase» del calendario.
//
// Vivía como JSX suelto dentro de la página del calendario (≈ 200 líneas) con
// reglas distintas de las de «Nueva clase» (20-dic-2026, auditoría frente a
// Momence):
//  · Cambiar la hora de inicio recalculaba la de fin con la duración del TIPO:
//    una clase de 50 min de un tipo de 60 pasaba a durar 60 sin que nadie lo
//    pidiera. Ahora la clase conserva SU duración (`finAlMoverInicio`).
//  · Se podía guardar una clase con 0 plazas (el campo vacío da 0 y la base de
//    datos acepta `aforo_maximo >= 0`): nadie podía reservarla y no se sabía por
//    qué. Ahora lo bloquea, igual que al crear.
//  · Una clase de una serie no lo decía hasta el pie. Momence avisa arriba de que
//    «solo editas esta» y manda a otras dos pantallas (plantilla, serie); aquí se
//    avisa arriba y se elige al guardar, en la misma pantalla.
//
// La página sigue siendo la dueña del estado y de guardar (`editarSesion`,
// «esta y las siguientes» con su vista previa del impacto): este componente solo
// pinta y valida lo que se ve, con las mismas piezas que «Nueva clase».

import type { Dispatch, SetStateAction } from 'react';
import { useId } from 'react';
import Link from 'next/link';
import { AlertTriangle, Repeat, X } from 'lucide-react';
import { AvisoAforoSala, FormField, SeccionFormulario, etiquetaCls, inputCls, selectCls } from '@/components/calendario/campos-clase';
import { aforoPorDefectoDeSesion } from '@/lib/aforo-logic';
import { ausenciaEnFecha, sufijoAusencia } from '@/lib/ausencias';
import { finAlMoverInicio, finConDuracion, fraseAlLlenarse, minutosEntre, textoDuracion } from '@/lib/calendario/nueva-clase';
import { estaArchivado, tiposParaProgramar } from '@/lib/tipos-clase/orden-y-archivo';
import { nombreEnLista } from '@/lib/equipo';
import { cn } from '@/lib/utils';
import type { AusenciaInstructora } from '@/lib/api-client';
import type { Instructor, Sala, Studio, TipoClase } from '@/lib/types';
import { useSinCambios } from '@/lib/panel/sin-cambios';

export interface DatosEdicionClase {
  tipoClaseId: string;
  salaId: string;
  instructorId: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  aforoMaximo: number;
  aforoTocado?: boolean;
  notas: string;
}

interface Choque { inicio: string; fin: string }

export interface AvisosEdicion {
  faltaConfigurar: { faltan: string[]; porCrear: { href: string; texto: string; enlace: string }[] } | null;
  horaInvalida: boolean;
  horaVacia: boolean;
  conflictos: { sala: Choque[]; instructor: Choque[] } | null;
  /** Confirmadas que quedarían por encima del aforo nuevo. */
  aforoSobrante: number;
  confirmadas: number;
  ausencia: Parameters<typeof sufijoAusencia>[0] | null;
}

/** Plazas que no se pueden guardar: un campo vacío da 0 y una clase sin plazas no se puede reservar. */
export const plazasDeEdicionInvalidas = (aforo: number) => !(aforo >= 1);

export function FormularioEditarClase({
  form, setForm, tiposClase, salas, instructores, ausencias, studio, esInstructora, tipoActualId,
  enSerie, avisos, nombreSala, nombreInstructor, formatHora, guardando, onGuardar, onGuardarSerie, onGuardarTodaLaSerie, onCerrar,
}: {
  form: DatosEdicionClase;
  setForm: Dispatch<SetStateAction<DatosEdicionClase>>;
  tiposClase: TipoClase[];
  salas: Sala[];
  /** Las que imparten, más la que ya tiene la clase aunque se haya ido. */
  instructores: Instructor[];
  ausencias: AusenciaInstructora[];
  studio: Studio | null;
  esInstructora: boolean;
  /** El tipo que la clase ya tiene: se sigue ofreciendo aunque esté archivado. */
  tipoActualId: string | null | undefined;
  enSerie: boolean;
  avisos: AvisosEdicion;
  nombreSala: (id: string | null) => string;
  nombreInstructor: (id: string | null) => string;
  formatHora: (iso: string) => string;
  guardando: boolean;
  onGuardar: () => void;
  onGuardarSerie: () => void;
  /** Solo si antes de esta quedan clases de la serie sin dar. */
  onGuardarTodaLaSerie?: () => void;
  onCerrar: () => void;
}) {
  const sinCambios = useSinCambios(form);
  const uid = useId();
  const tipo = tiposClase.find(t => t.id === form.tipoClaseId) ?? null;
  const duracion = minutosEntre(form.horaInicio, form.horaFin);
  const plazasInvalidas = plazasDeEdicionInvalidas(form.aforoMaximo);
  const { faltaConfigurar, horaInvalida, horaVacia, conflictos, aforoSobrante, confirmadas, ausencia } = avisos;
  const bloqueado = horaInvalida || horaVacia || !!faltaConfigurar || !!conflictos || plazasInvalidas || guardando;

  function cambiarTipo(tipoClaseId: string) {
    const tc = tiposClase.find(x => x.id === tipoClaseId);
    setForm(f => ({
      ...f,
      tipoClaseId,
      // Cambiar de tipo SÍ trae su duración: es otra clase.
      horaFin: finConDuracion(f.horaInicio, tc?.duracionMinutos) ?? f.horaFin,
      aforoMaximo: f.aforoTocado
        ? f.aforoMaximo
        : aforoPorDefectoDeSesion(tc?.aforoPorDefecto, salas.find(x => x.id === f.salaId)?.capacidad, f.aforoMaximo),
    }));
  }

  function cambiarSala(salaId: string) {
    const cap = salas.find(x => x.id === salaId)?.capacidad;
    setForm(f => ({
      ...f,
      salaId,
      aforoMaximo: f.aforoTocado
        ? f.aforoMaximo
        : aforoPorDefectoDeSesion(tiposClase.find(x => x.id === f.tipoClaseId)?.aforoPorDefecto, cap, f.aforoMaximo),
    }));
  }

  function cambiarInicio(horaInicio: string) {
    // Mover la clase conserva su duración; si no se puede (pasaría de medianoche),
    // la de fin se queda y el aviso de hora lo dice.
    setForm(f => ({ ...f, horaInicio, horaFin: finAlMoverInicio(f.horaInicio, f.horaFin, horaInicio) ?? f.horaFin }));
  }

  const avisoCaja = 'rounded-xl px-3.5 py-2.5 text-xs flex gap-2';

  return (
    <>
      <div className="px-6 py-5 flex items-start justify-between gap-3 border-b border-border shrink-0">
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg font-extrabold text-foreground tracking-tight">Editar clase</h2>
          {tipo && <p className="text-xs text-muted-foreground">{tipo.nombre}</p>}
        </div>
        <button onClick={onCerrar} aria-label="Cerrar" className="w-8 h-8 shrink-0 rounded-full bg-muted flex items-center justify-center hover:bg-border transition-colors">
          <X size={16} className="text-foreground" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain bg-[var(--pn-superficie-2,var(--muted))]/40 px-4 py-4 space-y-3 sm:px-5">
        {enSerie && (
          <div data-testid="aviso-serie" className="flex items-start gap-2 rounded-xl border border-border bg-card px-3.5 py-3 text-xs text-foreground">
            <Repeat size={14} className="mt-0.5 shrink-0" aria-hidden />
            <p className="text-pretty">
              <span className="font-semibold">Esta clase se repite.</span> Al guardar eliges si el cambio es solo para esta
              o también para las siguientes de la serie. Antes de cambiar las siguientes te enseñamos a quién avisamos.
            </p>
          </div>
        )}

        <SeccionFormulario titulo="Qué clase">
          <FormField label="Tipo de clase">
            <select className={selectCls} value={form.tipoClaseId} onChange={e => cambiarTipo(e.target.value)}>
              {!form.tipoClaseId && (
                <option value="">{tiposClase.length ? 'Elige un tipo de clase' : 'Todavía no tienes tipos de clase'}</option>
              )}
              {/* Los activos y el que la clase ya tiene: se puede editar una
                  clase de un tipo archivado sin cambiárselo. */}
              {tiposParaProgramar(tiposClase, tipoActualId).map(t => (
                <option key={t.id} value={t.id}>{t.nombre}{estaArchivado(t) ? ' · archivado' : ''}</option>
              ))}
            </select>
          </FormField>
        </SeccionFormulario>

        <SeccionFormulario titulo="Cuándo">
          <FormField label="Fecha">
            <input type="date" className={inputCls} value={form.fecha} onChange={e => setForm(f => ({ ...f, fecha: e.target.value }))} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Hora inicio">
              <input type="time" className={inputCls} value={form.horaInicio} onChange={e => cambiarInicio(e.target.value)} />
            </FormField>
            <div className="relative">
              <FormField label="Hora fin">
                <input type="time" className={inputCls} value={form.horaFin} onChange={e => setForm(f => ({ ...f, horaFin: e.target.value }))} />
              </FormField>
              {duracion != null && (
                <span data-testid="duracion-clase" className="absolute right-0 top-0 text-xs text-muted-foreground">({textoDuracion(duracion)})</span>
              )}
            </div>
          </div>
        </SeccionFormulario>

        <SeccionFormulario titulo={esInstructora ? 'Dónde' : 'Dónde y con quién'}>
          <div className={cn('grid gap-3', !esInstructora && 'grid-cols-1 sm:grid-cols-2')}>
            <FormField label="Sala">
              <select className={selectCls} value={form.salaId} onChange={e => cambiarSala(e.target.value)}>
                {!form.salaId && <option value="">{salas.length ? 'Elige una sala' : 'Todavía no tienes salas'}</option>}
                {salas.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </FormField>
            {/* Una instructora edita solo su PROPIA clase: no se le ofrece elegir
                instructora (la RLS rechazaría el UPDATE si lo intentara). */}
            {!esInstructora && (
              <FormField label="Instructor">
                <select className={selectCls} value={form.instructorId} onChange={e => setForm(f => ({ ...f, instructorId: e.target.value }))}>
                  {!form.instructorId && (
                    <option value="">{!instructores.length ? 'Todavía no tienes instructores' : 'Sin instructor'}</option>
                  )}
                  {instructores.map(i => {
                    const au = ausenciaEnFecha(ausencias, i.id, form.fecha || new Date());
                    return <option key={i.id} value={i.id}>{nombreEnLista(i, instructores)}{i.activo ? '' : ' · ya no está en el equipo'}{sufijoAusencia(au)}</option>;
                  })}
                </select>
              </FormField>
            )}
          </div>
        </SeccionFormulario>

        <SeccionFormulario titulo="Plazas">
          <div className="space-y-1.5">
            <label htmlFor={`${uid}-aforo`} className={etiquetaCls}>Aforo máximo</label>
            <div className="flex items-center gap-3">
              <input
                id={`${uid}-aforo`}
                type="number" min={1} max={300}
                className={cn(inputCls, 'w-24')}
                value={form.aforoMaximo}
                aria-invalid={plazasInvalidas || undefined}
                aria-describedby={`${uid}-al-llenarse`}
                onChange={e => setForm(f => ({ ...f, aforoMaximo: Number(e.target.value), aforoTocado: true }))}
              />
              <span className="text-xs text-muted-foreground">
                {confirmadas} {confirmadas === 1 ? 'reserva confirmada' : 'reservas confirmadas'}
              </span>
            </div>
            {plazasInvalidas && <p role="alert" className="text-xs text-destructive">Pon al menos 1 plaza.</p>}
            <p id={`${uid}-al-llenarse`} className="text-xs leading-relaxed text-muted-foreground text-pretty">{fraseAlLlenarse(studio, tipo)}</p>
            <AvisoAforoSala salas={salas} salaId={form.salaId} aforo={form.aforoMaximo} />
          </div>
        </SeccionFormulario>

        {/* Un solo campo: tarjeta sin título propio, para no nombrarlo dos veces. */}
        <div className="rounded-2xl border border-border bg-card p-4">
          <FormField label="Notas (opcional)" description="Para tu equipo: material, cambios, cualquier aviso.">
            <textarea
              className={inputCls + ' resize-none h-20'}
              value={form.notas}
              onChange={e => setForm(f => ({ ...f, notas: e.target.value }))}
              placeholder="Indicaciones especiales, material necesario..."
            />
          </FormField>
        </div>
      </div>

      {faltaConfigurar && (
        <div className="px-6 pb-1 pt-2 shrink-0">
          <div className={cn(avisoCaja, 'bg-warning/10 border border-warning/30 text-amber-900')}>
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warning" />
            <div>
              <p>Para guardar la clase falta {faltaConfigurar.faltan.join(', ')}.</p>
              {faltaConfigurar.porCrear.map(x => (
                <p key={x.href} className="mt-1" data-testid="falta-crear">
                  {x.texto}{' '}
                  <Link href={x.href} className="underline font-semibold">{x.enlace}</Link>{' '}
                  y vuelve aquí.
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {(horaInvalida || horaVacia) && !faltaConfigurar && (
        <div className="px-6 pb-1 pt-2 shrink-0">
          <div className={cn(avisoCaja, 'bg-destructive/10 border border-destructive/30 text-destructive')}>
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-destructive" />
            <p>{horaVacia ? 'Elige la hora de inicio y la de fin.' : 'La hora de fin debe ser posterior a la hora de inicio.'}</p>
          </div>
        </div>
      )}

      {/* Conflicto de sala/instructora (I-1): BLOQUEA el guardado — la BD lo
          rechazaría igualmente (sesiones_sala_sin_solape y
          sesiones_instructor_sin_solape). Aforo (I-2) y ausencia solo informan. */}
      {(conflictos || aforoSobrante > 0 || ausencia) && (
        <div className="px-6 pb-1 pt-2 shrink-0 space-y-2">
          {ausencia && (
            <div className={cn(avisoCaja, 'bg-warning/10 border border-warning/30 text-warning')}>
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warning" />
              <p><span className="font-bold">{nombreInstructor(form.instructorId)}</span>{sufijoAusencia(ausencia) ? sufijoAusencia(ausencia).replace(' · ', ' está ') : ' está ausente'} ese día. Comprueba que sea una sustitución deliberada antes de guardar.</p>
            </div>
          )}
          {conflictos && (
            <div className={cn(avisoCaja, 'bg-destructive/10 border border-destructive/30 text-destructive')}>
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-destructive" />
              <div className="space-y-0.5">
                {conflictos.sala.length > 0 && (
                  <p><span className="font-bold">{nombreSala(form.salaId)}</span> ya está ocupada: {conflictos.sala.map(c => `${formatHora(c.inicio)}–${formatHora(c.fin)}`).join(', ')}</p>
                )}
                {conflictos.instructor.length > 0 && (
                  <p><span className="font-bold">{nombreInstructor(form.instructorId)}</span> ya tiene clase: {conflictos.instructor.map(c => `${formatHora(c.inicio)}–${formatHora(c.fin)}`).join(', ')}</p>
                )}
                <p>Cambia la hora, la sala o el instructor para poder guardar.</p>
              </div>
            </div>
          )}
          {aforoSobrante > 0 && (
            <div className={cn(avisoCaja, 'bg-warning/10 border border-warning/30 text-warning')}>
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warning" />
              <p>Hay <span className="font-bold">{confirmadas} confirmada{confirmadas !== 1 ? 's' : ''}</span> y bajas el aforo a {form.aforoMaximo}: {aforoSobrante} quedaría{aforoSobrante !== 1 ? 'n' : ''} por encima del cupo. No se moverán a lista de espera automáticamente.</p>
            </div>
          )}
        </div>
      )}

      {enSerie ? (
        <div className="px-6 py-5 border-t border-border flex flex-col gap-2 shrink-0">
          <button
            onClick={onGuardar}
            data-sin-cambios={sinCambios}
            disabled={bloqueado}
            className="w-full py-3 rounded-2xl text-sm font-extrabold text-brand-foreground transition-opacity hover:opacity-90 bg-brand disabled:opacity-50 disabled:pointer-events-none"
          >
            Guardar solo esta clase
          </button>
          <button
            onClick={onGuardarSerie}
            data-sin-cambios={sinCambios}
            disabled={bloqueado}
            className="w-full py-3 rounded-2xl text-sm font-bold border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50 disabled:pointer-events-none"
          >
            Guardar esta y las siguientes
          </button>
          {onGuardarTodaLaSerie && (
            <button
              onClick={onGuardarTodaLaSerie}
              data-sin-cambios={sinCambios}
              disabled={bloqueado}
              className="w-full py-3 rounded-2xl text-sm font-bold border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              Guardar toda la serie
            </button>
          )}
        </div>
      ) : (
        <div className="px-6 py-5 border-t border-border shrink-0">
          <div className="flex gap-3">
            <button onClick={onCerrar} disabled={guardando} className="flex-1 py-3 rounded-2xl text-sm font-bold border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50">
              Cancelar
            </button>
            <button
              onClick={onGuardar}
              data-sin-cambios={sinCambios}
              disabled={bloqueado}
              className="flex-[2] py-3 rounded-2xl text-sm font-extrabold text-brand-foreground transition-opacity hover:opacity-90 bg-brand disabled:opacity-50 disabled:pointer-events-none"
            >
              {guardando ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
