// Cifrado del endpoint de WhatsApp Flows (Meta): RSA-OAEP (SHA-256) para la clave AES y AES-128-GCM para el cuerpo. PURO (solo node:crypto).
//
// Petición: { encrypted_flow_data, encrypted_aes_key, initial_vector } en base64. La clave AES (16 bytes) viene cifrada con la
// clave PÚBLICA que el estudio/Tentare registró en Meta; aquí se descifra con la PRIVADA. En el cuerpo cifrado, los últimos 16
// bytes son la etiqueta GCM. La respuesta se cifra con la MISMA clave AES y el vector INVERTIDO bit a bit, y se devuelve como
// texto base64 (cifrado + etiqueta). Forma tomada de la documentación de Meta; sin verificar contra Meta real (ver docs).
import { constants, createCipheriv, createDecipheriv, privateDecrypt, type KeyObject } from 'node:crypto';

export interface PeticionFlow { encrypted_flow_data: string; encrypted_aes_key: string; initial_vector: string }
export interface DescifradoFlow { cuerpo: unknown; claveAes: Buffer; vector: Buffer }

/** Lanza si algo no cuadra: quien llama contesta 421 (Meta vuelve a pedir la clave pública). */
export function descifrarPeticionFlow(p: PeticionFlow, clavePrivada: string | KeyObject): DescifradoFlow {
  if (!p || typeof p.encrypted_flow_data !== 'string' || typeof p.encrypted_aes_key !== 'string' || typeof p.initial_vector !== 'string') {
    throw new Error('petición de Flow incompleta');
  }
  const claveAes = privateDecrypt(
    { key: clavePrivada, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(p.encrypted_aes_key, 'base64'),
  );
  if (claveAes.length !== 16) throw new Error('clave AES no válida');
  const vector = Buffer.from(p.initial_vector, 'base64');
  if (vector.length !== 12 && vector.length !== 16) throw new Error('vector no válido');
  const datos = Buffer.from(p.encrypted_flow_data, 'base64');
  if (datos.length <= 16) throw new Error('cuerpo cifrado demasiado corto');
  const cifrado = datos.subarray(0, datos.length - 16);
  const etiqueta = datos.subarray(datos.length - 16);
  const d = createDecipheriv('aes-128-gcm', claveAes, vector);
  d.setAuthTag(etiqueta);
  const claro = Buffer.concat([d.update(cifrado), d.final()]).toString('utf8');
  return { cuerpo: JSON.parse(claro), claveAes, vector };
}

/** Cifra la respuesta con la clave de la petición y el vector invertido; devuelve el texto base64 que espera Meta. */
export function cifrarRespuestaFlow(respuesta: unknown, claveAes: Buffer, vector: Buffer): string {
  const invertido = Buffer.from(vector.map((b) => ~b & 0xff));
  const c = createCipheriv('aes-128-gcm', claveAes, invertido);
  return Buffer.concat([c.update(JSON.stringify(respuesta), 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
