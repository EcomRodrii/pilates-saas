// Las secciones de Manager para quien ha entrado: las mismas en la barra de abajo y en el menú.
import { CalendarDays, DoorOpen, Menu, Sun, Users, type LucideIcon } from 'lucide-react';
import type { SesionGestion } from '@/lib/gestion/cliente';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

export const MENU_MANAGER = '/manager/mas';

export interface Pestana { href: string; texto: string; Icono: LucideIcon }

export function pestanasDe(sesion: SesionGestion): Pestana[] {
  const { llegadas, clientes } = sesion.capacidades;
  return [
    // Recepción vive en la puerta: su «Hoy» son las llegadas.
    { href: INICIO_MANAGER, texto: llegadas ? 'Llegadas' : 'Hoy', Icono: llegadas ? DoorOpen : Sun },
    { href: '/manager/agenda', texto: 'Agenda', Icono: CalendarDays },
    ...(clientes || sesion.rol === 'INSTRUCTOR' ? [{ href: '/manager/clientes', texto: 'Clientes', Icono: Users }] : []),
    { href: MENU_MANAGER, texto: 'Más', Icono: Menu },
  ];
}
