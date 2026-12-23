'use client';

// La franja de arriba del Inicio con el estudio en marcha: los últimos 30 días de un vistazo. Solo datos reales del
// estudio ya cargados; el dinero, solo para quien ve finanzas.

import { useMemo, type ReactNode } from 'react';
import { useStudio } from '@/lib/studio-context';
import { ingresosPorDia, ocupacionEntre, ocupadasPorSesion, reservasPorDia, type PuntoSerie } from '@/lib/inicio/cifras';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { formatoEuros } from '@/components/dashboard/ingresos-nuevo';
import { hoyEnEstudio } from '@/lib/utils';

const DIAS = 30;
const diaDe = (instante: string) => hoyEnEstudio(new Date(instante));

export function FranjaCifras({ hoy, verFinanzas, verClientes, estado }: { hoy: string; verFinanzas: boolean; verClientes: boolean; estado: ReactNode }) {
  const { sesiones, reservas, recibos, socios } = useStudio();
  const datos = useMemo(() => {
    const hechas = reservasPorDia(reservas, hoy, DIAS, diaDe);
    const altas = reservasPorDia(socios.map(s => ({ creadoEn: s.fechaAlta })), hoy, DIAS, diaDe);
    return {
      reservas: hechas,
      altas,
      ingresos: ingresosPorDia(recibos, hoy, DIAS),
      ocupacion: ocupacionEntre(sesiones, ocupadasPorSesion(reservas), hechas[0].clave, hoy, diaDe),
    };
  }, [sesiones, reservas, recibos, socios, hoy]);
  const total = (s: PuntoSerie[]) => s.reduce((t, d) => t + d.valor, 0);

  return (
    <section aria-label="Últimos 30 días" className="relative flex flex-wrap items-center gap-x-10 gap-y-3 text-left">
      <p className="w-full text-[13px] text-muted-foreground sm:w-auto">Últimos 30 días</p>
      <dl className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:flex-1 sm:flex-wrap sm:items-start sm:justify-center sm:gap-x-10">
        <Cifra titulo="Reservas" valor={total(datos.reservas)} serie={datos.reservas} />
        {verFinanzas && <Cifra titulo="Ingresos" valor={<CifraPrivada inline>{formatoEuros(total(datos.ingresos))}</CifraPrivada>} serie={datos.ingresos} />}
        {verClientes && <Cifra titulo="Clientes nuevos" valor={total(datos.altas)} serie={datos.altas} />}
        <Cifra titulo="Ocupación" valor={datos.ocupacion.pct === null ? '—' : `${datos.ocupacion.pct} %`} />
      </dl>
      {estado}
    </section>
  );
}

function Cifra({ titulo, valor, serie }: { titulo: string; valor: ReactNode; serie?: PuntoSerie[] }) {
  const max = Math.max(...(serie?.map(d => d.valor) ?? [0]), 0);
  return (
    <div className="flex flex-col items-start gap-0.5">
      <dt className="text-[13px] text-muted-foreground">{titulo}</dt>
      <dd className="m-0 flex items-center gap-2 text-[14px] font-semibold tabular-nums text-foreground">
        {valor}
        {serie && (
          <svg aria-hidden viewBox="0 0 29 10" className="h-2.5 w-7 text-muted-foreground" preserveAspectRatio="none">
            <polyline fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"
              points={serie.map((d, i) => `${i},${max ? 9 - (d.valor / max) * 8 : 9}`).join(' ')} />
          </svg>
        )}
      </dd>
    </div>
  );
}
