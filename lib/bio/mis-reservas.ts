import { resolverConfig } from '../theme/campos.ts';
import { CAMPOS_RESERVAR_HORARIO } from '../portal-home-bloques.ts';

/** El estudio puede apagar la pestaña «Mis reservas» de su página de reservas: entonces Bio no la anuncia. */
export function misReservasVisible(bloques: readonly { kind: string; sistemaId?: string; config?: unknown }[]): boolean {
  const horario = bloques.find((b) => b.kind === 'sistema' && b.sistemaId === 'reservarHorario');
  return resolverConfig(CAMPOS_RESERVAR_HORARIO, horario?.config).mostrarMisReservas !== false;
}
