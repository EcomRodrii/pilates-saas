import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { transicionPermitida, ORIGEN_DE, type EstadoRemesa, type OrigenEvento } from './remesa-ciclo.ts';
import { leerFicheroBanco, claveLineaBanco, resolverDestino, type LineaBanco, type FicheroBanco, type Candidato } from './banco-ficheros.ts';
import { marcarReciboDevuelto } from './marcar-devuelto.ts';

// ROOM 58 · Persistencia del ciclo de la remesa y de la conciliación con el banco. Sin `@/` (se prueba con node --test).

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const saneaE2E = (id: string) => id.replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, '').slice(0, 35);

type Actor = { userId: string; rol: string };
export type Res<T = object> = ({ ok: true } & T) | { ok: false; http: 400 | 404 | 409 | 500; error: string; codigo?: string };

async function evento(admin: SupabaseClient, e: { remesaId: string; studioId: string; estado: EstadoRemesa; origen: OrigenEvento; por: string | null; ficheroSha?: string | null; detalle?: object }) {
  if (ORIGEN_DE[e.estado] !== e.origen) throw new Error(`origen ${e.origen} no vale para ${e.estado}`);
  const { error } = await admin.from('remesas_sepa_eventos').insert({
    remesa_id: e.remesaId, studio_id: e.studioId, estado: e.estado, origen: e.origen, registrado_por: e.por,
    fichero_sha256: e.ficheroSha ?? null, detalle: e.detalle ?? {},
  });
  if (error) throw new Error(error.message);
}

/** Cambia el estado solo si la transición vale; compare-and-set sobre el estado leído. */
async function pasarA(admin: SupabaseClient, studioId: string, remesaId: string, nuevo: EstadoRemesa, origen: OrigenEvento, por: string | null, extra?: { ficheroSha?: string; detalle?: object }): Promise<'CAMBIADA' | 'SIN_CAMBIO'> {
  const { data: r, error } = await admin.from('remesas_sepa').select('estado').eq('id', remesaId).eq('studio_id', studioId).maybeSingle();
  if (error || !r) throw new Error(error?.message ?? 'remesa no encontrada');
  const actual = r.estado as EstadoRemesa;
  if (!transicionPermitida(actual, nuevo)) return 'SIN_CAMBIO';
  const { data: tocada, error: e2 } = await admin.from('remesas_sepa').update({ estado: nuevo }).eq('id', remesaId).eq('studio_id', studioId).eq('estado', actual).select('id').maybeSingle();
  if (e2) throw new Error(e2.message);
  if (!tocada) return 'SIN_CAMBIO';
  await evento(admin, { remesaId, studioId, estado: nuevo, origen, por, ficheroSha: extra?.ficheroSha, detalle: extra?.detalle });
  return 'CAMBIADA';
}

/** Registra una remesa recién generada (GENERADA) y la descarga iniciada en el navegador (DESCARGADA). */
export async function registrarRemesaGenerada(admin: SupabaseClient, p: { studioId: string; actor: Actor; reciboIds: string[]; mensajeId: string; xmlSha256: string | null; fechaCargo: string | null }): Promise<Res<{ remesaId: string }>> {
  const ids = [...new Set(p.reciboIds)];
  if (ids.length === 0 || ids.length > 5000) return { ok: false, http: 400, error: 'Lista de recibos no válida.' };
  if (!p.mensajeId.trim() || p.mensajeId.length > 35) return { ok: false, http: 400, error: 'Identificador de mensaje no válido.' };
  if (p.xmlSha256 !== null && !/^[0-9a-f]{64}$/.test(p.xmlSha256)) return { ok: false, http: 400, error: 'Huella no válida.' };
  const { data: recibos, error } = await admin.from('recibos').select('id, estado, importe').eq('studio_id', p.studioId).in('id', ids);
  if (error) return { ok: false, http: 500, error: 'No se han podido leer los recibos.' };
  const filas = (recibos ?? []) as { id: string; estado: string; importe: number | string }[];
  if (filas.length !== ids.length) return { ok: false, http: 404, error: 'Algún recibo no es de este estudio.' };
  if (filas.some(f => f.estado !== 'EN_CURSO')) return { ok: false, http: 409, error: 'Solo se registra una remesa de recibos que estén «En el banco».' };
  const remesaId = `rem-${randomUUID()}`;
  const total = filas.reduce((t, f) => t + Math.round(Number(f.importe) * 100), 0);
  const ins = await admin.from('remesas_sepa').insert({ id: remesaId, studio_id: p.studioId, mensaje_id: p.mensajeId, estado: 'GENERADA', n_recibos: filas.length, total_centimos: total, fecha_cargo: p.fechaCargo, xml_sha256: p.xmlSha256, creada_por: p.actor.userId });
  if (ins.error) return { ok: false, http: 500, error: 'No se ha podido registrar la remesa.' };
  const rr = await admin.from('remesas_sepa_recibos').insert(filas.map(f => ({ remesa_id: remesaId, recibo_id: f.id, studio_id: p.studioId, end_to_end_id: saneaE2E(f.id), importe_centimos: Math.round(Number(f.importe) * 100) })));
  if (rr.error) return { ok: false, http: 500, error: 'No se han podido registrar los recibos de la remesa.' };
  try {
    await evento(admin, { remesaId, studioId: p.studioId, estado: 'GENERADA', origen: 'sistema', por: p.actor.userId, ficheroSha: p.xmlSha256 });
    await pasarA(admin, p.studioId, remesaId, 'DESCARGADA', 'sistema', p.actor.userId, { detalle: { nota: 'El navegador del estudio inició la descarga; no prueba que se haya guardado ni subido.' } });
  } catch { return { ok: false, http: 500, error: 'No se ha podido registrar el estado de la remesa.' }; }
  return { ok: true, remesaId };
}

/** «La he subido al banco»: registro MANUAL del estudio. No es confirmación del banco. */
export async function registrarEnvioManual(admin: SupabaseClient, p: { studioId: string; actor: Actor; remesaId: string; fechaEnvio: string; nota?: string }): Promise<Res<{ cambio: boolean }>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fechaEnvio)) return { ok: false, http: 400, error: 'Fecha de envío no válida.' };
  const { data: r } = await admin.from('remesas_sepa').select('estado').eq('id', p.remesaId).eq('studio_id', p.studioId).maybeSingle();
  if (!r) return { ok: false, http: 404, error: 'No se encuentra esa remesa.' };
  try {
    const c = await pasarA(admin, p.studioId, p.remesaId, 'ENVIADA', 'registro_manual', p.actor.userId, { detalle: { fechaEnvio: p.fechaEnvio, nota: (p.nota ?? '').slice(0, 300), declarado_por_el_estudio: true } });
    if (c === 'SIN_CAMBIO') return { ok: false, http: 409, error: 'Esta remesa ya tiene un estado posterior: no se puede registrar el envío.', codigo: 'ESTADO_POSTERIOR' };
    return { ok: true, cambio: true };
  } catch { return { ok: false, http: 500, error: 'No se ha podido registrar el envío.' }; }
}

export interface ResumenImportacion {
  tipo: string; lineas: number; aplicadas: number; yaAplicadas: number; sinRecibo: number; noAplicables: number; noReconocidas: number;
  remesaEstado: EstadoRemesa | null; detalle: { endToEndId: string | null; resultado: string; efecto: string }[];
}

/** Importa un fichero del banco (pain.002 / camt.054). Idempotente por fichero (huella) y por hecho (clave de línea). */
export async function importarFicheroBanco(admin: SupabaseClient, p: { studioId: string; actor: Actor; contenido: string; ahoraISO: string }): Promise<Res<{ yaImportado: boolean; resumen: ResumenImportacion | null }>> {
  if (p.contenido.length > 5_000_000) return { ok: false, http: 400, error: 'El fichero es demasiado grande.' };
  const fichero: FicheroBanco | null = leerFicheroBanco(p.contenido);
  if (!fichero) return { ok: false, http: 400, error: 'No se reconoce el fichero: se esperan un informe de estado pain.002 o una notificación camt.054 en XML.', codigo: 'FORMATO_NO_RECONOCIDO' };
  const huella = sha256(p.contenido);
  const previa = await admin.from('banco_importaciones').select('id').eq('studio_id', p.studioId).eq('fichero_sha256', huella).maybeSingle();
  if (previa.error) return { ok: false, http: 500, error: 'No se ha podido comprobar el fichero.' };
  if (previa.data) return { ok: true, yaImportado: true, resumen: null };

  const e2es = [...new Set(fichero.lineas.map(l => l.endToEndId).filter((x): x is string => !!x))];
  const porE2E = new Map<string, Candidato[]>();
  if (e2es.length > 0) {
    const { data, error } = await admin.from('remesas_sepa_recibos').select('remesa_id, recibo_id, end_to_end_id, importe_centimos').eq('studio_id', p.studioId).in('end_to_end_id', e2es);
    if (error) return { ok: false, http: 500, error: 'No se han podido leer las remesas.' };
    const filas = (data ?? []) as { remesa_id: string; recibo_id: string; end_to_end_id: string; importe_centimos: number }[];
    const mensajes = new Map<string, string>();
    const remIds = [...new Set(filas.map(f => f.remesa_id))];
    if (remIds.length > 0) {
      const { data: rems, error: eR } = await admin.from('remesas_sepa').select('id, mensaje_id').eq('studio_id', p.studioId).in('id', remIds);
      if (eR) return { ok: false, http: 500, error: 'No se han podido leer las remesas.' };
      for (const r of (rems ?? []) as { id: string; mensaje_id: string }[]) mensajes.set(r.id, r.mensaje_id);
    }
    for (const f of filas) porE2E.set(f.end_to_end_id, [...(porE2E.get(f.end_to_end_id) ?? []), { remesa_id: f.remesa_id, recibo_id: f.recibo_id, importe_centimos: f.importe_centimos, mensaje_id: mensajes.get(f.remesa_id) ?? null }]);
  }
  const importacionId = `imp-${randomUUID()}`;
  const resumen: ResumenImportacion = { tipo: fichero.tipo, lineas: fichero.lineas.length, aplicadas: 0, yaAplicadas: 0, sinRecibo: 0, noAplicables: 0, noReconocidas: fichero.noReconocidas, remesaEstado: null, detalle: [] };
  const REGISTRO = (l: LineaBanco, clave: string, destino: { remesaId?: string; reciboId?: string }, resultado: string) => ({
    studio_id: p.studioId, clave, importacion_id: importacionId, tipo: l.tipo, end_to_end_id: l.endToEndId, recibo_id: destino.reciboId ?? null,
    remesa_id: destino.remesaId ?? null, resultado, motivo: l.motivo, importe_centimos: l.importeCentimos, fecha_banco: l.fecha,
  });
  const TEXTO_NO: Record<string, string> = {
    SIN_RECIBO: 'sin recibo de ninguna remesa de este estudio', AMBIGUA: 'AMBIGUA: el identificador corresponde a más de un recibo o remesa; no se ha tocado nada, revísalo a mano',
    IMPORTE_INCOMPATIBLE: 'el importe del banco no coincide con el de la remesa; no se ha tocado nada', SIN_IMPORTE: 'la devolución no trae importe; no se ha tocado nada',
  };

  for (const l of fichero.lineas as LineaBanco[]) {
    const clave = claveLineaBanco(l, sha256);
    const ya = await admin.from('banco_lineas').select('resultado').eq('studio_id', p.studioId).eq('clave', clave).maybeSingle();
    if (ya.error) return { ok: false, http: 500, error: 'No se ha podido comprobar el fichero.' };
    const pendiente = ya.data?.resultado === 'PENDIENTE_APLICAR';
    if (ya.data && !pendiente) { resumen.yaAplicadas++; resumen.detalle.push({ endToEndId: l.endToEndId, resultado: l.resultado, efecto: 'ya aplicado antes' }); continue; }
    const dest = resolverDestino(l.endToEndId ? porE2E.get(l.endToEndId) ?? [] : [], l, fichero.mensajeOriginal);
    if (dest.tipo !== 'OK') {
      // Nada que modificar: se deja constancia de por qué (evidencia), sin tocar recibos.
      const ins = await admin.from('banco_lineas').upsert(REGISTRO(l, clave, {}, dest.tipo), { onConflict: 'studio_id,clave', ignoreDuplicates: true });
      if (ins.error) return { ok: false, http: 500, error: 'No se ha podido registrar una línea del banco.' };
      if (dest.tipo === 'SIN_RECIBO') resumen.sinRecibo++; else resumen.noAplicables++;
      resumen.detalle.push({ endToEndId: l.endToEndId, resultado: l.resultado, efecto: TEXTO_NO[dest.tipo] ?? dest.tipo });
      continue;
    }
    const muta = l.resultado === 'RECHAZADA' || l.resultado === 'DEVUELTA';
    const destino = { remesaId: dest.remesaId, reciboId: dest.reciboId };
    if (!muta) {
      const ins = await admin.from('banco_lineas').upsert(REGISTRO(l, clave, destino, l.resultado), { onConflict: 'studio_id,clave', ignoreDuplicates: true });
      if (ins.error) return { ok: false, http: 500, error: 'No se ha podido registrar una línea del banco.' };
      resumen.aplicadas++; resumen.detalle.push({ endToEndId: l.endToEndId, resultado: l.resultado, efecto: 'registrado (sin cambiar el recibo: el banco no lo da por cobrado)' });
      continue;
    }
    // Primero la INTENCIÓN (evidencia), después el recibo, después el cierre de la línea. Si se corta, queda la línea
    // pendiente y el reintento la completa; dos importaciones a la vez no duplican (compare-and-set del recibo y del cierre).
    if (!pendiente) {
      const ins = await admin.from('banco_lineas').upsert(REGISTRO(l, clave, destino, 'PENDIENTE_APLICAR'), { onConflict: 'studio_id,clave', ignoreDuplicates: true });
      if (ins.error) return { ok: false, http: 500, error: 'No se ha podido registrar una línea del banco.' };
    }
    const r = await marcarReciboDevuelto(admin, { studioId: p.studioId, reciboId: dest.reciboId, ahoraISO: p.ahoraISO, actor: p.actor });
    if (!r.ok && r.http === 500) return { ok: false, http: 500, error: r.error };
    const final = r.ok ? (r.yaEstaba ? 'YA_DEVUELTO' : 'DEVUELTO') : 'NO_APLICABLE';
    const cierre = await admin.from('banco_lineas').update({ resultado: final, motivo: r.ok ? l.motivo : `${l.motivo ?? ''} | ${r.error}`.slice(0, 300) })
      .eq('studio_id', p.studioId).eq('clave', clave).eq('resultado', 'PENDIENTE_APLICAR');
    if (cierre.error) return { ok: false, http: 500, error: 'No se ha podido cerrar una línea del banco.' };
    if (r.ok) { resumen.aplicadas++; resumen.detalle.push({ endToEndId: l.endToEndId, resultado: l.resultado, efecto: r.yaEstaba ? 'el recibo ya estaba devuelto' : 'recibo marcado como devuelto (vuelve a deber)' }); }
    else { resumen.noAplicables++; resumen.detalle.push({ endToEndId: l.endToEndId, resultado: l.resultado, efecto: `no aplicado: ${r.error}` }); }
  }

  // Estado de la remesa a la que contesta el fichero (pain.002 con el MsgId original del estudio).
  if (fichero.tipo === 'pain.002' && fichero.mensajeOriginal && fichero.estadoGrupo) {
    const { data: rem } = await admin.from('remesas_sepa').select('id').eq('studio_id', p.studioId).eq('mensaje_id', fichero.mensajeOriginal).maybeSingle();
    if (rem) {
      try {
        await pasarA(admin, p.studioId, rem.id as string, fichero.estadoGrupo, 'fichero_banco', p.actor.userId, { ficheroSha: huella, detalle: { motivo: fichero.motivoGrupo } });
        const { data: est } = await admin.from('remesas_sepa').select('estado').eq('id', rem.id as string).maybeSingle();
        resumen.remesaEstado = (est?.estado as EstadoRemesa | undefined) ?? null;
      } catch { return { ok: false, http: 500, error: 'No se ha podido actualizar el estado de la remesa.' }; }
    }
  }
  const cierre = await admin.from('banco_importaciones').upsert({
    id: importacionId, studio_id: p.studioId, tipo: fichero.tipo, fichero_sha256: huella, n_lineas: resumen.lineas, n_aplicadas: resumen.aplicadas, importada_por: p.actor.userId,
  }, { onConflict: 'studio_id,fichero_sha256', ignoreDuplicates: true });
  if (cierre.error) return { ok: false, http: 500, error: 'No se ha podido cerrar la importación.' };
  return { ok: true, yaImportado: false, resumen };
}
