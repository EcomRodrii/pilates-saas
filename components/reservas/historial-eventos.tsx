'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/db/supabase';
import { cn } from '@/lib/utils';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { Apartado, Renglon, Tarjeta } from '@/components/movil/piezas';
import { useRol, puedeGestionarClientas } from '@/lib/permisos';
import { COLUMNAS_DESENLACE, desenlaceDeCancelacion, type ReservaCancelada } from '@/lib/reservas/desenlace-cancelacion';

interface EventoReserva {
  id: number;
  reserva_id: string;
  sesion_id: string | null;
  socio_id: string | null;
  ocurrido_en: string;
  operacion: 'INSERT' | 'UPDATE' | 'DELETE';
  actor_tipo: 'STAFF' | 'SOCIA' | 'SISTEMA' | 'DESCONOCIDO';
  actor_rol: string | null;
  origen: 'PANEL' | 'PORTAL' | 'SERVIDOR';
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
}

interface HistorialEventosProps {
  socioId?: string;
  sesionId?: string;
  className?: string;
  /** De quién o de qué clase es cada apunte: sin decirlo, «Confirmada → Cancelada» no se puede leer. */
  rotulo?: (e: { reserva_id: string; sesion_id: string | null; socio_id: string | null }) => string | null;
  /** Sin apuntes, no pintar nada (ni la tarjeta vacía). */
  ocultarVacio?: boolean;
}

function esEventoReserva(valor: unknown): valor is EventoReserva {
  if (typeof valor !== 'object' || valor === null) return false;
  const evento = valor as Partial<EventoReserva>;
  return Number.isSafeInteger(evento.id)
    && typeof evento.reserva_id === 'string'
    && typeof evento.ocurrido_en === 'string'
    && Number.isFinite(Date.parse(evento.ocurrido_en))
    && ['INSERT', 'UPDATE', 'DELETE'].includes(evento.operacion ?? '')
    && ['STAFF', 'SOCIA', 'SISTEMA', 'DESCONOCIDO'].includes(evento.actor_tipo ?? '')
    && ['PANEL', 'PORTAL', 'SERVIDOR'].includes(evento.origen ?? '');
}

function estadoLegible(valor: unknown): string {
  if (typeof valor !== 'string') return '—';
  const estados: Record<string, string> = {
    CONFIRMADA: 'Confirmada', ASISTIDA: 'Asistió', NO_ASISTIO: 'No asistió',
    CANCELADA: 'Cancelada', LISTA_ESPERA: 'Lista de espera', PENDIENTE_APROBACION: 'Pendiente de aprobación',
  };
  return estados[valor] ?? valor;
}

function resumen(e: EventoReserva): string {
  if (e.operacion === 'INSERT') return `Reserva creada · ${estadoLegible(e.despues?.estado)}`;
  if (e.operacion === 'DELETE') return `Reserva eliminada · ${estadoLegible(e.antes?.estado)}`;
  const cambios: string[] = [];
  if (e.antes?.estado !== e.despues?.estado) {
    cambios.push(`${estadoLegible(e.antes?.estado)} → ${estadoLegible(e.despues?.estado)}`);
  }
  if (e.antes?.check_in_en !== e.despues?.check_in_en) {
    cambios.push(e.despues?.check_in_en ? 'Check-in marcado' : 'Check-in deshecho');
  }
  if (e.antes?.spot_id !== e.despues?.spot_id) cambios.push('Plaza cambiada');
  if (e.antes?.posicion_espera !== e.despues?.posicion_espera) cambios.push('Posición de espera cambiada');
  return cambios.join(' · ') || 'Reserva actualizada';
}

const esCancelacion = (e: EventoReserva) => e.operacion === 'UPDATE' && e.despues?.estado === 'CANCELADA';

/** Qué pasó con la sesión de cada cancelada, leído de la reserva tal como está hoy. Si algo no se lee, no se dice nada. */
async function leerDesenlaces(cancelaciones: EventoReserva[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const ids = [...new Set(cancelaciones.map(e => e.reserva_id))];
  if (ids.length === 0) return out;
  const [reservas, recuperaciones] = await Promise.all([
    supabase.from('reservas').select(COLUMNAS_DESENLACE).in('id', ids),
    supabase.from('recuperaciones').select('usada_en_reserva_id').eq('estado', 'USADA').in('usada_en_reserva_id', ids),
  ]);
  // Sin saber si hay una recuperación gastada, «no consta» podría ser falso.
  if (reservas.error || recuperaciones.error) return out;
  const porId = new Map((reservas.data as unknown as Array<ReservaCancelada & { id: string; sesiones: { cancelada: boolean | null } | null }>)
    .map(r => [r.id, r]));
  const gastadas = new Set((recuperaciones.data ?? []).map(r => (r as { usada_en_reserva_id: string }).usada_en_reserva_id));
  const vistas = new Set<string>();
  // Los apuntes llegan del más nuevo al más antiguo: el desenlace es de la última cancelación de cada reserva.
  for (const e of cancelaciones) {
    const r = porId.get(e.reserva_id);
    if (!r || vistas.has(e.reserva_id)) continue;
    vistas.add(e.reserva_id);
    const antes = e.antes?.estado;
    const texto = desenlaceDeCancelacion(r, {
      claseCancelada: r.sesiones?.cancelada === true,
      recuperacionSinDevolver: gastadas.has(r.id),
      teniaPlaza: typeof antes === 'string' ? antes !== 'LISTA_ESPERA' && antes !== 'PENDIENTE_APROBACION' : null,
    });
    if (texto) out.set(e.id, texto);
  }
  return out;
}

function actorLegible(e: EventoReserva): string {
  if (e.actor_tipo === 'SISTEMA') return 'Sistema';
  if (e.actor_tipo === 'SOCIA') return 'Cliente';
  if (e.actor_rol === 'PROPIETARIO') return 'Propietario';
  if (e.actor_rol === 'MANAGER') return 'Manager';
  if (e.actor_rol === 'RECEPCION') return 'Recepción';
  if (e.actor_rol === 'INSTRUCTOR') return 'Instructor';
  return 'Equipo';
}

export function HistorialEventosReservas({ socioId, sesionId, className, rotulo, ocultarVacio }: HistorialEventosProps) {
  const movil = usePanelMovil();
  const [eventos, setEventos] = useState<EventoReserva[]>([]);
  const [desenlaces, setDesenlaces] = useState<Map<number, string>>(new Map());
  // Las recuperaciones no las lee una instructora: sin ellas no se puede afirmar qué pasó con la sesión.
  const rol = useRol();
  const conDesenlace = puedeGestionarClientas(rol);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      (async () => {
        let query = supabase.from('reservas_eventos')
          .select('id, reserva_id, sesion_id, socio_id, ocurrido_en, operacion, actor_tipo, actor_rol, origen, antes, despues')
          .order('id', { ascending: false }).limit(30);
        if (socioId) query = query.eq('socio_id', socioId);
        if (sesionId) query = query.eq('sesion_id', sesionId);
        return query;
      })(),
    ]).then(([resultado]) => {
      if (!vivo) return;
      if (resultado.error) setError(true);
      else {
        setError(false);
        // Algunos consumidores E2E interceptan `reservas**` y responden con
        // filas de `reservas`; descartar esos datos evita que una fecha ausente
        // en una respuesta inesperada derribe toda la pantalla.
        const filas = Array.isArray(resultado.data) ? resultado.data : [];
        setEventos(filas.filter(esEventoReserva));
      }
    }).catch(() => { if (vivo) setError(true); }).finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [socioId, sesionId]);

  useEffect(() => {
    if (!conDesenlace) return;
    let vivo = true;
    void leerDesenlaces(eventos.filter(esCancelacion)).then(d => { if (vivo) setDesenlaces(d); }).catch(() => {});
    return () => { vivo = false; };
  }, [eventos, conDesenlace]);

  if (ocultarVacio && (cargando || error || eventos.length === 0)) return null;

  if (movil) return (
    <Apartado titulo="Historial de cambios" nota={cargando ? 'Cargando…' : error ? 'No se ha podido cargar el historial.' : eventos.length === 0 ? 'Aún no hay cambios registrados.' : 'Qué pasó con cada reserva, cuándo y quién lo hizo.'}>
      {!cargando && !error && eventos.length > 0 && (
        <Tarjeta rayas etiqueta="Historial de reservas y asistencia">
          {eventos.map(e => (
            <Renglon
              key={e.id} texto={resumen(e)}
              nota={<>
                {rotulo?.(e) && <>{rotulo(e)}<br /></>}
                {conDesenlace && esCancelacion(e) && desenlaces.has(e.id) && <>{desenlaces.get(e.id)}<br /></>}
                {new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(e.ocurrido_en))} · {actorLegible(e)}
              </>}
            />
          ))}
        </Tarjeta>
      )}
    </Apartado>
  );

  return (
    <section className={cn('rounded-xl border border-border bg-card p-4', className)} aria-label="Historial de reservas y asistencia">
      <h3 className="text-sm font-bold text-foreground">Historial de reservas y asistencia</h3>
      {cargando ? <p className="mt-2 text-xs text-muted-foreground">Cargando…</p>
        : error ? <p className="mt-2 text-xs text-muted-foreground">No se ha podido cargar el historial.</p>
          : eventos.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Aún no hay cambios registrados.</p>
            : <ol className="mt-3 divide-y divide-border">
              {eventos.map(e => (
                <li key={e.id} className="py-2 first:pt-0 last:pb-0">
                  <p className="text-[13px] font-medium text-foreground">{[rotulo?.(e), resumen(e)].filter(Boolean).join(' — ')}</p>
                  {conDesenlace && esCancelacion(e) && desenlaces.has(e.id) && (
                    <p className="mt-0.5 text-[12px] text-foreground">{desenlaces.get(e.id)}</p>
                  )}
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(e.ocurrido_en))}
                    {' · '}{actorLegible(e)}
                  </p>
                </li>
              ))}
            </ol>}
    </section>
  );
}
