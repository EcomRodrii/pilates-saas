// ───────────────────────────────────────────────────────────
// Las firmas de acuerdos, vistas desde el panel. Se leen con la sesión de la propietaria: la cerradura es la
// RLS (solo PROPIETARIO, solo su estudio, con doble factor); el filtro por estudio de aquí es de más.
// Solo lectura. El trazo y el texto se piden al abrir una firma, no con la lista.
// ───────────────────────────────────────────────────────────

import type { SupabaseClient } from '@supabase/supabase-js';
import { validarTrazo, type Trazo } from './firma-acuerdos.ts';
import { TZ_ESTUDIO } from './utils.ts';

export const FIRMAS_POR_PAGINA = 30;

export interface FirmaPanel {
  id: string;
  nombre: string;
  firmadoEn: string;
  /** ¿Firmó el texto que está vigente hoy? */
  vigente: boolean;
  hash: string;
  /** Documento firmado: null = «Acuerdos del estudio» (el texto de siempre). */
  plantilla: { id: string; nombre: string } | null;
  /** Solo en firmas por reserva. `inicio` null = la clase ya no existe. */
  clase: { inicio: string | null; tipoClaseId: string | null } | null;
}

export type ResultadoFirmas =
  | { estado: 'ok'; firmas: FirmaPanel[]; hayMas: boolean }
  | { estado: 'sin-migracion' }
  | { estado: 'error' };

/** El código llegó antes que su migración: faltan las columnas o las tablas. */
export function faltaLaMigracion(err: { code?: string } | null): boolean {
  return ['42703', '42P01', 'PGRST200', 'PGRST204', 'PGRST205'].includes(err?.code ?? '');
}

type FilaFirma = {
  id: string; texto_hash: string; sesion_id: string | null; firmado_en: string; plantilla_id?: string | null;
  socios: { nombre: string | null; apellidos: string | null } | null;
};

export async function listarFirmas(db: SupabaseClient, studioId: string, desde = 0): Promise<ResultadoFirmas> {
  const fallo = (e: { code?: string }): ResultadoFirmas => ({ estado: faltaLaMigracion(e) ? 'sin-migracion' : 'error' });

  const studio = await db.from('studios').select('firma_acuerdos_hash').eq('id', studioId).maybeSingle();
  if (studio.error) return fallo(studio.error);
  const vigente = (studio.data?.firma_acuerdos_hash as string | null | undefined) ?? null;

  // Una fila de más para saber si queda otra página. `id` desempata: sin él, paginar puede saltarse filas.
  // Sin la columna `plantilla_id` (código antes que migración) se lee igual, solo con el texto de siempre.
  const consulta = (columnas: string) => db.from('firmas_acuerdos')
    .select(columnas)
    .eq('studio_id', studioId)
    .order('firmado_en', { ascending: false }).order('id')
    .range(desde, desde + FIRMAS_POR_PAGINA);
  const base = 'id, texto_hash, sesion_id, firmado_en, socios(nombre, apellidos)';
  let lista = await consulta(`${base}, plantilla_id`);
  if (lista.error && ['42703', 'PGRST204'].includes(lista.error.code ?? '')) lista = await consulta(base);
  if (lista.error) return fallo(lista.error);
  const filas = (lista.data ?? []) as unknown as FilaFirma[];
  const pagina = filas.slice(0, FIRMAS_POR_PAGINA);

  const idsPlantilla = [...new Set(pagina.flatMap(f => (f.plantilla_id ? [f.plantilla_id] : [])))];
  const plantillas = new Map<string, { nombre: string; hash: string | null }>();
  if (idsPlantilla.length > 0) {
    const r = await db.from('plantillas_acuerdos').select('id, nombre, hash').eq('studio_id', studioId).in('id', idsPlantilla);
    if (r.error) return fallo(r.error);
    for (const p of r.data ?? []) plantillas.set(p.id as string, { nombre: p.nombre as string, hash: (p.hash as string | null) ?? null });
  }

  const idsSesion = [...new Set(pagina.flatMap(f => (f.sesion_id ? [f.sesion_id] : [])))];
  const sesiones = new Map<string, { inicio: string; tipo_clase_id: string | null }>();
  if (idsSesion.length > 0) {
    const r = await db.from('sesiones').select('id, inicio, tipo_clase_id').eq('studio_id', studioId).in('id', idsSesion);
    if (r.error) return fallo(r.error);
    for (const s of r.data ?? []) sesiones.set(s.id as string, s as { inicio: string; tipo_clase_id: string | null });
  }

  return {
    estado: 'ok',
    hayMas: filas.length > FIRMAS_POR_PAGINA,
    firmas: pagina.map(f => {
      const s = f.sesion_id ? sesiones.get(f.sesion_id) : undefined;
      const pl = f.plantilla_id ? plantillas.get(f.plantilla_id) : undefined;
      return {
        id: f.id,
        nombre: [f.socios?.nombre, f.socios?.apellidos].filter(Boolean).join(' ').trim() || 'Sin nombre',
        firmadoEn: f.firmado_en,
        vigente: f.plantilla_id ? pl?.hash != null && f.texto_hash === pl.hash : vigente !== null && f.texto_hash === vigente,
        plantilla: f.plantilla_id ? { id: f.plantilla_id, nombre: pl?.nombre ?? 'Documento' } : null,
        hash: f.texto_hash,
        clase: f.sesion_id ? { inicio: s?.inicio ?? null, tipoClaseId: s?.tipo_clase_id ?? null } : null,
      };
    }),
  };
}

export interface DetalleFirma {
  /** null = lo guardado no es un trazo válido. */
  trazo: Trazo | null;
  texto: string;
}

/** El trazo y el texto EXACTO que se firmó (su versión, no el vigente). `null` si no se ha podido leer. */
export async function leerDetalleFirma(db: SupabaseClient, studioId: string, f: Pick<FirmaPanel, 'id' | 'hash'>): Promise<DetalleFirma | null> {
  const [firma, version] = await Promise.all([
    db.from('firmas_acuerdos').select('trazo').eq('studio_id', studioId).eq('id', f.id).maybeSingle(),
    db.from('acuerdos_firma_versiones').select('texto').eq('studio_id', studioId).eq('hash', f.hash).maybeSingle(),
  ]);
  if (firma.error || version.error || !firma.data || !version.data) return null;
  const t = validarTrazo(firma.data.trazo);
  return { trazo: t.ok ? t.trazo : null, texto: version.data.texto as string };
}

/** `d` de un <path> en la cuadrícula 0..1000 en la que se guardó la firma. */
export function trazoASvg(trazo: Trazo): string {
  return trazo
    .map(linea => linea.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join('') + (linea.length === 1 ? 'h1' : ''))
    .join('');
}

const fmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: TZ_ESTUDIO, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** Fecha y hora en la zona del estudio. */
export function cuando(iso: string): string {
  return fmt.format(new Date(iso));
}
