import { resolverConfig } from '../theme/campos.ts';
import { CAMPOS_RESERVAR_HORARIO, resolverBloques } from '../portal-home-bloques.ts';

/** El estudio puede apagar la pestaña «Mis reservas» de su página de reservas: entonces Bio no la anuncia. */
export function misReservasVisible(guardado: unknown): boolean {
  // Lo publicado puede ser una lista o un documento {bloques, orden}.
  const horario = resolverBloques(guardado).find((b) => b.kind === 'sistema' && b.sistemaId === 'reservarHorario');
  return resolverConfig(CAMPOS_RESERVAR_HORARIO, horario && horario.kind === 'sistema' ? horario.config : undefined).mostrarMisReservas !== false;
}
