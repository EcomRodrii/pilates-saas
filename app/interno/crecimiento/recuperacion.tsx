'use client';

// Recuperación automática de estudios nuevos atascados: el interruptor global, los casos con su historial de
// comunicación (pendiente / enviado / entregado / fallido), las métricas y la gestión manual (pausar el estudio,
// marcar contactada, aplazar, cerrar). El servidor decide y envía (lib/activacion/recuperacion-servidor.ts);
// aquí solo se mira y se frena. Sección con su propio permiso (growth.read): si falta, no se pinta.

import { useCallback, useEffect, useState } from 'react';
import { accionRecuperacion, fetchRecuperacion, type CasoRecuperacion, type Recuperacion } from '@/lib/interno/client';

const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '—';

const BLOQUEO: Record<string, string> = {
  sin_bases: 'Sin sala, instructora o tipo de clase', sin_primera_clase: 'Sin primera clase', sin_tarifas: 'Paquete sin terminar',
  app_sin_publicar: 'App sin compartir', sin_reservas: 'Sin primera reserva',
};
const ESTADO: Record<CasoRecuperacion['estado'], { texto: string; tono: string }> = {
  pendiente: { texto: 'Pendiente', tono: 'bg-muted text-muted-foreground' },
  enviado: { texto: 'Enviado', tono: 'bg-sky-500/12 text-sky-700 dark:text-sky-400' },
  entregado: { texto: 'Entregado', tono: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' },
  fallido: { texto: 'Fallido', tono: 'bg-destructive/10 text-destructive' },
  cancelado: { texto: 'Cancelado', tono: 'bg-muted text-muted-foreground' },
};
const RESOLUCION: Record<string, string> = { volvio: 'Volvió', tarea_hecha: 'Tarea hecha', manual: 'Cerrada a mano' };

export function RecuperacionSeccion() {
  const [d, setD] = useState<Recuperacion | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(() => {
    void fetchRecuperacion().then((r) => { if (r && Array.isArray(r.casos)) setD(r); }).catch(() => {});
  }, []);
  useEffect(cargar, [cargar]);
  if (!d) return null;

  async function hacer(a: Parameters<typeof accionRecuperacion>[0]) {
    if (ocupada) return;
    setOcupada(true);
    setError(null);
    try { await accionRecuperacion(a); cargar(); }
    catch (e) { setError(e instanceof Error && e.message ? e.message : 'No se ha podido guardar. Inténtalo otra vez.'); }
    finally { setOcupada(false); }
  }
  const m = d.metricas;
  const pausados = new Set(d.pausados);

  return (
    <section data-testid="recuperacion">
      <h2 className="mb-1 text-[13px] font-bold text-foreground">Recuperación automática</h2>
      <p className="mb-2.5 text-[12px] text-muted-foreground">
        Un estudio nuevo con una tarea clave pendiente y 24 h sin actuar recibe un solo correo, de 9 a 20 h entre semana, con el enlace directo.
        Se vuelve a comprobar justo antes de enviar. {d.whatsapp.disponible ? '' : 'WhatsApp no está disponible: todo sale por correo.'}
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-[12.5px]">
        <span className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${d.activo ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
          {d.activo ? 'Encendida' : 'Apagada'}
        </span>
        <button type="button" disabled={ocupada} onClick={() => hacer({ accion: 'interruptor', activar: !d.activo })}
          className="rounded-full border border-border px-3 py-1 text-[12px] font-semibold text-foreground hover:bg-muted disabled:opacity-50">
          {d.activo ? 'Apagar las automatizaciones' : 'Encender las automatizaciones'}
        </button>
        <span className="ml-auto text-muted-foreground">
          Enviados: <b className="text-foreground">{m.enviados}</b> · Recuperados: <b className="text-foreground">{m.recuperados}</b> ·
          Reenganche: <b className="text-foreground">{m.reengagementPct === null ? '—' : `${m.reengagementPct} %`}</b> ·
          Tiempo medio: <b className="text-foreground">{m.horasMediasHastaRecuperar === null ? '—' : `${m.horasMediasHastaRecuperar} h`}</b>
        </span>
      </div>

      <div role="status" aria-live="polite">
        {error && <p className="mb-2 rounded-xl bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">{error}</p>}
      </div>

      {d.casos.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card px-4 py-3.5 text-[12.5px] text-muted-foreground">Todavía no se ha abierto ningún caso.</p>
      ) : (
        <ul className="rounded-2xl border border-border bg-card">
          {d.casos.map((c) => (
            <li key={c.id} data-testid="caso-recuperacion" className="grid gap-1.5 border-b border-border/60 px-4 py-3 text-[12.5px] last:border-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <strong className="text-foreground">{c.estudio}</strong>
                <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${ESTADO[c.estado].tono}`}>{ESTADO[c.estado].texto}</span>
                <span className="text-muted-foreground">{BLOQUEO[c.tipo] ?? c.tipo} · por {c.canal === 'email' ? 'correo' : 'WhatsApp'}</span>
                {pausados.has(c.studioId) && <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[11.5px] font-semibold text-amber-700 dark:text-amber-400">Pausado</span>}
                <span className="ml-auto tabular-nums font-semibold text-foreground">{c.horasSinActividad} h sin actividad</span>
              </div>
              <p className="text-muted-foreground">
                Tarea pendiente: {c.tarea}. {c.motivo}{c.ultimaPantalla ? ` Última pantalla: ${c.ultimaPantalla}.` : ''}
              </p>
              <p className="text-muted-foreground">
                Abierto {fecha(c.creadoEn)} · Correo enviado {fecha(c.enviadoEn)} · Entregado {fecha(c.entregadoEn)}
                {c.resueltoEn ? ` · ${c.resolucion ? RESOLUCION[c.resolucion] : 'Resuelto'} ${fecha(c.resueltoEn)}` : ''}
                {c.error ? ` · Error: ${c.error}` : ''}
                {c.gestion ? ` · ${c.gestion === 'aplazada' ? `Aplazada hasta ${c.aplazadaHasta}` : c.gestion === 'contactada' ? 'Contactada' : 'Cerrada'}` : ''}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" disabled={ocupada} onClick={() => hacer({ accion: 'pausar', studioId: c.studioId, pausar: !pausados.has(c.studioId) })}
                  className="rounded-full border border-border px-2.5 py-1 text-[11.5px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50">
                  {pausados.has(c.studioId) ? 'Reanudar este estudio' : 'Pausar este estudio'}
                </button>
                {!c.resueltoEn && (['contactada', 'aplazada', 'cerrada'] as const).map((g) => (
                  <button key={g} type="button" disabled={ocupada} onClick={() => hacer({ accion: 'gestionar', id: c.id, gestion: g, ...(g === 'aplazada' ? { dias: 7 } : {}) })}
                    className="rounded-full border border-border px-2.5 py-1 text-[11.5px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50">
                    {g === 'contactada' ? 'Marcar contactada' : g === 'aplazada' ? 'Aplazar 7 días' : 'Cerrar caso'}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
