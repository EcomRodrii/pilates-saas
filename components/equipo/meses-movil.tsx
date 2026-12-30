'use client';

// Las pantallas de Equipo que hablan de un mes (Tiempo trabajado, Liquidaciones) y Rendimiento, en el teléfono del piloto (30-dic-2026).

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Ellipsis } from 'lucide-react';
import { volver } from '@/components/manager/recorrido';
import { direccionDe } from '@/lib/gestion/direcciones';
import { BotonCabecera, Cabecera, HojaAcciones, Pantalla, Periodo, type Accion } from '@/components/movil/piezas';
import { MESES } from '@/components/equipo/piezas';

export function MarcoEquipoMovil({ titulo, mes, acciones = [], children }: {
  titulo: string; mes?: { anio: number; mes: number; onCambiar: (anio: number, mes: number) => void }; acciones?: readonly Accion[]; children: ReactNode;
}) {
  const router = useRouter();
  const [mas, setMas] = useState(false);
  const ir = (delta: number) => () => {
    if (!mes) return;
    const d = new Date(mes.anio, mes.mes - 1 + delta, 1);
    mes.onCambiar(d.getFullYear(), d.getMonth() + 1);
  };
  return (
    <Pantalla>
      <Cabecera titulo={titulo} atras={() => volver({ back: router.back, replace: r => router.replace(direccionDe(r)) })}>
        {acciones.length > 0 && <BotonCabecera etiqueta="Más acciones" Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setMas(true)} />}
      </Cabecera>
      {mes && <div data-testid="selector-mes"><Periodo texto={<span className="capitalize">{MESES[mes.mes - 1]} {mes.anio}</span>} anterior="Mes anterior" siguiente="Mes siguiente" alAnterior={ir(-1)} alSiguiente={ir(1)} /></div>}
      {children}
      <HojaAcciones abierta={mas} titulo={titulo} alCerrar={() => setMas(false)} acciones={[...acciones]} />
    </Pantalla>
  );
}
