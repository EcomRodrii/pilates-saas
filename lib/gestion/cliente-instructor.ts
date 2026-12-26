'use client';

// Lo del instructor en Tentare Manager: jornada, ausencias, disponibilidad y sus clientes. Son las mismas
// rutas que su parte de la app del estudio (`/api/portal/instructora/*`): sacan quién es del token y del
// `slug`, y lo acotan a lo suyo en el servidor. Aquí solo cambia la sesión con la que se llama.

import { comprobar, ErrorGestion, llamarAlGuardar, post, type SesionGestion } from '@/lib/gestion/cliente';
import { mensajeSeguro } from '@/lib/errores';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { leerRespuestaFichaje, type RespuestaFichaje } from '@/lib/student/fichaje-respuesta';
import type { AlumnaResumen, FichaAlumna } from '@/lib/student/alumnas-instructora';
import type { AusenciaVista, TipoAusencia } from '@/lib/student/perfil-instructora';
import type { SaludAlumna } from '@/lib/datos-salud/salud-para-instructora';
import type { OfertaSustitucion } from '@/lib/student/agenda-instructora';
import type { CategoriaBaja } from '@/lib/student/baja-instructora';
import type { CambiosPerfil } from '@/lib/portal-instructora/editar-perfil';

export type NotaDeSalud = Extract<SaludAlumna, { consentimiento: 'VIGENTE' }>['notas'][number];

const ruta = (nombre: 'fichaje' | 'ausencias' | 'disponibilidad' | 'alumnas' | 'ofertas' | 'baja' | 'perfil/datos') => `/api/portal/instructora/${nombre}`;

async function leer(s: SesionGestion, nombre: Parameters<typeof ruta>[0], cuerpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await post(ruta(nombre), { slug: s.slug, ...cuerpo });
  if (res.status === 403) {
    const d = await res.clone().json().catch(() => null) as { codigo?: string } | null;
    if (d?.codigo === CODIGO_SEGUNDO_PASO) throw new ErrorGestion('servidor', CODIGO_SEGUNDO_PASO);
  }
  comprobar(res, `instructora/${nombre}`);
  return await res.json().catch(() => ({})) as Record<string, unknown>;
}

/** Una escritura: solo se da por hecha si el servidor lo confirma; si no, lanza con su frase. */
async function escribir(s: SesionGestion, nombre: Parameters<typeof ruta>[0], cuerpo: Record<string, unknown>, respaldo: string, method = 'POST'): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await llamarAlGuardar(ruta(nombre), { method, body: JSON.stringify({ slug: s.slug, ...cuerpo }) });
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') throw e;
    throw new ErrorGestion('sin-red', 'Sin conexión: no se ha guardado.');
  }
  if (res.status === 401) throw new ErrorGestion('sin-sesion');
  const d = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok || !d) throw new ErrorGestion('servidor', mensajeSeguro(d?.error, respaldo));
  return d;
}

export async function leerFichaje(s: SesionGestion): Promise<RespuestaFichaje> {
  return leerRespuestaFichaje(await leer(s, 'fichaje', { accion: 'estado' }));
}

export async function ficharJornada(s: SesionGestion, accion: 'entrada' | 'salida'): Promise<RespuestaFichaje> {
  return leerRespuestaFichaje(await escribir(s, 'fichaje', { accion }, 'No hemos podido registrarlo. Inténtalo de nuevo.'));
}

export async function leerAusencias(s: SesionGestion): Promise<AusenciaVista[]> {
  const d = await leer(s, 'ausencias', { accion: 'leer' });
  return Array.isArray(d.items) ? d.items as AusenciaVista[] : [];
}

/** Devuelve cuántas clases suyas caen dentro de la ausencia. */
export async function crearAusencia(s: SesionGestion, datos: { tipo: TipoAusencia; desde: string; hasta: string; motivo: string }): Promise<number> {
  const d = await escribir(s, 'ausencias', { accion: 'crear', ...datos, motivo: datos.motivo.trim() || null }, 'No hemos podido guardar tu ausencia. Vuelve a intentarlo.');
  return typeof d.clasesAfectadas === 'number' ? d.clasesAfectadas : 0;
}

export async function borrarAusencia(s: SesionGestion, id: string): Promise<void> {
  await escribir(s, 'ausencias', { accion: 'borrar', id }, 'No hemos podido quitar la ausencia. Vuelve a intentarlo.');
}

export async function leerDisponibilidad(s: SesionGestion): Promise<string[]> {
  const d = await leer(s, 'disponibilidad', { accion: 'leer' });
  return Array.isArray(d.celdas) ? d.celdas.filter((c): c is string => typeof c === 'string') : [];
}

export async function guardarDisponibilidad(s: SesionGestion, celdas: readonly string[]): Promise<void> {
  await escribir(s, 'disponibilidad', { accion: 'guardar', celdas }, 'No hemos podido guardar tu disponibilidad. Vuelve a intentarlo.');
}

export async function leerMisClientes(s: SesionGestion): Promise<AlumnaResumen[]> {
  const d = await leer(s, 'alumnas', { accion: 'listar' });
  return Array.isArray(d.alumnas) ? d.alumnas as AlumnaResumen[] : [];
}

/** `null` si no existe o no es de sus clases. */
export async function leerMiCliente(s: SesionGestion, socioId: string): Promise<FichaAlumna | null> {
  const res = await post(ruta('alumnas'), { slug: s.slug, accion: 'ficha', socioId });
  if (res.status === 404) return null;
  comprobar(res, 'instructora/alumnas');
  const d = await res.json().catch(() => null) as Partial<FichaAlumna> | null;
  if (!d?.socioId) return null;
  return {
    socioId: d.socioId,
    nombre: d.nombre ?? '',
    fotoUrl: d.fotoUrl ?? null,
    primeraClase: d.primeraClase === true,
    tieneCuenta: d.tieneCuenta === true,
    proximas: Array.isArray(d.proximas) ? d.proximas : [],
    pasadas: Array.isArray(d.pasadas) ? d.pasadas : [],
  };
}

/** Avisos de salud (con consentimiento) y SUS notas. Abrirlo queda registrado en el estudio. */
export async function leerSaludDeCliente(s: SesionGestion, socioId: string): Promise<SaludAlumna> {
  const d = await leer(s, 'alumnas', { accion: 'salud', socioId }) as Partial<Extract<SaludAlumna, { consentimiento: 'VIGENTE' }>> & { consentimiento?: string };
  if (d.consentimiento !== 'VIGENTE') return { consentimiento: 'SIN_CONSENTIMIENTO' };
  return {
    consentimiento: 'VIGENTE',
    semaforo: d.semaforo === 'ROJO' || d.semaforo === 'AMBAR' ? d.semaforo : 'VERDE',
    avisos: Array.isArray(d.avisos) ? d.avisos : [],
    notas: Array.isArray(d.notas) ? d.notas : [],
  };
}

export async function guardarNota(
  s: SesionGestion, socioId: string,
  nota: { textoLibre: string; progreso: string; alertas: string; planProximaSesion: string; sesionId: string | null },
): Promise<NotaDeSalud> {
  const respaldo = 'No hemos podido guardar la nota. Vuelve a intentarlo.';
  const d = await escribir(s, 'alumnas', { accion: 'nota', socioId, nota }, respaldo);
  if (!d.nota) throw new ErrorGestion('servidor', respaldo);
  return d.nota as NotaDeSalud;
}

/** Las clases que el motor de sustituciones le está pidiendo cubrir ahora. */
export async function leerOfertas(s: SesionGestion): Promise<OfertaSustitucion[]> {
  const d = await leer(s, 'ofertas', { accion: 'listar' });
  return Array.isArray(d.ofertas) ? d.ofertas as OfertaSustitucion[] : [];
}

export async function responderOferta(s: SesionGestion, sustitucionId: string, accion: 'aceptar' | 'rechazar'): Promise<void> {
  await escribir(s, 'ofertas', { accion, sustitucionId }, 'No hemos podido registrar tu respuesta. Vuelve a intentarlo.');
}

/** «No puedo dar esta clase»: no la cancela, pide al estudio quien la cubra. */
export async function pedirBaja(s: SesionGestion, sesionId: string, categoria: CategoriaBaja | null): Promise<{ yaAvisada: boolean }> {
  const d = await escribir(s, 'baja', { sesionId, categoria }, 'No hemos podido avisar al estudio. La clase sigue a tu nombre: inténtalo de nuevo.');
  return { yaAvisada: d.yaAvisada === true };
}

/** Su ficha en esta sede. Con varias sedes tiene una por sede y no se copian entre sí. */
export interface PerfilPropio { nombre: string; email: string | null; telefono: string | null; bio: string | null; fotoUrl: string | null }

export async function leerPerfil(s: SesionGestion): Promise<PerfilPropio> {
  const d = await leer(s, 'perfil/datos', {});
  if (typeof d.nombre !== 'string') throw new ErrorGestion('servidor', 'instructora/perfil sin ficha');
  return d as unknown as PerfilPropio;
}

export async function guardarPerfil(s: SesionGestion, cambios: CambiosPerfil): Promise<PerfilPropio> {
  return await escribir(s, 'perfil/datos', { cambios }, 'No hemos podido guardar tus datos.', 'PATCH') as unknown as PerfilPropio;
}

export async function subirFoto(s: SesionGestion, foto: File): Promise<string> {
  const cuerpo = new FormData();
  cuerpo.set('foto', foto);
  let res: Response;
  try {
    res = await llamarAlGuardar(`/api/portal/instructora/foto?slug=${encodeURIComponent(s.slug)}`, { method: 'POST', body: cuerpo });
  } catch (e) {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') throw e;
    throw new ErrorGestion('sin-red', 'Sin conexión: la foto no se ha guardado.');
  }
  if (res.status === 401) throw new ErrorGestion('sin-sesion');
  const d = await res.json().catch(() => null) as { url?: string; error?: string } | null;
  if (!res.ok || !d?.url) throw new ErrorGestion('servidor', mensajeSeguro(d?.error, 'No hemos podido guardar la foto.'));
  return d.url;
}
