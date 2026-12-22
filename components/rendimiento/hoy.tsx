'use client';

// «Hoy merece tu atención»: el mensaje del día (components/decision/veredicto-del-dia.tsx)
// con lo que lo sitúa: quién lo dice y cuándo se analizó. Igual en Resumen y en Oportunidades.
import type { ReactNode } from 'react';
import { VeredictoDelDia } from '@/components/decision/veredicto-del-dia';
import { ESPECIALISTA_INFO } from '@/components/decision/especialista-info';
import { useStudio } from '@/lib/studio-context';
import { TZ_ESTUDIO, hoyEnEstudio } from '@/lib/utils';
import type { Situaciones } from './usar-situaciones';
import { diaCorto } from './piezas';

function analizado(iso: string): string {
  const d = new Date(iso);
  const dia = hoyEnEstudio(d);
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: TZ_ESTUDIO });
  return dia === hoyEnEstudio() ? `Analizado hoy a las ${hora}` : `Analizado el ${diaCorto(dia)} a las ${hora}`;
}

export function HoyMereceTuAtencion({ s, onVerPendiente, analizar }: { s: Situaciones; onVerPendiente: () => void; analizar?: ReactNode }) {
  const { socios } = useStudio();
  const { data } = s;
  if (!data) return null;
  const r = data.veredicto.recomendacion;
  const especialista = r && ESPECIALISTA_INFO[r.especialista];
  const de = r ? s.accionesDe(r) : null;
  const nada = () => {};
  return (
    <VeredictoDelDia
      veredicto={data.veredicto}
      {...(de ?? { onAprobar: nada, onYaContactada: nada, onYaLoSe: nada })}
      onPosponer={() => { if (r) void s.posponer(r); }}
      nAutonomasHoy={data.nAutonomasHoy ?? 0}
      nAutonomasFallidasHoy={data.nAutonomasFallidasHoy ?? 0}
      totalPendiente={s.totalPendiente}
      onVerPendiente={onVerPendiente}
      // Con menos de cinco clientes no hay historial del que sacar un mensaje: se
      // enseña un ejemplo rotulado de qué aparecerá aquí cuando lo haya.
      sinHistorial={socios.filter(x => x.activo).length < 5}
      // Tenti piensa mientras dura el análisis (y no el POST: eso es «Analizando…» del botón).
      analisis={s.analisis}
      analizar={analizar}
      cabecera={(
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="rounded-full bg-foreground px-2.5 py-0.5 font-semibold text-background">Hoy merece tu atención</span>
          {especialista && <span className="rounded-full border border-border bg-card px-2.5 py-0.5 font-semibold text-foreground">{especialista.nombre}</span>}
          {data.resumen?.generadoEn && <span className="text-foreground sm:ml-auto">{analizado(data.resumen.generadoEn)}</span>}
        </div>
      )}
    />
  );
}
