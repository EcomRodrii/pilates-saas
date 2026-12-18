// Acuerdo de encargo (art. 28 RGPD) estudio–Tentare: reglas PURAS de la aceptación y la descarga. No contiene ningún
// texto jurídico: el texto de cada versión lo publica Tentare (service_role) cuando la asesoría de privacidad lo
// haya revisado, y aquí solo se lee. Sin versión publicada no hay nada que aceptar.

export interface IdentidadEstudio { nombre: string; razonSocial: string; nif: string; direccion: string }

const CAMPOS: [keyof IdentidadEstudio, string][] = [
  ['razonSocial', 'razón social'], ['nif', 'NIF'], ['direccion', 'domicilio'],
];

/** La identidad legal del estudio sale de SU ficha. Si falta algún dato no se inventa ni se rellena: no se acepta. */
export function identidadEstudio(fila: { nombre?: unknown; razon_social?: unknown; nif?: unknown; direccion?: unknown } | null):
  { ok: true; identidad: IdentidadEstudio } | { ok: false; faltan: string[] } {
  const t = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const i: IdentidadEstudio = { nombre: t(fila?.nombre), razonSocial: t(fila?.razon_social), nif: t(fila?.nif), direccion: t(fila?.direccion) };
  const faltan = CAMPOS.filter(([k]) => !i[k]).map(([, etiqueta]) => etiqueta);
  return faltan.length ? { ok: false, faltan } : { ok: true, identidad: i };
}

/** Quien acepta declara su nombre y su cargo (no se verifica el poder de representación). */
export function firmanteValido(nombre: unknown, cargo: unknown): { ok: true; nombre: string; cargo: string } | { ok: false; error: string } {
  const n = typeof nombre === 'string' ? nombre.trim().replace(/\s+/g, ' ') : '';
  const c = typeof cargo === 'string' ? cargo.trim().replace(/\s+/g, ' ') : '';
  if (n.length < 3 || n.length > 120) return { ok: false, error: 'Escribe tu nombre completo.' };
  if (c.length < 2 || c.length > 80) return { ok: false, error: 'Escribe tu cargo en el estudio.' };
  return { ok: true, nombre: n, cargo: c };
}

export interface VersionDpa { version: string; hash: string; texto: string; subencargados: unknown; publicada_en: string }
export interface AceptacionDpa {
  id: string; firmante_nombre: string; firmante_cargo: string; aceptada_en: string;
  estudio_identidad: unknown; ip_huella?: string | null;
  declaracion_representacion?: string | null; nivel_autenticacion?: string | null;
  email_firmante?: string | null; email_verificado?: boolean | null;
}

/**
 * Declaración de representación que la firmante marca al aceptar. Redacción PROPUESTA (aportada por Marcos), pendiente de
 * validación jurídica: cambiarla no reescribe las aceptaciones ya guardadas, que conservan el texto que se mostró.
 */
export const DECLARACION_REPRESENTACION =
  'Declaro que dispongo de facultades suficientes para actuar en nombre y representación de la entidad identificada como responsable del tratamiento y para formalizar el presente acuerdo.';

/** Constancia de lo que quedó registrado: solo hechos, ninguna afirmación jurídica. */
export function constanciaAceptacion(a: AceptacionDpa, v: Pick<VersionDpa, 'version' | 'hash' | 'publicada_en'>, huellaRecalculada?: string): string {
  const id = (a.estudio_identidad ?? {}) as Partial<IdentidadEstudio>;
  return [
    'CONSTANCIA DE ACEPTACIÓN DEL ACUERDO DE ENCARGO',
    `Referencia del registro: ${a.id}`,
    `Versión aceptada: ${v.version} (publicada el ${v.publicada_en})`,
    `Huella SHA-256 del texto: ${v.hash}`,
    ...(huellaRecalculada === undefined ? [] : [
      `Comprobación al descargar: la huella recalculada del texto de abajo ${huellaRecalculada === v.hash ? 'COINCIDE con la registrada' : `NO COINCIDE con la registrada (${huellaRecalculada})`}`,
    ]),
    `Aceptado el: ${a.aceptada_en} (hora del servidor)`,
    `Aceptado por: ${a.firmante_nombre}, cargo declarado: ${a.firmante_cargo}`,
    `Estudio: ${id.razonSocial ?? '—'} · NIF ${id.nif ?? '—'} · ${id.direccion ?? '—'}`,
    `Correo de la cuenta: ${a.email_firmante ?? '—'} (${a.email_verificado === true ? 'verificado' : a.email_verificado === false ? 'sin verificar' : 'sin dato'})`,
    `Autenticación de la sesión: ${a.nivel_autenticacion === 'aal2' ? 'con segundo factor (aal2)' : a.nivel_autenticacion === 'aal1' ? 'sin segundo factor (aal1)' : 'sin dato'}`,
    `Declaración de representación marcada: «${a.declaracion_representacion ?? 'no consta'}»`,
    'Nota: nombre y cargo son los declarados al aceptar; Tentare no verifica el poder de representación.',
  ].join('\n');
}

/** Contenido del fichero descargable: constancia + texto exacto de la versión aceptada + sus subencargados congelados. */
export function textoDescarga(a: AceptacionDpa, v: VersionDpa, huellaRecalculada?: string): string {
  return [
    constanciaAceptacion(a, v, huellaRecalculada), '',
    '──────── TEXTO DE LA VERSIÓN ACEPTADA ────────', v.texto, '',
    '──────── SUBENCARGADOS DE ESTA VERSIÓN ────────', JSON.stringify(v.subencargados, null, 2), '',
  ].join('\n');
}

/** La versión vigente es la última publicada. Aceptar una anterior no se admite. */
export function esVersionVigente(hash: string, vigente: { hash: string } | null): boolean {
  return vigente !== null && vigente.hash === hash;
}

/** ¿Hay un acuerdo vigente que este estudio aún no ha aceptado? Sin versión publicada, nunca (no hay nada que aceptar). */
export function acuerdoPendiente(vigente: { hash: string } | null, aceptadas: { version_hash: string }[]): boolean {
  return vigente !== null && !aceptadas.some(a => a.version_hash === vigente.hash);
}
