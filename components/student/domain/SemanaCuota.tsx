'use client';

import { useCallback } from 'react';
import { useAsync } from '@/lib/student/useAsync';
import { getDetalleBonos } from '@/lib/student/mis-bonos';
import { textoSemana } from '@/lib/student/semana-cuota';
import { textoQuedaSemana } from '@/lib/student/mi-plan-vista';
import { textoMes, textoQuedaMes } from '@/lib/student/mes-cuota';
import { textoQuedan } from '@/lib/planes/reparto-texto';
import type { Bono } from '@/lib/student/tipos';
import { Skeleton } from '@/components/student/ui/States';

// «Esta semana» de una cuota con tope (P4-E, 5-oct-2026; maqueta de Mi plan, 6-oct-2026): cuántas le cuentan de las que
// incluye, con la MISMA cuenta que el servidor usa para dejarla reservar (`calcular_excede_limite_semanal`), leída de
// `POST /api/public/mis-bonos`. La comparten Mi plan (con su barra) e Inicio («Lo tuyo», en una línea): misma clave de
// memoria, así que abrir una después de la otra no vuelve a pedirlo.
//
// ⚠️ Mientras carga, con error o sin conexión, nunca un «0 de 2»: un cero inventado le diría que puede reservar dos.

/** Lo que cuenta el servidor de SU semana. `activo = false`: no se pide nada (una cuota sin tope). */
export function useSemanaCuota(slug: string, suscripcionId: string | null, activo = true) {
  const cargar = useCallback(
    () => (suscripcionId && activo ? getDetalleBonos(slug, { semanaDe: [suscripcionId] }) : Promise.resolve(null)),
    [slug, suscripcionId, activo],
  );
  const { data, estado, reintentar } = useAsync(cargar, () => false, `cliente:${slug}:bono-semana:${suscripcionId ?? '-'}`);
  const semana = data?.semanas.find((s) => s.suscripcionId === suscripcionId) ?? null;
  return { semana, estado, reintentar };
}

/** Barra por clases (la de la maqueta): una pieza por cada clase que incluye la semana. */
function BarraSemana({ cuentan, limite }: { cuentan: number; limite: number }) {
  const piezas = Math.min(limite, 14);
  return (
    <div aria-hidden style={{ display: 'flex', gap: 5 }}>
      {Array.from({ length: piezas }, (_, i) => (
        <span key={i} style={{ flex: 1, height: 8, borderRadius: 'var(--radius-pill)', background: i < cuentan ? 'var(--accent)' : 'var(--muted)' }} />
      ))}
    </div>
  );
}

export function SemanaCuota({ slug, suscripcionId, nombresTipo }: {
  slug: string;
  suscripcionId: string;
  nombresTipo: Record<string, string>;
}) {
  const { semana, estado, reintentar } = useSemanaCuota(slug, suscripcionId);
  const texto = semana ? textoSemana(semana) : null;
  const queda = semana ? textoQuedaSemana(semana) : null;

  return (
    <div data-testid="semana-cuota" className="stack" style={{ ['--gap' as string]: '6px' }}>
      <div className="row row--between" style={{ alignItems: 'baseline' }}>
        <p style={{ margin: 0, fontSize: 'var(--t-body)', fontWeight: 800 }}>Esta semana</p>
        {estado === 'loading' && !semana && <Skeleton h={22} w={56} />}
        {texto && (
          <p className="t-num" data-testid="semana-cifra" style={{ margin: 0, fontSize: 'var(--t-h2)', fontWeight: 800 }}>
            {semana && semana.limite !== null && semana.cuentan <= semana.limite
              ? <>{semana.cuentan} <span style={{ fontSize: 'var(--t-body)', color: 'var(--muted-foreground)' }}>de {semana.limite}</span></>
              : texto.cifra}
          </p>
        )}
      </div>
      {estado === 'error' && (
        <div className="row row--between">
          <p className="t-small">No hemos podido contar tu semana.</p>
          <button type="button" className="btn btn--secondary btn--sm" onClick={reintentar}>Reintentar</button>
        </div>
      )}
      {estado === 'offline' && !semana && <p className="t-small">Sin conexión.</p>}
      {semana && semana.limite !== null && <BarraSemana cuentan={semana.cuentan} limite={semana.limite} />}
      {queda && <p className="t-meta" data-testid="semana-queda" style={{ margin: 0 }}>{queda}</p>}
      {texto?.recuperacion && <p className="t-meta" style={{ margin: 0 }}>{texto.recuperacion}</p>}
      {semana?.porTipo.filter((t) => nombresTipo[t.tipoClaseId]).map((t) => (
        <p key={t.tipoClaseId} className="t-meta t-num" style={{ margin: 0 }}>{nombresTipo[t.tipoClaseId]}: {t.cuentan} de {t.limite}</p>
      ))}
    </div>
  );
}

/**
 * «Este mes» de una cuota con máximo mensual: la MISMA cuenta que el servidor usa para dejarla reservar
 * (`calcular_excede_limite_mensual`), del mes natural. Comparte petición y memoria con «Esta semana» (misma clave).
 * Sin una cifra del servidor (cargando, error, sin conexión) no se pinta ningún «0 de 4» inventado.
 */
export function MesCuota({ slug, suscripcionId }: { slug: string; suscripcionId: string }) {
  const { semana, estado, reintentar } = useSemanaCuota(slug, suscripcionId);
  const mes = semana?.mes ?? null;
  return (
    <div data-testid="mes-cuota" className="stack" style={{ ['--gap' as string]: '6px' }}>
      <div className="row row--between" style={{ alignItems: 'baseline' }}>
        <p style={{ margin: 0, fontSize: 'var(--t-body)', fontWeight: 800 }}>Este mes</p>
        {estado === 'loading' && !mes && <Skeleton h={22} w={56} />}
        {mes && (
          <p className="t-num" data-testid="mes-cifra" style={{ margin: 0, fontSize: 'var(--t-h2)', fontWeight: 800 }}>
            {mes.cuentan <= mes.limite
              ? <>{mes.cuentan} <span style={{ fontSize: 'var(--t-body)', color: 'var(--muted-foreground)' }}>de {mes.limite}</span></>
              : textoMes(mes)}
          </p>
        )}
      </div>
      {estado === 'error' && (
        <div className="row row--between">
          <p className="t-small">No hemos podido contar tu mes.</p>
          <button type="button" className="btn btn--secondary btn--sm" onClick={reintentar}>Reintentar</button>
        </div>
      )}
      {estado === 'offline' && !mes && <p className="t-small">Sin conexión.</p>}
      {mes && <BarraSemana cuentan={mes.cuentan} limite={mes.limite} />}
      {mes && <p className="t-meta" data-testid="mes-queda" style={{ margin: 0 }}>{textoQuedaMes(mes)}</p>}
    </div>
  );
}

/**
 * Lo que le queda de cada fila de una cuota con sesiones por actividad, contado por el servidor
 * (`saldo_cuota_reparto`). Misma petición y misma memoria que «Esta semana». Sin cifra suya no se pinta ninguna.
 */
export function RepartoCuota({ slug, suscripcionId }: { slug: string; suscripcionId: string }) {
  const { semana, estado, reintentar } = useSemanaCuota(slug, suscripcionId);
  const filas = semana?.reparto ?? null;
  return (
    <div data-testid="reparto-cuota" className="stack" style={{ ['--gap' as string]: '12px' }}>
      {estado === 'loading' && !filas && <Skeleton h={44} />}
      {estado === 'error' && (
        <div className="row row--between">
          <p className="t-small">No hemos podido contar tus sesiones.</p>
          <button type="button" className="btn btn--secondary btn--sm" onClick={reintentar}>Reintentar</button>
        </div>
      )}
      {estado === 'offline' && !filas && <p className="t-small">Sin conexión.</p>}
      {filas?.map((f) => <FilaActividad key={f.actividades} {...f} />)}
    </div>
  );
}

function FilaActividad({ actividades, sesiones, usadas }: { actividades: string; sesiones: number; usadas: number }) {
  return (
    <div data-testid="reparto-fila" className="stack" style={{ ['--gap' as string]: '6px' }}>
      <div className="row row--between" style={{ alignItems: 'baseline', gap: 10 }}>
        <p style={{ margin: 0, fontSize: 'var(--t-body)', fontWeight: 800, minWidth: 0 }}>{actividades}</p>
        <p className="t-meta t-num" style={{ margin: 0, flexShrink: 0 }}>{textoQuedan(sesiones, usadas)}</p>
      </div>
      <BarraSemana cuentan={usadas} limite={sesiones} />
    </div>
  );
}

/** Un bono combinado: lo que le queda de cada actividad. Va en la propia compra, sin preguntar al servidor. */
export function RepartoBono({ bolsas }: { bolsas: NonNullable<Bono['bolsas']> }) {
  return (
    <div data-testid="reparto-bono" className="stack" style={{ ['--gap' as string]: '12px' }}>
      {bolsas.map((b) => <FilaActividad key={b.id} actividades={b.actividades} sesiones={b.sesiones} usadas={b.sesiones - b.restantes} />)}
    </div>
  );
}
