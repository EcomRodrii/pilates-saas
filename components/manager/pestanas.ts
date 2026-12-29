// Las secciones de Manager para quien ha entrado: las mismas en la barra, en el menú, en el título y en «Buscar».
// Con pantalla propia son pocas a propósito (Marcos, 26-dic-2026). Lo demás del panel se ofrece debajo, en «Más» y en
// Configuración (`lib/gestion/menu-panel.ts`): abre la pantalla del panel dentro del marco del móvil.
import { CalendarDays, ChartNoAxesColumn, DoorOpen, IdCard, Menu, Settings, Sun, TabletSmartphone, Ticket, Users, Wallet, type LucideIcon } from 'lucide-react';
import type { SesionGestion } from '@/lib/gestion/cliente';
import { INICIO_MANAGER, RUTA_KIOSCO } from '@/lib/gestion/rutas';
import { puedeVer } from '@/lib/permisos-reglas';

export const MENU_MANAGER = '/manager/mas';
export const AJUSTES_MANAGER = '/manager/ajustes';

export interface Pestana {
  href: string; texto: string; Icono: LucideIcon;
  /** Con qué otras palabras se busca. */
  busca?: string;
}
type Quien = Pick<SesionGestion, 'rol' | 'capacidades'>;

export const KIOSCO: Pestana = { href: RUTA_KIOSCO, texto: 'Modo kiosco', Icono: TabletSmartphone, busca: 'pin puerta tableta ipad qr' };
/**
 * Quien puede dejar este dispositivo en la puerta. Sin el QR del estudio encendido no lee nada: lo ve solo quien puede
 * encenderlo, y se enciende allí mismo.
 */
export const hayKiosco = ({ rol, capacidades, qrAcceso }: Quien & Pick<SesionGestion, 'qrAcceso'>): boolean => (
  capacidades.equipo && (qrAcceso || rol === 'PROPIETARIO')
);

export function pestanasDe({ rol, capacidades: { llegadas, clientes, equipo } }: Quien): Pestana[] {
  return [
    // Recepción vive en la puerta: su «Hoy» son las llegadas.
    { href: INICIO_MANAGER, texto: llegadas ? 'Llegadas' : 'Hoy', Icono: llegadas ? DoorOpen : Sun, busca: 'inicio' },
    { href: '/manager/agenda', texto: equipo ? 'Calendario' : 'Agenda', Icono: CalendarDays, busca: 'agenda horario clases' },
    ...(clientes || rol === 'INSTRUCTOR' ? [{ href: '/manager/clientes', texto: 'Clientes', Icono: Users }] : []),
    // La misma puerta que el panel: quien no puede abrir Cobros no lo ve. Recepción tampoco: su barra no cambia
    // (cobra desde «Te deben» y la ficha) hasta que se decida ofrecérselo.
    ...(puedeVer(rol, '/cobros') && !llegadas ? [{ href: '/manager/cobros', texto: 'Cobros', Icono: Wallet, busca: 'cobrar deudas recibos' }] : []),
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
    { href: AJUSTES_MANAGER, texto: 'Configuración', Icono: Settings, busca: 'ajustes horario cierre festivo qr datos del estudio salas aforo' },
  ];
}

/** Todas, en el orden del menú. */
export const seccionesDe = (quien: Quien): Pestana[] => [...pestanasDe(quien).filter((p) => p.href !== MENU_MANAGER), ...seccionesDelEstudio(quien)];
