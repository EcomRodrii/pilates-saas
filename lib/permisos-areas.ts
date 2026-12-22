// Los permisos de cada rol, por área, para «Usuarios y permisos → Roles».
//
// NO es una segunda fuente de verdad: cada casilla se CALCULA con las mismas funciones de
// `lib/permisos-reglas.ts` que usan la UI y las rutas (y que la RLS copia). Aquí solo se les
// pone nombre. Si una regla cambia, la pantalla cambia sola.
//
// Los roles del sistema no se editan: cada casilla editable exigiría su propia política en la
// base de datos, y una casilla que solo esconde botones no es un permiso. Lo único que el
// estudio puede cambiar son los dos ajustes que sí se aplican de verdad (`AJUSTES_DE_ROL`).
//
// Puro: lo ejecuta `node --test`.

import * as P from './permisos-reglas.ts';
import type { Rol } from './types';

export interface AjustesDeRol {
  recepcionDaCortesias: boolean;
  instructorasCreanClases: boolean;
}

export const AJUSTES_DE_ROL: Partial<Record<Rol, keyof AjustesDeRol>> = {
  RECEPCION: 'recepcionDaCortesias',
  INSTRUCTOR: 'instructorasCreanClases',
};

export interface Permiso {
  id: string;
  nombre: string;
  lo: (rol: Rol, a: AjustesDeRol) => boolean;
  /** El rol cuyo ajuste del estudio decide esta casilla (la única que se puede tocar). */
  ajuste?: Rol;
}

export interface AreaDePermisos {
  id: string;
  nombre: string;
  permisos: readonly Permiso[];
}

const ruta = (r: string) => (rol: Rol) => P.puedeVer(rol, r);

export const AREAS_DE_PERMISOS: readonly AreaDePermisos[] = [
  { id: 'inicio', nombre: 'Inicio', permisos: [
    { id: 'ver-resumen', nombre: 'Ver el resumen del estudio', lo: ruta('/dashboard') },
    { id: 'centro-de-control', nombre: 'Centro de control', lo: ruta('/centro-de-control') },
  ] },
  { id: 'calendario', nombre: 'Calendario y clases', permisos: [
    { id: 'ver-calendario', nombre: 'Ver el calendario en el panel', lo: ruta('/calendario') },
    { id: 'gestionar-calendario', nombre: 'Crear, mover y cancelar clases', lo: r => P.puedeGestionarCalendario(r) },
    { id: 'crear-propias', nombre: 'Crear sus propias clases', lo: (r, a) => P.puedeCrearClasesPropias(r, a.instructorasCreanClases), ajuste: 'INSTRUCTOR' },
  ] },
  { id: 'clientes', nombre: 'Clientes', permisos: [
    { id: 'gestionar-clientes', nombre: 'Dar de alta y editar clientes', lo: r => P.puedeGestionarClientas(r) },
    { id: 'datos-privados', nombre: 'Ver datos privados (DNI, fecha de nacimiento)', lo: r => P.puedeVerDatosPrivadosSocia(r) },
    { id: 'borrar-datos', nombre: 'Borrar los datos de un cliente', lo: r => P.puedeBorrarDatosClienta(r) },
    { id: 'notas', nombre: 'Ver notas internas', lo: r => P.puedeVerNotasInternas(r) },
  ] },
  { id: 'salud', nombre: 'Salud', permisos: [
    { id: 'semaforo', nombre: 'Ver el semáforo de salud', lo: r => P.puedeVerSemaforo(r) },
    { id: 'ficha-clinica', nombre: 'Ver la ficha clínica', lo: r => P.puedeVerFichaClinica(r) },
  ] },
  { id: 'cobros', nombre: 'Cobros y caja', permisos: [
    { id: 'mover-dinero', nombre: 'Cobrar y usar la caja', lo: r => P.puedeMoverDinero(r) },
    { id: 'finanzas', nombre: 'Ver facturas y cobros', lo: r => P.puedeVerFinanzas(r) },
    { id: 'cortesias', nombre: 'Dar cortesías', lo: (r, a) => P.puedeDarCortesia(r, a.recepcionDaCortesias), ajuste: 'RECEPCION' },
    { id: 'registro-dinero', nombre: 'Ver el registro de cambios de dinero', lo: r => P.puedeVerAuditoriaFinanciera(r) },
  ] },
  { id: 'equipo', nombre: 'Equipo y usuarios', permisos: [
    { id: 'gestionar-equipo', nombre: 'Gestionar el equipo', lo: r => P.puedeGestionarEquipo(r) },
    { id: 'invitar', nombre: 'Invitar y quitar acceso', lo: r => P.rolesQuePuedeAsignar(r).length > 0 },
    { id: 'transferir', nombre: 'Transferir la propiedad (solo la cuenta propietaria del estudio)', lo: r => r === 'PROPIETARIO' },
  ] },
  { id: 'marketing', nombre: 'Marketing e informes', permisos: [
    { id: 'marketing', nombre: 'Marketing y campañas', lo: ruta('/marketing') },
    { id: 'automatizaciones', nombre: 'Automatizaciones', lo: ruta('/automatizaciones') },
    { id: 'informes', nombre: 'Informes', lo: ruta('/informes') },
  ] },
  { id: 'configuracion', nombre: 'Configuración', permisos: [
    { id: 'entrar-config', nombre: 'Entrar en Configuración', lo: ruta('/configuracion') },
    { id: 'sede', nombre: 'Horario, salas y tipos de clase', lo: r => P.puedeGestionarSede(r) },
    { id: 'negocio', nombre: 'Marca, cobros, políticas y protección de datos', lo: ruta('/configuracion/politicas') },
    { id: 'claves', nombre: 'Claves de la API', lo: r => P.puedeGestionarClavesApi(r) },
  ] },
];

export function contarPermisos(rol: Rol, area: AreaDePermisos, a: AjustesDeRol): { concedidos: number; total: number } {
  return { concedidos: area.permisos.filter(p => p.lo(rol, a)).length, total: area.permisos.length };
}
