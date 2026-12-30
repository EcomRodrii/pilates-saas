'use client';

// Mensajería en el teléfono (diseño aprobado): la cabecera con sus cuatro vistas y los avisos. La bandeja, el tablón y el envío
// ponen sus propios botones en esa cabecera. Los datos y los manejadores son los de `app/(dashboard)/mensajeria/page.tsx`.

import { useState, type ReactNode } from 'react';
import { AlertTriangle, Bell, Check, CheckCheck, Ellipsis, Info, Plus, Users, XCircle, type LucideIcon } from 'lucide-react';
import { DecisionesPendientes } from '@/components/dashboard/decisiones-pendientes';
import type { NotifItem } from '@/lib/notifications/client';
import { BotonCabecera, Buscador, Cabecera, Fila, FilaConBoton, HojaAcciones, Mosaico, Vacio, type Accion, type Vista } from '@/components/movil/piezas';

export interface BotonesDeVista {
  /** Lo que se crea desde esta vista: el «+». */
  crear?: { etiqueta: string; alPulsar: () => void };
  acciones?: readonly Accion[];
}
export type PonerCabecera = (botones: BotonesDeVista) => ReactNode;

export function CabeceraMensajeria({ titulo, vista, vistas, crear, acciones = [] }: { titulo: string; vista: string; vistas: readonly Vista[] } & BotonesDeVista) {
  const [mas, setMas] = useState(false);
  return (
    <>
      <Cabecera titulo={titulo} vista={vista} vistas={vistas}>
        <BotonCabecera etiqueta="Más acciones" Icono={Ellipsis} onClick={() => setMas(true)} />
        {crear && <BotonCabecera etiqueta={crear.etiqueta} Icono={Plus} onClick={crear.alPulsar} />}
      </Cabecera>
      <HojaAcciones abierta={mas} titulo="Mensajería" alCerrar={() => setMas(false)} acciones={[...acciones, { texto: 'Ver clientes', icono: Users, href: '/clientas' }]} />
      <DecisionesPendientes en="/mensajeria" />
    </>
  );
}

const ICONO: Partial<Record<NotifItem['priority'], LucideIcon>> = { CRITICA: XCircle, ALTA: AlertTriangle, MEDIA: Info };

export function AvisosMovil({ avisos, sinLeer, busqueda, onBuscar, onLeer, onLeerTodas, cuando }: {
  avisos: readonly NotifItem[]; sinLeer: number; busqueda: string; onBuscar: (v: string) => void;
  onLeer: (n: NotifItem) => void; onLeerTodas: () => void; cuando: (iso: string) => string;
}) {
  return (
    <>
      <Buscador valor={busqueda} alCambiar={onBuscar} etiqueta="Buscar notificaciones" />
      {sinLeer > 0 && (
        <div className="mv-estado mv-gris">
          <span>{sinLeer} sin leer</span>
          <button type="button" className="mv-pastilla" onClick={onLeerTodas}><CheckCheck size={18} aria-hidden />Marcar todas leídas</button>
        </div>
      )}
      {avisos.length === 0 ? (
        busqueda
          ? <Vacio titulo="No hay notificaciones">Nada con «{busqueda.trim()}».</Vacio>
          : <Vacio titulo="Estás al día">Aquí te avisamos de cada reserva, baja y cobro, y de lo que necesita tu atención. También te llega al móvil si activas los avisos.</Vacio>
      ) : (
        <ul>
          {avisos.map((n) => {
            const leida = n.readAt != null;
            const Icono = ICONO[n.priority] ?? Bell;
            const comun = {
              mosaico: <Mosaico><Icono size={24} aria-hidden data-prioridad={n.priority} /></Mosaico>,
              titulo: <>{!leida && <span className="mv-punto mv-sin-leer" role="img" aria-label="Sin leer" />}{n.title}</>,
              datos: [n.body],
              derecha: <span className="mv-cuando">{cuando(n.createdAt)}</span>,
            };
            return (
              <li key={n.id} data-aviso={leida ? 'leido' : 'sin-leer'}>
                {/* La fila lleva a lo que cuenta el aviso; y se puede marcar leída sin salir de aquí. */}
                {n.deepLink && !leida
                  ? <FilaConBoton {...comun} href={n.deepLink} alPulsar={() => onLeer(n)} derecha={(
                    <span className="mv-lado">{comun.derecha}<button type="button" className="mv-redondo mv-encima" aria-label={`Marcar leída: ${n.title}`} onClick={() => onLeer(n)}><Check size={20} aria-hidden /></button></span>
                  )} />
                  : <Fila {...comun} href={n.deepLink ?? undefined} alPulsar={() => onLeer(n)} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
