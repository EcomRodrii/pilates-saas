// El saludo de Inicio según la hora de su móvil. Puro.

/** De 6 a 14 «Buenos días», de 14 a 21 «Buenas tardes»; el resto «Buenas noches». `null` = aún sin reloj. */
export function saludoDe(hora: number | null, nombre: string): string {
  const s = hora === null ? 'Hola' : hora >= 6 && hora < 14 ? 'Buenos días' : hora >= 14 && hora < 21 ? 'Buenas tardes' : 'Buenas noches';
  return nombre ? `${s}, ${nombre}` : s;
}
