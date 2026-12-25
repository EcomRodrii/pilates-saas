// Lo que la pantalla dice de cada rol. Las casillas salen de `lib/permisos-areas.ts`.
import type { Rol } from '../types';

export const ROLES_EN_ORDEN: readonly Rol[] = ['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR'];

export const DONDE_TRABAJA: Record<Rol, string> = {
  PROPIETARIO: 'Panel', MANAGER: 'Panel', RECEPCION: 'Panel', INSTRUCTOR: 'Tentare Manager',
};

export const DESCRIPCION_ROL: Record<Rol, string> = {
  PROPIETARIO: 'Acceso total: negocio, cobros, marketing, informes, automatizaciones y equipo.',
  MANAGER: 'Lleva el día a día de la sede: agenda, clientes, sustituciones y equipo. No ve cobros ni informes.',
  RECEPCION: 'Reservas, clientes, cobros y caja. No entra en Equipo, informes ni Configuración.',
  INSTRUCTOR: 'No ve el panel de gestión: trabaja en Tentare Manager con su agenda, sus bajas y sus clientes.',
};
