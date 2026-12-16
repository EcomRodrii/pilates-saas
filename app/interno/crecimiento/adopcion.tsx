'use client';

// Adopción de producto de los estudios nuevos: en qué madurez están, dónde se quedan, qué funciones usan, cómo
// evolucionan las cohortes y cómo funcionan las ayudas y las recomendaciones. Solo lectura, con su permiso
// (growth.read): si falta, no se pinta. Un dato que no se mide se dice («—»), no se pinta como 0.

import { useEffect, useState } from 'react';
import { fetchAdopcion, type ResumenAdopcionInterno } from '@/lib/interno/client';
import { MADUREZ } from '@/lib/activacion/motor';

const ETIQUETA_MADUREZ: Record<string, string> = {
  registrado: 'Registrado', en_configuracion: 'En configuración', preparado: 'Preparado para operar',
  activado: 'Activado', operativo: 'Operativo', avanzado: 'Avanzado',
};
const ETIQUETA_BLOQUEO: Record<string, string> = {
  sin_bases: 'Sin sala, instructora o tipo de clase', sin_primera_clase: 'Sin primera clase', sin_tarifas: 'Paquete sin terminar',
  app_sin_publicar: 'App sin compartir', sin_reservas: 'Sin primera reserva',
};
const p = (n: number | null) => (n === null ? '—' : `${n} %`);

export function AdopcionSeccion() {
  const [d, setD] = useState<ResumenAdopcionInterno | null>(null);
  useEffect(() => { void fetchAdopcion().then((r) => { if (r && Array.isArray(r.funciones)) setD(r); }).catch(() => {}); }, []);
  if (!d) return null;
  const s = d.situaciones;

  return (
    <section data-testid="adopcion">
      <h2 className="mb-1 text-[13px] font-bold text-foreground">Adopción de los estudios nuevos</h2>
      <p className="mb-2.5 text-[12px] text-muted-foreground">
        {d.total} {d.total === 1 ? 'estudio' : 'estudios'} del alta nueva. La madurez sale de lo que hacen (reservas reales y actividad), no de los días desde el alta.
        Completar la guía no es estar activado.
      </p>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {MADUREZ.map((m) => (
          <span key={m} className="rounded-full bg-muted px-2.5 py-1 text-[11.5px] font-semibold text-foreground">{ETIQUETA_MADUREZ[m]}: {d.madurez[m]}</span>
        ))}
      </div>

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Sin terminar de configurar', s.sinTerminarConfiguracion], ['Sin primera clase (con las bases)', s.sinPrimeraClase],
          ['Con clases y sin reservas', s.sinReservas], ['Dejaron de usarlo', s.dejaronDeUsar],
        ].map(([t, n]) => (
          <div key={t as string} className="rounded-2xl border border-border bg-card px-4 py-3">
            <p className="text-[11.5px] text-muted-foreground">{t}</p>
            <p className="text-[20px] font-semibold tabular-nums text-foreground">{n}</p>
          </div>
        ))}
      </div>
      {s.sinDatoDeActividad > 0 && <p className="mb-3 text-[12px] text-muted-foreground">{s.sinDatoDeActividad} sin dato de actividad: no se les cuenta como activos ni como perdidos.</p>}

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card px-4 py-3 text-[12.5px]">
          <h3 className="mb-1.5 font-semibold text-foreground">Uso de cada función</h3>
          <ul className="space-y-1">
            {d.funciones.map((f) => (
              <li key={f.id} className="flex items-center gap-2">
                <span className="w-44 shrink-0 text-muted-foreground">{f.etiqueta}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-foreground/70" style={{ width: `${f.pct ?? 0}%` }} /></span>
                <span className="w-20 text-right tabular-nums text-foreground">{f.estudios} · {p(f.pct)}</span>
              </li>
            ))}
          </ul>
          {d.masUsada && <p className="mt-2 text-muted-foreground">Más usada: <b className="text-foreground">{d.masUsada}</b> · Menos usada: <b className="text-foreground">{d.menosUsada}</b></p>}
        </div>

        <div className="rounded-2xl border border-border bg-card px-4 py-3 text-[12.5px]">
          <h3 className="mb-1.5 font-semibold text-foreground">Dónde se quedan</h3>
          {d.friccion.length === 0 ? <p className="text-muted-foreground">Ninguno atascado ahora mismo.</p> : (
            <ul className="space-y-1">{d.friccion.map((f) => (
              <li key={f.tipo} className="flex justify-between"><span className="text-muted-foreground">{ETIQUETA_BLOQUEO[f.tipo] ?? f.tipo}</span><b className="tabular-nums text-foreground">{f.estudios}</b></li>
            ))}</ul>
          )}
          {d.atascados.length > 0 && (
            <>
              <h3 className="mb-1 mt-3 font-semibold text-foreground">Sin actuar desde hace 24 h o más</h3>
              <ul className="space-y-0.5">{d.atascados.slice(0, 8).map((a) => (
                <li key={a.studioId} className="flex justify-between gap-2"><span className="truncate text-foreground">{a.nombre}</span><span className="shrink-0 text-muted-foreground">{ETIQUETA_BLOQUEO[a.tipo] ?? a.tipo} · {a.horas ?? '—'} h</span></li>
              ))}</ul>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 rounded-2xl border border-border bg-card px-4 py-3 text-[12.5px]">
        <h3 className="mb-1.5 font-semibold text-foreground">Embudo por semana de alta</h3>
        {d.cohortes.length === 0 ? <p className="text-muted-foreground">Sin altas todavía.</p> : (
          <table className="w-full text-left tabular-nums">
            <thead><tr className="text-muted-foreground"><th className="font-medium">Semana</th><th className="font-medium">Altas</th><th className="font-medium">Con clase</th><th className="font-medium">Con reserva</th></tr></thead>
            <tbody>{d.cohortes.map((c) => (
              <tr key={c.semana}><td>{c.semana}</td><td>{c.altas}</td><td>{c.conClase} · {p(c.pctClase)}</td><td>{c.conReserva} · {p(c.pctReserva)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card px-4 py-3 text-[12.5px]">
          <h3 className="mb-1.5 font-semibold text-foreground">Recomendaciones (30 días)</h3>
          {d.recomendaciones.length === 0 ? <p className="text-muted-foreground">Todavía sin datos.</p> : (
            <ul className="space-y-1">{d.recomendaciones.map((r) => (
              <li key={r.clave} className="flex justify-between gap-2"><span className="text-muted-foreground">{r.clave}</span>
                <span className="tabular-nums text-foreground">{r.mostradas} vistas · {r.descartadas} descartadas ({p(r.pctDescartadas)}) · {r.aplazadas} aplazadas</span></li>
            ))}</ul>
          )}
        </div>
        <div className="rounded-2xl border border-border bg-card px-4 py-3 text-[12.5px]">
          <h3 className="mb-1.5 font-semibold text-foreground">Ayudas contextuales (30 días)</h3>
          {d.ayudas.length === 0 ? <p className="text-muted-foreground">Todavía sin datos.</p> : (
            <ul className="space-y-1">{d.ayudas.map((a) => (
              <li key={a.clave} className="flex justify-between gap-2"><span className="text-muted-foreground">{a.clave}</span><span className="tabular-nums text-foreground">{a.vistas} vistas · {a.cerradas} cerradas</span></li>
            ))}</ul>
          )}
        </div>
      </div>
      <p className="mt-2 text-[12px] text-muted-foreground">Aún sin medir: {d.sinMedir.join('; ')}.</p>
    </section>
  );
}
