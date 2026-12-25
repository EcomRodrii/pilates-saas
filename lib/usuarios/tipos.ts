import type { Rol } from '../types';
import type { AjustesDeRol } from '../permisos-areas';
import type { EstadoUsuario } from './reglas';

export interface Usuario {
  /** El id de la ficha, o `duena` si la cuenta propietaria no tiene ficha. */
  id: string;
  nombre: string;
  email: string | null;
  telefono: string | null;
  rol: Rol;
  estado: EstadoUsuario;
  daClases: boolean;
  esDuena: boolean;
  esYo: boolean;
  color: string | null;
  avatar: string | null;
  fotoUrl: string | null;
  puedeCambiarAcceso: boolean;
  puedeCambiarRol: boolean;
  puedeInvitar: boolean;
  /** Ya entra con una cuenta: al reactivar su ficha no hay que invitar. */
  conCuenta?: boolean;
  /** Se le quitó el acceso. «De baja» lo tapa en `estado`. */
  accesoBloqueado?: boolean;
}

export interface DatosUsuarios {
  yo: { rol: Rol; esDuena: boolean };
  usuarios: Usuario[];
  ajustes: AjustesDeRol;
  estudio: { nombre: string; slug: string | null };
}
