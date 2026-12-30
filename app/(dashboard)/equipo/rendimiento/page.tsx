'use client';

// Fila 17 del informe estratégico: "Se paga igual a quien retiene y a quien
// no" → rendimiento de instructoras por retención, conversión y red social.
// Informe de solo lectura, calculado al vuelo — no cambia nada de la
// liquidación ni del pago, solo mide.

import { useEffect, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { MarcoEquipoMovil } from '@/components/equipo/meses-movil';
import { Boton, Renglon, Seccion, Tarjeta, Vacio } from '@/components/movil/piezas';
import { useRol } from '@/lib/permisos';
import { puedeGestionarEquipo } from '@/lib/permisos-reglas';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { fetchRendimientoInstructoras, type RendimientoInstructoraApi } from '@/lib/api-client';

// Coma decimal («66,7%», no «66.7%»): los porcentajes llegan con un decimal. Uno
// reutilizado, no un formateador por cifra (ver `porZona` en lib/utils.ts).
const PORCENTAJE = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

function Metrica({ etiqueta, pct, n }: { etiqueta: string; pct: number | null; n: number }) {
  return (
    <div>
      <p className="text-muted-foreground">{etiqueta}</p>
      {pct === null ? (
        <p className="text-[13px] text-muted-foreground">Sin dato</p>
      ) : (
        <p className="font-semibold text-foreground">{PORCENTAJE.format(pct)}% <span className="text-[11px] font-normal text-muted-foreground">(de {n})</span></p>
      )}
    </div>
  );
}

export default function RendimientoInstructorasPage() {
  const rol = useRol();
  // ⚠️ Un fallo de carga NO es un equipo vacío: `null` es «no se ha podido
  // cargar» y `[]` es «no hay nadie». Antes los dos acababan en `[]` y un 500
  // se pintaba como «Todavía no hay instructoras de alta».
  const [items, setItems] = useState<RendimientoInstructoraApi[] | null>([]);
  const [cargando, setCargando] = useState(true);
  const [intento, setIntento] = useState(0);
  const movil = usePanelMovil();
  const reintentar = () => { setCargando(true); setIntento(n => n + 1); };

  useEffect(() => {
    let vivo = true;
    fetchRendimientoInstructoras().then(r => { if (vivo) { setItems(r); setCargando(false); } });
    return () => { vivo = false; };
  }, [intento]);

  if (!puedeGestionarEquipo(rol)) {
    return (
      <div className="space-y-5">
        <PageHeader title="Rendimiento del equipo" back={{ href: '/equipo', label: 'Volver a Equipo' }} />
        <p className="text-sm text-muted-foreground">No tienes permiso para ver esta pantalla.</p>
      </div>
    );
  }

  if (movil) return (
    <MarcoEquipoMovil titulo="Rendimiento del equipo">
      <p className="mv-texto-largo">Últimos 90 días. No cambia nada de la liquidación, solo mide.</p>
      {cargando ? <p className="mv-nota" role="status">Cargando…</p>
        : items === null ? <Vacio titulo="No hemos podido cargar el rendimiento" accion={<Boton onClick={reintentar}>Reintentar</Boton>}>Es un problema nuestro, no que te falten instructores. Vuelve a intentarlo.</Vacio>
        : items.length === 0 ? <Vacio titulo="Todavía no hay instructores de alta." />
        : items.map(i => (
          <div key={i.instructorId}>
            <Seccion titulo={i.nombre} />
            {i.datosInsuficientes ? (
              <p className="mv-nota">Todavía no hay datos suficientes (necesita al menos 5 clientes propios y 60 días dando clases en el estudio).</p>
            ) : (
              <Tarjeta>
                {([['Retención', i.retencionPct, i.nParaRetencion], ['Conversión de primerizas', i.conversionPct, i.nParaConversion], ['Red social', i.redSocialPct, i.nAlumnasAtribuidas]] as const).map(([que, pct, n]) => (
                  <Renglon key={que} texto={que} fuerte={pct !== null} nota={pct === null ? undefined : `de ${n}`} valor={pct === null ? 'Sin dato' : `${PORCENTAJE.format(pct)}%`} />
                ))}
              </Tarjeta>
            )}
          </div>
        ))}
    </MarcoEquipoMovil>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rendimiento del equipo"
        description="Retención, conversión de primerizas y red social: últimos 90 días. No cambia nada de la liquidación, solo mide."
        back={{ href: '/equipo', label: 'Volver a Equipo' }}
      />

      {cargando ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : items === null ? (
        <EmptyState
          icono={TrendingUp}
          titulo="No hemos podido cargar el rendimiento"
          descripcion="Es un problema nuestro, no que te falten instructores. Vuelve a intentarlo."
          cta={{ label: 'Reintentar', onClick: reintentar }}
        />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay instructores de alta.</p>
      ) : (
        <div className="space-y-4">
          {items.map(i => (
            <div key={i.instructorId} className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-[14px] font-semibold text-foreground mb-3">{i.nombre}</h2>
              {i.datosInsuficientes ? (
                <p className="text-[13px] text-muted-foreground">
                  Todavía no hay datos suficientes (necesita al menos 5 clientes propios y 60 días dando clases en el estudio).
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-[13px]">
                  <Metrica etiqueta="Retención" pct={i.retencionPct} n={i.nParaRetencion} />
                  <Metrica etiqueta="Conversión de primerizas" pct={i.conversionPct} n={i.nParaConversion} />
                  <Metrica etiqueta="Red social" pct={i.redSocialPct} n={i.nAlumnasAtribuidas} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
