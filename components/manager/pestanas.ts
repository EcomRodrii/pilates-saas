// Las secciones de Manager para quien ha entrado: las mismas en la barra, en el menú, en el título y en «Buscar».
// Son pocas a propósito (Marcos, 26-dic-2026): el móvil es para el día a día y para tocar algo puntual. Lo demás del panel se
// hace en el ordenador; un enlace a ello (un correo, un aviso) se abre igual, pero aquí no se ofrece.
import { CalendarDays, ChartNoAxesColumn, DoorOpen, IdCard, Menu, Settings, Sun, Ticket, Users, type LucideIcon } from 'lucide-react';
import type { SesionGestion } from '@/lib/gestion/cliente';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

export const MENU_MANAGER = '/manager/mas';
export const AJUSTES_MANAGER = '/manager/ajustes';

export interface Pestana {
  href: string; texto: string; Icono: LucideIcon;
  /** Con qué otras palabras se busca. */
  busca?: string;
}
type Quien = Pick<SesionGestion, 'rol' | 'capacidades'>;

export function pestanasDe({ rol, capacidades: { llegadas, clientes, equipo } }: Quien): Pestana[] {
  return [
    // Recepción vive en la puerta: su «Hoy» son las llegadas.
    { href: INICIO_MANAGER, texto: llegadas ? 'Llegadas' : 'Hoy', Icono: llegadas ? DoorOpen : Sun, busca: 'inicio' },
    { href: '/manager/agenda', texto: equipo ? 'Calendario' : 'Agenda', Icono: CalendarDays, busca: 'agenda horario clases' },
    ...(clientes || rol === 'INSTRUCTOR' ? [{ href: '/manager/clientes', texto: 'Clientes', Icono: Users }] : []),
    { href: MENU_MANAGER, texto: 'Más', Icono: Menu },
  ];
}

/** Las que no caben en la barra: son de mirar o de tocar una vez, no de cada clase. */
export function seccionesDelEstudio({ capacidades: { equipo, negocio, personal } }: Quien): Pestana[] {
  if (!equipo) return [];
  return [
    ...(personal ? [{ href: '/manager/equipo', texto: 'Equipo', Icono: IdCard, busca: 'instructores personal' }] : []),
    { href: '/manager/membresias', texto: 'Membresías', Icono: Ticket, busca: 'tarifas bonos cuotas precios productos' },
    ...(negocio ? [{ href: '/manager/informes', texto: 'Informes', Icono: ChartNoAxesColumn, busca: 'cifras ingresos ocupacion' }] : []),
    { href: AJUSTES_MANAGER, texto: 'Configuración', Icono: Settings, busca: 'ajustes horario cierre festivo qr datos del estudio' },
  ];
}

/** Todas, en el orden del menú. */
export const seccionesDe = (quien: Quien): Pestana[] => [...pestanasDe(quien).filter((p) => p.href !== MENU_MANAGER), ...seccionesDelEstudio(quien)];
