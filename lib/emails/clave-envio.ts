import { createHash } from 'node:crypto';

// Clave de idempotencia de Resend (24 h): el mismo hecho, al mismo destinatario y con el mismo contenido, sale una vez.
// Va en hash para que ni la dirección ni el nombre viajen en la clave. El contenido entra en él porque Resend rechaza
// (409) reutilizar una clave con un cuerpo distinto: si la plantilla o la hora cambian, es otro correo.
export function claveEnvio(hecho: string, ...partes: string[]): string {
  return `${hecho}-${createHash('sha256').update(JSON.stringify(partes)).digest('hex').slice(0, 40)}`;
}
